const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const samples = [
  ['https://shopee.vn/product/1001/2001', 'shopee', 'Shopee', 120],
  ['https://www.lazada.vn/products/noti-tai-nghe-i2002.html', 'lazada', 'Lazada', 80],
  ['https://www.tiktok.com/shop/pdp/noti-kem-chong-nang/2003', 'tiktok-shop', 'TikTok Shop', 100],
];

async function post(path, body, status, token) {
  const response = await fetch(api + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  assert.equal(response.status, status, data.message);
  return data;
}

function preview(source, status = 200) {
  return post('/affiliate/preview', source, status);
}

function confirmation(source, quote) {
  return { ...source, requestId: quote.requestId, expectedProductUrl: quote.productUrl };
}

async function wallet(token, status = 200) {
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  const response = await fetch(api + '/account/points-wallet', { headers });
  assert.equal(response.status, status);
  return response.json();
}

test('widget opens a standalone mock marketplace page without an affiliate click', async () => {
  const response = await fetch(api + '/affiliate/mock-marketplace');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/html/);
  const html = await response.text();
  assert.match(html, /<h1>Sàn mẫu<\/h1>/);
  assert.match(html, /Sàn: Shopee/);
  assert.doesNotMatch(html, /Mã lượt nhấp/);
});

test('the same preview and confirmation contract handles all three marketplaces', async () => {
  const { token } = await post('/auth/session', { credential: 'demo-a' }, 201);
  for (const [url, marketplaceId, marketplaceName] of samples) {
    const quote = await preview({ url });
    assert.equal(quote.marketplaceId, marketplaceId);
    assert.equal(quote.marketplaceName, marketplaceName);
    assert.equal(quote.productUrl, url);
    assert.equal(quote.offerTitle, null);
    const click = await post('/affiliate/clicks', confirmation({ url }, quote), 201, token);
    assert.equal(click.marketplaceName, marketplaceName);
    assert.match(click.id, /^[\da-f-]{36}$/);
    for (const [path, title] of [
      [click.mockPath, 'Trang đích mô phỏng'],
      [click.webPath, 'Trang web dự phòng'],
    ]) {
      const response = await fetch(api + path);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /^text\/html/);
      const html = await response.text();
      assert.ok(html.includes(title));
      assert.ok(html.includes(click.id));
      assert.ok(html.includes(marketplaceName));
    }
  }
});

test('invalid links and unsupported product formats return clear errors', async () => {
  const invalid = await preview({ url: 'shopee.vn/product/1001/2001' }, 400);
  assert.match(invalid.message, /Link không hợp lệ/);
  for (const url of ['https://example.com/product/1', 'https://shopee.vn/', 'https://shopee.vn.example.com/product/1/2']) {
    const unsupported = await preview({ url }, 400);
    assert.match(unsupported.message, /chưa được hỗ trợ/);
  }
  assert.equal((await preview({ url: 'https://vt.tiktok.com/NotiDemo/' })).marketplaceId, 'tiktok-shop');
});

test('confirm requires a session and safely reuses the click for concurrent retries', async () => {
  const offer = { offerId: 'thermos' };
  const quote = await preview(offer);
  assert.equal(quote.offerTitle, 'Bình giữ nhiệt');
  assert.equal(quote.productUrl, samples[0][0]);
  const request = confirmation(offer, quote);
  await post('/affiliate/clicks', request, 401);

  const { token } = await post('/auth/session', { credential: 'demo-a' }, 201);
  const [first, retry] = await Promise.all([
    post('/affiliate/clicks', request, 201, token),
    post('/affiliate/clicks', request, 201, token),
  ]);
  assert.deepEqual(retry, first);
  const otherQuote = await preview(offer);
  const second = await post('/affiliate/clicks', confirmation(offer, otherQuote), 201, token);
  assert.notEqual(second.id, first.id);

  const { token: otherToken } = await post('/auth/session', { credential: 'demo-b' }, 201);
  const otherAccountClick = await post('/affiliate/clicks', request, 201, otherToken);
  assert.notEqual(otherAccountClick.id, first.id);

  const url = samples[1][0];
  await post('/affiliate/clicks', { url, requestId: quote.requestId, expectedProductUrl: url }, 409, token);
  await post('/affiliate/clicks', { ...request, expectedProductUrl: url }, 409, token);
});

test('hidden, expired and unsupported offers never reach confirmation', async () => {
  await preview({ offerId: 'hidden-deal' }, 404);
  await preview({ offerId: 'home-20k' }, 404);
  const expired = await preview({ offerId: 'tote' }, 409);
  assert.match(expired.message, /đã hết hạn/);
  await preview({ offerId: 'thermos', url: samples[0][0] }, 400);
  assert.equal((await fetch(api + '/affiliate/mock/' + randomUUID())).status, 404);
});

test('three marketplace order fixtures attribute pending points only to the click owner', async () => {
  const { token: accountA } = await post('/auth/session', { credential: 'demo-a' }, 201);
  const { token: accountB } = await post('/auth/session', { credential: 'demo-b' }, 201);
  await wallet(undefined, 401);

  for (const [url, marketplaceId, marketplaceName, points] of samples) {
    const owner = marketplaceId === 'lazada' ? accountB : accountA;
    const other = owner === accountA ? accountB : accountA;
    const source = { url };
    const quote = await preview(source);
    const click = await post('/affiliate/clicks', confirmation(source, quote), 201, owner);
    const path = `/affiliate/clicks/${click.id}/mock-orders`;
    const before = await wallet(owner);
    const otherBefore = await wallet(other);

    await post(path, { scenario: 'matched' }, 401);
    await post(path, { scenario: 'matched' }, 404, other);
    await post(path, { scenario: 'other' }, 400, owner);

    const unmatched = await post(path, { scenario: 'unmatched' }, 201, owner);
    assert.equal(unmatched.matched, false);
    assert.equal(unmatched.status, null);
    assert.deepEqual(await wallet(owner), before);

    const [matched, retry] = await Promise.all([
      post(path, { scenario: 'matched' }, 201, owner),
      post(path, { scenario: 'matched' }, 201, owner),
    ]);
    assert.equal(matched.matched, true);
    assert.equal(matched.status, 'pending');
    assert.deepEqual(retry, matched);
    assert.notEqual(matched.orderNumber, unmatched.orderNumber);

    const after = await wallet(owner);
    assert.deepEqual(after.balances, {
      available: before.balances.available,
      pending: before.balances.pending + points,
    });
    assert.equal(after.orders.length, before.orders.length + 1);
    assert.equal(after.entries.length, before.entries.length + 1);
    const order = after.orders.find(({ orderNumber }) => orderNumber === matched.orderNumber);
    assert.equal(order.marketplaceName, marketplaceName);
    const credit = after.entries.find(({ orderLineId }) => orderLineId === order.id);
    assert.equal(credit.orderNumber, order.orderNumber);
    assert.equal(credit.balance, 'pending');
    assert.equal(credit.points, points);
    assert.deepEqual(await wallet(other), otherBefore);
  }
});

test('mock settlements append the correct movements and reasons for the owning account', async () => {
  const { token: owner } = await post('/auth/session', { credential: 'demo-a' }, 201);
  const { token: other } = await post('/auth/session', { credential: 'demo-b' }, 201);
  const otherBefore = await wallet(other);
  const before = await wallet(owner);

  const orders = [];
  for (const [url, , , points] of samples.slice(0, 2)) {
    const quote = await preview({ url });
    const click = await post('/affiliate/clicks', confirmation({ url }, quote), 201, owner);
    const creationPath = `/affiliate/clicks/${click.id}/mock-orders`;
    const { orderNumber } = await post(creationPath, { scenario: 'matched' }, 201, owner);
    orders.push({ orderNumber, points, creationPath });
  }

  const pending = await wallet(owner);
  const [approved, rejected] = orders.map(({ orderNumber, points, creationPath }) => {
    const { id, status } = pending.orders.find((order) => order.orderNumber === orderNumber);
    assert.equal(status, 'pending');
    return { id, orderNumber, points, creationPath, path: `/affiliate/orders/${id}/mock-settlement` };
  });
  assert.deepEqual(pending.balances, {
    available: before.balances.available,
    pending: before.balances.pending + approved.points + rejected.points,
  });

  await post(approved.path, { scenario: 'approved' }, 401);
  await post(approved.path, { scenario: 'approved' }, 404, other);
  await post(approved.path, { scenario: 'unknown' }, 400, owner);
  assert.deepEqual(await wallet(owner), pending);

  const approval = { scenario: 'approved' };
  for (const result of await Promise.all([
    post(approved.path, approval, 200, owner),
    post(approved.path, approval, 200, owner),
  ])) {
    assert.deepEqual(result, { status: 'approved' });
  }
  const afterApproval = await wallet(owner);
  assert.deepEqual(afterApproval.balances, {
    available: before.balances.available + approved.points,
    pending: before.balances.pending + rejected.points,
  });
  assert.equal(afterApproval.orders.find(({ id }) => id === rejected.id).status, 'pending');

  const rejection = { scenario: 'rejected' };
  assert.deepEqual(await post(rejected.path, rejection, 200, owner), { status: 'rejected' });
  const settled = await wallet(owner);
  assert.deepEqual(settled.balances, {
    available: before.balances.available + approved.points,
    pending: before.balances.pending,
  });
  assert.equal(settled.entries.length, pending.entries.length + 3);
  for (const [order, status, reason] of [
    [approved, 'approved', 'Sàn xác nhận đơn đủ điều kiện tích điểm.'],
    [rejected, 'rejected', 'Sàn xác nhận đơn đã bị hủy.'],
  ]) {
    assert.equal(settled.orders.find(({ id }) => id === order.id).status, status);
    const entries = settled.entries.filter(({ orderLineId }) => orderLineId === order.id);
    assert.ok(entries.every(({ orderNumber }) => orderNumber === order.orderNumber));
    assert.deepEqual(entries.map(({ balance, points, reason }) => ({ balance, points, reason })), [
      ...(status === 'approved' ? [{ balance: 'available', points: order.points, reason }] : []),
      { balance: 'pending', points: -order.points, reason },
      { balance: 'pending', points: order.points, reason: null },
    ]);
    const replay = await post(order.creationPath, { scenario: 'matched' }, 201, owner);
    assert.equal(replay.status, status);
  }
  await post(approved.path, rejection, 409, owner);
  await post(rejected.path, rejection, 200, owner);
  await post(rejected.path, approval, 409, owner);
  assert.deepEqual(await wallet(owner), settled);
  assert.deepEqual(await wallet(other), otherBefore);
});

async function mockOrder(token, scenario = 'matched') {
  const url = samples[0][0];
  const quote = await preview({ url });
  const click = await post('/affiliate/clicks', confirmation({ url }, quote), 201, token);
  const path = `/affiliate/clicks/${click.id}/mock-orders`;
  const { orderNumber } = await post(path, { scenario }, 201, token);
  return { path, orderNumber };
}

function linePath(lineId, action = 'mock-events') {
  return `/affiliate/orders/${lineId}/${action}`;
}

test('returns compensate only the affected line and concurrent event replays write once', async () => {
  const { token } = await post('/auth/session', { credential: 'demo-a' }, 201);
  const { token: other } = await post('/auth/session', { credential: 'demo-b' }, 201);
  const before = await wallet(token);
  const otherBefore = await wallet(other);
  const { path, orderNumber } = await mockOrder(token, 'matched-multi-line');
  await Promise.all(Array.from({ length: 3 }, () => post(path, { scenario: 'matched-multi-line' }, 201, token)));
  const initial = await wallet(token);
  const lines = initial.orders.filter((line) => line.orderNumber === orderNumber);
  assert.equal(lines.length, 2);
  assert.equal(initial.balances.pending, before.balances.pending + 150);
  assert.equal(initial.entries.length, before.entries.length + 2);

  const [returned, unaffected] = ['Bình giữ nhiệt', 'Phụ kiện mẫu'].map((name) =>
    lines.find((line) => line.productName === name));
  for (const line of lines) {
    await post(linePath(line.id, 'mock-settlement'), { scenario: 'approved' }, 200, token);
  }
  const approved = await wallet(token);
  assert.equal(approved.balances.available, before.balances.available + 150);
  const event = { eventId: randomUUID(), version: 3, status: 'returned' };
  await post(linePath(returned.id), event, 401);
  await post(linePath(returned.id), event, 404, other);
  const responses = await Promise.all(Array.from({ length: 4 }, () => post(linePath(returned.id), event, 200, token)));
  assert.ok(responses.every(({ status }) => status === 'returned'));
  assert.deepEqual(responses.map(({ outcome }) => outcome).sort(), ['applied', 'duplicate', 'duplicate', 'duplicate']);

  const after = await wallet(token);
  assert.deepEqual(after.balances, { available: before.balances.available + 30, pending: before.balances.pending });
  assert.equal(after.orders.find(({ id }) => id === returned.id).status, 'returned');
  assert.deepEqual(after.orders.find(({ id }) => id === unaffected.id), approved.orders.find(({ id }) => id === unaffected.id));
  const oldEntries = new Set(approved.entries.map(({ id }) => id));
  const movements = after.entries.filter(({ id }) => !oldEntries.has(id));
  assert.equal(movements.length, 1);
  assert.equal(movements[0].orderLineId, returned.id);
  assert.equal(movements[0].balance, 'available');
  assert.equal(movements[0].points, -120);
  assert.match(movements[0].reason, /hoàn dòng đơn/);
  assert.ok(approved.entries.every((entry) => after.entries.some(({ id }) => id === entry.id)));
  await post(linePath(returned.id), { ...event, version: 4 }, 409, token);
  await post(linePath(unaffected.id), event, 409, token);
  assert.deepEqual(await wallet(token), after);
  assert.deepEqual(await wallet(other), otherBefore);
});

test('late and out-of-order events preserve the latest valid line and keep the audit trail', async () => {
  const { token } = await post('/auth/session', { credential: 'demo-a' }, 201);
  const before = await wallet(token);
  const { path, orderNumber } = await mockOrder(token);
  const { id } = (await wallet(token)).orders.find((line) => line.orderNumber === orderNumber);
  const returned = { eventId: randomUUID(), version: 5, status: 'returned' };
  assert.deepEqual(await post(linePath(id), returned, 200, token), { status: 'returned', outcome: 'applied' });
  const after = await wallet(token);
  assert.deepEqual(after.balances, before.balances);
  assert.deepEqual(after.entries.filter(({ orderLineId }) => orderLineId === id).map(({ balance, points }) => [balance, points]), [
    ['pending', -120], ['pending', 120],
  ]);
  const delayedApproval = { eventId: randomUUID(), version: 2, status: 'approved' };
  assert.deepEqual(await post(linePath(id), delayedApproval, 200, token), { status: 'returned', outcome: 'stale' });
  assert.deepEqual(await post(linePath(id), delayedApproval, 200, token), { status: 'returned', outcome: 'duplicate' });
  assert.deepEqual(await post(linePath(id), { ...delayedApproval, eventId: randomUUID(), version: 5 }, 200, token),
    { status: 'returned', outcome: 'stale' });
  assert.deepEqual(await post(linePath(id), { ...delayedApproval, eventId: randomUUID(), version: 6 }, 200, token),
    { status: 'returned', outcome: 'ignored' });
  await post(linePath(id), { ...delayedApproval, version: '7' }, 400, token);
  await post(linePath(id, 'mock-settlement'), { scenario: 'approved' }, 409, token);
  assert.equal((await post(path, { scenario: 'matched' }, 201, token)).status, 'returned');
  assert.deepEqual(await wallet(token), after);

  const newer = await mockOrder(token);
  const newerId = (await wallet(token)).orders.find((line) => line.orderNumber === newer.orderNumber).id;
  await post(linePath(newerId), { eventId: randomUUID(), version: 4, status: 'approved' }, 200, token);
  const approved = await wallet(token);
  assert.deepEqual(await post(linePath(newerId), { eventId: randomUUID(), version: 3, status: 'returned' }, 200, token),
    { status: 'approved', outcome: 'stale' });
  assert.deepEqual(await post(linePath(newerId), { eventId: randomUUID(), version: 6, status: 'rejected' }, 200, token),
    { status: 'approved', outcome: 'ignored' });
  assert.deepEqual(await wallet(token), approved);
  assert.deepEqual(await post(linePath(newerId), { eventId: randomUUID(), version: 5, status: 'returned' }, 200, token),
    { status: 'returned', outcome: 'applied' });
});

test('spent points use the configured return policy and debt offsets future credits', async () => {
  const { token } = await post('/auth/session', { credential: 'demo-b' }, 201);
  const { orderNumber } = await mockOrder(token);
  const { id } = (await wallet(token)).orders.find((line) => line.orderNumber === orderNumber);
  await post(linePath(id, 'mock-settlement'), { scenario: 'approved' }, 200, token);
  const available = (await wallet(token)).balances.available;
  assert.ok(available > 0);
  const spend = { requestId: randomUUID(), points: available };
  const [first, replay] = await Promise.all([
    post(linePath(id, 'mock-spend'), spend, 200, token),
    post(linePath(id, 'mock-spend'), spend, 200, token),
  ]);
  assert.deepEqual(first, replay);
  await post(linePath(id, 'mock-spend'), { ...spend, requestId: randomUUID() }, 409, token);
  const spent = await wallet(token);
  assert.equal(spent.balances.available, 0);
  const event = { eventId: randomUUID(), version: 3, status: 'returned' };
  await post(linePath(id), event, 200, token);
  const after = await wallet(token);
  const waive = process.env.NOTI_AFFILIATE_RETURN_POLICY === 'waive-shortfall';
  assert.equal(after.balances.available, 0);
  assert.equal(after.pointsDebt, waive ? 0 : 120);
  const original = new Set(spent.entries.map((entry) => entry.id));
  const compensation = after.entries.filter((entry) => !original.has(entry.id));
  assert.ok(compensation.every((entry) => entry.orderLineId === id && entry.balance === 'available'));
  assert.deepEqual(compensation.map((entry) => entry.points).sort((a, b) => a - b), waive ? [-120, 120] : [-120]);
  if (waive) assert.match(compensation.find((entry) => entry.points > 0).reason, /Thể lệ/);
  assert.deepEqual(await post(linePath(id), event, 200, token), { status: 'returned', outcome: 'duplicate' });
  assert.deepEqual(await wallet(token), after);

  const next = await mockOrder(token, 'matched-multi-line');
  const accessory = (await wallet(token)).orders.find((line) =>
    line.orderNumber === next.orderNumber && line.productName === 'Phụ kiện mẫu');
  await post(linePath(accessory.id, 'mock-settlement'), { scenario: 'approved' }, 200, token);
  const credited = await wallet(token);
  assert.equal(credited.balances.available, waive ? 30 : 0);
  assert.equal(credited.pointsDebt, waive ? 0 : 90);
  if (!waive) await post(linePath(accessory.id, 'mock-spend'), { requestId: randomUUID(), points: 1 }, 409, token);
});
