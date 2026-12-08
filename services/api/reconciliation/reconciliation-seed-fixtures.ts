import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

import { ClientBase } from 'pg';

export const SEED_RECONCILIATION_IDS = {
  clickId: '0195f000-0000-4000-8000-000000000401',
  clickRequestId: '0195f000-0000-4000-8000-000000000402',
  matchedOrderLineId: '0195f000-0000-4000-8000-000000000403',
  matchedOrderNumber: 'MOCK-SEED-SHOPEE-C1',
  unmatchedOrderLineId: '0195f000-0000-4000-8000-000000000404',
  unmatchedOrderNumber: 'SHOP-CHUA-KHOP-C1',
  complaintId: '0195f000-0000-4000-8000-000000000405',
  complaintRequestId: '0195f000-0000-4000-8000-000000000406',
  evidenceId: '0195f000-0000-4000-8000-000000000407',
  evidenceFileName: 'anh-don-shopee-mau.png',
} as const;

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = crcTable[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBytes = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBytes, data, crc]);
}

let cachedPng: Buffer | null = null;

export function buildSeedEvidencePng(): Buffer {
  if (cachedPng) return cachedPng;
  const width = 96;
  const height = 64;
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + width * 3);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 3;
      const border = x < 4 || x >= width - 4 || y < 4 || y >= height - 4;
      const stripe = y >= 18 && y <= 26 && x >= 12 && x <= width - 13;
      const accent = y >= 36 && y <= 46 && x >= 12 && x <= 56;
      if (border || stripe) {
        raw[px] = 0x1c;
        raw[px + 1] = 0x60;
        raw[px + 2] = 0x4f;
      } else if (accent) {
        raw[px] = 0x2f;
        raw[px + 1] = 0x8f;
        raw[px + 2] = 0x76;
      } else {
        raw[px] = 0xf1;
        raw[px + 1] = 0xf7;
        raw[px + 2] = 0xf5;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from('89504e470d0a1a0a', 'hex');
  cachedPng = Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return cachedPng;
}

export async function seedReconciliationFixtures(
  client: Pick<ClientBase, 'query'>,
  options: { reset?: boolean } = {},
) {
  const { rows: [memberC] } = await client.query<{ id: string }>(
    `SELECT id FROM accounts WHERE auth_provider = 'mock' AND auth_subject = 'demo-c'`,
  );
  if (!memberC) return;

  await client.query(`DELETE FROM order_complaints WHERE id = '0195f000-0000-7000-8000-000000000405'`);
  await client.query(`DELETE FROM affiliate_order_lines WHERE id IN ('0195f000-0000-7000-8000-000000000403', '0195f000-0000-7000-8000-000000000404')`);
  await client.query(`DELETE FROM affiliate_clicks WHERE id = '0195f000-0000-7000-8000-000000000401'`);

  if (options.reset) {
    await client.query(
      `DELETE FROM support_reconciliation_logs
       WHERE order_line_id = ANY($1::uuid[]) OR complaint_id = $2::uuid`,
      [
        [SEED_RECONCILIATION_IDS.matchedOrderLineId, SEED_RECONCILIATION_IDS.unmatchedOrderLineId],
        SEED_RECONCILIATION_IDS.complaintId,
      ],
    );
    await client.query(
      `DELETE FROM point_ledger_entries
       WHERE complaint_id = $1::uuid OR order_line_id = ANY($2::uuid[])`,
      [
        SEED_RECONCILIATION_IDS.complaintId,
        [SEED_RECONCILIATION_IDS.matchedOrderLineId, SEED_RECONCILIATION_IDS.unmatchedOrderLineId],
      ],
    );
    await client.query(`DELETE FROM order_complaints WHERE id = $1::uuid`, [
      SEED_RECONCILIATION_IDS.complaintId,
    ]);
    await client.query(`DELETE FROM affiliate_order_lines WHERE id = ANY($1::uuid[])`, [
      [SEED_RECONCILIATION_IDS.matchedOrderLineId, SEED_RECONCILIATION_IDS.unmatchedOrderLineId],
    ]);
    await client.query(`DELETE FROM affiliate_clicks WHERE id = $1::uuid`, [
      SEED_RECONCILIATION_IDS.clickId,
    ]);
  }

  await client.query(
    `INSERT INTO affiliate_clicks (
       id, account_id, request_id, marketplace_id, product_url, offer_id
     )
     VALUES ($1, $2, $3, 'shopee', 'https://shopee.vn/product/1001/2001', 'thermos')
     ON CONFLICT (id) DO NOTHING`,
    [SEED_RECONCILIATION_IDS.clickId, memberC.id, SEED_RECONCILIATION_IDS.clickRequestId],
  );

  await client.query(
    `INSERT INTO affiliate_order_lines (
       id, marketplace_id, order_number, source_line_id, product_name,
       reported_click_id, click_id, status, source_version, return_policy
     )
     VALUES
       ($1, 'shopee', $2, '1', 'Bình giữ nhiệt', $3, $3, 'pending', 1, 'carry-debt'),
       ($4, 'shopee', $5, '1', 'Bình giữ nhiệt inox 500 ml', NULL, NULL, 'pending', 1, 'carry-debt')
     ON CONFLICT (id) DO NOTHING`,
    [
      SEED_RECONCILIATION_IDS.matchedOrderLineId,
      SEED_RECONCILIATION_IDS.matchedOrderNumber,
      SEED_RECONCILIATION_IDS.clickId,
      SEED_RECONCILIATION_IDS.unmatchedOrderLineId,
      SEED_RECONCILIATION_IDS.unmatchedOrderNumber,
    ],
  );

  await client.query(
    `INSERT INTO point_ledger_entries (account_id, order_line_id, source_key, balance, points)
     SELECT $1, id, 'affiliate-pending:' || id, 'pending', 120
     FROM affiliate_order_lines
     WHERE id = $2
     ON CONFLICT (source_key) DO NOTHING`,
    [memberC.id, SEED_RECONCILIATION_IDS.matchedOrderLineId],
  );

  const pngBytes = buildSeedEvidencePng();
  const orderedOnRow = await client.query<{ orderedOn: string }>(
    `SELECT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 5, 'YYYY-MM-DD') AS "orderedOn"`,
  );
  const orderedOn = orderedOnRow.rows[0].orderedOn;
  const requestHash = createHash('sha256')
    .update(
      JSON.stringify([
        'shopee',
        SEED_RECONCILIATION_IDS.unmatchedOrderNumber,
        orderedOn,
        SEED_RECONCILIATION_IDS.evidenceFileName,
        'image/png',
      ]),
    )
    .update(pngBytes)
    .digest('hex');

  const insertedComplaint = await client.query<{ id: string }>(
    `INSERT INTO order_complaints (
       id, account_id, request_id, request_hash, marketplace_id, order_number, ordered_on
     )
     VALUES ($1, $2, $3, $4, 'shopee', $5, $6::date)
     ON CONFLICT (id) DO NOTHING
     RETURNING id`,
    [
      SEED_RECONCILIATION_IDS.complaintId,
      memberC.id,
      SEED_RECONCILIATION_IDS.complaintRequestId,
      requestHash,
      SEED_RECONCILIATION_IDS.unmatchedOrderNumber,
      orderedOn,
    ],
  );

  if (insertedComplaint.rowCount) {
    await client.query(
      `INSERT INTO order_complaint_evidence (id, complaint_id, file_name, content_type, content)
       VALUES ($1, $2, $3, 'image/png', $4)
       ON CONFLICT (id) DO NOTHING`,
      [
        SEED_RECONCILIATION_IDS.evidenceId,
        SEED_RECONCILIATION_IDS.complaintId,
        SEED_RECONCILIATION_IDS.evidenceFileName,
        pngBytes,
      ],
    );
    await client.query(
      `INSERT INTO order_complaint_status_events (complaint_id, status)
       VALUES ($1, 'submitted')`,
      [SEED_RECONCILIATION_IDS.complaintId],
    );
  }
}

