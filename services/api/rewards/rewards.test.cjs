const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const voucherId = 'demo-voucher-20k';

async function request(path, status, token, body) {
  const response = await fetch(api + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return data;
}

async function createPendingOrder(token) {
  const url = 'https://shopee.vn/product/1001/2001';
  const preview = await request('/affiliate/preview', 200, null, { url });
  const click = await request('/affiliate/clicks', 201, token, {
    url,
    requestId: preview.requestId,
    expectedProductUrl: preview.productUrl,
  });
  const order = await request(`/affiliate/clicks/${click.id}/mock-orders`, 201, token, { scenario: 'matched' });
  const wallet = await request('/account/points-wallet', 200, token);
  return wallet.orders.find((line) => line.orderNumber === order.orderNumber).id;
}

test('voucher redemption reserves the last unit, releases it on final failure, and issues only once', async () => {
  const { token: accountA } = await request('/auth/session', 201, null, { credential: 'demo-a' });
  const { token: accountB } = await request('/auth/session', 201, null, { credential: 'demo-b' });
  const redeemPath = `/rewards/${voucherId}/redeem`;
  const payload = { requestId: randomUUID(), defer: true };

  await request('/rewards/my-gifts', 401);
  await request(redeemPath, 401, null, payload);
  const lineA = await createPendingOrder(accountA);
  const walletBefore = await request('/account/points-wallet', 200, accountA);
  assert.deepEqual(walletBefore.balances, { available: 0, pending: 120 });
  const catalog = await request('/rewards', 200, accountA);
  const voucher = catalog.rewards.find((reward) => reward.id === voucherId);
  assert.equal(catalog.available, 0);
  assert.equal(voucher.pointsCost, 60);
  assert.equal(voucher.stock, 1);
  assert.match(voucher.terms, /Dùng một lần/);
  assert.ok(Date.parse(voucher.expiresAt) > Date.now());
  const insufficient = await request(redeemPath, 409, accountA, payload);
  assert.equal(insufficient.code, 'insufficient_points');
  const unavailable = await request('/rewards/demo-voucher-50k/redeem', 409, accountA, payload);
  assert.equal(unavailable.code, 'out_of_stock');
  assert.deepEqual(await request('/account/points-wallet', 200, accountA), walletBefore);
  assert.deepEqual(await request('/rewards/my-gifts', 200, accountA), { gifts: [] });

  const lineB = await createPendingOrder(accountB);
  await request(`/affiliate/orders/${lineA}/mock-settlement`, 200, accountA, { scenario: 'approved' });
  await request(`/affiliate/orders/${lineB}/mock-settlement`, 200, accountB, { scenario: 'approved' });
  const attempts = await Promise.allSettled([accountA, accountB].map(async (owner) => {
    const response = await fetch(api + redeemPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner}` },
      body: JSON.stringify(payload),
    });
    return { owner, status: response.status, data: await response.json() };
  }));
  const results = attempts.map((attempt) => {
    assert.equal(attempt.status, 'fulfilled', attempt.reason);
    return attempt.value;
  });
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
  const { owner: winner, data: gift } = results.find(({ status }) => status === 200);
  const { owner: other, data: failure } = results.find(({ status }) => status === 409);
  assert.equal(failure.code, 'out_of_stock');
  assert.equal(gift.rewardId, voucherId);
  assert.equal(gift.status, 'pending');
  assert.equal(gift.code, null);
  assert.equal(gift.expiresAt, voucher.expiresAt);

  const callbackPath = `/rewards/my-gifts/${gift.id}/mock-callback`;
  const replay = () => request(redeemPath, 200, winner, payload);
  const callback = (outcome) => request(callbackPath, 200, winner, { outcome });
  const readWallet = () => request('/account/points-wallet', 200, winner);
  const stock = async () => (await request('/rewards', 200, winner)).rewards
    .find((reward) => reward.id === voucherId).stock;

  assert.deepEqual(await replay(), gift);
  assert.deepEqual(await request('/rewards/my-gifts', 200, winner), { gifts: [gift] });
  assert.deepEqual(await request('/rewards/my-gifts', 200, other), { gifts: [] });
  await request(callbackPath, 401, null, { outcome: 'issued' });
  await request(callbackPath, 404, other, { outcome: 'issued' });
  await request(callbackPath, 400, winner, { outcome: 'pending' });

  const held = await readWallet();
  assert.deepEqual(held.balances, { available: 60, pending: 0 });
  assert.equal(held.heldPoints, 60);
  assert.equal(held.entries.some((entry) => entry.giftTitle === gift.title), false);
  assert.equal(await stock(), 0);
  await request(`/affiliate/orders/${winner === accountA ? lineA : lineB}/mock-spend`, 409, winner, {
    requestId: randomUUID(), points: 61,
  });
  assert.equal((await request('/account/points-wallet', 200, other)).balances.available, 120);

  const unknown = { ...gift, status: 'unknown' };
  assert.deepEqual(await Promise.all([callback('unknown'), callback('unknown')]), [unknown, unknown]);
  assert.deepEqual(await replay(), unknown);
  assert.deepEqual(await readWallet(), held);
  assert.equal(await stock(), 0);

  const failed = { ...gift, status: 'failed' };
  assert.deepEqual(await Promise.all([callback('failed'), callback('failed')]), [failed, failed]);
  assert.deepEqual(await callback('issued'), failed);
  assert.deepEqual(await replay(), failed);
  const released = await readWallet();
  assert.deepEqual(released.balances, { available: 120, pending: 0 });
  assert.equal(released.heldPoints, 0);
  assert.deepEqual(released.entries, held.entries);
  assert.equal(await stock(), 1);

  const retry = { requestId: randomUUID(), defer: true };
  const [next, same] = await Promise.all([
    request(redeemPath, 200, winner, retry),
    request(redeemPath, 200, winner, retry),
  ]);
  assert.notEqual(next.id, gift.id);
  assert.equal(next.status, 'pending');
  assert.deepEqual(same, next);
  assert.equal((await readWallet()).heldPoints, 60);

  const nextCallback = (outcome) => request(`/rewards/my-gifts/${next.id}/mock-callback`, 200, winner, { outcome });
  const [issued, duplicate] = await Promise.all([nextCallback('issued'), nextCallback('issued')]);
  assert.equal(issued.status, 'issued');
  assert.match(issued.code, /^MOCK-[A-F0-9]+$/);
  assert.deepEqual(duplicate, issued);
  assert.deepEqual(await nextCallback('unknown'), issued);
  assert.deepEqual(await nextCallback('failed'), issued);
  assert.deepEqual(await request(redeemPath, 200, winner, retry), issued);
  assert.deepEqual(await request('/rewards/my-gifts', 200, winner), { gifts: [issued, failed] });
  const wallet = await readWallet();
  assert.deepEqual(wallet.balances, { available: 60, pending: 0 });
  assert.equal(wallet.heldPoints, 0);
  assert.equal(wallet.entries.filter((entry) => entry.giftTitle === gift.title && entry.points === -60).length, 1);
  assert.equal((await request('/rewards', 200, winner)).available, 60);
  assert.equal(await stock(), 0);
});

test('only the owner can view the phone card code and usage instructions', async () => {
  const { token: owner } = await request('/auth/session', 201, null, { credential: 'demo-a' });
  const { token: other } = await request('/auth/session', 201, null, { credential: 'demo-b' });
  const line = await createPendingOrder(owner);
  await request(`/affiliate/orders/${line}/mock-settlement`, 200, owner, { scenario: 'approved' });

  const reward = (await request('/rewards', 200, owner)).rewards
    .find(({ id }) => id === 'demo-phone-card-20k');
  assert.equal(reward?.kind, 'phone_card');
  const redeemPath = `/rewards/${reward.id}/redeem`;
  const payload = { requestId: randomUUID() };
  const gift = await request(redeemPath, 200, owner, payload);
  assert.equal(gift.status, 'issued');
  const detailPath = `/rewards/my-gifts/${gift.id}`;
  const detail = await request(detailPath, 200, owner);
  assert.equal(detail.kind, 'phone_card');
  assert.match(detail.code, /^MOCK-PHONE-[A-F0-9]+$/);
  assert.match(detail.instructions, /\*100\*<mã thẻ>#/);
  assert.deepEqual(await request(redeemPath, 200, owner, payload), gift);
  const wallet = await request('/account/points-wallet', 200, owner);
  assert.equal(wallet.entries.filter((entry) => entry.giftTitle === gift.title).length, 1);

  await request(detailPath, 401);
  const otherDetail = await request(detailPath, 404, other);
  assert.deepEqual(otherDetail, await request(`/rewards/my-gifts/${randomUUID()}`, 404, other));
  assert.equal((await request('/rewards/my-gifts', 200, other)).gifts.some(({ id }) => id === gift.id), false);
});

test('only the owner can follow and advance the physical gift delivery in order', async () => {
  const { token: owner } = await request('/auth/session', 201, null, { credential: 'demo-a' });
  const { token: other } = await request('/auth/session', 201, null, { credential: 'demo-b' });
  const line = await createPendingOrder(owner);
  await request(`/affiliate/orders/${line}/mock-settlement`, 200, owner, { scenario: 'approved' });

  const reward = (await request('/rewards', 200, owner)).rewards
    .find(({ id }) => id === 'demo-physical-gift');
  assert.equal(reward?.kind, 'physical');
  const redeemPath = `/rewards/${reward.id}/redeem`;
  const payload = { requestId: randomUUID(), defer: true };
  const gift = await request(redeemPath, 200, owner, payload);
  const detailPath = `/rewards/my-gifts/${gift.id}`;
  const deliveryPath = `${detailPath}/mock-delivery`;
  assert.equal(gift.status, 'pending');
  assert.equal((await request(detailPath, 200, owner)).delivery, undefined);
  await request(deliveryPath, 409, owner, { status: 'shipping' });

  const issued = await request(`${detailPath}/mock-callback`, 200, owner, { outcome: 'issued' });
  assert.equal(issued.status, 'issued');
  assert.equal(issued.code, null);
  const detail = await request(detailPath, 200, owner);
  assert.equal(detail.delivery.address, '12 Đường Mẫu, Phường Demo, TP. Hồ Chí Minh');
  assert.equal(detail.delivery.status, 'preparing');
  assert.deepEqual(detail.delivery.timeline.map(({ status, reached }) => [status, reached]), [
    ['preparing', true], ['shipping', false], ['delivered', false],
  ]);
  await request(detailPath, 401);
  const otherDetail = await request(detailPath, 404, other);
  assert.deepEqual(otherDetail, await request(`/rewards/my-gifts/${randomUUID()}`, 404, other));
  assert.equal((await request('/rewards/my-gifts', 200, other)).gifts.some(({ id }) => id === gift.id), false);
  await request(deliveryPath, 401, null, { status: 'shipping' });
  await request(deliveryPath, 404, other, { status: 'shipping' });
  await request(deliveryPath, 409, owner, { status: 'delivered' });
  assert.deepEqual(await request(detailPath, 200, owner), detail);

  const ship = () => request(deliveryPath, 200, owner, { status: 'shipping' });
  const [shipping, duplicate] = await Promise.all([ship(), ship()]);
  assert.deepEqual(duplicate, shipping);
  assert.equal(shipping.delivery.status, 'shipping');
  const delivered = await request(deliveryPath, 200, owner, { status: 'delivered' });
  assert.equal(delivered.delivery.status, 'delivered');
  assert.ok(delivered.delivery.timeline.every(({ reached }) => reached));
  assert.deepEqual(await ship(), delivered);
  assert.deepEqual(await request(detailPath, 200, owner), delivered);
  assert.deepEqual(await request(redeemPath, 200, owner, payload), issued);
  const wallet = await request('/account/points-wallet', 200, owner);
  assert.deepEqual(wallet.entries.filter((entry) => entry.giftTitle === gift.title).map(({ points }) => points), [-70]);
});
