import { createHash } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Pool, PoolClient } from 'pg';

import type { Account } from '../auth/auth.service';
import { Database } from '../database';
import { PointsWalletService } from '../points-wallet.service';
import { evidenceMaxBytes, requireEligible, validateOrder } from './complaint-policy';

type Viewer = Pick<Account, 'id' | 'role'>;
type Status = 'submitted' | 'under_review' | 'evidence_requested' | 'evidence_received' | 'resolved';
type Outcome = 'approved' | 'rejected';
type Subject = { kind: 'order' } & ReturnType<typeof validateOrder> | { kind: 'gift'; giftId: string };

type ComplaintSummary = ({
  kind: 'order';
  marketplaceId: string;
  marketplaceName: string;
  orderNumber: string;
  orderedOn: string;
  matched: boolean;
} | {
  kind: 'gift';
  giftId: string;
  giftTitle: string;
}) & {
  id: string;
  code: string;
  status: Status;
};

interface Evidence {
  id: string;
  fileName: string;
  contentType: string;
}

type ComplaintDetail = ComplaintSummary & {
  history: { status: Status; at: string; note?: string; actorName?: string }[];
  evidence: Evidence[];
  decision: {
    outcome: Outcome;
    message: string;
    adjustment: { id: string; points: number; reason: string } | null;
  } | null;
};

interface EvidenceForm {
  fileName?: unknown;
  simulateUploadFailure?: unknown;
}

interface ComplaintForm extends EvidenceForm {
  marketplaceId?: unknown;
  orderNumber?: unknown;
  orderedOn?: unknown;
}

const summary = `
  c.id, 'KN-' || c.case_number AS code,
  CASE WHEN c.gift_id IS NULL THEN 'order' ELSE 'gift' END AS kind,
  c.gift_id AS "giftId", gift.title AS "giftTitle", c.marketplace_id AS "marketplaceId",
  m.name AS "marketplaceName", c.order_number AS "orderNumber",
  to_char(c.ordered_on, 'YYYY-MM-DD') AS "orderedOn",
  (SELECT status FROM order_complaint_status_events WHERE complaint_id = c.id
   ORDER BY id DESC LIMIT 1) AS status,
  EXISTS (
    SELECT 1 FROM affiliate_order_lines line JOIN affiliate_clicks click ON click.id = line.click_id
    WHERE line.marketplace_id = c.marketplace_id AND line.order_number = c.order_number
      AND click.account_id = c.account_id
  ) AS matched
`;
const canRead = 'c.id = $1 AND (c.account_id = $2 OR $3::boolean)';
const subjects = `
  FROM order_complaints c
  LEFT JOIN marketplaces m ON m.id = c.marketplace_id
  LEFT JOIN voucher_redemptions gift ON gift.id = c.gift_id
`;
const missingOrderCredit = 120;

const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');
const jpegSignature = Buffer.from('ffd8ff', 'hex');

function evidenceType(bytes: Buffer) {
  if (bytes.subarray(0, pngSignature.length).equals(pngSignature)) {
    return { type: 'image/png', extension: 'png' };
  }
  if (bytes.subarray(0, jpegSignature.length).equals(jpegSignature)) {
    return { type: 'image/jpeg', extension: 'jpg' };
  }
  if (bytes.length >= 16 && bytes.toString('ascii', 4, 8) === 'ftyp') {
    return { type: 'video/mp4', extension: 'mp4' };
  }
  throw new BadRequestException('Minh chứng phải là tệp JPG, PNG hoặc MP4.');
}

function prepareEvidence(name: unknown, bytes: Buffer | undefined) {
  if (!bytes?.length) {
    throw new BadRequestException('Chọn một tệp minh chứng tối đa 5 MiB.');
  }
  if (bytes.length > evidenceMaxBytes) {
    throw new PayloadTooLargeException('Chọn một tệp minh chứng tối đa 5 MiB.');
  }
  const { type, extension } = evidenceType(bytes);
  const basename = typeof name === 'string' ? name.split(/[\\/]/).at(-1)! : '';
  const stem = basename.replace(/\.[^.]*$/, '').replace(/[<>:"|?*\p{Cc}]/gu, '').trim();
  const fileName = `${Array.from(stem).slice(0, 100).join('') || 'minh-chung'}.${extension}`;
  return { fileName, contentType: type, bytes };
}

function checkUpload(form: EvidenceForm) {
  if (form.simulateUploadFailure === 'true') {
    throw new ServiceUnavailableException('Tải minh chứng thất bại. Hãy thử lại.');
  }
}

@Injectable()
export class ComplaintsService {
  constructor(private readonly db: Database, private readonly wallet: PointsWalletService) {}

  async list(accountId: string) {
    const { rows: complaints } = await this.db.query<ComplaintSummary>(`
      SELECT ${summary}
      ${subjects}
      WHERE c.account_id = $1
      ORDER BY c.created_at DESC, c.case_number DESC
    `, [accountId]);
    return { complaints };
  }

  async read(viewer: Viewer, id: string, connection: Pool | PoolClient = this.db) {
    const { rows: [detail] } = await connection.query<ComplaintDetail>(`
      SELECT ${summary},
        (SELECT json_agg(json_strip_nulls(json_build_object(
           'status', status, 'at', created_at, 'note', note, 'actorName', actor_name
         )) ORDER BY id)
         FROM order_complaint_status_events WHERE complaint_id = c.id) AS history,
        (SELECT COALESCE(json_agg(json_build_object(
           'id', id, 'fileName', file_name, 'contentType', content_type
         ) ORDER BY created_at, id), '[]')
         FROM order_complaint_evidence WHERE complaint_id = c.id) AS evidence,
        CASE WHEN decision.complaint_id IS NOT NULL THEN json_build_object(
          'outcome', decision.outcome, 'message', decision.message,
          'adjustment', CASE WHEN entry.id IS NOT NULL THEN json_build_object(
            'id', entry.id, 'points', entry.points, 'reason', entry.reason
          ) END
        ) END AS decision
      ${subjects}
      LEFT JOIN order_complaint_decisions decision ON decision.complaint_id = c.id
      LEFT JOIN point_ledger_entries entry ON entry.complaint_id = c.id
      WHERE ${canRead}
    `, [id, viewer.id, viewer.role === 'support']);
    if (!detail) throw new NotFoundException('Không tìm thấy hồ sơ.');
    return { ...detail, evidenceMaxBytes };
  }

  open(viewer: Viewer, requestId: string, form: ComplaintForm, bytes: Buffer | undefined) {
    const order = validateOrder(form.marketplaceId, form.orderNumber, form.orderedOn);
    return this.openCase(viewer, requestId, { kind: 'order', ...order }, form, bytes);
  }

  openGift(viewer: Viewer, requestId: string, giftId: string, form: EvidenceForm, bytes: Buffer | undefined) {
    return this.openCase(viewer, requestId, { kind: 'gift', giftId: giftId.toLowerCase() }, form, bytes);
  }

  private openCase(
    viewer: Viewer, requestId: string, subject: Subject, form: EvidenceForm, bytes: Buffer | undefined,
  ) {
    const evidence = prepareEvidence(form.fileName, bytes);
    // Keep the same hash for requests already stored by the order-only flow.
    const order = subject.kind === 'order' ? subject : null;
    const giftId = subject.kind === 'gift' ? subject.giftId : null;
    const identity = order ? [order.marketplaceId, order.orderNumber, order.orderedOn] : ['gift', giftId];
    const requestHash = createHash('sha256')
      .update(JSON.stringify([...identity, evidence.fileName, evidence.contentType]))
      .update(evidence.bytes)
      .digest('hex');

    return this.wallet.withWalletLock(viewer.id, async (client) => {
      const { rows: [existing] } = await client.query<{ id: string; requestHash: string }>(`
        SELECT id, request_hash AS "requestHash" FROM order_complaints
        WHERE account_id = $1 AND request_id = $2
      `, [viewer.id, requestId]);
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new ConflictException('Lần gửi này đã được dùng cho nội dung khác.');
        }
        return this.read(viewer, existing.id, client);
      }

      if (order) {
        requireEligible(order.marketplaceId, order.orderedOn);
      } else {
        const { rows: [gift] } = await client.query<{ status: string }>(`
          SELECT status FROM voucher_redemptions WHERE account_id = $1 AND id = $2
        `, [viewer.id, giftId]);
        if (!gift) throw new NotFoundException('Không tìm thấy yêu cầu đổi quà.');
        if (gift.status !== 'issued') throw new ConflictException('Chỉ có thể khiếu nại quà đã cấp.');
      }
      checkUpload(form);
      const { rows: [{ id }] } = await client.query<{ id: string }>(`
        INSERT INTO order_complaints (account_id, request_id, request_hash, marketplace_id, order_number, ordered_on, gift_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id
      `, [viewer.id, requestId, requestHash, order?.marketplaceId, order?.orderNumber, order?.orderedOn, giftId]);
      await this.addEvidence(client, id, evidence);
      await this.addStatus(client, id, 'submitted');
      return this.read(viewer, id, client);
    });
  }

  async readEvidence(viewer: Viewer, id: string, evidenceId: string) {
    const { rows: [evidence] } = await this.db.query<Evidence & { content: Buffer }>(`
      SELECT e.id, e.file_name AS "fileName", e.content_type AS "contentType", e.content
      FROM order_complaint_evidence e JOIN order_complaints c ON c.id = e.complaint_id
      WHERE ${canRead} AND e.id = $4
    `, [id, viewer.id, viewer.role === 'support', evidenceId]);
    if (!evidence) throw new NotFoundException('Không tìm thấy minh chứng.');
    return evidence;
  }

  supplement(viewer: Viewer, id: string, requestId: string, form: EvidenceForm, bytes: Buffer | undefined) {
    return this.wallet.withWalletLock(viewer.id, async (client) => {
      const detail = await this.read({ id: viewer.id, role: 'customer' }, id, client);
      const evidence = prepareEvidence(form.fileName, bytes);
      const { rows: [existing] } = await client.query<{ matches: boolean }>(`
        SELECT (file_name = $3 AND content_type = $4 AND content = $5) AS matches
        FROM order_complaint_evidence WHERE complaint_id = $1 AND request_id = $2
      `, [id, requestId, evidence.fileName, evidence.contentType, evidence.bytes]);
      if (existing) {
        if (!existing.matches) throw new ConflictException('Lần gửi này đã được dùng cho nội dung khác.');
        return detail;
      }
      if (detail.status !== 'evidence_requested') {
        throw new ConflictException('Hồ sơ hiện không chờ bổ sung minh chứng.');
      }
      checkUpload(form);
      await this.addEvidence(client, id, evidence, requestId);
      await this.addStatus(client, id, 'evidence_received');
      return this.read(viewer, id, client);
    });
  }

  mockReview(viewer: Viewer, id: string) {
    return this.updateAsSupport(viewer, id, async (client, detail) => {
      if (detail.status === 'submitted') await this.addStatus(client, id, 'under_review');
    });
  }

  mockRequestEvidence(viewer: Viewer, id: string) {
    return this.updateAsSupport(viewer, id, async (client, detail) => {
      if (detail.status === 'resolved') throw new ConflictException('Hồ sơ đã có kết luận.');
      if (detail.status !== 'evidence_requested') await this.addStatus(client, id, 'evidence_requested');
    });
  }

  mockDecision(viewer: Viewer, id: string, outcome: unknown) {
    return this.updateAsSupport(viewer, id, async (client, detail, accountId) => {
      if (outcome !== 'approved' && outcome !== 'rejected') {
        throw new BadRequestException('Chọn kết luận hợp lệ.');
      }
      if (detail.decision) {
        if (detail.decision.outcome !== outcome) throw new ConflictException('Hồ sơ đã có kết luận khác.');
        return;
      }
      if (detail.status === 'evidence_requested') {
        throw new ConflictException('Hồ sơ đang chờ minh chứng bổ sung.');
      }
      const message = outcome === 'approved'
        ? await this.adjustPoints(client, accountId, detail)
        : 'Hỗ trợ chưa đủ căn cứ để chấp nhận khiếu nại.';
      await client.query(`
        INSERT INTO order_complaint_decisions (complaint_id, decided_by, outcome, message) VALUES ($1, $2, $3, $4)
      `, [id, viewer.id, outcome, message]);
      await this.addStatus(client, id, 'resolved');
    });
  }

  private async updateAsSupport(
    viewer: Viewer, id: string,
    update: (client: PoolClient, detail: ComplaintDetail, accountId: string) => Promise<void>,
  ) {
    if (viewer.role !== 'support') throw new ForbiddenException();
    const { rows: [owner] } = await this.db.query<{ accountId: string }>(`
      SELECT account_id AS "accountId" FROM order_complaints WHERE id = $1
    `, [id]);
    if (!owner) throw new NotFoundException('Không tìm thấy hồ sơ.');
    return this.wallet.withWalletLock(owner.accountId, async (client) => {
      const detail = await this.read(viewer, id, client);
      await update(client, detail, owner.accountId);
      return this.read(viewer, id, client);
    });
  }

  private async adjustPoints(client: PoolClient, accountId: string, detail: ComplaintDetail) {
    if (detail.kind === 'order' && detail.matched) {
      return 'Đơn đã xuất hiện trong Ví điểm. Điểm của đơn được xử lý theo kết quả đối soát.';
    }

    let points = missingOrderCredit;
    let reason = 'Bù điểm cho đơn chưa ghi nhận.';
    const source = detail.kind === 'order'
      ? JSON.stringify([accountId, detail.marketplaceId, detail.orderNumber])
      : detail.giftId;
    if (detail.kind === 'gift') {
      const { rows: [charge] } = await client.query<{ points: number }>(`
        SELECT -points AS points FROM point_ledger_entries WHERE account_id = $1 AND voucher_redemption_id = $2
      `, [accountId, detail.giftId]);
      if (!charge) throw new ConflictException('Không tìm thấy bút toán đổi quà.');
      points = charge.points;
      reason = 'Hoàn điểm cho quà có vấn đề.';
    }
    const { rowCount } = await client.query(`
      INSERT INTO point_ledger_entries (account_id, complaint_id, source_key, balance, points, reason, created_at)
      VALUES ($1, $2, $3, 'available', $4, $5, statement_timestamp())
      ON CONFLICT (source_key) DO NOTHING
    `, [accountId, detail.id, `complaint:${detail.kind}:${source}`, points, reason]);
    return rowCount ? reason : 'Điểm của đơn hoặc quà này đã được điều chỉnh ở hồ sơ khác.';
  }

  private async addEvidence(
    client: PoolClient, id: string, evidence: ReturnType<typeof prepareEvidence>, requestId?: string,
  ) {
    await client.query(`
      INSERT INTO order_complaint_evidence (complaint_id, file_name, content_type, content, request_id, created_at)
      VALUES ($1, $2, $3, $4, $5, statement_timestamp())
    `, [id, evidence.fileName, evidence.contentType, evidence.bytes, requestId]);
  }

  private async addStatus(client: PoolClient, id: string, status: Status) {
    await client.query(`
      INSERT INTO order_complaint_status_events (complaint_id, status, created_at)
      VALUES ($1, $2, statement_timestamp())
    `, [id, status]);
  }
}
