const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const adminBase = '/admin/rewards';

async function request(path, { method = 'GET', token, data, status = 200 } = {}) {
  const response = await fetch(api + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });
  const contentType = response.headers.get('content-type') ?? '';
  const body = contentType.includes('application/json')
    ? await response.json()
    : await response.text();
  assert.equal(
    response.status,
    status,
    `${method} ${path} -> ${response.status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`,
  );
  return { body, headers: response.headers };
}

async function signIn(credential, expectedStatus = 201) {
  const { body } = await request('/auth/session', {
    method: 'POST',
    data: { credential },
    status: expectedStatus,
  });
  return body;
}

async function earnApprovedPoints(token, count = 1) {
  const url = 'https://shopee.vn/product/1001/2001';
  for (let index = 0; index < count; index += 1) {
    const { body: preview } = await request('/affiliate/preview', {
      method: 'POST',
      data: { url },
    });
    const { body: click } = await request('/affiliate/clicks', {
      method: 'POST',
      token,
      data: {
        url,
        requestId: preview.requestId,
        expectedProductUrl: preview.productUrl,
      },
      status: 201,
    });
    const { body: order } = await request(`/affiliate/clicks/${click.id}/mock-orders`, {
      method: 'POST',
      token,
      data: { scenario: 'matched' },
      status: 201,
    });
    const { body: wallet } = await request('/account/points-wallet', { token });
    const line = wallet.orders.find((entry) => entry.orderNumber === order.orderNumber);
    await request(`/affiliate/orders/${line.id}/mock-settlement`, {
      method: 'POST',
      token,
      data: { scenario: 'approved' },
    });
  }
}

test('Phân quyền Nhân sự vận hành tách biệt với khách, hỗ trợ, biên tập viên và ghi Nhật ký kho quà bất biến', async (t) => {
  const html = await request(adminBase);
  assert.match(html.headers.get('content-type') ?? '', /text\/html/);
  assert.match(html.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  const js = await request(`${adminBase}/rewards.js`);
  assert.match(js.headers.get('content-type') ?? '', /javascript/);
  const css = await request(`${adminBase}/rewards.css`);
  assert.match(css.headers.get('content-type') ?? '', /text\/css/);

  const [customerA, supportSession, editorSession, operatorSession] = await Promise.all([
    signIn('demo-a'),
    signIn('demo-support'),
    signIn('demo-editor'),
    signIn('demo-operator'),
  ]);
  assert.equal(operatorSession.account.role, 'operator');
  assert.equal(operatorSession.account.displayName, 'Vận hành mẫu');
  const operator = operatorSession.token;
  const rewardId = `voucher-audit-${randomUUID().slice(0, 8)}`;

  t.after(async () => {
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: operator,
      data: { reset: true },
    });
  });

  // 1) Guest receives 401 on all administrative endpoints
  await request(`${adminBase}/items`, { status: 401 });
  await request(`${adminBase}/redemptions`, { status: 401 });
  await request(`${adminBase}/history`, { status: 401 });
  await request(`${adminBase}/items`, {
    method: 'POST',
    data: { title: 'Chưa đăng nhập' },
    status: 401,
  });
  await request(`${adminBase}/items/demo-voucher-20k`, {
    method: 'PUT',
    data: { pointsCost: 70, note: 'Không phiên' },
    status: 401,
  });
  await request(`${adminBase}/items/demo-voucher-20k/visibility`, {
    method: 'POST',
    data: { hidden: true, note: 'Không phiên' },
    status: 401,
  });
  await request(`${adminBase}/mock-reset`, {
    method: 'POST',
    data: { reset: true },
    status: 401,
  });

  // 2) Customer, Support, and Editor all receive 403 Forbidden on /admin/rewards/*
  for (const unauthorizedToken of [customerA.token, supportSession.token, editorSession.token]) {
    const denied = await request(`${adminBase}/items`, { token: unauthorizedToken, status: 403 });
    assert.match(denied.body.message, /quyền quản lý quà và tồn kho/);
    await request(`${adminBase}/redemptions`, { token: unauthorizedToken, status: 403 });
    await request(`${adminBase}/history`, { token: unauthorizedToken, status: 403 });
    await request(`${adminBase}/items`, {
      method: 'POST',
      token: unauthorizedToken,
      data: {
        id: rewardId,
        kind: 'voucher',
        title: 'Voucher không đủ quyền',
        terms: 'Điều kiện thử',
        pointsCost: 50,
        totalStock: 2,
        expiresAt: '2027-06-01T17:00:00+07:00',
        note: 'Thử tạo trái quyền',
      },
      status: 403,
    });
    await request(`${adminBase}/items/demo-voucher-20k`, {
      method: 'PUT',
      token: unauthorizedToken,
      data: { totalStock: 5, note: 'Thử sửa trái quyền' },
      status: 403,
    });
  }

  // 3) Operator cannot access Editor (/admin/deals) or Support (/admin/reconciliation, /admin/moderation)
  await request('/admin/deals/offers', { token: operator, status: 403 });
  await request('/admin/reconciliation/orders', { token: operator, status: 403 });
  await request('/admin/moderation/queue', { token: operator, status: 403 });

  // 4) Validation requires note and valid reward fields
  await request(`${adminBase}/items`, {
    method: 'POST',
    token: operator,
    data: {
      id: rewardId,
      kind: 'voucher',
      title: 'Thiếu ghi chú nhật ký',
      terms: 'Áp dụng đơn mẫu từ 99.000 ₫.',
      pointsCost: 80,
      totalStock: 3,
      expiresAt: '2027-06-01T17:00:00+07:00',
      note: '   ',
    },
    status: 400,
  });

  // 5) Operator creates, updates, adjusts stock, hides, and unhides with immutable audit logs
  const { body: created } = await request(`${adminBase}/items`, {
    method: 'POST',
    token: operator,
    data: {
      id: rewardId,
      kind: 'voucher',
      title: 'Voucher Điện tử 30.000 ₫',
      terms: 'Áp dụng một lần cho đơn từ 150.000 ₫.',
      pointsCost: 75,
      totalStock: 4,
      expiresAt: '2027-06-01T17:00:00+07:00',
      note: 'Khởi tạo quà mẫu phục vụ đợt đối chiếu kho local.',
    },
    status: 201,
  });
  assert.equal(created.item.id, rewardId);
  assert.equal(created.item.totalStock, 4);
  assert.equal(created.item.reservedStock, 0);
  assert.equal(created.item.availableStock, 4);
  assert.equal(created.item.storeView.visible, true);
  assert.equal(created.item.storeView.displayedStock, 4);
  assert.equal(created.log.action, 'created');
  assert.equal(created.log.actorRole, 'operator');
  assert.equal(created.log.actorName, 'Vận hành mẫu');

  const { body: stockAdjusted } = await request(`${adminBase}/items/${rewardId}`, {
    method: 'PUT',
    token: operator,
    data: {
      stockDelta: 2,
      note: 'Nhập bổ sung 2 suất voucher vào kho.',
    },
  });
  assert.equal(stockAdjusted.item.totalStock, 6);
  assert.equal(stockAdjusted.item.availableStock, 6);
  assert.equal(stockAdjusted.log.action, 'stock_adjusted');
  assert.equal(stockAdjusted.log.previousTotalStock, 4);
  assert.equal(stockAdjusted.log.newTotalStock, 6);

  const { body: updated } = await request(`${adminBase}/items/${rewardId}`, {
    method: 'PUT',
    token: operator,
    data: {
      title: 'Voucher Điện tử 35.000 ₫',
      pointsCost: 90,
      terms: 'Áp dụng một lần cho đơn từ 180.000 ₫.',
      note: 'Điều chỉnh mệnh giá, điểm cần đổi và điều kiện đơn tối thiểu.',
    },
  });
  assert.equal(updated.item.title, 'Voucher Điện tử 35.000 ₫');
  assert.equal(updated.item.pointsCost, 90);
  assert.equal(updated.log.action, 'updated');
  assert.deepEqual(updated.log.changedFields.sort(), ['pointsCost', 'terms', 'title']);

  const { body: hidden } = await request(`${adminBase}/items/${rewardId}/visibility`, {
    method: 'POST',
    token: operator,
    data: { hidden: true, note: 'Tạm ẩn quà để rà soát tồn kho.' },
  });
  assert.equal(hidden.item.hidden, true);
  assert.equal(hidden.item.status, 'hidden');
  assert.equal(hidden.item.storeView.visible, false);
  assert.equal(hidden.log.action, 'hidden');

  const { body: storeWhileHidden } = await request('/rewards', { token: customerA.token });
  assert.equal(storeWhileHidden.rewards.some((item) => item.id === rewardId), false);

  const { body: unhidden } = await request(`${adminBase}/items/${rewardId}/visibility`, {
    method: 'POST',
    token: operator,
    data: { hidden: false, note: 'Mở lại quà sau khi đối chiếu xong tồn kho.' },
  });
  assert.equal(unhidden.item.hidden, false);
  assert.equal(unhidden.item.storeView.visible, true);
  assert.equal(unhidden.log.action, 'unhidden');

  const { body: history } = await request(`${adminBase}/history?rewardId=${rewardId}`, {
    token: operator,
  });
  assert.deepEqual(
    history.logs.map((entry) => entry.action),
    ['unhidden', 'hidden', 'updated', 'stock_adjusted', 'created'],
  );
});

test('Hàng đang giữ không tính vào Tồn có thể đổi trên cửa hàng local và không cho giảm tổng tồn dưới số suất đang giữ', async (t) => {
  const suffix = randomUUID().slice(0, 8);
  const [operatorSession, holderSession, shopperSession] = await Promise.all([
    signIn('demo-operator'),
    signIn(`demo-user-hold-${suffix}`),
    signIn(`demo-user-shop-${suffix}`),
  ]);
  const operator = operatorSession.token;
  const holder = holderSession.token;
  const shopper = shopperSession.token;
  const rewardId = `voucher-hold-${suffix}`;

  t.after(async () => {
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: operator,
      data: { reset: true },
    });
  });

  await Promise.all([earnApprovedPoints(holder, 1), earnApprovedPoints(shopper, 1)]);

  await request(`${adminBase}/items`, {
    method: 'POST',
    token: operator,
    data: {
      id: rewardId,
      kind: 'voucher',
      title: 'Voucher Kiểm thử Giữ Suất',
      terms: 'Điều kiện gốc cho đơn từ 100.000 ₫.',
      pointsCost: 60,
      totalStock: 2,
      expiresAt: '2027-08-01T17:00:00+07:00',
      note: 'Tạo quà 2 suất để kiểm tra Hàng đang giữ và Tồn có thể đổi.',
    },
    status: 201,
  });

  // Holder creates a deferred redemption -> holds 1 unit (status = pending, then unknown)
  const { body: heldGift } = await request(`/rewards/${rewardId}/redeem`, {
    method: 'POST',
    token: holder,
    data: { requestId: randomUUID(), defer: true },
  });
  assert.equal(heldGift.status, 'pending');
  await request(`/rewards/my-gifts/${heldGift.id}/mock-callback`, {
    method: 'POST',
    token: holder,
    data: { outcome: 'unknown' },
  });

  // Admin inventory shows totalStock = 2, reservedStock = 1, availableStock = 1
  const readAdminItem = async () => {
    const { body } = await request(`${adminBase}/items?q=${rewardId}`, { token: operator });
    return body.items.find((item) => item.id === rewardId);
  };
  const readStoreItem = async () => {
    const { body } = await request('/rewards', { token: shopper });
    return body.rewards.find((item) => item.id === rewardId);
  };

  const afterHold = await readAdminItem();
  assert.equal(afterHold.totalStock, 2);
  assert.equal(afterHold.reservedStock, 1);
  assert.equal(afterHold.availableStock, 1);
  assert.equal(afterHold.storeView.displayedStock, 1);
  assert.equal((await readStoreItem()).stock, 1);

  // Operator cannot reduce totalStock below reservedStock (1)
  const belowReserved = await request(`${adminBase}/items/${rewardId}`, {
    method: 'PUT',
    token: operator,
    data: {
      totalStock: 0,
      note: 'Thử hạ tổng tồn xuống 0 khi đang có 1 suất giữ.',
    },
    status: 409,
  });
  assert.equal(belowReserved.body.code, 'below_reserved_stock');

  // Operator sets totalStock = 1 -> since 1 unit is held, availableStock on local store becomes 0 (out_of_stock)!
  const { body: reducedToHeld } = await request(`${adminBase}/items/${rewardId}`, {
    method: 'PUT',
    token: operator,
    data: {
      totalStock: 1,
      note: 'Chốt tổng tồn kho đúng bằng 1 suất đang giữ.',
    },
  });
  assert.equal(reducedToHeld.item.totalStock, 1);
  assert.equal(reducedToHeld.item.reservedStock, 1);
  assert.equal(reducedToHeld.item.availableStock, 0);
  assert.equal(reducedToHeld.item.status, 'out_of_stock');
  assert.equal((await readStoreItem()).stock, 0);

  // Shopper cannot redeem because held stock is excluded from redeemable stock
  const outOfStockAttempt = await request(`/rewards/${rewardId}/redeem`, {
    method: 'POST',
    token: shopper,
    data: { requestId: randomUUID(), defer: false },
    status: 409,
  });
  assert.equal(outOfStockAttempt.body.code, 'out_of_stock');

  // Operator restocks totalStock to 4 -> local store only exposes 4 - 1 = 3 redeemable units!
  const { body: restocked } = await request(`${adminBase}/items/${rewardId}`, {
    method: 'PUT',
    token: operator,
    data: {
      totalStock: 4,
      note: 'Nhập tổng kho lên 4 suất trong lúc 1 suất vẫn đang giữ.',
    },
  });
  assert.equal(restocked.item.totalStock, 4);
  assert.equal(restocked.item.reservedStock, 1);
  assert.equal(restocked.item.availableStock, 3);
  assert.equal((await readStoreItem()).stock, 3);
  assert.equal(restocked.log.reservedStock, 1);
  assert.equal(restocked.log.newTotalStock, 4);
  assert.equal(restocked.log.newAvailableStock, 3);

  // When the held redemption fails terminally, the 1 reserved unit returns to availableStock (3 -> 4), totalStock stays 4
  await request(`/rewards/my-gifts/${heldGift.id}/mock-callback`, {
    method: 'POST',
    token: holder,
    data: { outcome: 'failed' },
  });
  const afterFailedRelease = await readAdminItem();
  assert.equal(afterFailedRelease.totalStock, 4);
  assert.equal(afterFailedRelease.reservedStock, 0);
  assert.equal(afterFailedRelease.availableStock, 4);
  assert.equal(afterFailedRelease.failedCount, 1);
  assert.equal((await readStoreItem()).stock, 4);
});

test('Đơn đổi quà đã được tạo giữ nguyên Điểm chốt và Điều kiện chốt của lần xác nhận sau khi cập nhật kho quà', async (t) => {
  const suffix = randomUUID().slice(0, 8);
  const [operatorSession, buyerOneSession, buyerTwoSession] = await Promise.all([
    signIn('demo-operator'),
    signIn(`demo-user-snap1-${suffix}`),
    signIn(`demo-user-snap2-${suffix}`),
  ]);
  const operator = operatorSession.token;
  const buyerOne = buyerOneSession.token;
  const buyerTwo = buyerTwoSession.token;
  const rewardId = `voucher-snap-${suffix}`;

  t.after(async () => {
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: operator,
      data: { reset: true },
    });
  });

  await Promise.all([earnApprovedPoints(buyerOne, 1), earnApprovedPoints(buyerTwo, 1)]);

  const initialTitle = 'Voucher Săn Sale Đợt 1';
  const initialTerms = 'Áp dụng cho đơn từ 99.000 ₫ trước khi điều chỉnh.';
  const initialExpiry = '2027-05-15T17:00:00.000Z';

  await request(`${adminBase}/items`, {
    method: 'POST',
    token: operator,
    data: {
      id: rewardId,
      kind: 'voucher',
      title: initialTitle,
      terms: initialTerms,
      pointsCost: 55,
      totalStock: 2,
      expiresAt: initialExpiry,
      note: 'Tạo quà đợt 1 giá 55 điểm.',
    },
    status: 201,
  });

  // Buyer 1 confirms a deferred redemption at 55 points & initialTerms
  const firstRequestId = randomUUID();
  const { body: firstOrder } = await request(`/rewards/${rewardId}/redeem`, {
    method: 'POST',
    token: buyerOne,
    data: { requestId: firstRequestId, defer: true },
  });
  assert.equal(firstOrder.title, initialTitle);
  assert.equal(firstOrder.pointsCost, 55);
  assert.equal(firstOrder.terms, initialTerms);
  assert.equal(firstOrder.expiresAt, initialExpiry);

  // Operator updates title, pointsCost (55 -> 95), terms, expiresAt, and totalStock (2 -> 3, so available = 2)
  const updatedTitle = 'Voucher Săn Sale Đợt 2';
  const updatedTerms = 'Áp dụng cho đơn từ 259.000 ₫ theo chính sách mới.';
  const updatedExpiry = '2027-11-20T17:00:00.000Z';

  await request(`${adminBase}/items/${rewardId}`, {
    method: 'PUT',
    token: operator,
    data: {
      title: updatedTitle,
      pointsCost: 95,
      terms: updatedTerms,
      expiresAt: updatedExpiry,
      totalStock: 3,
      note: 'Tăng điểm đổi lên 95 và nâng điều kiện đơn tối thiểu cho lượt mới.',
    },
  });

  // Local store reflects the new price (95), new terms, new title, and available stock = 3 - 1 = 2
  const { body: catalogAfterUpdate } = await request('/rewards', { token: buyerTwo });
  const storeReward = catalogAfterUpdate.rewards.find((item) => item.id === rewardId);
  assert.equal(storeReward.title, updatedTitle);
  assert.equal(storeReward.pointsCost, 95);
  assert.equal(storeReward.terms, updatedTerms);
  assert.equal(storeReward.expiresAt, updatedExpiry);
  assert.equal(storeReward.stock, 2);

  // Buyer 1's held points remain 55 (not 95!), replay & my-gifts & detail keep 55 points & initialTerms
  const { body: walletWhileHeld } = await request('/account/points-wallet', { token: buyerOne });
  assert.equal(walletWhileHeld.heldPoints, 55);
  assert.equal(walletWhileHeld.balances.available, 120 - 55);

  const { body: replayedFirst } = await request(`/rewards/${rewardId}/redeem`, {
    method: 'POST',
    token: buyerOne,
    data: { requestId: firstRequestId, defer: true },
  });
  assert.deepEqual(replayedFirst, firstOrder);

  // Finalize Buyer 1's order -> settles at -55 points (locked cost) and retains original terms & expiry
  const { body: issuedFirst } = await request(`/rewards/my-gifts/${firstOrder.id}/mock-callback`, {
    method: 'POST',
    token: buyerOne,
    data: { outcome: 'issued' },
  });
  assert.equal(issuedFirst.status, 'issued');
  assert.equal(issuedFirst.title, initialTitle);
  assert.equal(issuedFirst.pointsCost, 55);
  assert.equal(issuedFirst.terms, initialTerms);
  assert.equal(issuedFirst.expiresAt, initialExpiry);

  const { body: firstDetail } = await request(`/rewards/my-gifts/${firstOrder.id}`, { token: buyerOne });
  assert.equal(firstDetail.pointsCost, 55);
  assert.equal(firstDetail.terms, initialTerms);

  const { body: walletAfterIssue } = await request('/account/points-wallet', { token: buyerOne });
  assert.equal(walletAfterIssue.heldPoints, 0);
  assert.equal(walletAfterIssue.balances.available, 120 - 55);
  const deduction = walletAfterIssue.entries.find((entry) => entry.giftTitle === initialTitle);
  assert.equal(deduction.points, -55);

  // Buyer 2 redeems AFTER the update -> locks the NEW 95 points & updatedTerms
  const { body: secondOrder } = await request(`/rewards/${rewardId}/redeem`, {
    method: 'POST',
    token: buyerTwo,
    data: { requestId: randomUUID(), defer: false },
  });
  assert.equal(secondOrder.title, updatedTitle);
  assert.equal(secondOrder.pointsCost, 95);
  assert.equal(secondOrder.terms, updatedTerms);
  assert.equal(secondOrder.expiresAt, updatedExpiry);

  // Admin redemptions reconciliation view shows locked snapshot vs current catalog without leaking secret voucher codes
  const { body: adminRedemptions } = await request(`${adminBase}/redemptions?rewardId=${rewardId}`, {
    token: operator,
  });
  assert.equal(adminRedemptions.redemptions.length, 2);
  const firstInAdmin = adminRedemptions.redemptions.find((row) => row.id === firstOrder.id);
  const secondInAdmin = adminRedemptions.redemptions.find((row) => row.id === secondOrder.id);
  assert.equal(firstInAdmin.pointsCost, 55);
  assert.equal(firstInAdmin.currentPointsCost, 95);
  assert.equal(firstInAdmin.terms, initialTerms);
  assert.equal(firstInAdmin.currentTerms, updatedTerms);
  assert.equal(firstInAdmin.code, undefined);
  assert.equal(firstInAdmin.hasCode, true);
  assert.equal(secondInAdmin.pointsCost, 95);
  assert.equal(secondInAdmin.terms, updatedTerms);
});

