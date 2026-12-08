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
import {
  campaignCalendar,
  isValidTimeZone,
  LoyaltyClock,
  parseExplicitIsoInstant,
} from './campaign-time';

type Viewer = Pick<Account, 'id' | 'role'>;
type Connection = Pool | PoolClient | Database;

export type CommunityClaimStatus =
  | 'claimed'
  | 'submitted'
  | 'under_review'
  | 'evidence_requested'
  | 'evidence_received'
  | 'approved'
  | 'rejected'
  | 'expired';

export type CommunityDecisionOutcome = 'approved' | 'rejected';

export const communityEvidenceMaxBytes = 5 * 1024 * 1024;

const campaignKey = 'community-missions';
const maxPointsValue = 1_000_000;
const maxDurationDays = 90;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');
const jpegSignature = Buffer.from('ffd8ff', 'hex');

interface CommunityRuleRow {
  id: string;
  campaignKey: string;
  version: number;
  title: string;
  timeZone: string;
  allowMemberCreate: boolean;
  memberRewardPoints: number;
  maxClaimsLimit: number;
  supplementHours: number;
  endsAt: Date | null;
}

interface MissionRow {
  id: string;
  missionNumber: string;
  ruleId: string;
  ruleVersion: number;
  creatorId: string | null;
  creatorName: string | null;
  title: string;
  description: string;
  requirements: string;
  referenceUrl: string | null;
  rewardPoints: number;
  maxClaims: number;
  claimedCount: number;
  approvedCount: number;
  startsAt: Date;
  expiresAt: Date;
  createdAt: Date;
  myClaimId: string | null;
  myClaimNumber: string | null;
  myClaimStatus: CommunityClaimStatus | null;
  myClaimRewardPoints: number | null;
  myClaimExpiresAt: Date | null;
}

interface ClaimDetailRow {
  id: string;
  claimNumber: string;
  missionId: string;
  missionNumber: string;
  accountId: string;
  submitterName: string;
  ruleId: string;
  ruleVersion: number;
  missionTitle: string;
  missionDescription: string;
  missionRequirements: string;
  missionReferenceUrl: string | null;
  rewardPoints: number;
  status: CommunityClaimStatus;
  reviewNote: string | null;
  decisionOutcome: CommunityDecisionOutcome | null;
  decisionMessage: string | null;
  claimedAt: Date;
  expiresAt: Date;
  submittedAt: Date | null;
  decidedAt: Date | null;
  expiredAt: Date | null;
  ledgerEntryId: string | null;
  ledgerPoints: number | null;
  ledgerReason: string | null;
  history: { status: CommunityClaimStatus; note: string | null; at: string }[];
  evidence: {
    id: string;
    fileName: string;
    contentType: string;
    roundKind: 'initial' | 'supplement';
    note: string | null;
    createdAt: string;
  }[];
}

export interface EvidenceUploadForm {
  requestId?: unknown;
  fileName?: unknown;
  note?: unknown;
  simulateUploadFailure?: unknown;
}

function parseRequiredUuid(value: unknown, label: string): string {
  if (typeof value !== 'string' || !uuidPattern.test(value.trim())) {
    throw new BadRequestException(`${label} không hợp lệ.`);
  }
  return value.trim().toLowerCase();
}

function validateInt(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new BadRequestException(`${label} phải là số nguyên từ ${min} đến ${max}.`);
  }
  return value;
}

function validateText(value: unknown, minLength: number, maxLength: number, label: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < minLength || text.length > maxLength || /\p{Cc}/u.test(text)) {
    throw new BadRequestException(`${label} phải có từ ${minLength} đến ${maxLength} ký tự hợp lệ.`);
  }
  return text;
}

function validateOptionalNote(value: unknown, maxLength: number, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${label} không hợp lệ.`);
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength || /\p{Cc}/u.test(trimmed)) {
    throw new BadRequestException(`${label} không được vượt quá ${maxLength} ký tự.`);
  }
  return trimmed;
}

function validateOptionalUrl(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new BadRequestException('Liên kết tham chiếu không hợp lệ.');
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 500 || /[\s\\\p{Cc}]/u.test(trimmed)) {
    throw new BadRequestException('Liên kết tham chiếu phải là URL HTTP hoặc HTTPS hợp lệ.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException('Liên kết tham chiếu phải là URL HTTP hoặc HTTPS hợp lệ.');
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
    || !parsed.hostname
    || parsed.username
    || parsed.password
  ) {
    throw new BadRequestException('Liên kết tham chiếu phải là URL HTTP hoặc HTTPS hợp lệ.');
  }
  return trimmed;
}

function detectEvidenceType(bytes: Buffer) {
  if (bytes.subarray(0, pngSignature.length).equals(pngSignature)) {
    return { contentType: 'image/png', extension: 'png' };
  }
  if (bytes.subarray(0, jpegSignature.length).equals(jpegSignature)) {
    return { contentType: 'image/jpeg', extension: 'jpg' };
  }
  if (bytes.length >= 16 && bytes.toString('ascii', 4, 8) === 'ftyp') {
    return { contentType: 'video/mp4', extension: 'mp4' };
  }
  throw new BadRequestException('Minh chứng phải là tệp JPG, PNG hoặc MP4.');
}

function prepareEvidence(rawName: unknown, bytes: Buffer | undefined) {
  if (!bytes?.length) {
    throw new BadRequestException('Chọn một tệp minh chứng tối đa 5 MiB.');
  }
  if (bytes.length > communityEvidenceMaxBytes) {
    throw new PayloadTooLargeException('Chọn một tệp minh chứng tối đa 5 MiB.');
  }
  const { contentType, extension } = detectEvidenceType(bytes);
  const basename = typeof rawName === 'string' ? rawName.split(/[\\/]/).at(-1)! : '';
  const stem = basename.replace(/\.[^.]*$/, '').replace(/[<>:"|?*\p{Cc}]/gu, '').trim();
  const fileName = `${Array.from(stem).slice(0, 100).join('') || 'minh-chung'}.${extension}`;
  return { fileName, contentType, bytes };
}

function validateRuleInput(input: unknown) {
  if (!input || typeof input !== 'object') {
    throw new BadRequestException('Cấu hình thể lệ nhiệm vụ cộng đồng không hợp lệ.');
  }
  const raw = input as Record<string, unknown>;
  const title = raw.title === undefined
    ? 'Nhiệm vụ cộng đồng Noti'
    : validateText(raw.title, 3, 100, 'Tên thể lệ');
  const timeZone = typeof raw.timeZone === 'string' ? raw.timeZone.trim() : '';
  if (!isValidTimeZone(timeZone)) {
    throw new BadRequestException('Múi giờ chiến dịch không hợp lệ.');
  }
  const allowMemberCreate = raw.allowMemberCreate === undefined
    ? true
    : Boolean(raw.allowMemberCreate);
  if (raw.allowMemberCreate !== undefined && typeof raw.allowMemberCreate !== 'boolean') {
    throw new BadRequestException('Cờ cho phép tạo nhiệm vụ không hợp lệ.');
  }
  const memberRewardPoints = validateInt(
    raw.memberRewardPoints ?? 25,
    1,
    maxPointsValue,
    'Điểm thưởng nhiệm vụ do thành viên tạo',
  );
  const maxClaimsLimit = validateInt(
    raw.maxClaimsLimit ?? 50,
    1,
    500,
    'Giới hạn số suất tối đa',
  );
  const supplementHours = validateInt(
    raw.supplementHours ?? 24,
    1,
    24 * 30,
    'Thời hạn bổ sung minh chứng (giờ)',
  );
  const endsAt = raw.endsAt === undefined || raw.endsAt === null
    ? null
    : parseExplicitIsoInstant(raw.endsAt, 'Thời điểm kết thúc chiến dịch');

  return {
    title,
    timeZone,
    allowMemberCreate,
    memberRewardPoints,
    maxClaimsLimit,
    supplementHours,
    endsAt,
  };
}

const claimDetailSql = `
  SELECT
    c.id,
    c.claim_number::text AS "claimNumber",
    c.mission_id AS "missionId",
    m.mission_number::text AS "missionNumber",
    c.account_id AS "accountId",
    acc.display_name AS "submitterName",
    c.rule_id AS "ruleId",
    c.rule_version AS "ruleVersion",
    c.mission_title AS "missionTitle",
    m.description AS "missionDescription",
    m.requirements AS "missionRequirements",
    m.reference_url AS "missionReferenceUrl",
    c.reward_points AS "rewardPoints",
    c.status,
    c.review_note AS "reviewNote",
    c.decision_outcome AS "decisionOutcome",
    c.decision_message AS "decisionMessage",
    c.claimed_at AS "claimedAt",
    c.expires_at AS "expiresAt",
    c.submitted_at AS "submittedAt",
    c.decided_at AS "decidedAt",
    c.expired_at AS "expiredAt",
    entry.id AS "ledgerEntryId",
    entry.points AS "ledgerPoints",
    entry.reason AS "ledgerReason",
    COALESCE((
      SELECT json_agg(
        json_build_object(
          'status', ev.status,
          'note', ev.note,
          'at', ev.created_at
        )
        ORDER BY ev.id ASC
      )
      FROM loyalty_community_mission_events ev
      WHERE ev.claim_id = c.id
    ), '[]'::json) AS history,
    COALESCE((
      SELECT json_agg(
        json_build_object(
          'id', e.id,
          'fileName', e.file_name,
          'contentType', e.content_type,
          'roundKind', e.round_kind,
          'note', e.note,
          'createdAt', e.created_at
        )
        ORDER BY e.seq ASC
      )
      FROM loyalty_community_mission_evidence e
      WHERE e.claim_id = c.id
    ), '[]'::json) AS evidence
  FROM loyalty_community_mission_claims c
  JOIN loyalty_community_missions m ON m.id = c.mission_id
  JOIN accounts acc ON acc.id = c.account_id
  LEFT JOIN point_ledger_entries entry ON entry.community_mission_claim_id = c.id
`;

@Injectable()
export class CommunityMissionsService {
  constructor(
    private readonly db: Database,
    private readonly wallet: PointsWalletService,
    private readonly clock: LoyaltyClock,
  ) {}

  async status(accountId: string) {
    const now = this.clock.now();
    await this.expireOverdueClaims(this.db, accountId, null, now);
    return this.wallet.withWalletLock(accountId, async (client) => {
      const currentNow = this.clock.now();
      await this.expireOverdueClaims(client, accountId, null, currentNow);
      return this.buildOverview(client, accountId, currentNow);
    });
  }

  async createMission(viewer: Viewer, body: unknown) {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const requestId = parseRequiredUuid(raw.requestId, 'Mã yêu cầu tạo nhiệm vụ');
    const title = validateText(raw.title, 3, 120, 'Tiêu đề nhiệm vụ');
    const description = validateText(raw.description, 5, 600, 'Mô tả nhiệm vụ');
    const requirements = validateText(raw.requirements, 5, 400, 'Điều kiện minh chứng');
    const referenceUrl = validateOptionalUrl(raw.referenceUrl);

    const hasExplicitExpiresAt = raw.expiresAt !== undefined && raw.expiresAt !== null && raw.expiresAt !== '';
    const explicitExpiresAt = hasExplicitExpiresAt
      ? parseExplicitIsoInstant(raw.expiresAt, 'Thời hạn nhiệm vụ')
      : null;
    const durationHours = !hasExplicitExpiresAt
      ? validateInt(raw.durationHours ?? 48, 1, maxDurationDays * 24, 'Thời hạn nhiệm vụ (giờ)')
      : null;

    const rawMaxClaims = raw.maxClaims === undefined ? 5 : raw.maxClaims;
    const maxClaims = validateInt(rawMaxClaims, 1, 500, 'Số suất nhận tối đa');

    const requestHash = createHash('sha256')
      .update(
        JSON.stringify([
          title,
          description,
          requirements,
          referenceUrl,
          maxClaims,
          explicitExpiresAt ? explicitExpiresAt.toISOString() : durationHours,
        ]),
      )
      .digest('hex');

    return this.wallet.withWalletLock(viewer.id, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueClaims(client, viewer.id, null, now);

      const { rows: [existing] } = await client.query<{ id: string; requestHash: string }>(`
        SELECT id, request_hash AS "requestHash"
        FROM loyalty_community_missions
        WHERE creator_id = $1 AND request_id = $2
      `, [viewer.id, requestId]);
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new ConflictException('Lần gửi này đã được dùng cho nội dung khác.');
        }
        const overview = await this.buildOverview(client, viewer.id, now);
        const mission = overview.missions.find((item) => item.id === existing.id) ?? null;
        return { outcome: 'already_created' as const, mission, ...overview };
      }

      const rule = await this.loadActiveRule(client, true);
      if (!rule.allowMemberCreate) {
        throw new ConflictException('Thể lệ hiện tại tạm đóng tạo nhiệm vụ cộng đồng mới.');
      }
      if (rule.endsAt && now.getTime() >= rule.endsAt.getTime()) {
        throw new ConflictException('Chiến dịch nhiệm vụ cộng đồng hiện tại đã hết hạn.');
      }
      if (maxClaims > rule.maxClaimsLimit) {
        throw new BadRequestException(`Số suất nhận tối đa không được vượt quá ${rule.maxClaimsLimit}.`);
      }

      const requestedDeadline = explicitExpiresAt
        ?? new Date(now.getTime() + (durationHours ?? 48) * 3600_000);
      if (requestedDeadline.getTime() <= now.getTime()) {
        throw new BadRequestException('Thời hạn nhiệm vụ phải sau thời điểm hiện tại.');
      }
      if (requestedDeadline.getTime() - now.getTime() > maxDurationDays * 24 * 3600_000) {
        throw new BadRequestException(`Thời hạn nhiệm vụ tối đa là ${maxDurationDays} ngày.`);
      }
      const effectiveExpiresAt = rule.endsAt && rule.endsAt.getTime() < requestedDeadline.getTime()
        ? new Date(rule.endsAt.getTime())
        : requestedDeadline;

      const { rows: [inserted] } = await client.query<{ id: string }>(`
        INSERT INTO loyalty_community_missions (
          campaign_key, rule_id, rule_version, creator_id,
          request_id, request_hash, title, description, requirements,
          reference_url, reward_points, max_claims, starts_at, expires_at, created_at
        )
        VALUES (
          $1, $2, $3, $4,
          $5, $6, $7, $8, $9,
          $10, $11, $12, $13::timestamptz, $14::timestamptz, $13::timestamptz
        )
        RETURNING id
      `, [
        campaignKey,
        rule.id,
        rule.version,
        viewer.id,
        requestId,
        requestHash,
        title,
        description,
        requirements,
        referenceUrl,
        rule.memberRewardPoints,
        maxClaims,
        now.toISOString(),
        effectiveExpiresAt.toISOString(),
      ]);

      const overview = await this.buildOverview(client, viewer.id, now);
      const mission = overview.missions.find((item) => item.id === inserted.id) ?? null;
      return { outcome: 'created' as const, mission, ...overview };
    });
  }

  async claimMission(viewer: Viewer, rawMissionId: string) {
    const missionId = parseRequiredUuid(rawMissionId, 'Mã nhiệm vụ cộng đồng');
    await this.expireOverdueClaims(this.db, viewer.id, null, this.clock.now());

    return this.wallet.withWalletLock(viewer.id, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueClaims(client, viewer.id, null, now);

      const { rows: [mission] } = await client.query<{
        id: string;
        creatorId: string | null;
        title: string;
        rewardPoints: number;
        maxClaims: number;
        expiresAt: Date;
      }>(`
        SELECT id, creator_id AS "creatorId", title,
          reward_points AS "rewardPoints", max_claims AS "maxClaims",
          expires_at AS "expiresAt"
        FROM loyalty_community_missions
        WHERE id = $1 AND campaign_key = $2
        FOR UPDATE
      `, [missionId, campaignKey]);
      if (!mission) {
        throw new NotFoundException('Không tìm thấy nhiệm vụ cộng đồng.');
      }

      const { rows: [existing] } = await client.query<{ id: string; status: CommunityClaimStatus }>(`
        SELECT id, status
        FROM loyalty_community_mission_claims
        WHERE mission_id = $1 AND account_id = $2
      `, [missionId, viewer.id]);
      if (existing) {
        const claim = await this.readClaimInternal(client, viewer, existing.id);
        const overview = await this.buildOverview(client, viewer.id, now);
        return {
          outcome: claim.status === 'expired' ? ('expired' as const) : ('already_claimed' as const),
          claim,
          ...overview,
        };
      }

      if (mission.creatorId === viewer.id) {
        throw new ConflictException('Không thể nhận nhiệm vụ do chính bạn tạo.');
      }

      const rule = await this.loadActiveRule(client, true);
      const effectiveDeadline = rule.endsAt && rule.endsAt.getTime() < mission.expiresAt.getTime()
        ? rule.endsAt
        : mission.expiresAt;
      if (now.getTime() >= effectiveDeadline.getTime()) {
        throw new ConflictException('Nhiệm vụ cộng đồng này đã hết hạn.');
      }

      const { rows: [{ claimedCount }] } = await client.query<{ claimedCount: number }>(`
        SELECT COUNT(*)::int AS "claimedCount"
        FROM loyalty_community_mission_claims
        WHERE mission_id = $1
      `, [missionId]);
      if (claimedCount >= mission.maxClaims) {
        throw new ConflictException('Nhiệm vụ cộng đồng này đã đủ số người nhận.');
      }

      const { rows: [inserted] } = await client.query<{ id: string }>(`
        INSERT INTO loyalty_community_mission_claims (
          mission_id, account_id, rule_id, rule_version,
          mission_title, reward_points, status,
          claimed_at, expires_at
        )
        VALUES (
          $1, $2, $3, $4,
          $5, $6, 'claimed',
          $7::timestamptz, $8::timestamptz
        )
        RETURNING id
      `, [
        mission.id,
        viewer.id,
        rule.id,
        rule.version,
        mission.title,
        mission.rewardPoints,
        now.toISOString(),
        effectiveDeadline.toISOString(),
      ]);

      await this.appendEvent(
        client,
        inserted.id,
        'claimed',
        viewer.id,
        'Đã nhận nhiệm vụ cộng đồng.',
        now,
      );

      const claim = await this.readClaimInternal(client, viewer, inserted.id);
      const overview = await this.buildOverview(client, viewer.id, now);
      return { outcome: 'claimed' as const, claim, ...overview };
    });
  }

  async readClaim(viewer: Viewer, rawClaimId: string) {
    const claimId = parseRequiredUuid(rawClaimId, 'Mã hồ sơ nhiệm vụ');
    await this.expireOverdueClaims(this.db, null, claimId, this.clock.now());
    return this.readClaimInternal(this.db, viewer, claimId);
  }

  async uploadEvidence(
    viewer: Viewer,
    rawClaimId: string,
    form: EvidenceUploadForm,
    bytes: Buffer | undefined,
  ) {
    const claimId = parseRequiredUuid(rawClaimId, 'Mã hồ sơ nhiệm vụ');
    const requestId = parseRequiredUuid(form.requestId, 'Mã yêu cầu tải minh chứng');
    const evidence = prepareEvidence(form.fileName, bytes);
    const note = validateOptionalNote(form.note, 300, 'Ghi chú minh chứng');

    await this.expireOverdueClaims(this.db, null, claimId, this.clock.now());

    const { rows: [owner] } = await this.db.query<{ accountId: string }>(`
      SELECT account_id AS "accountId"
      FROM loyalty_community_mission_claims
      WHERE id = $1
    `, [claimId]);
    if (!owner || owner.accountId !== viewer.id) {
      throw new NotFoundException('Không tìm thấy hồ sơ nhiệm vụ.');
    }

    return this.wallet.withWalletLock(viewer.id, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueClaims(client, viewer.id, claimId, now);

      const { rows: [claim] } = await client.query<{
        id: string;
        status: CommunityClaimStatus;
        expiresAt: Date;
      }>(`
        SELECT id, status, expires_at AS "expiresAt"
        FROM loyalty_community_mission_claims
        WHERE id = $1 AND account_id = $2
        FOR UPDATE
      `, [claimId, viewer.id]);
      if (!claim) {
        throw new NotFoundException('Không tìm thấy hồ sơ nhiệm vụ.');
      }

      const { rows: [existing] } = await client.query<{ matches: boolean }>(`
        SELECT (
          file_name = $3
          AND content_type = $4
          AND COALESCE(note, '') = COALESCE($5, '')
          AND content = $6
        ) AS matches
        FROM loyalty_community_mission_evidence
        WHERE claim_id = $1 AND request_id = $2
      `, [claimId, requestId, evidence.fileName, evidence.contentType, note, evidence.bytes]);
      if (existing) {
        if (!existing.matches) {
          throw new ConflictException('Lần gửi này đã được dùng cho nội dung khác.');
        }
        return this.readClaimInternal(client, viewer, claimId);
      }

      if (claim.status === 'expired') {
        throw new ConflictException('Nhiệm vụ đã quá thời hạn nộp hoặc bổ sung minh chứng.');
      }
      if (claim.status !== 'claimed' && claim.status !== 'evidence_requested') {
        throw new ConflictException('Hồ sơ nhiệm vụ hiện không chờ nộp minh chứng.');
      }

      if (form.simulateUploadFailure === 'true') {
        throw new ServiceUnavailableException('Tải minh chứng thất bại. Hãy thử lại.');
      }

      const roundKind = claim.status === 'claimed' ? 'initial' : 'supplement';
      const nextStatus: CommunityClaimStatus = roundKind === 'initial'
        ? 'submitted'
        : 'evidence_received';
      const eventNote = note ?? (
        roundKind === 'initial'
          ? `Đã nộp minh chứng (${evidence.fileName}).`
          : `Đã bổ sung minh chứng (${evidence.fileName}).`
      );

      await client.query(`
        INSERT INTO loyalty_community_mission_evidence (
          claim_id, request_id, round_kind, file_name,
          content_type, note, content, created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)
      `, [
        claimId,
        requestId,
        roundKind,
        evidence.fileName,
        evidence.contentType,
        note,
        evidence.bytes,
        now.toISOString(),
      ]);

      await client.query(`
        UPDATE loyalty_community_mission_claims
        SET status = $2,
            submitted_at = $3::timestamptz
        WHERE id = $1
      `, [claimId, nextStatus, now.toISOString()]);

      await this.appendEvent(client, claimId, nextStatus, viewer.id, eventNote, now);
      return this.readClaimInternal(client, viewer, claimId);
    });
  }

  async readEvidence(viewer: Viewer, rawClaimId: string, rawEvidenceId: string) {
    const claimId = parseRequiredUuid(rawClaimId, 'Mã hồ sơ nhiệm vụ');
    const evidenceId = parseRequiredUuid(rawEvidenceId, 'Mã tệp minh chứng');

    const { rows: [evidence] } = await this.db.query<{
      id: string;
      fileName: string;
      contentType: string;
      content: Buffer;
    }>(`
      SELECT
        e.id,
        e.file_name AS "fileName",
        e.content_type AS "contentType",
        e.content
      FROM loyalty_community_mission_evidence e
      JOIN loyalty_community_mission_claims c ON c.id = e.claim_id
      WHERE c.id = $1
        AND (c.account_id = $2 OR $3::boolean)
        AND e.id = $4
    `, [claimId, viewer.id, viewer.role === 'support', evidenceId]);
    if (!evidence) {
      throw new NotFoundException('Không tìm thấy minh chứng.');
    }
    return evidence;
  }

  async reviewQueue(viewer: Viewer) {
    if (viewer.role !== 'support') throw new ForbiddenException();
    const now = this.clock.now();
    await this.expireOverdueClaims(this.db, null, null, now);

    const { rows } = await this.db.query<{
      id: string;
      claimNumber: string;
      missionId: string;
      missionNumber: string;
      missionTitle: string;
      submitterName: string;
      status: CommunityClaimStatus;
      rewardPoints: number;
      ruleVersion: number;
      evidenceCount: number;
      claimedAt: Date;
      expiresAt: Date;
      submittedAt: Date | null;
    }>(`
      SELECT
        c.id,
        c.claim_number::text AS "claimNumber",
        c.mission_id AS "missionId",
        m.mission_number::text AS "missionNumber",
        c.mission_title AS "missionTitle",
        acc.display_name AS "submitterName",
        c.status,
        c.reward_points AS "rewardPoints",
        c.rule_version AS "ruleVersion",
        (SELECT COUNT(*)::int FROM loyalty_community_mission_evidence e WHERE e.claim_id = c.id) AS "evidenceCount",
        c.claimed_at AS "claimedAt",
        c.expires_at AS "expiresAt",
        c.submitted_at AS "submittedAt"
      FROM loyalty_community_mission_claims c
      JOIN loyalty_community_missions m ON m.id = c.mission_id
      JOIN accounts acc ON acc.id = c.account_id
      ORDER BY
        (c.status IN ('submitted', 'under_review', 'evidence_received')) DESC,
        c.submitted_at DESC NULLS LAST,
        c.claim_number DESC
      LIMIT 50
    `);

    return {
      claims: rows.map((row) => ({
        id: row.id,
        code: `HSNV-${row.claimNumber}`,
        missionId: row.missionId,
        missionCode: `NVCD-${row.missionNumber}`,
        missionTitle: row.missionTitle,
        submitterName: row.submitterName,
        status: row.status,
        rewardPoints: row.rewardPoints,
        ruleVersion: row.ruleVersion,
        evidenceCount: row.evidenceCount,
        claimedAt: row.claimedAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
      })),
    };
  }

  async mockReview(viewer: Viewer, rawClaimId: string) {
    return this.updateAsSupport(viewer, rawClaimId, async (client, claim, now) => {
      if (claim.status === 'submitted') {
        await client.query(
          'UPDATE loyalty_community_mission_claims SET status = $2 WHERE id = $1',
          [claim.id, 'under_review'],
        );
        await this.appendEvent(
          client,
          claim.id,
          'under_review',
          viewer.id,
          'Hỗ trợ đang kiểm tra minh chứng.',
          now,
        );
      }
    });
  }

  async mockRequestEvidence(viewer: Viewer, rawClaimId: string, body: unknown) {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const customNote = validateOptionalNote(raw.note, 300, 'Yêu cầu bổ sung');
    const explicitDeadline = raw.deadlineAt === undefined || raw.deadlineAt === null
      ? null
      : parseExplicitIsoInstant(raw.deadlineAt, 'Thời hạn bổ sung minh chứng');

    return this.updateAsSupport(viewer, rawClaimId, async (client, claim, now) => {
      if (claim.status === 'approved' || claim.status === 'rejected') {
        throw new ConflictException('Hồ sơ nhiệm vụ đã có kết luận duyệt.');
      }
      if (claim.status === 'expired') {
        throw new ConflictException('Lượt nhận nhiệm vụ đã hết hạn.');
      }
      if (claim.status === 'claimed') {
        throw new ConflictException('Người nhận chưa nộp minh chứng ban đầu.');
      }
      if (explicitDeadline && explicitDeadline.getTime() <= now.getTime()) {
        throw new BadRequestException('Thời hạn bổ sung minh chứng phải sau thời điểm hiện tại.');
      }

      const note = customNote
        ?? 'Vui lòng bổ sung ảnh hoặc video rõ thông tin ưu đãi và thời điểm thực hiện.';
      if (
        claim.status === 'evidence_requested'
        && !explicitDeadline
        && (!customNote || customNote === claim.reviewNote)
      ) {
        return;
      }

      const { rows: [lockedRule] } = await client.query<{ supplementHours: number }>(
        'SELECT supplement_hours AS "supplementHours" FROM loyalty_community_mission_rules WHERE id = $1',
        [claim.ruleId],
      );
      const supplementHours = lockedRule
        ? lockedRule.supplementHours
        : (await this.loadActiveRule(client)).supplementHours;
      const extendedDeadline = explicitDeadline ?? new Date(
        Math.max(
          claim.expiresAt.getTime(),
          now.getTime() + supplementHours * 3600_000,
        ),
      );

      await client.query(`
        UPDATE loyalty_community_mission_claims
        SET status = 'evidence_requested',
            review_note = $2,
            expires_at = $3::timestamptz
        WHERE id = $1
      `, [claim.id, note, extendedDeadline.toISOString()]);

      await this.appendEvent(client, claim.id, 'evidence_requested', viewer.id, note, now);
    });
  }

  async mockDecision(viewer: Viewer, rawClaimId: string, body: unknown) {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const outcome = raw.outcome;
    if (outcome !== 'approved' && outcome !== 'rejected') {
      throw new BadRequestException('Kết luận duyệt phải là approved hoặc rejected.');
    }
    const customMessage = validateOptionalNote(raw.message, 300, 'Ghi chú kết luận');

    return this.updateAsSupport(viewer, rawClaimId, async (client, claim, now) => {
      if (claim.status === 'approved' || claim.status === 'rejected') {
        if (claim.decisionOutcome !== outcome) {
          throw new ConflictException('Hồ sơ nhiệm vụ đã có kết luận duyệt khác.');
        }
        return;
      }
      if (claim.status === 'expired') {
        throw new ConflictException('Lượt nhận nhiệm vụ đã hết hạn, không thể duyệt.');
      }
      if (claim.status === 'claimed') {
        throw new ConflictException('Người nhận chưa nộp minh chứng để duyệt.');
      }
      if (claim.status === 'evidence_requested') {
        throw new ConflictException('Hồ sơ đang chờ người nhận bổ sung minh chứng.');
      }

      if (outcome === 'approved') {
        const claimCode = `HSNV-${claim.claimNumber}`;
        const reason = `Hoàn thành nhiệm vụ cộng đồng ${claim.missionTitle} (${claimCode}, thể lệ v${claim.ruleVersion}).`;
        const decisionMessage = customMessage
          ?? `Minh chứng đạt yêu cầu. Cộng +${claim.rewardPoints} điểm khả dụng.`;

        await client.query(`
          INSERT INTO point_ledger_entries (
            account_id, community_mission_claim_id, source_key,
            balance, points, reason, created_at
          )
          VALUES ($1, $2, $3, 'available', $4, $5, $6::timestamptz)
          ON CONFLICT (source_key) DO NOTHING
        `, [
          claim.accountId,
          claim.id,
          `community-mission-claim:${claim.id}`,
          claim.rewardPoints,
          reason,
          now.toISOString(),
        ]);

        await client.query(`
          UPDATE loyalty_community_mission_claims
          SET status = 'approved',
              decision_outcome = 'approved',
              decision_message = $2,
              decided_by = $3,
              decided_at = $4::timestamptz
          WHERE id = $1
        `, [claim.id, decisionMessage, viewer.id, now.toISOString()]);

        await this.appendEvent(client, claim.id, 'approved', viewer.id, decisionMessage, now);
        return;
      }

      const rejectionMessage = customMessage
        ?? 'Minh chứng chưa đáp ứng điều kiện của nhiệm vụ cộng đồng.';
      await client.query(`
        UPDATE loyalty_community_mission_claims
        SET status = 'rejected',
            decision_outcome = 'rejected',
            decision_message = $2,
            decided_by = $3,
            decided_at = $4::timestamptz
        WHERE id = $1
      `, [claim.id, rejectionMessage, viewer.id, now.toISOString()]);

      await this.appendEvent(client, claim.id, 'rejected', viewer.id, rejectionMessage, now);
    });
  }

  async configureMockRule(viewer: Viewer, body: unknown) {
    if (viewer.role !== 'support') throw new ForbiddenException();
    const isReset = Boolean(
      body && typeof body === 'object' && (body as Record<string, unknown>).reset === true,
    );
    const parsed = isReset ? null : validateRuleInput(body);

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'SELECT id FROM loyalty_community_mission_rules WHERE campaign_key = $1 FOR UPDATE',
        [campaignKey],
      );
      if (isReset) {
        const { rowCount } = await client.query(
          'SELECT 1 FROM loyalty_community_mission_rules WHERE campaign_key = $1 AND version = 1',
          [campaignKey],
        );
        if (!rowCount) {
          throw new NotFoundException('Không tìm thấy thể lệ nhiệm vụ cộng đồng mặc định.');
        }
        await client.query(
          'UPDATE loyalty_community_mission_rules SET active = false WHERE campaign_key = $1 AND active',
          [campaignKey],
        );
        await client.query(
          'UPDATE loyalty_community_mission_rules SET active = true WHERE campaign_key = $1 AND version = 1',
          [campaignKey],
        );
      } else if (parsed) {
        const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(`
          SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion"
          FROM loyalty_community_mission_rules
          WHERE campaign_key = $1
        `, [campaignKey]);
        await client.query(
          'UPDATE loyalty_community_mission_rules SET active = false WHERE campaign_key = $1 AND active',
          [campaignKey],
        );
        await client.query(`
          INSERT INTO loyalty_community_mission_rules (
            campaign_key, version, title, time_zone,
            allow_member_create, member_reward_points, max_claims_limit,
            supplement_hours, ends_at, active
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
        `, [
          campaignKey,
          nextVersion,
          parsed.title,
          parsed.timeZone,
          parsed.allowMemberCreate,
          parsed.memberRewardPoints,
          parsed.maxClaimsLimit,
          parsed.supplementHours,
          parsed.endsAt ? parsed.endsAt.toISOString() : null,
        ]);
      }

      const rule = await this.loadActiveRule(client);
      await client.query('COMMIT');
      const now = this.clock.now();
      const calendar = campaignCalendar(now, rule.timeZone);
      return {
        rule: {
          id: rule.id,
          key: rule.campaignKey,
          version: rule.version,
          title: rule.title,
          timeZone: rule.timeZone,
          allowMemberCreate: rule.allowMemberCreate,
          memberRewardPoints: rule.memberRewardPoints,
          maxClaimsLimit: rule.maxClaimsLimit,
          supplementHours: rule.supplementHours,
          endsAt: rule.endsAt ? rule.endsAt.toISOString() : null,
        },
        campaign: {
          key: rule.campaignKey,
          ruleId: rule.id,
          ruleVersion: rule.version,
          title: rule.title,
          timeZone: rule.timeZone,
          allowMemberCreate: rule.allowMemberCreate,
          memberRewardPoints: rule.memberRewardPoints,
          maxClaimsLimit: rule.maxClaimsLimit,
          supplementHours: rule.supplementHours,
          endsAt: rule.endsAt ? rule.endsAt.toISOString() : null,
          expired: Boolean(rule.endsAt && now.getTime() >= rule.endsAt.getTime()),
          ...calendar,
        },
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async updateAsSupport(
    viewer: Viewer,
    rawClaimId: string,
    update: (client: PoolClient, claim: ClaimDetailRow, now: Date) => Promise<void>,
  ) {
    if (viewer.role !== 'support') throw new ForbiddenException();
    const claimId = parseRequiredUuid(rawClaimId, 'Mã hồ sơ nhiệm vụ');
    await this.expireOverdueClaims(this.db, null, claimId, this.clock.now());

    const { rows: [owner] } = await this.db.query<{ accountId: string }>(`
      SELECT account_id AS "accountId"
      FROM loyalty_community_mission_claims
      WHERE id = $1
    `, [claimId]);
    if (!owner) {
      throw new NotFoundException('Không tìm thấy hồ sơ nhiệm vụ.');
    }

    return this.wallet.withWalletLock(owner.accountId, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueClaims(client, owner.accountId, claimId, now);
      await client.query(
        'SELECT id FROM loyalty_community_mission_claims WHERE id = $1 FOR UPDATE',
        [claimId],
      );
      const detail = await this.loadClaimRow(client, viewer, claimId);
      await update(client, detail, now);
      return this.readClaimInternal(client, viewer, claimId);
    });
  }

  private async expireOverdueClaims(
    connection: Connection,
    accountId: string | null,
    claimId: string | null,
    now: Date,
  ) {
    await connection.query(`
      WITH expired_rows AS (
        UPDATE loyalty_community_mission_claims
        SET status = 'expired',
            expired_at = COALESCE(expired_at, $3::timestamptz)
        WHERE ($1::uuid IS NULL OR account_id = $1)
          AND ($2::uuid IS NULL OR id = $2)
          AND status IN ('claimed', 'evidence_requested')
          AND expires_at <= $3::timestamptz
        RETURNING id, expired_at
      )
      INSERT INTO loyalty_community_mission_events (claim_id, status, note, created_at)
      SELECT id, 'expired', 'Quá thời hạn nộp hoặc bổ sung minh chứng.', expired_at
      FROM expired_rows
    `, [accountId, claimId, now.toISOString()]);
  }

  private async appendEvent(
    client: PoolClient,
    claimId: string,
    status: CommunityClaimStatus,
    actorId: string | null,
    note: string | null,
    at: Date,
  ) {
    await client.query(`
      INSERT INTO loyalty_community_mission_events (claim_id, status, actor_id, note, created_at)
      VALUES ($1, $2, $3, $4, $5::timestamptz)
    `, [claimId, status, actorId, note, at.toISOString()]);
  }

  private async loadActiveRule(connection: Connection, lock = false) {
    const lockClause = lock ? 'FOR SHARE' : '';
    const { rows: [rule] } = await connection.query<CommunityRuleRow>(`
      SELECT
        id,
        campaign_key AS "campaignKey",
        version,
        title,
        time_zone AS "timeZone",
        allow_member_create AS "allowMemberCreate",
        member_reward_points AS "memberRewardPoints",
        max_claims_limit AS "maxClaimsLimit",
        supplement_hours AS "supplementHours",
        ends_at AS "endsAt"
      FROM loyalty_community_mission_rules
      WHERE campaign_key = $1 AND active
      ${lockClause}
    `, [campaignKey]);
    if (!rule) {
      throw new NotFoundException('Chưa có thể lệ nhiệm vụ cộng đồng đang hoạt động.');
    }
    return rule;
  }

  private async loadClaimRow(connection: Connection, viewer: Viewer, claimId: string) {
    const { rows: [row] } = await connection.query<ClaimDetailRow>(`
      ${claimDetailSql}
      WHERE c.id = $1 AND (c.account_id = $2 OR $3::boolean)
    `, [claimId, viewer.id, viewer.role === 'support']);
    if (!row) {
      throw new NotFoundException('Không tìm thấy hồ sơ nhiệm vụ.');
    }
    return row;
  }

  private async readClaimInternal(connection: Connection, viewer: Viewer, claimId: string) {
    const row = await this.loadClaimRow(connection, viewer, claimId);
    return this.serializeClaimDetail(row);
  }

  private serializeClaimDetail(row: ClaimDetailRow) {
    const decision = row.decisionOutcome
      ? {
          outcome: row.decisionOutcome,
          message: row.decisionMessage ?? '',
          decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
          adjustment: row.ledgerEntryId !== null && row.ledgerPoints !== null
            ? {
                id: row.ledgerEntryId,
                points: row.ledgerPoints,
                reason: row.ledgerReason ?? '',
              }
            : null,
        }
      : null;

    return {
      id: row.id,
      code: `HSNV-${row.claimNumber}`,
      missionId: row.missionId,
      missionCode: `NVCD-${row.missionNumber}`,
      submitterName: row.submitterName,
      missionTitle: row.missionTitle,
      missionDescription: row.missionDescription,
      missionRequirements: row.missionRequirements,
      missionReferenceUrl: row.missionReferenceUrl,
      rewardPoints: row.rewardPoints,
      ruleVersion: row.ruleVersion,
      status: row.status,
      reviewNote: row.reviewNote,
      claimedAt: row.claimedAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
      expiredAt: row.expiredAt ? row.expiredAt.toISOString() : null,
      evidenceMaxBytes: communityEvidenceMaxBytes,
      evidence: row.evidence,
      history: row.history,
      decision,
    };
  }

  private async buildOverview(client: PoolClient, accountId: string, now: Date) {
    const rule = await this.loadActiveRule(client);
    const calendar = campaignCalendar(now, rule.timeZone);
    const availablePoints = Math.max(0, await this.wallet.availablePoints(client, accountId));
    const campaignExpired = Boolean(rule.endsAt && now.getTime() >= rule.endsAt.getTime());

    const { rows: missions } = await client.query<MissionRow>(`
      SELECT
        m.id,
        m.mission_number::text AS "missionNumber",
        m.rule_id AS "ruleId",
        m.rule_version AS "ruleVersion",
        m.creator_id AS "creatorId",
        creator.display_name AS "creatorName",
        m.title,
        m.description,
        m.requirements,
        m.reference_url AS "referenceUrl",
        m.reward_points AS "rewardPoints",
        m.max_claims AS "maxClaims",
        (SELECT COUNT(*)::int FROM loyalty_community_mission_claims c WHERE c.mission_id = m.id) AS "claimedCount",
        (SELECT COUNT(*)::int FROM loyalty_community_mission_claims c WHERE c.mission_id = m.id AND c.status = 'approved') AS "approvedCount",
        m.starts_at AS "startsAt",
        m.expires_at AS "expiresAt",
        m.created_at AS "createdAt",
        mine.id AS "myClaimId",
        mine.claim_number::text AS "myClaimNumber",
        mine.status AS "myClaimStatus",
        mine.reward_points AS "myClaimRewardPoints",
        mine.expires_at AS "myClaimExpiresAt"
      FROM loyalty_community_missions m
      LEFT JOIN accounts creator ON creator.id = m.creator_id
      LEFT JOIN loyalty_community_mission_claims mine
        ON mine.mission_id = m.id AND mine.account_id = $1
      WHERE m.campaign_key = $2
      ORDER BY
        (m.expires_at > $3::timestamptz) DESC,
        m.mission_number DESC
    `, [accountId, campaignKey, now.toISOString()]);

    const { rows: myClaimsRows } = await client.query<{
      id: string;
      claimNumber: string;
      missionId: string;
      missionNumber: string;
      missionTitle: string;
      status: CommunityClaimStatus;
      rewardPoints: number;
      ruleVersion: number;
      reviewNote: string | null;
      decisionOutcome: CommunityDecisionOutcome | null;
      decisionMessage: string | null;
      ledgerEntryId: string | null;
      evidenceCount: number;
      claimedAt: Date;
      expiresAt: Date;
      submittedAt: Date | null;
    }>(`
      SELECT
        c.id,
        c.claim_number::text AS "claimNumber",
        c.mission_id AS "missionId",
        m.mission_number::text AS "missionNumber",
        c.mission_title AS "missionTitle",
        c.status,
        c.reward_points AS "rewardPoints",
        c.rule_version AS "ruleVersion",
        c.review_note AS "reviewNote",
        c.decision_outcome AS "decisionOutcome",
        c.decision_message AS "decisionMessage",
        entry.id AS "ledgerEntryId",
        (SELECT COUNT(*)::int FROM loyalty_community_mission_evidence e WHERE e.claim_id = c.id) AS "evidenceCount",
        c.claimed_at AS "claimedAt",
        c.expires_at AS "expiresAt",
        c.submitted_at AS "submittedAt"
      FROM loyalty_community_mission_claims c
      JOIN loyalty_community_missions m ON m.id = c.mission_id
      LEFT JOIN point_ledger_entries entry ON entry.community_mission_claim_id = c.id
      WHERE c.account_id = $1
      ORDER BY c.claimed_at DESC, c.claim_number DESC
    `, [accountId]);

    const serializedMissions = missions.map((mission) => {
      const effectiveDeadline = rule.endsAt && rule.endsAt.getTime() < mission.expiresAt.getTime()
        ? rule.endsAt
        : mission.expiresAt;
      const isExpired = campaignExpired || now.getTime() >= effectiveDeadline.getTime();
      const remainingClaims = Math.max(0, mission.maxClaims - mission.claimedCount);
      const state: 'open' | 'full' | 'expired' = isExpired
        ? 'expired'
        : remainingClaims === 0
          ? 'full'
          : 'open';

      return {
        id: mission.id,
        code: `NVCD-${mission.missionNumber}`,
        title: mission.title,
        description: mission.description,
        requirements: mission.requirements,
        referenceUrl: mission.referenceUrl,
        rewardPoints: mission.rewardPoints,
        ruleVersion: mission.ruleVersion,
        maxClaims: mission.maxClaims,
        claimedCount: mission.claimedCount,
        remainingClaims,
        approvedCount: mission.approvedCount,
        creatorName: mission.creatorName ?? 'Noti Cộng đồng',
        isOfficial: mission.creatorId === null,
        isCreator: mission.creatorId === accountId,
        state,
        startsAt: mission.startsAt.toISOString(),
        expiresAt: effectiveDeadline.toISOString(),
        myClaim: mission.myClaimId && mission.myClaimNumber && mission.myClaimStatus
          ? {
              id: mission.myClaimId,
              code: `HSNV-${mission.myClaimNumber}`,
              status: mission.myClaimStatus,
              rewardPoints: mission.myClaimRewardPoints ?? mission.rewardPoints,
              expiresAt: mission.myClaimExpiresAt
                ? mission.myClaimExpiresAt.toISOString()
                : effectiveDeadline.toISOString(),
            }
          : null,
      };
    });

    return {
      campaign: {
        key: rule.campaignKey,
        ruleId: rule.id,
        ruleVersion: rule.version,
        title: rule.title,
        timeZone: rule.timeZone,
        allowMemberCreate: rule.allowMemberCreate && !campaignExpired,
        memberRewardPoints: rule.memberRewardPoints,
        maxClaimsLimit: rule.maxClaimsLimit,
        supplementHours: rule.supplementHours,
        endsAt: rule.endsAt ? rule.endsAt.toISOString() : null,
        expired: campaignExpired,
        now: now.toISOString(),
        ...calendar,
      },
      availablePoints,
      evidenceMaxBytes: communityEvidenceMaxBytes,
      missions: serializedMissions,
      myClaims: myClaimsRows.map((claim) => ({
        id: claim.id,
        code: `HSNV-${claim.claimNumber}`,
        missionId: claim.missionId,
        missionCode: `NVCD-${claim.missionNumber}`,
        missionTitle: claim.missionTitle,
        status: claim.status,
        rewardPoints: claim.rewardPoints,
        ruleVersion: claim.ruleVersion,
        reviewNote: claim.reviewNote,
        decisionOutcome: claim.decisionOutcome,
        decisionMessage: claim.decisionMessage,
        ledgerEntryId: claim.ledgerEntryId,
        evidenceCount: claim.evidenceCount,
        claimedAt: claim.claimedAt.toISOString(),
        expiresAt: claim.expiresAt.toISOString(),
        submittedAt: claim.submittedAt ? claim.submittedAt.toISOString() : null,
      })),
      createdMissions: serializedMissions.filter((mission) => mission.isCreator),
    };
  }
}

