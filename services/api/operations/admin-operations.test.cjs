const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const adminBase = '/admin/operations';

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
  const body = response.status === 204
    ? undefined
    : contentType.includes('application/json')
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

async function createAndApproveOrder(
  token,
  {
    marketplace = 'shopee',
    scenario = 'matched',
    shareOpenId,
    offerId,
  } = {},
) {
  const urls = {
    shopee: 'https://shopee.vn/product/1001/2001',
    lazada: 'https://www.lazada.vn/products/noti-tai-nghe-i2002.html',
    'tiktok-shop': 'https://www.tiktok.com/shop/pdp/noti-kem-chong-nang/2003',
  };
  const previewInput = offerId ? { offerId } : { url: urls[marketplace] };
  const { body: preview } = await request('/affiliate/preview', {
    method: 'POST',
    data: previewInput,
  });
  const { body: click } = await request('/affiliate/clicks', {
    method: 'POST',
    token,
    data: {
      ...previewInput,
      requestId: preview.requestId,
      expectedProductUrl: preview.productUrl,
      ...(shareOpenId ? { shareOpenId } : {}),
    },
    status: 201,
  });
  const { body: order } = await request(`/affiliate/clicks/${click.id}/mock-orders`, {
    method: 'POST',
    token,
    data: { scenario },
    status: 201,
  });
  const { body: wallet } = await request('/account/points-wallet', { token });
  const lines = wallet.orders.filter((entry) => entry.orderNumber === order.orderNumber);
  for (const line of lines) {
    await request(`/affiliate/orders/${line.id}/mock-settlement`, {
      method: 'POST',
      token,
      data: { scenario: 'approved' },
    });
  }
  return { orderNumber: order.orderNumber, lines };
}

test('Phân quyền Nhân sự vận hành (/admin/operations) tách biệt với khách, hỗ trợ, biên tập viên và phục vụ giao diện CSP an toàn', async (t) => {
  const html = await request(adminBase);
  assert.match(html.headers.get('content-type') ?? '', /text\/html/);
  assert.match(html.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  const js = await request(`${adminBase}/operations.js`);
  assert.match(js.headers.get('content-type') ?? '', /javascript/);
  const css = await request(`${adminBase}/operations.css`);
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

  t.after(async () => {
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: operator,
      data: { reset: true, clearTestArtifacts: true },
    });
  });

  // 1) Guest receives 401 on all administrative endpoints
  await request(`${adminBase}/overview`, { status: 401 });
  await request(`${adminBase}/notifications`, { status: 401 });
  await request(`${adminBase}/history`, { status: 401 });
  await request(`${adminBase}/rules/daily-missions/publish`, {
    method: 'POST',
    data: { note: 'Không phiên' },
    status: 401,
  });
  await request(`${adminBase}/notifications/config`, {
    method: 'PUT',
    data: { note: 'Không phiên' },
    status: 401,
  });
  await request(`${adminBase}/notifications/verify`, {
    method: 'POST',
    data: { dealId: 'thermos', priority: true, note: 'Không phiên' },
    status: 401,
  });
  await request(`${adminBase}/mock-clock`, {
    method: 'POST',
    data: { at: null },
    status: 401,
  });
  await request(`${adminBase}/mock-reset`, {
    method: 'POST',
    data: { reset: true },
    status: 401,
  });

  // 2) Customer, Support, and Editor all receive 403 Forbidden on /admin/operations/*
  for (const unauthorizedToken of [customerA.token, supportSession.token, editorSession.token]) {
    const denied = await request(`${adminBase}/overview`, { token: unauthorizedToken, status: 403 });
    assert.match(denied.body.message, /quyền cấu hình thể lệ và thông báo/);
    await request(`${adminBase}/notifications`, { token: unauthorizedToken, status: 403 });
    await request(`${adminBase}/history`, { token: unauthorizedToken, status: 403 });
    await request(`${adminBase}/rules/daily-missions/publish`, {
      method: 'POST',
      token: unauthorizedToken,
      data: { note: 'Thử xuất bản trái quyền' },
      status: 403,
    });
    await request(`${adminBase}/notifications/config`, {
      method: 'PUT',
      token: unauthorizedToken,
      data: {
        dispatchEnabled: false,
        deliveryPolicy: 'priority_only',
        allowedCategoryIds: ['home'],
        titlePrefix: '',
        note: 'Thử đổi cấu hình thông báo trái quyền',
      },
      status: 403,
    });
    await request(`${adminBase}/notifications/verify`, {
      method: 'POST',
      token: unauthorizedToken,
      data: { dealId: 'thermos', priority: true, note: 'Thử gửi push trái quyền' },
      status: 403,
    });
  }

  // 3) Operator still cannot access Editor (/admin/deals) or Support (/admin/reconciliation, /admin/moderation)
  await request('/admin/deals/offers', { token: operator, status: 403 });
  await request('/admin/reconciliation/orders', { token: operator, status: 403 });
  await request('/admin/moderation/queue', { token: operator, status: 403 });

  // 4) Overview exposes all 6 versioned programs and initial v1 push notification config
  const { body: overview } = await request(`${adminBase}/overview`, { token: operator });
  assert.deepEqual(
    overview.programs.map((program) => program.key),
    [
      'daily-missions',
      'friend-referrals',
      'deal-shares',
      'daily-checkin',
      'community-missions',
      'reward-events',
    ],
  );
  assert.equal(overview.notification.config.version, 1);
  assert.equal(overview.notification.config.dispatchEnabled, true);
  assert.equal(overview.notification.config.deliveryPolicy, 'respect_member_level');

  // 5) Validation rejects blank audit note, unknown program, and unapproved fortune bag mechanism
  await request(`${adminBase}/rules/unknown-program/publish`, {
    method: 'POST',
    token: operator,
    data: { note: 'Không tồn tại' },
    status: 404,
  });
  await request(`${adminBase}/notifications/config`, {
    method: 'PUT',
    token: operator,
    data: {
      dispatchEnabled: true,
      deliveryPolicy: 'respect_member_level',
      allowedCategoryIds: ['home'],
      titlePrefix: '',
      note: '   ',
    },
    status: 400,
  });
  await request(`${adminBase}/rules/reward-events/publish`, {
    method: 'POST',
    token: operator,
    data: {
      eventKey: 'tui-than-tai',
      enabled: true,
      title: 'Thử mở Túi Thần Tài',
      timeZone: 'Asia/Ho_Chi_Minh',
      turnsPerDay: 2,
      outcomes: [{ key: 'win_10', label: 'Thưởng 10 điểm', rewardPoints: 10, weight: 1 }],
      note: 'Thử mở Túi Thần Tài khi chưa đối chiếu cơ chế.',
    },
    status: 409,
  });
});

test('Xuất bản phiên bản thể lệ mới: lượt đã bắt đầu giữ đúng phiên bản thể lệ cũ, lượt mới áp dụng bản mới', async (t) => {
  const runTag = randomUUID().slice(0, 8);
  const [
    operatorSession,
    memberASession,
    memberBSession,
    inviterSession,
    inviteeV1Session,
    inviteeV2Session,
    shareBuyerV1Session,
    shareBuyerV2Session,
  ] = await Promise.all([
    signIn('demo-operator'),
    signIn(`demo-user-ops-a-${runTag}`),
    signIn(`demo-user-ops-b-${runTag}`),
    signIn(`demo-user-inv-${runTag}`),
    signIn(`demo-user-ref1-${runTag}`),
    signIn(`demo-user-ref2-${runTag}`),
    signIn(`demo-user-sh1-${runTag}`),
    signIn(`demo-user-sh2-${runTag}`),
  ]);
  const operator = operatorSession.token;
  const memberA = memberASession.token;
  const memberB = memberBSession.token;

  t.after(async () => {
    await request(`${adminBase}/mock-clock`, {
      method: 'POST',
      token: operator,
      data: { at: null },
    });
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: operator,
      data: { reset: true, clearTestArtifacts: true },
    });
  });

  await request(`${adminBase}/mock-reset`, {
    method: 'POST',
    token: operator,
    data: { reset: true, clearTestArtifacts: true },
  });
  await request(`${adminBase}/mock-clock`, {
    method: 'POST',
    token: operator,
    data: { at: '2026-12-09T03:00:00Z' },
  });

  // --- A. Nhiệm vụ hằng ngày (daily-missions) ---
  // Member A starts both daily missions under v1 (deal-explorer: 2 deals -> +20 pts; qualifying-order: >=100 pts -> +35 pts)
  const joinDealV1 = await request('/loyalty/missions/deal-explorer/join', {
    method: 'POST',
    token: memberA,
  });
  assert.equal(joinDealV1.body.participation.ruleVersion, 1);
  assert.equal(joinDealV1.body.participation.targetCount, 2);
  assert.equal(joinDealV1.body.participation.rewardPoints, 20);

  const joinOrderV1 = await request('/loyalty/missions/qualifying-order/join', {
    method: 'POST',
    token: memberA,
  });
  assert.equal(joinOrderV1.body.participation.ruleVersion, 1);
  assert.equal(joinOrderV1.body.participation.minOrderPoints, 100);
  assert.equal(joinOrderV1.body.participation.rewardPoints, 35);

  // Member A progresses 1/2 deal view before v2 is published
  const firstViewA = await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: memberA,
    data: { offerId: 'thermos' },
  });
  assert.equal(firstViewA.body.outcome, 'progressed');

  // Operator publishes daily-missions v2 (deal-explorer: 3 deals -> +45 pts; qualifying-order: >=150 pts -> +60 pts)
  const { body: publishedMissionsV2 } = await request(`${adminBase}/rules/daily-missions/publish`, {
    method: 'POST',
    token: operator,
    data: {
      title: 'Nhiệm vụ hằng ngày Khung Sale Đợt 2',
      timeZone: 'Asia/Ho_Chi_Minh',
      missions: [
        {
          key: 'deal-explorer',
          title: 'Khám phá 3 deal còn hạn (Đợt 2)',
          description: 'Mở xem chi tiết 3 deal khác nhau còn hiệu lực trong ngày chiến dịch.',
          eventKind: 'deal_view',
          targetCount: 3,
          minOrderPoints: 0,
          rewardPoints: 45,
        },
        {
          key: 'qualifying-order',
          title: 'Đơn mua từ 150 điểm (Đợt 2)',
          description: 'Có 1 đơn mua khớp lượt nhấp được sàn đối soát duyệt từ 150 điểm trở lên.',
          eventKind: 'qualifying_order',
          targetCount: 1,
          minOrderPoints: 150,
          rewardPoints: 60,
        },
      ],
      note: 'Nâng mục tiêu xem deal lên 3 lượt (+45 điểm) và ngưỡng đơn đủ chuẩn lên 150 điểm (+60 điểm).',
    },
    status: 201,
  });
  assert.equal(publishedMissionsV2.program.activeRule.version, 2);
  assert.equal(publishedMissionsV2.log.scope, 'rule');
  assert.equal(publishedMissionsV2.log.action, 'rule_published');
  assert.equal(publishedMissionsV2.log.previousVersion, 1);
  assert.equal(publishedMissionsV2.log.newVersion, 2);
  assert.equal(publishedMissionsV2.log.actorRole, 'operator');

  // Member A's status reflects active campaign v2 while keeping A's started participations locked to v1
  const statusAAfterPublish = await request('/loyalty/missions', { token: memberA });
  assert.equal(statusAAfterPublish.body.campaign.ruleVersion, 2);
  const aDealMission = statusAAfterPublish.body.missions.find((m) => m.missionKey === 'deal-explorer');
  assert.equal(aDealMission.ruleVersion, 1);
  assert.equal(aDealMission.ruleLocked, true);
  assert.equal(aDealMission.targetCount, 2);
  assert.equal(aDealMission.rewardPoints, 20);

  // Member B joins AFTER v2 is published -> locks v2 (3 deals -> +45 pts; >=150 pts -> +60 pts)
  const joinDealB = await request('/loyalty/missions/deal-explorer/join', {
    method: 'POST',
    token: memberB,
  });
  assert.equal(joinDealB.body.participation.ruleVersion, 2);
  assert.equal(joinDealB.body.participation.targetCount, 3);
  assert.equal(joinDealB.body.participation.rewardPoints, 45);

  const joinOrderB = await request('/loyalty/missions/qualifying-order/join', {
    method: 'POST',
    token: memberB,
  });
  assert.equal(joinOrderB.body.participation.ruleVersion, 2);
  assert.equal(joinOrderB.body.participation.minOrderPoints, 150);
  assert.equal(joinOrderB.body.participation.rewardPoints, 60);

  // Admin overview compares locked v1 participations against v2 participations
  const { body: overviewMid } = await request(`${adminBase}/overview`, { token: operator });
  const missionProgram = overviewMid.programs.find((p) => p.key === 'daily-missions');
  assert.ok(
    missionProgram.participations.some(
      (item) => item.ruleVersion === 1 && item.lockedToPreviousVersion === true,
    ),
  );
  assert.ok(
    missionProgram.participations.some(
      (item) => item.ruleVersion === 2 && item.lockedToPreviousVersion === false,
    ),
  );

  // Member A completes deal-explorer on the 2nd deal view (+20 pts, v1) and qualifying-order on a 120-pt order (+35 pts, v1)
  const secondViewA = await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: memberA,
    data: { offerId: 'earbuds' },
  });
  assert.equal(secondViewA.body.outcome, 'completed');
  assert.equal(secondViewA.body.updates[0].ruleVersion, 1);
  assert.equal(secondViewA.body.updates[0].awardedPoints, 20);

  await createAndApproveOrder(memberA, { marketplace: 'shopee', scenario: 'matched' }); // 120 pts >= 100 (v1)
  const walletA = (await request('/account/points-wallet', { token: memberA })).body;
  const missionEntriesA = walletA.entries.filter((entry) => Boolean(entry.missionParticipationId));
  assert.equal(missionEntriesA.length, 2);
  assert.deepEqual(
    missionEntriesA.map((entry) => entry.points).sort((x, y) => x - y),
    [20, 35],
  );
  assert.ok(
    missionEntriesA.every((entry) => entry.ruleVersion === 1 && /thể lệ v1/.test(entry.reason)),
  );

  // Member B under v2: 2 deal views -> only 2/3 (not completed until 3rd deal), and 120-pt order is insufficient (< 150)!
  await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: memberB,
    data: { offerId: 'thermos' },
  });
  const secondViewB = await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: memberB,
    data: { offerId: 'earbuds' },
  });
  assert.equal(secondViewB.body.outcome, 'progressed');
  assert.equal(secondViewB.body.updates[0].progressCount, 2);
  assert.equal(secondViewB.body.updates[0].targetCount, 3);

  const thirdViewB = await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: memberB,
    data: { offerId: 'sunscreen' },
  });
  assert.equal(thirdViewB.body.outcome, 'completed');
  assert.equal(thirdViewB.body.updates[0].ruleVersion, 2);
  assert.equal(thirdViewB.body.updates[0].awardedPoints, 45);

  const order120B = await createAndApproveOrder(memberB, { marketplace: 'shopee', scenario: 'matched' });
  const evalOrder120B = await request('/loyalty/missions/order-events', {
    method: 'POST',
    token: memberB,
    data: { orderLineId: order120B.lines[0].id },
  });
  assert.equal(evalOrder120B.body.outcome, 'insufficient_order');

  // --- B. Giới thiệu bạn bè (friend-referrals) ---
  const inviter = inviterSession.token;
  const inviteeV1 = inviteeV1Session.token;
  const inviteeV2 = inviteeV2Session.token;

  const { body: codeCreated } = await request('/loyalty/referrals/code', {
    method: 'POST',
    token: inviter,
    data: {},
  });
  const referralCode = codeCreated.myCode.code;

  // inviteeV1 applies referral code under v1 (min 100 pts, +50 inviter / +30 invitee)
  const appliedV1 = await request('/loyalty/referrals/apply', {
    method: 'POST',
    token: inviteeV1,
    data: { code: referralCode },
  });
  assert.equal(appliedV1.body.outcome, 'applied');
  assert.equal(appliedV1.body.referral.ruleVersion, 1);

  // Operator publishes friend-referrals v2 (min 150 pts, +85 inviter / +45 invitee)
  const { body: publishedRefV2 } = await request(`${adminBase}/rules/friend-referrals/publish`, {
    method: 'POST',
    token: operator,
    data: {
      title: 'Giới thiệu bạn bè Đợt 2',
      timeZone: 'Asia/Ho_Chi_Minh',
      targetOrders: 1,
      minOrderPoints: 150,
      completionHours: 168,
      inviterRewardPoints: 85,
      inviteeRewardPoints: 45,
      maxReferralsPerInviter: 50,
      note: 'Tăng ngưỡng đơn giới thiệu lên 150 điểm và thưởng +85/+45 điểm cho lượt mới.',
    },
    status: 201,
  });
  assert.equal(publishedRefV2.program.activeRule.version, 2);

  // inviteeV2 applies referral code AFTER v2 -> locks v2
  const appliedV2 = await request('/loyalty/referrals/apply', {
    method: 'POST',
    token: inviteeV2,
    data: { code: referralCode },
  });
  assert.equal(appliedV2.body.outcome, 'applied');
  assert.equal(appliedV2.body.referral.ruleVersion, 2);

  // inviteeV1 completes on a 120-pt order (>= 100 locked v1) -> +30 invitee, +50 inviter
  await createAndApproveOrder(inviteeV1, { marketplace: 'shopee', scenario: 'matched' });
  const refStateV1 = (await request('/loyalty/referrals', { token: inviteeV1 })).body;
  assert.equal(refStateV1.invitedBy.state, 'completed');
  assert.equal(refStateV1.invitedBy.ruleVersion, 1);
  assert.equal(refStateV1.invitedBy.inviteeReward.points, 30);

  // inviteeV2 with a 120-pt order stays in_progress (< 160 v2), then completes on multi-line order (> 160 pts) -> +45 invitee
  await createAndApproveOrder(inviteeV2, { marketplace: 'shopee', scenario: 'matched' });
  const refStateV2Mid = (await request('/loyalty/referrals', { token: inviteeV2 })).body;
  assert.equal(refStateV2Mid.invitedBy.state, 'in_progress');
  assert.equal(refStateV2Mid.invitedBy.ruleVersion, 2);

  await createAndApproveOrder(inviteeV2, { marketplace: 'shopee', scenario: 'matched-multi-line' });
  const refStateV2Done = (await request('/loyalty/referrals', { token: inviteeV2 })).body;
  assert.equal(refStateV2Done.invitedBy.state, 'completed');
  assert.equal(refStateV2Done.invitedBy.ruleVersion, 2);
  assert.equal(refStateV2Done.invitedBy.inviteeReward.points, 45);

  // --- C. Chia sẻ deal (deal-shares) & Sự kiện có thưởng (reward-events) ---
  const shareLink = (
    await request('/loyalty/deal-shares/links', {
      method: 'POST',
      token: memberA,
      data: { offerId: 'thermos' },
    })
  ).body.link;

  // Buyer 1 opens share link under v1 (min 100 pts, +40 sharer reward)
  const openV1 = (
    await request('/loyalty/deal-shares/open', {
      method: 'POST',
      token: shareBuyerV1Session.token,
      data: { codeOrUrl: shareLink.code },
    })
  ).body.open;
  assert.equal(openV1.ruleVersion, 1);

  // Operator publishes deal-shares v2 (min 180 pts, +75 sharer reward)
  const { body: publishedSharesV2 } = await request(`${adminBase}/rules/deal-shares/publish`, {
    method: 'POST',
    token: operator,
    data: {
      campaignKey: 'bang-vang-dot-1',
      title: 'Bảng vàng chia sẻ deal Đợt 1 (Cập nhật v2)',
      description: 'Thể lệ chia sẻ deal v2 nâng thưởng 75 điểm cho đơn từ 180 điểm.',
      enabled: true,
      timeZone: 'Asia/Ho_Chi_Minh',
      minOrderPoints: 180,
      sharerRewardPoints: 75,
      attributionHours: 72,
      maxRewardedOrdersPerSharer: 50,
      note: 'Xuất bản thể lệ chia sẻ deal v2 (đơn >= 180 điểm, thưởng +75 điểm).',
    },
    status: 201,
  });
  assert.equal(publishedSharesV2.program.activeRule.version, 2);

  // Buyer 2 opens share link AFTER v2 -> locks v2
  const openV2 = (
    await request('/loyalty/deal-shares/open', {
      method: 'POST',
      token: shareBuyerV2Session.token,
      data: { codeOrUrl: shareLink.code },
    })
  ).body.open;
  assert.equal(openV2.ruleVersion, 2);

  // Buyer 1's 120-pt order qualifies under locked v1 (+40 pts), whereas Buyer 2's 120-pt order is insufficient (< 180 v2)
  await createAndApproveOrder(shareBuyerV1Session.token, {
    offerId: 'thermos',
    shareOpenId: openV1.id,
    scenario: 'matched',
  });
  await createAndApproveOrder(shareBuyerV2Session.token, {
    offerId: 'thermos',
    shareOpenId: openV2.id,
    scenario: 'matched',
  });

  const shareStatusA = (await request('/loyalty/deal-shares', { token: memberA })).body;
  const orderFromV1 = shareStatusA.mySharedOrders.find((o) => o.ruleVersion === 1);
  const orderFromV2 = shareStatusA.mySharedOrders.find((o) => o.ruleVersion === 2);
  assert.equal(orderFromV1.state, 'qualified');
  assert.equal(orderFromV1.awardedPoints, 40);
  assert.equal(orderFromV2.state, 'insufficient_order');
  assert.equal(orderFromV2.awardedPoints, 0);

  // Reward events: play Turn 1 under v1 (+15 pts), publish v2 (+50 pts, 3 turns/day), replay Turn 1 keeps v1, Turn 2 uses v2
  const playReq1 = randomUUID();
  const play1 = (
    await request('/loyalty/reward-events/vong-quay-san-sale-mau/play', {
      method: 'POST',
      token: memberA,
      data: { requestId: playReq1, mockOutcome: 'bonus_15' },
    })
  ).body;
  assert.equal(play1.play.ruleVersion, 1);
  assert.equal(play1.play.rewardPoints, 15);

  const { body: publishedEventV2 } = await request(`${adminBase}/rules/reward-events/publish`, {
    method: 'POST',
    token: operator,
    data: {
      eventKey: 'vong-quay-san-sale-mau',
      enabled: true,
      title: 'Thể lệ mẫu vòng quay v2',
      timeZone: 'Asia/Ho_Chi_Minh',
      turnsPerDay: 3,
      outcomes: [
        { key: 'bonus_50', label: 'Giải đặc biệt 50 điểm khả dụng', rewardPoints: 50, weight: 3 },
        { key: 'good_luck', label: 'Chúc may mắn lần sau', rewardPoints: 0, weight: 1 },
      ],
      note: 'Xuất bản thể lệ mẫu vòng quay v2 (3 lượt/ngày, giải 50 điểm).',
    },
    status: 201,
  });
  assert.equal(publishedEventV2.program.activeRule.version, 2);

  const replayedPlay1 = (
    await request('/loyalty/reward-events/vong-quay-san-sale-mau/play', {
      method: 'POST',
      token: memberA,
      data: { requestId: playReq1, mockOutcome: 'bonus_15' },
    })
  ).body;
  assert.equal(replayedPlay1.outcome, 'replayed');
  assert.equal(replayedPlay1.play.ruleVersion, 1);
  assert.equal(replayedPlay1.play.rewardPoints, 15);

  const play2 = (
    await request('/loyalty/reward-events/vong-quay-san-sale-mau/play', {
      method: 'POST',
      token: memberA,
      data: { requestId: randomUUID(), mockOutcome: 'bonus_50' },
    })
  ).body;
  assert.equal(play2.outcome, 'played');
  assert.equal(play2.play.ruleVersion, 2);
  assert.equal(play2.play.maxTurns, 3);
  assert.equal(play2.play.rewardPoints, 50);

  // --- D. Điểm danh & Hạng (daily-checkin) & Nhiệm vụ cộng đồng (community-missions) ---
  const checkInDay1 = (
    await request('/loyalty/check-in', {
      method: 'POST',
      token: memberB,
    })
  ).body;
  assert.equal(checkInDay1.checkIn.ruleVersion, 1);
  assert.equal(checkInDay1.checkIn.basePoints, 10);

  const { body: publishedCheckInV2 } = await request(`${adminBase}/rules/daily-checkin/publish`, {
    method: 'POST',
    token: operator,
    data: {
      title: 'Điểm danh tuần Đợt 2',
      timeZone: 'Asia/Ho_Chi_Minh',
      dailyPoints: [25, 30, 35, 40, 45, 50, 80],
      tiers: [
        {
          key: 'bronze',
          name: 'Đồng',
          minPoints: 0,
          bonusPoints: 0,
          benefits: 'Nhận điểm mốc ngày cơ bản.',
        },
        {
          key: 'silver',
          name: 'Bạc',
          minPoints: 100,
          bonusPoints: 10,
          benefits: 'Cộng thêm 10 điểm mỗi ngày điểm danh.',
        },
      ],
      note: 'Xuất bản thể lệ điểm danh v2 tăng điểm 7 mốc ngày.',
    },
    status: 201,
  });
  assert.equal(publishedCheckInV2.program.activeRule.version, 2);

  // Community missions: claim under v1 (+45 pts), publish v2 (memberRewardPoints: 55), new mission locks v2 (+55 pts)
  const seededShopeeMissionId = '0195f000-0000-7000-8000-000000000101';
  const claimedCommV1 = (
    await request(`/loyalty/community-missions/${seededShopeeMissionId}/claim`, {
      method: 'POST',
      token: memberA,
    })
  ).body.claim;
  assert.equal(claimedCommV1.ruleVersion, 1);
  assert.equal(claimedCommV1.rewardPoints, 45);

  const { body: publishedCommV2 } = await request(`${adminBase}/rules/community-missions/publish`, {
    method: 'POST',
    token: operator,
    data: {
      title: 'Nhiệm vụ cộng đồng Đợt 2',
      timeZone: 'Asia/Ho_Chi_Minh',
      allowMemberCreate: true,
      memberRewardPoints: 55,
      maxClaimsLimit: 30,
      supplementHours: 36,
      note: 'Xuất bản thể lệ nhiệm vụ cộng đồng v2 (+55 điểm cho nhiệm vụ thành viên mới).',
    },
    status: 201,
  });
  assert.equal(publishedCommV2.program.activeRule.version, 2);

  const stillLockedCommV1 = (
    await request(`/loyalty/community-missions/claims/${claimedCommV1.id}`, {
      token: memberA,
    })
  ).body;
  assert.equal(stillLockedCommV1.ruleVersion, 1);
  assert.equal(stillLockedCommV1.rewardPoints, 45);

  const newMissionV2 = (
    await request('/loyalty/community-missions', {
      method: 'POST',
      token: memberB,
      data: {
        requestId: randomUUID(),
        title: 'Xác minh ưu đãi khung giờ mới v2',
        description: 'Kiểm tra nhiệm vụ mới tạo áp dụng mức thưởng v2 (+55 điểm).',
        requirements: 'Ảnh chụp màn hình áp mã giảm giá.',
        durationHours: 24,
      },
      status: 201,
    })
  ).body.mission;
  assert.equal(newMissionV2.ruleVersion, 2);
  assert.equal(newMissionV2.rewardPoints, 55);

  // Advance clock to next campaign day -> Day 1 check-in milestone stays locked at v1 (10 base), Day 2 uses v2 (30 base)
  await request(`${adminBase}/mock-clock`, {
    method: 'POST',
    token: operator,
    data: { at: '2026-12-10T03:00:00Z' },
  });
  const checkInDay2 = (
    await request('/loyalty/check-in', {
      method: 'POST',
      token: memberB,
    })
  ).body;
  assert.equal(checkInDay2.checkIn.ruleVersion, 2);
  assert.equal(checkInDay2.checkIn.basePoints, 30);
  const day1Milestone = checkInDay2.milestones.find((m) => m.dayNumber === 1);
  assert.equal(day1Milestone.ruleVersion, 1);
  assert.equal(day1Milestone.basePoints, 10);
});

test('Cập nhật cấu hình gửi thông báo local và xác minh qua Mock Push Provider cùng nhật ký quản trị', async (t) => {
  const [operatorSession, memberASession, memberBSession, memberCSession] = await Promise.all([
    signIn('demo-operator'),
    signIn('demo-a'),
    signIn('demo-b'),
    signIn('demo-c'),
  ]);
  const operator = operatorSession.token;
  const memberA = memberASession.token;
  const memberB = memberBSession.token;
  const memberC = memberCSession.token;

  const initialA = (await request('/account/notifications/settings', { token: memberA })).body;
  const initialB = (await request('/account/notifications/settings', { token: memberB })).body;

  t.after(async () => {
    await request('/account/notifications/settings', {
      method: 'PUT',
      token: memberA,
      data: {
        enabled: initialA.enabled,
        level: initialA.level,
        categoryIds: initialA.categories.filter((c) => c.followed).map((c) => c.id),
      },
    });
    await request('/account/notifications/settings', {
      method: 'PUT',
      token: memberB,
      data: {
        enabled: initialB.enabled,
        level: initialB.level,
        categoryIds: initialB.categories.filter((c) => c.followed).map((c) => c.id),
      },
    });
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: operator,
      data: { reset: true, clearTestArtifacts: true },
    });
  });

  await request(`${adminBase}/mock-reset`, {
    method: 'POST',
    token: operator,
    data: { reset: true, clearTestArtifacts: true },
  });

  // Member A: priority-only on home & tech; Member B: all deals on home & tech; Member C: seeded all deals on home & tech
  await request('/account/notifications/settings', {
    method: 'PUT',
    token: memberA,
    data: { enabled: true, level: 'priority', categoryIds: ['home', 'tech'] },
  });
  await request('/account/notifications/settings', {
    method: 'PUT',
    token: memberB,
    data: { enabled: true, level: 'all', categoryIds: ['home', 'tech'] },
  });
  const settingsC = (await request('/account/notifications/settings', { token: memberC })).body;
  assert.equal(settingsC.enabled, true);
  assert.equal(settingsC.level, 'all');

  // 1) Operator updates push dispatch config to v2: priority_only, allowedCategoryIds=['home'], titlePrefix='[Canh sale]'
  const { body: updatedV2 } = await request(`${adminBase}/notifications/config`, {
    method: 'PUT',
    token: operator,
    data: {
      dispatchEnabled: true,
      deliveryPolicy: 'priority_only',
      allowedCategoryIds: ['home'],
      titlePrefix: '[Canh sale]',
      note: 'Chỉ phát thông báo deal nổi bật ngành Nhà cửa kèm nhãn [Canh sale].',
    },
  });
  assert.equal(updatedV2.config.version, 2);
  assert.equal(updatedV2.config.deliveryPolicy, 'priority_only');
  assert.deepEqual(updatedV2.config.allowedCategoryIds, ['home']);
  assert.equal(updatedV2.config.titlePrefix, '[Canh sale]');
  assert.equal(updatedV2.log.action, 'notification_config_updated');
  assert.equal(updatedV2.log.previousVersion, 1);
  assert.equal(updatedV2.log.newVersion, 2);

  // 2a) Verify non-priority deal in 'home' -> suppressed by priority_only policy (0 deliveries even for Member B & C with level='all')
  const nonPriorityEventId = randomUUID();
  const { body: verifyNonPriority } = await request(`${adminBase}/notifications/verify`, {
    method: 'POST',
    token: operator,
    data: {
      eventId: nonPriorityEventId,
      dealId: 'thermos',
      priority: false,
      note: 'Kiểm tra chặn deal không nổi bật khi cấu hình priority_only.',
    },
  });
  assert.equal(verifyNonPriority.verification.outcome, 'published');
  assert.equal(verifyNonPriority.verification.configVersion, 2);
  assert.equal(verifyNonPriority.verification.suppressionReason, 'non_priority_filtered');
  assert.equal(verifyNonPriority.verification.deliveredCount, 0);

  // 2b) Verify priority deal in 'tech' ('earbuds') -> suppressed by allowedCategoryIds=['home']
  const excludedCatEventId = randomUUID();
  const { body: verifyExcludedCat } = await request(`${adminBase}/notifications/verify`, {
    method: 'POST',
    token: operator,
    data: {
      eventId: excludedCatEventId,
      dealId: 'earbuds',
      priority: true,
      note: 'Kiểm tra chặn danh mục Công nghệ đang tắt trên cấu hình quản trị.',
    },
  });
  assert.equal(verifyExcludedCat.verification.outcome, 'published');
  assert.equal(verifyExcludedCat.verification.suppressionReason, 'category_filtered');
  assert.equal(verifyExcludedCat.verification.deliveredCount, 0);

  // 2c) Verify priority deal in 'home' ('thermos') -> delivered to A, B, and C with '[Canh sale] Bình giữ nhiệt'!
  const allowedEventId = randomUUID();
  const { body: verifyAllowed } = await request(`${adminBase}/notifications/verify`, {
    method: 'POST',
    token: operator,
    data: {
      eventId: allowedEventId,
      dealId: 'thermos',
      priority: true,
      note: 'Kiểm tra phát thành công deal nổi bật Nhà cửa qua Mock Push Provider.',
    },
  });
  assert.equal(verifyAllowed.verification.outcome, 'published');
  assert.equal(verifyAllowed.verification.suppressionReason, null);
  assert.equal(verifyAllowed.verification.formattedTitle, '[Canh sale] Bình giữ nhiệt');
  assert.ok(verifyAllowed.verification.deliveredCount >= 3);
  assert.equal(verifyAllowed.log.action, 'push_test_dispatched');

  // Replaying same eventId returns duplicate without double delivery
  const { body: replayedVerify } = await request(`${adminBase}/notifications/verify`, {
    method: 'POST',
    token: operator,
    data: {
      eventId: allowedEventId,
      dealId: 'thermos',
      priority: true,
      note: 'Phát lại cùng mã sự kiện để xác nhận idempotency.',
    },
  });
  assert.equal(replayedVerify.verification.outcome, 'duplicate');

  for (const memberToken of [memberA, memberB, memberC]) {
    const inbox = (await request('/account/notifications', { token: memberToken })).body.notifications;
    assert.equal(inbox.some((n) => n.id === nonPriorityEventId), false);
    assert.equal(inbox.some((n) => n.id === excludedCatEventId), false);
    const delivered = inbox.filter((n) => n.id === allowedEventId);
    assert.equal(delivered.length, 1);
    assert.equal(delivered[0].title, '[Canh sale] Bình giữ nhiệt');
    assert.equal(delivered[0].configVersion, 2);
  }

  // 3) Operator disables dispatch globally (v3: dispatchEnabled = false) -> blocks both admin verify & app mock-events
  const { body: updatedV3 } = await request(`${adminBase}/notifications/config`, {
    method: 'PUT',
    token: operator,
    data: {
      dispatchEnabled: false,
      deliveryPolicy: 'priority_only',
      allowedCategoryIds: ['home'],
      titlePrefix: '[Canh sale]',
      note: 'Tạm dừng toàn cục kênh gửi thông báo Deal Feed.',
    },
  });
  assert.equal(updatedV3.config.version, 3);
  assert.equal(updatedV3.config.dispatchEnabled, false);

  const disabledEventId = randomUUID();
  const { body: verifyDisabled } = await request(`${adminBase}/notifications/verify`, {
    method: 'POST',
    token: operator,
    data: {
      eventId: disabledEventId,
      dealId: 'thermos',
      priority: true,
      note: 'Xác minh không phát thông báo khi công tắc toàn cục đang tắt.',
    },
  });
  assert.equal(verifyDisabled.verification.suppressionReason, 'dispatch_disabled');
  assert.equal(verifyDisabled.verification.deliveredCount, 0);

  const appDisabledEventId = randomUUID();
  const { body: appBlocked } = await request('/account/notifications/mock-events', {
    method: 'POST',
    token: memberA,
    data: { eventId: appDisabledEventId, dealId: 'thermos', priority: true },
  });
  assert.equal(appBlocked.outcome, 'published');
  assert.equal(appBlocked.delivery, null);
  assert.equal(appBlocked.suppressionReason, 'dispatch_disabled');

  // 4) Audit log records all configuration updates and Mock Push Provider verifications
  const { body: notifHistory } = await request(
    `${adminBase}/history?scope=notification`,
    { token: operator },
  );
  assert.ok(notifHistory.logs.length >= 6);
  assert.ok(notifHistory.logs.every((entry) => entry.actorRole === 'operator'));
  assert.ok(notifHistory.logs.every((entry) => entry.actorName === 'Vận hành mẫu'));
  assert.ok(
    notifHistory.logs.some(
      (entry) => entry.action === 'notification_config_updated' && entry.newVersion === 3,
    ),
  );
  assert.ok(
    notifHistory.logs.some(
      (entry) =>
        entry.action === 'push_test_dispatched' &&
        entry.snapshot?.eventId === allowedEventId &&
        entry.snapshot?.suppressionReason === null,
    ),
  );
});
