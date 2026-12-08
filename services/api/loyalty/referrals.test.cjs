const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const basePath = '/loyalty/referrals';

const marketplaceUrls = {
  shopee: 'https://shopee.vn/product/1001/2001',
  lazada: 'https://www.lazada.vn/products/noti-tai-nghe-i2002.html',
  'tiktok-shop': 'https://www.tiktok.com/shop/pdp/noti-kem-chong-nang/2003',
};

async function request(path, { method = 'GET', token, data, status = 200 } = {}) {
  const response = await fetch(api + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return body;
}

async function signIn(credential) {
  const { token } = await request('/auth/session', {
    method: 'POST',
    data: { credential },
    status: 201,
  });
  return token;
}

function uniqueMember(tag) {
  return `demo-user-${tag}-${randomUUID().slice(0, 8)}`;
}

async function createMockOrder(token, marketplace = 'shopee', scenario = 'matched') {
  const url = marketplaceUrls[marketplace];
  const preview = await request('/affiliate/preview', {
    method: 'POST',
    data: { url },
  });
  const click = await request('/affiliate/clicks', {
    method: 'POST',
    token,
    data: {
      url,
      requestId: preview.requestId,
      expectedProductUrl: preview.productUrl,
    },
    status: 201,
  });
  const order = await request(`/affiliate/clicks/${click.id}/mock-orders`, {
    method: 'POST',
    token,
    data: { scenario },
    status: 201,
  });
  const wallet = await request('/account/points-wallet', { token });
  const lines = wallet.orders.filter((line) => line.orderNumber === order.orderNumber);
  return { clickId: click.id, orderNumber: order.orderNumber, matched: order.matched, lines };
}

test('Mã giới thiệu và Lượt giới thiệu xử lý ca hợp lệ, tự giới thiệu, quá hạn, đơn không đạt điều kiện và ghi Phần thưởng giới thiệu một lần', async (t) => {
  await request(basePath, { status: 401 });
  await request(`${basePath}/code`, { method: 'POST', data: {}, status: 401 });
  await request(`${basePath}/apply`, { method: 'POST', data: { code: 'NOTI-ABCD' }, status: 401 });
  await request(`${basePath}/order-events`, {
    method: 'POST',
    data: { orderLineId: randomUUID() },
    status: 401,
  });
  await request(`${basePath}/mock-rule`, { method: 'POST', data: { reset: true }, status: 401 });

  const inviterCred = uniqueMember('inv');
  const inviteeCred = uniqueMember('rcp');
  const bystanderCred = uniqueMember('oth');
  const expiredCodeOwnerCred = uniqueMember('exp');

  const [inviter1, inviter2, invitee1, invitee2, bystander, expiredCodeOwner, support] =
    await Promise.all([
      signIn(inviterCred),
      signIn(inviterCred),
      signIn(inviteeCred),
      signIn(inviteeCred),
      signIn(bystanderCred),
      signIn(expiredCodeOwnerCred),
      signIn('demo-support'),
    ]);

  t.after(async () => {
    await request('/loyalty/mock-clock', { method: 'POST', token: support, data: { at: null } });
    await request(`${basePath}/mock-rule`, { method: 'POST', token: support, data: { reset: true } });
  });

  await request(`${basePath}/mock-rule`, { method: 'POST', token: support, data: { reset: true } });
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-05T09:00:00Z' },
  });

  // Customer cannot configure referral rules
  await request(`${basePath}/mock-rule`, {
    method: 'POST',
    token: inviter1,
    data: { reset: true },
    status: 403,
  });

  // Invalid code formats rejected with 400
  for (const invalidCode of ['', 'AB', '-BADCODE', 'BADCODE-', 'BAD CODE', 'A'.repeat(25)]) {
    await request(`${basePath}/code`, {
      method: 'POST',
      token: inviter1,
      data: { code: invalidCode },
      status: 400,
    });
    await request(`${basePath}/apply`, {
      method: 'POST',
      token: invitee1,
      data: { code: invalidCode },
      status: 400,
    });
  }

  // Concurrent custom code creation across 2 devices creates exactly 1 code
  const customCode = `BANBE-${randomUUID().slice(0, 6).toUpperCase()}`;
  const codeCreations = await Promise.all([
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/code`, {
        method: 'POST',
        token: inviter1,
        data: { code: customCode.toLowerCase() },
      }),
    ),
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/code`, {
        method: 'POST',
        token: inviter2,
        data: { code: customCode },
      }),
    ),
  ]);
  assert.equal(codeCreations.filter((item) => item.outcome === 'created').length, 1);
  assert.equal(codeCreations.filter((item) => item.outcome === 'already_exists').length, 5);
  assert.ok(codeCreations.every((item) => item.myCode.code === customCode));

  // Same owner cannot create a second distinct code, and another user cannot collide with customCode
  await request(`${basePath}/code`, {
    method: 'POST',
    token: inviter1,
    data: { code: 'KHAC-9999' },
    status: 409,
  });
  await request(`${basePath}/code`, {
    method: 'POST',
    token: bystander,
    data: { code: customCode },
    status: 409,
  });

  // 1) Ca tự giới thiệu (self-referral) -> bị chặn, 0 điểm
  const selfAttempt = await request(`${basePath}/apply`, {
    method: 'POST',
    token: inviter1,
    data: { code: customCode },
  });
  assert.equal(selfAttempt.outcome, 'self_referral');
  assert.equal(selfAttempt.referral, null);
  assert.equal(selfAttempt.invitedBy, null);

  // 2) Ca mã không tồn tại & ca mã quá hạn (seeded NOTI-HET-HAN + member code past expiresAt)
  const missingAttempt = await request(`${basePath}/apply`, {
    method: 'POST',
    token: invitee1,
    data: { code: 'NOTI-KHONGCO' },
  });
  assert.equal(missingAttempt.outcome, 'code_not_found');
  assert.equal(missingAttempt.invitedBy, null);

  const seededExpiredAttempt = await request(`${basePath}/apply`, {
    method: 'POST',
    token: invitee1,
    data: { code: 'NOTI-HET-HAN' },
  });
  assert.equal(seededExpiredAttempt.outcome, 'code_expired');
  assert.equal(seededExpiredAttempt.invitedBy, null);

  const shortMemberCode = `HETHAN-${randomUUID().slice(0, 5).toUpperCase()}`;
  await request(`${basePath}/code`, {
    method: 'POST',
    token: expiredCodeOwner,
    data: { code: shortMemberCode, expiresAt: '2026-12-05T09:30:00Z' },
  });
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-05T09:31:00Z' },
  });
  const memberExpiredAttempt = await request(`${basePath}/apply`, {
    method: 'POST',
    token: invitee1,
    data: { code: shortMemberCode },
  });
  assert.equal(memberExpiredAttempt.outcome, 'code_expired');
  assert.equal(memberExpiredAttempt.invitedBy, null);

  // 3) Đơn tạo TRƯỚC khi nhập mã giới thiệu sẽ không được tính tiến độ
  const preReferralOrder = await createMockOrder(invitee1, 'shopee', 'matched');

  // 4) Nhập mã hợp lệ song song trên 2 thiết bị -> đúng 1 Lượt giới thiệu
  const applyResults = await Promise.all([
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/apply`, {
        method: 'POST',
        token: invitee1,
        data: { code: `  ${customCode.toLowerCase()} ` },
      }),
    ),
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/apply`, {
        method: 'POST',
        token: invitee2,
        data: { code: customCode },
      }),
    ),
  ]);
  assert.equal(applyResults.filter((item) => item.outcome === 'applied').length, 1);
  assert.equal(applyResults.filter((item) => item.outcome === 'already_applied').length, 5);
  const referralId = applyResults[0].invitedBy.id;
  assert.equal(applyResults[0].invitedBy.ruleVersion, 1);
  assert.equal(applyResults[0].invitedBy.progressCount, 0);
  assert.equal(applyResults[0].invitedBy.targetOrders, 1);

  // Trying to apply a different code after already being referred returns already_referred
  const bystanderCodeRes = await request(`${basePath}/code`, {
    method: 'POST',
    token: bystander,
    data: {},
  });
  const secondCodeAttempt = await request(`${basePath}/apply`, {
    method: 'POST',
    token: invitee1,
    data: { code: bystanderCodeRes.myCode.code },
  });
  assert.equal(secondCodeAttempt.outcome, 'already_referred');
  assert.equal(secondCodeAttempt.invitedBy.code, customCode);

  // 5) Các ca đơn không đạt điều kiện:
  // 5a) Đơn tạo trước thời điểm nhập mã (dù được duyệt 120 điểm) -> order_before_referral
  await request(`/affiliate/orders/${preReferralOrder.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: invitee1,
    data: { scenario: 'approved' },
  });
  const afterPreOrder = await request(`${basePath}/order-events`, {
    method: 'POST',
    token: invitee1,
    data: { orderLineId: preReferralOrder.lines[0].id },
  });
  assert.equal(afterPreOrder.outcome, 'order_before_referral');
  assert.equal(afterPreOrder.invitedBy.progressCount, 0);
  assert.equal(afterPreOrder.invitedBy.state, 'in_progress');

  // 5b) Đơn đang chờ duyệt (pending) -> order_not_approved
  const pendingOrder = await createMockOrder(invitee1, 'shopee', 'matched');
  const pendingEval = await request(`${basePath}/order-events`, {
    method: 'POST',
    token: invitee1,
    data: { orderLineId: pendingOrder.lines[0].id },
  });
  assert.equal(pendingEval.outcome, 'order_not_approved');
  assert.equal(pendingEval.invitedBy.progressCount, 0);

  // 5c) Đơn bị từ chối điểm (rejected) -> order_not_approved, 0 điểm thưởng giới thiệu
  await request(`/affiliate/orders/${pendingOrder.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: invitee1,
    data: { scenario: 'rejected' },
  });
  const afterRejected = await request(basePath, { token: invitee1 });
  assert.equal(afterRejected.invitedBy.progressCount, 0);
  assert.equal(afterRejected.invitedBy.state, 'in_progress');
  assert.match(afterRejected.invitedBy.lastNote, /từ chối điểm/);

  // 5d) Đơn đã duyệt nhưng chưa đủ ngưỡng điểm (Lazada 80 < 100 điểm) -> insufficient_order
  const lowPointsOrder = await createMockOrder(invitee1, 'lazada', 'matched');
  await request(`/affiliate/orders/${lowPointsOrder.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: invitee1,
    data: { scenario: 'approved' },
  });
  const afterLowPoints = await request(basePath, { token: invitee1 });
  assert.equal(afterLowPoints.invitedBy.progressCount, 0);
  assert.equal(afterLowPoints.invitedBy.state, 'in_progress');
  assert.match(afterLowPoints.invitedBy.lastNote, /80\/100/);

  // 6) Đơn hợp lệ (Shopee khớp 2 dòng: 120 + 30 điểm) + kiểm chứng cộng đúng bên và ghi đúng 1 lần
  const qualifyingOrder = await createMockOrder(invitee1, 'shopee', 'matched-multi-line');
  assert.equal(qualifyingOrder.lines.length, 2);

  await request(`/affiliate/orders/${qualifyingOrder.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: invitee1,
    data: { scenario: 'approved' },
  });
  // Duyệt thêm dòng phụ thứ 2 của cùng đơn và gọi song song /order-events + duyệt thêm 1 đơn Shopee mới
  await request(`/affiliate/orders/${qualifyingOrder.lines[1].id}/mock-settlement`, {
    method: 'POST',
    token: invitee1,
    data: { scenario: 'approved' },
  });

  const replayOrderChecks = await Promise.all([
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/order-events`, {
        method: 'POST',
        token: invitee1,
        data: { orderLineId: qualifyingOrder.lines[0].id },
      }),
    ),
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/order-events`, {
        method: 'POST',
        token: invitee2,
        data: { orderLineId: qualifyingOrder.lines[1].id },
      }),
    ),
  ]);
  assert.ok(replayOrderChecks.every((item) => item.outcome === 'duplicate_event'));

  const extraOrder = await createMockOrder(invitee1, 'shopee', 'matched');
  await request(`/affiliate/orders/${extraOrder.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: invitee1,
    data: { scenario: 'approved' },
  });
  const afterExtra = await request(`${basePath}/order-events`, {
    method: 'POST',
    token: invitee1,
    data: { orderLineId: extraOrder.lines[0].id },
  });
  assert.equal(afterExtra.outcome, 'already_completed');

  // Kiểm tra trạng thái & Ví điểm của cả 3 tài khoản:
  // - Người giới thiệu nhận đúng 1 bút toán +50 điểm khả dụng (thể lệ v1)
  // - Người được giới thiệu nhận đúng 1 bút toán +30 điểm khả dụng (thể lệ v1)
  // - Tài khoản thứ ba (bystander) có 0 bút toán giới thiệu
  const [inviterStatus, inviteeStatus, inviterWallet, inviteeWallet, bystanderWallet] =
    await Promise.all([
      request(basePath, { token: inviter1 }),
      request(basePath, { token: invitee1 }),
      request('/account/points-wallet', { token: inviter1 }),
      request('/account/points-wallet', { token: invitee1 }),
      request('/account/points-wallet', { token: bystander }),
    ]);

  assert.equal(inviterStatus.myCode.completedReferrals, 1);
  assert.equal(inviterStatus.myCode.totalEarnedPoints, 50);
  assert.equal(inviterStatus.invitedReferrals.length, 1);
  assert.equal(inviterStatus.invitedReferrals[0].id, referralId);
  assert.equal(inviterStatus.invitedReferrals[0].state, 'completed');
  assert.equal(inviterStatus.invitedReferrals[0].inviterReward.points, 50);

  assert.equal(inviteeStatus.invitedBy.state, 'completed');
  assert.equal(inviteeStatus.invitedBy.progressCount, 1);
  assert.equal(inviteeStatus.invitedBy.inviteeReward.points, 30);

  const inviterRefEntries = inviterWallet.entries.filter(
    (entry) => entry.referralId === referralId,
  );
  const inviteeRefEntries = inviteeWallet.entries.filter(
    (entry) => entry.referralId === referralId,
  );
  const bystanderRefEntries = bystanderWallet.entries.filter(
    (entry) => Boolean(entry.referralRewardId),
  );

  assert.equal(inviterRefEntries.length, 1);
  assert.equal(inviterRefEntries[0].points, 50);
  assert.equal(inviterRefEntries[0].balance, 'available');
  assert.equal(inviterRefEntries[0].referralRole, 'inviter');
  assert.equal(inviterRefEntries[0].ruleVersion, 1);
  assert.equal(inviterWallet.balances.available, 50);

  assert.equal(inviteeRefEntries.length, 1);
  assert.equal(inviteeRefEntries[0].points, 30);
  assert.equal(inviteeRefEntries[0].balance, 'available');
  assert.equal(inviteeRefEntries[0].referralRole, 'invitee');
  assert.equal(inviteeRefEntries[0].ruleVersion, 1);
  // invitee earned: 120 (pre-order) + 80 (lazada) + 150 (multi-line shopee) + 120 (extra shopee) + 30 (referral) = 500
  assert.equal(inviteeWallet.balances.available, 500);

  assert.equal(bystanderRefEntries.length, 0);
});

test('Lượt giới thiệu khóa phiên bản thể lệ, xử lý quá hạn hoàn thành đơn và chỉ thưởng đúng bên đủ điều kiện theo từng phiên bản', async (t) => {
  const [inviterA, inviteeV1, inviteeV2, inviteeExpired, inviterC, inviteeV3, support] =
    await Promise.all([
      signIn(uniqueMember('v-inva')),
      signIn(uniqueMember('v-b1')),
      signIn(uniqueMember('v-b2')),
      signIn(uniqueMember('v-exp')),
      signIn(uniqueMember('v-invc')),
      signIn(uniqueMember('v-b3')),
      signIn('demo-support'),
    ]);

  t.after(async () => {
    await request('/loyalty/mock-clock', { method: 'POST', token: support, data: { at: null } });
    await request(`${basePath}/mock-rule`, { method: 'POST', token: support, data: { reset: true } });
  });

  await request(`${basePath}/mock-rule`, { method: 'POST', token: support, data: { reset: true } });
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-06T08:00:00Z' },
  });

  // Validation errors on mock-rule
  for (const badRule of [
    { timeZone: 'Invalid/Zone', minOrderPoints: 100, inviterRewardPoints: 50, inviteeRewardPoints: 30 },
    { timeZone: 'Asia/Ho_Chi_Minh', minOrderPoints: 100, inviterRewardPoints: 0, inviteeRewardPoints: 0 },
    { timeZone: 'Asia/Ho_Chi_Minh', minOrderPoints: 0, inviterRewardPoints: 50, inviteeRewardPoints: 30 },
    { timeZone: 'Asia/Ho_Chi_Minh', minOrderPoints: 100, completionHours: 0, inviterRewardPoints: 50, inviteeRewardPoints: 30 },
  ]) {
    await request(`${basePath}/mock-rule`, {
      method: 'POST',
      token: support,
      data: badRule,
      status: 400,
    });
  }

  const codeARes = await request(`${basePath}/code`, { method: 'POST', token: inviterA, data: {} });
  const codeA = codeARes.myCode.code;

  // 1) inviteeV1 nhập mã dưới thể lệ v1 (minOrderPoints=100, completionHours=168, inviter +50, invitee +30)
  const applyV1 = await request(`${basePath}/apply`, {
    method: 'POST',
    token: inviteeV1,
    data: { code: codeA },
  });
  assert.equal(applyV1.outcome, 'applied');
  assert.equal(applyV1.invitedBy.ruleVersion, 1);

  // 2) Phát hành thể lệ v2: CHỈ thưởng người giới thiệu (+80 điểm, người được giới thiệu 0 điểm),
  //    ngưỡng đơn giảm xuống 80 điểm, hạn hoàn thành 2 giờ, chiến dịch kết thúc lúc 12:00Z.
  const ruleV2Res = await request(`${basePath}/mock-rule`, {
    method: 'POST',
    token: support,
    data: {
      title: 'Giới thiệu bạn bè v2 - Thưởng người mời',
      timeZone: 'Asia/Ho_Chi_Minh',
      targetOrders: 1,
      minOrderPoints: 80,
      completionHours: 2,
      inviterRewardPoints: 80,
      inviteeRewardPoints: 0,
      maxReferralsPerInviter: 50,
      endsAt: '2026-12-06T12:00:00Z',
    },
  });
  assert.equal(ruleV2Res.rule.version, 2);

  // inviteeV2 và inviteeExpired nhập mã dưới thể lệ v2 (hạn 10:00Z)
  const applyV2 = await request(`${basePath}/apply`, {
    method: 'POST',
    token: inviteeV2,
    data: { code: codeA },
  });
  assert.equal(applyV2.outcome, 'applied');
  assert.equal(applyV2.invitedBy.ruleVersion, 2);
  assert.equal(applyV2.invitedBy.inviterRewardPoints, 80);
  assert.equal(applyV2.invitedBy.inviteeRewardPoints, 0);

  const applyExp = await request(`${basePath}/apply`, {
    method: 'POST',
    token: inviteeExpired,
    data: { code: codeA },
  });
  assert.equal(applyExp.outcome, 'applied');
  assert.equal(applyExp.invitedBy.ruleVersion, 2);

  // inviteeV2 hoàn thành đơn Lazada 80 điểm trước hạn 10:00Z -> đạt chuẩn v2!
  // Chỉ inviterA nhận +80 điểm, inviteeV2 nhận 0 điểm giới thiệu.
  const v2Order = await createMockOrder(inviteeV2, 'lazada', 'matched');
  await request(`/affiliate/orders/${v2Order.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: inviteeV2,
    data: { scenario: 'approved' },
  });
  const v2State = await request(basePath, { token: inviteeV2 });
  assert.equal(v2State.invitedBy.state, 'completed');
  assert.equal(v2State.invitedBy.inviteeReward, null);
  assert.equal(v2State.invitedBy.inviterRewarded, true);

  const v2InviteeWallet = await request('/account/points-wallet', { token: inviteeV2 });
  assert.equal(
    v2InviteeWallet.entries.filter((entry) => Boolean(entry.referralRewardId)).length,
    0,
  );
  assert.equal(v2InviteeWallet.balances.available, 80); // chỉ có 80 điểm của đơn Lazada

  // 3) Dời đồng hồ sang 10:05Z (quá hạn 2 giờ của inviteeExpired, nhưng vẫn trong hạn 168 giờ của inviteeV1)
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-06T10:05:00Z' },
  });

  // inviteeExpired đặt đơn Shopee 120 điểm sau khi đã quá hạn -> state = expired, 0 điểm thưởng cho cả 2 bên!
  const lateOrder = await createMockOrder(inviteeExpired, 'shopee', 'matched');
  await request(`/affiliate/orders/${lateOrder.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: inviteeExpired,
    data: { scenario: 'approved' },
  });
  const expState = await request(basePath, { token: inviteeExpired });
  assert.equal(expState.invitedBy.state, 'expired');
  assert.equal(expState.invitedBy.progressCount, 0);
  assert.equal(expState.invitedBy.inviteeReward, null);
  assert.equal(expState.invitedBy.inviterRewarded, false);

  // Trong khi đó inviteeV1 (đã khóa v1: minOrderPoints=100, hạn 168h) vẫn đang in_progress:
  // - Đơn Lazada 80 điểm KHÔNG đủ chuẩn v1 (dù v2 đã hạ xuống 80)
  const v1LowOrder = await createMockOrder(inviteeV1, 'lazada', 'matched');
  await request(`/affiliate/orders/${v1LowOrder.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: inviteeV1,
    data: { scenario: 'approved' },
  });
  const v1AfterLow = await request(basePath, { token: inviteeV1 });
  assert.equal(v1AfterLow.invitedBy.state, 'in_progress');
  assert.equal(v1AfterLow.invitedBy.progressCount, 0);
  assert.equal(v1AfterLow.invitedBy.ruleVersion, 1);

  // - Đơn Shopee 120 điểm hoàn thành theo đúng thể lệ v1 đã khóa (+50 cho inviterA, +30 cho inviteeV1)
  const v1GoodOrder = await createMockOrder(inviteeV1, 'shopee', 'matched');
  await request(`/affiliate/orders/${v1GoodOrder.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: inviteeV1,
    data: { scenario: 'approved' },
  });
  const v1Done = await request(basePath, { token: inviteeV1 });
  assert.equal(v1Done.invitedBy.state, 'completed');
  assert.equal(v1Done.invitedBy.ruleVersion, 1);
  assert.equal(v1Done.invitedBy.inviteeReward.points, 30);

  // Kiểm tra chiến dịch v2 quá hạn nhập mã lúc 12:01Z -> campaign_expired
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-06T12:01:00Z' },
  });
  const campaignExpiredAttempt = await request(`${basePath}/apply`, {
    method: 'POST',
    token: inviteeV3,
    data: { code: codeA },
  });
  assert.equal(campaignExpiredAttempt.outcome, 'campaign_expired');
  assert.equal(campaignExpiredAttempt.invitedBy, null);

  // 4) Phát hành thể lệ v3: CHỈ thưởng người được giới thiệu (+45 điểm, người giới thiệu 0 điểm)
  const ruleV3Res = await request(`${basePath}/mock-rule`, {
    method: 'POST',
    token: support,
    data: {
      title: 'Giới thiệu bạn bè v3 - Thưởng người nhận mã',
      timeZone: 'Asia/Ho_Chi_Minh',
      targetOrders: 1,
      minOrderPoints: 80,
      completionHours: 24,
      inviterRewardPoints: 0,
      inviteeRewardPoints: 45,
      maxReferralsPerInviter: 1,
    },
  });
  assert.equal(ruleV3Res.rule.version, 3);

  const codeCRes = await request(`${basePath}/code`, { method: 'POST', token: inviterC, data: {} });
  const applyV3 = await request(`${basePath}/apply`, {
    method: 'POST',
    token: inviteeV3,
    data: { code: codeCRes.myCode.code },
  });
  assert.equal(applyV3.outcome, 'applied');
  assert.equal(applyV3.invitedBy.ruleVersion, 3);

  // Kiểm tra giới hạn maxReferralsPerInviter = 1
  const overLimitMember = await signIn(uniqueMember('v-lim'));
  const limitAttempt = await request(`${basePath}/apply`, {
    method: 'POST',
    token: overLimitMember,
    data: { code: codeCRes.myCode.code },
  });
  assert.equal(limitAttempt.outcome, 'inviter_limit_reached');

  const v3Order = await createMockOrder(inviteeV3, 'lazada', 'matched');
  await request(`/affiliate/orders/${v3Order.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: inviteeV3,
    data: { scenario: 'approved' },
  });

  const [inviterAWallet, inviterCWallet, inviteeV3Wallet] = await Promise.all([
    request('/account/points-wallet', { token: inviterA }),
    request('/account/points-wallet', { token: inviterC }),
    request('/account/points-wallet', { token: inviteeV3 }),
  ]);

  // inviterA có đúng 2 bút toán thưởng: +80 (từ inviteeV2 ở v2) và +50 (từ inviteeV1 ở v1), 0 từ inviteeExpired = tổng 130 điểm
  const inviterARefEntries = inviterAWallet.entries.filter((entry) => Boolean(entry.referralRewardId));
  assert.equal(inviterARefEntries.length, 2);
  assert.equal(inviterAWallet.balances.available, 130);

  // inviterC dưới thể lệ v3 (inviterRewardPoints=0) không có bút toán thưởng nào
  assert.equal(inviterCWallet.entries.filter((entry) => Boolean(entry.referralRewardId)).length, 0);
  assert.equal(inviterCWallet.balances.available, 0);

  // inviteeV3 nhận đúng 1 bút toán +45 điểm giới thiệu (+ 80 điểm đơn Lazada = 125)
  const inviteeV3RefEntries = inviteeV3Wallet.entries.filter((entry) => Boolean(entry.referralRewardId));
  assert.equal(inviteeV3RefEntries.length, 1);
  assert.equal(inviteeV3RefEntries[0].points, 45);
  assert.equal(inviteeV3RefEntries[0].ruleVersion, 3);
  assert.equal(inviteeV3Wallet.balances.available, 125);
});

