const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const path = '/order-complaints';
const assets = join(__dirname, '../../../apps/mobile/assets/offers');
const sample = readFileSync(join(assets, 'thermos.jpg'));

async function request(endpoint, status, token, { method, body } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch(api + endpoint, { method, headers, body });
  assert.equal(response.status, status, response.status === status ? '' : await response.text());
  return response;
}

async function signIn(credential = 'demo-a') {
  const response = await request('/auth/session', 201, null, { method: 'POST', body: { credential } });
  return (await response.json()).token;
}

const readJson = async (endpoint, token) => (await request(endpoint, 200, token)).json();
const postJson = async (endpoint, status, token, body) =>
  (await request(endpoint, status, token, { method: 'POST', body })).json();
const readWallet = (token) => readJson('/account/points-wallet', token);

async function policies(token) {
  return (await request(`${path}/policies`, 200, token)).json();
}

function offsetDate(isoDate, days) {
  const date = new Date(isoDate);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function submit(token, status, fields, file = sample) {
  return upload(path, token, status, {
    marketplaceId: 'shopee',
    orderNumber: `DEMO-${randomUUID()}`,
    ...fields,
  }, file);
}

function upload(endpoint, token, status, fields, file = sample) {
  const body = new FormData();
  for (const [key, value] of Object.entries({ requestId: randomUUID(), fileName: 'Ảnh đơn.jpg', ...fields })) {
    body.set(key, value);
  }
  if (file) body.set('evidence', new Blob([file], { type: 'image/jpeg' }), 'test.jpg');
  return request(endpoint, status, token, { method: 'POST', body });
}

test('enforces each marketplace opening date and deadline on the server', async () => {
  const token = await signIn();
  const { today, marketplaces } = await policies(token);
  assert.deepEqual(marketplaces.map(({ id, waitDays, deadlineDays }) => [id, waitDays, deadlineDays]), [
    ['shopee', 2, 30],
    ['lazada', 3, 45],
    ['tiktok-shop', 1, 14],
  ]);
  for (const { id: marketplaceId, waitDays, deadlineDays } of marketplaces) {
    const tooEarly = await (await submit(token, 400, {
      marketplaceId, orderedOn: offsetDate(today, 1 - waitDays),
    })).json();
    assert.equal(tooEarly.code, 'too_early');
    assert.equal(tooEarly.opensOn, offsetDate(today, 1));
    const expired = await (await submit(token, 400, {
      marketplaceId, orderedOn: offsetDate(today, -deadlineDays - 1),
    })).json();
    assert.equal(expired.code, 'expired');
    assert.equal(expired.closesOn, offsetDate(today, -1));
    await submit(token, 201, { marketplaceId, orderedOn: offsetDate(today, -waitDays) });
    await submit(token, 201, { marketplaceId, orderedOn: offsetDate(today, -deadlineDays) });
  }
  await submit(token, 400, { orderedOn: offsetDate(today, 1) });
  await submit(token, 400, { orderedOn: '2026-02-30' });
  await submit(token, 400, { marketplaceId: 'unsupported', orderedOn: offsetDate(today, -5) });
});

test('retries a failed evidence upload and assigns one case code across concurrent submissions', async () => {
  const token = await signIn();
  const { today, evidenceMaxBytes } = await policies(token);
  const fields = {
    requestId: randomUUID(),
    orderNumber: `UNMATCHED-${randomUUID()}`,
    orderedOn: offsetDate(today, -5),
  };
  await submit(token, 400, fields, null);
  await submit(token, 400, fields, Buffer.from('not a JPEG'));
  await submit(token, 413, fields, Buffer.alloc(evidenceMaxBytes + 1));
  await submit(token, 503, { ...fields, simulateUploadFailure: 'true' });
  const list = async () => {
    const response = await request(path, 200, token);
    return (await response.json()).complaints.filter((entry) => entry.orderNumber === fields.orderNumber);
  };
  assert.deepEqual(await list(), []);

  const results = await Promise.all(Array.from({ length: 4 }, async () =>
    (await submit(token, 201, fields)).json(),
  ));
  const [detail] = results;
  assert.ok(results.every((entry) => entry.id === detail.id && entry.code === detail.code));
  assert.match(detail.code, /^KN-\d+$/);
  assert.equal(detail.matched, false);
  assert.deepEqual(detail.history.map(({ status }) => status), ['submitted']);
  assert.equal(detail.evidence.length, 1);
  assert.equal(detail.evidence[0].fileName, 'Ảnh đơn.jpg');
  assert.deepEqual((await list()).map(({ id }) => id), [detail.id]);
  await submit(token, 409, { ...fields, orderNumber: 'DIFFERENT' });

  const video = readFileSync(join(assets, 'thermos.mp4'));
  const atLimit = Buffer.alloc(evidenceMaxBytes);
  sample.copy(atLimit);
  await submit(token, 201, { orderedOn: fields.orderedOn }, atLimit);
  const videoCase = await (await submit(token, 201, {
    orderedOn: fields.orderedOn, fileName: 'video.mp4',
  }, video)).json();
  const downloaded = await request(`${path}/${videoCase.id}/evidence/${videoCase.evidence[0].id}`, 200, token);
  assert.equal(downloaded.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), video);
});

test('restricts evidence to owner and support and persists the ordered status history', async () => {
  const [owner, other, support] = await Promise.all([
    signIn(), signIn('demo-b'), signIn('demo-support'),
  ]);
  const { today } = await policies(owner);
  const fields = { orderedOn: offsetDate(today, -5) };
  await submit(null, 401, fields);
  const detail = await (await submit(owner, 201, fields)).json();
  const detailPath = `${path}/${detail.id}`;
  const evidencePath = `${detailPath}/evidence/${detail.evidence[0].id}`;

  await request(path, 401);
  await request(detailPath, 401);
  await request(evidencePath, 401);
  await request(detailPath, 404, other);
  await request(evidencePath, 404, other);
  await request(`${path}/${randomUUID()}/evidence/${detail.evidence[0].id}`, 404, owner);
  const otherList = await (await request(path, 200, other)).json();
  assert.equal(otherList.complaints.some(({ id }) => id === detail.id), false);
  for (const token of [owner, support]) {
    const attachment = await request(evidencePath, 200, token);
    assert.equal(attachment.headers.get('content-type'), 'image/jpeg');
    assert.equal(attachment.headers.get('cache-control'), 'private, no-store');
    assert.equal(attachment.headers.get('x-content-type-options'), 'nosniff');
    assert.match(attachment.headers.get('content-disposition'), /^attachment;/);
    assert.deepEqual(Buffer.from(await attachment.arrayBuffer()), sample);
  }

  const reviewPath = `${detailPath}/mock-review`;
  await request(reviewPath, 403, owner, { method: 'POST' });
  await request(reviewPath, 403, other, { method: 'POST' });
  await Promise.all([
    request(reviewPath, 200, support, { method: 'POST' }),
    request(reviewPath, 200, support, { method: 'POST' }),
  ]);
  const reviewed = await (await request(detailPath, 200, owner)).json();
  assert.equal(reviewed.code, detail.code);
  assert.equal(reviewed.status, 'under_review');
  assert.deepEqual(reviewed.history.map(({ status }) => status), ['submitted', 'under_review']);
  assert.ok(Date.parse(reviewed.history[0].at) <= Date.parse(reviewed.history[1].at));
});

async function createMatchedOrder(owner) {
  const url = 'https://shopee.vn/product/1001/2001';
  const preview = await postJson('/affiliate/preview', 200, null, { url });
  const click = await postJson('/affiliate/clicks', 201, owner, {
    url, requestId: preview.requestId, expectedProductUrl: preview.productUrl,
  });
  return postJson(`/affiliate/clicks/${click.id}/mock-orders`, 201, owner, {
    scenario: 'matched',
  });
}

test('matches a reported order only to the account that owns the purchase', async () => {
  const [owner, other, support] = await Promise.all([signIn(), signIn('demo-b'), signIn('demo-support')]);
  const { today } = await policies(owner);
  const { orderNumber } = await createMatchedOrder(owner);
  const fields = { orderNumber, orderedOn: offsetDate(today, -5) };
  const owned = await (await submit(owner, 201, fields)).json();
  const unowned = await (await submit(other, 201, fields)).json();
  assert.equal(owned.matched, true);
  assert.equal(unowned.matched, false);
  await request(`${path}/${owned.id}`, 404, other);
  const walletBefore = await readWallet(owner);
  const decision = await postJson(`${path}/${owned.id}/mock-decision`, 200, support, { outcome: 'approved' });
  assert.equal(decision.decision.adjustment, null);
  assert.deepEqual(await readWallet(owner), walletBefore);
});

test('requests and receives private evidence, then credits an unrecorded order once', async () => {
  const [owner, other, support] = await Promise.all([signIn(), signIn('demo-b'), signIn('demo-support')]);
  const { today } = await policies(owner);
  const fields = { orderedOn: offsetDate(today, -5), orderNumber: `DEMO-${randomUUID()}` };
  const detail = await (await submit(owner, 201, fields)).json();
  assert.equal(detail.kind, 'order');
  assert.equal(detail.matched, false);

  const casePath = `${path}/${detail.id}`;
  const uploadPath = `${casePath}/evidence`;
  const requestPath = `${casePath}/mock-request-evidence`;
  const decidePath = `${casePath}/mock-decision`;
  const approval = { outcome: 'approved' };
  await request(requestPath, 401, null, { method: 'POST' });
  await request(requestPath, 403, owner, { method: 'POST' });
  await postJson(decidePath, 403, owner, approval);
  await postJson(decidePath, 400, support, { outcome: 'invalid' });
  await upload(uploadPath, owner, 409, {});
  const waiting = await postJson(requestPath, 200, support);
  assert.equal(waiting.status, 'evidence_requested');
  assert.deepEqual(await postJson(requestPath, 200, support), waiting);
  await postJson(decidePath, 409, support, approval);
  await upload(uploadPath, other, 404, {});
  await upload(uploadPath, support, 404, {});

  const supplement = { requestId: randomUUID(), fileName: 'Bổ sung.jpg' };
  await upload(uploadPath, owner, 503, { ...supplement, simulateUploadFailure: 'true' });
  assert.deepEqual(await readJson(casePath, owner), waiting);
  await upload(uploadPath, owner, 400, supplement, Buffer.from('not a photo'));
  const [received, repeatedUpload] = await Promise.all(
    [1, 2].map(async () => (await upload(uploadPath, owner, 201, supplement)).json()),
  );
  assert.deepEqual(repeatedUpload, received);
  assert.equal(received.status, 'evidence_received');
  const added = received.evidence.find(({ fileName }) => fileName === supplement.fileName);
  assert.ok(added);
  assert.equal(received.evidence.length, 2);
  await upload(uploadPath, owner, 409, { ...supplement, fileName: 'Khác.jpg' });
  const evidencePath = `${uploadPath}/${added.id}`;
  await request(evidencePath, 404, other);
  for (const viewer of [owner, support]) {
    const file = await request(evidencePath, 200, viewer);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), sample);
  }

  const walletBefore = await readWallet(owner);
  const [approved, replay] = await Promise.all(
    [1, 2].map(() => postJson(decidePath, 200, support, approval)),
  );
  assert.deepEqual(replay, approved);
  assert.deepEqual(await readJson(casePath, owner), approved);
  assert.equal(approved.status, 'resolved');
  assert.equal(approved.decision.outcome, 'approved');
  assert.deepEqual(approved.history.map(({ status }) => status), [
    'submitted', 'evidence_requested', 'evidence_received', 'resolved',
  ]);
  await postJson(decidePath, 409, support, { outcome: 'rejected' });
  await request(requestPath, 409, support, { method: 'POST' });
  assert.deepEqual(await postJson(`${casePath}/mock-review`, 200, support), approved);
  assert.deepEqual(await (await upload(uploadPath, owner, 201, supplement)).json(), approved);

  const { adjustment } = approved.decision;
  const wallet = await readWallet(owner);
  assert.equal(adjustment.points, 120);
  assert.equal(wallet.balances.available, walletBefore.balances.available + 120);
  assert.deepEqual(wallet.entries.filter(({ complaintId }) => complaintId === detail.id)
    .map(({ id, points, reason, balance, complaintCode }) => ({ id, points, reason, balance, complaintCode })), [
    { ...adjustment, balance: 'available', complaintCode: approved.code },
  ]);
  await request(casePath, 404, other);
  assert.equal((await readWallet(other)).entries.some(({ id }) => id === adjustment.id), false);

  const another = await (await submit(owner, 201, fields)).json();
  const result = await postJson(`${path}/${another.id}/mock-decision`, 200, support, approval);
  assert.equal(result.decision.adjustment, null);
  assert.deepEqual(await readWallet(owner), wallet);
});

test('resolves gift complaints and refunds the original charge at most once per gift', async () => {
  const [owner, other, support] = await Promise.all([signIn(), signIn('demo-b'), signIn('demo-support')]);
  const { orderNumber } = await createMatchedOrder(owner);
  const line = (await readWallet(owner)).orders.find((order) => order.orderNumber === orderNumber);
  await postJson(`/affiliate/orders/${line.id}/mock-settlement`, 200, owner, { scenario: 'approved' });
  const beforeRedemption = new Set((await readWallet(owner)).entries.map(({ id }) => id));
  const gift = await postJson('/rewards/demo-phone-card-20k/redeem', 200, owner, {
    requestId: randomUUID(), defer: true,
  });
  const endpoint = `${path}/gifts`;
  const fields = { giftId: gift.id };
  await upload(endpoint, other, 404, fields);
  await upload(endpoint, owner, 409, fields);
  const issued = await postJson(`/rewards/my-gifts/${gift.id}/mock-callback`, 200, owner, { outcome: 'issued' });
  assert.equal(issued.status, 'issued');
  const charge = (await readWallet(owner)).entries.find(
    ({ id, giftTitle }) => giftTitle === gift.title && !beforeRedemption.has(id),
  );
  assert.ok(charge.points < 0);

  const deniedCase = await (await upload(endpoint, owner, 201, fields)).json();
  const deniedPath = `${path}/${deniedCase.id}/mock-decision`;
  const rejection = { outcome: 'rejected' };
  const walletBefore = await readWallet(owner);
  const denied = await postJson(deniedPath, 200, support, rejection);
  assert.deepEqual(await postJson(deniedPath, 200, support, rejection), denied);
  assert.equal(denied.decision.outcome, 'rejected');
  assert.equal(denied.decision.adjustment, null);
  assert.deepEqual(await readWallet(owner), walletBefore);

  const approvedCase = await (await upload(endpoint, owner, 201, fields)).json();
  const approval = { outcome: 'approved' };
  const [approved, replay] = await Promise.all(
    [1, 2].map(() => postJson(`${path}/${approvedCase.id}/mock-decision`, 200, support, approval)),
  );
  assert.deepEqual(replay, approved);
  assert.equal(approved.kind, 'gift');
  assert.equal(approved.giftId, gift.id);
  assert.equal(approved.giftTitle, gift.title);
  assert.equal(approved.decision.adjustment.points, -charge.points);
  assert.deepEqual(await readJson(`${path}/${approved.id}`, owner), approved);
  assert.ok((await readJson(path, owner)).complaints.some(
    ({ id, kind, status }) => id === approved.id && kind === 'gift' && status === 'resolved',
  ));

  const duplicateCase = await (await upload(endpoint, owner, 201, fields)).json();
  const duplicate = await postJson(`${path}/${duplicateCase.id}/mock-decision`, 200, support, approval);
  assert.equal(duplicate.decision.adjustment, null);
  const wallet = await readWallet(owner);
  assert.equal(wallet.balances.available, walletBefore.balances.available - charge.points);
  assert.equal(wallet.entries.filter(({ complaintId }) => complaintId === approved.id).length, 1);
  assert.equal(wallet.entries.some(({ complaintId }) => complaintId === duplicateCase.id), false);
});
