const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';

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
  return { orderNumber: order.orderNumber, lines };
}

test('lượt tham gia nhiệm vụ xem deal xử lý đủ, chưa đủ, hết hạn và chống cộng trùng sự kiện đủ chuẩn', async (t) => {
  await request('/loyalty/missions', { status: 401 });
  await request('/loyalty/missions/deal-explorer/join', { method: 'POST', status: 401 });
  await request('/loyalty/missions/deal-views', { method: 'POST', data: { offerId: 'thermos' }, status: 401 });
  await request('/loyalty/missions/order-events', { method: 'POST', data: { orderLineId: randomUUID() }, status: 401 });
  await request('/loyalty/missions/mock-rule', { method: 'POST', data: { reset: true }, status: 401 });

  const [device1, device2, support] = await Promise.all([
    signIn('demo-a'),
    signIn('demo-a'),
    signIn('demo-support'),
  ]);

  t.after(async () => {
    await request('/loyalty/mock-clock', { method: 'POST', token: support, data: { at: null } });
    await request('/loyalty/missions/mock-rule', { method: 'POST', token: support, data: { reset: true } });
  });

  await request('/loyalty/missions/mock-rule', { method: 'POST', token: support, data: { reset: true } });
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-05T10:00:00Z' },
  });

  const walletStart = await request('/account/points-wallet', { token: device1 });

  // Before joining, viewing a deal does not start progress or grant points.
  const beforeJoinView = await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: device1,
    data: { offerId: 'thermos' },
  });
  assert.equal(beforeJoinView.outcome, 'not_joined');
  assert.equal(beforeJoinView.hasDealMissionToday, false);

  const initial = await request('/loyalty/missions', { token: device1 });
  assert.equal(initial.campaign.today, '2026-12-05');
  assert.equal(initial.campaign.ruleVersion, 1);
  const dealMissionInitial = initial.missions.find((m) => m.missionKey === 'deal-explorer');
  assert.equal(dealMissionInitial.state, 'not_started');
  assert.equal(dealMissionInitial.targetCount, 2);
  assert.equal(dealMissionInitial.rewardPoints, 20);

  // Concurrent join across 2 devices creates exactly 1 participation.
  const parallelJoins = await Promise.all([
    ...Array.from({ length: 4 }, () =>
      request('/loyalty/missions/deal-explorer/join', { method: 'POST', token: device1 }),
    ),
    ...Array.from({ length: 4 }, () =>
      request('/loyalty/missions/deal-explorer/join', { method: 'POST', token: device2 }),
    ),
  ]);
  assert.equal(parallelJoins.filter((r) => r.outcome === 'joined').length, 1);
  assert.equal(parallelJoins.filter((r) => r.outcome === 'already_joined').length, 7);
  const day1ParticipationId = parallelJoins[0].participation.id;
  assert.ok(parallelJoins.every((r) => r.participation.id === day1ParticipationId));

  // Voucher and expired/hidden deals do not advance deal-view progress.
  const voucherAttempt = await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: device1,
    data: { offerId: 'home-20k' },
  });
  assert.equal(voucherAttempt.outcome, 'not_a_deal');
  assert.equal(voucherAttempt.updates[0].progressCount, 0);

  const expiredDealAttempt = await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: device1,
    data: { offerId: 'tote' },
  });
  assert.equal(expiredDealAttempt.outcome, 'offer_expired');
  assert.equal(expiredDealAttempt.updates[0].progressCount, 0);

  await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: device1,
    data: { offerId: 'hidden-deal' },
    status: 404,
  });

  // Viewing the first qualifying deal concurrently across devices advances to 1/2 (insufficient) once.
  const firstDealAttempts = await Promise.all([
    ...Array.from({ length: 3 }, () =>
      request('/loyalty/missions/deal-views', {
        method: 'POST',
        token: device1,
        data: { offerId: 'thermos' },
      }),
    ),
    ...Array.from({ length: 3 }, () =>
      request('/loyalty/missions/deal-views', {
        method: 'POST',
        token: device2,
        data: { offerId: 'thermos' },
      }),
    ),
  ]);
  assert.equal(firstDealAttempts.filter((r) => r.outcome === 'progressed').length, 1);
  assert.equal(firstDealAttempts.filter((r) => r.outcome === 'duplicate_event').length, 5);

  const midDayState = await request('/loyalty/missions', { token: device2 });
  const day1InProgress = midDayState.missions.find((m) => m.missionKey === 'deal-explorer');
  assert.equal(day1InProgress.state, 'in_progress');
  assert.equal(day1InProgress.progressCount, 1);
  assert.equal(day1InProgress.remainingCount, 1);
  assert.deepEqual(day1InProgress.recordedEvents, ['Bình giữ nhiệt']);

  const walletMidDay = await request('/account/points-wallet', { token: device1 });
  assert.equal(walletMidDay.balances.available, walletStart.balances.available);

  // Crossing midnight in Asia/Ho_Chi_Minh (2026-12-05T17:00:05Z -> 2026-12-06 00:00:05+07)
  // expires the incomplete 1/2 participation without awarding points.
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-05T17:00:05Z' },
  });

  const day2Initial = await request('/loyalty/missions', { token: device1 });
  assert.equal(day2Initial.campaign.today, '2026-12-06');
  const expiredRecord = day2Initial.history.find((h) => h.id === day1ParticipationId);
  assert.ok(expiredRecord);
  assert.equal(expiredRecord.state, 'expired');
  assert.equal(expiredRecord.progressCount, 1);
  assert.equal(expiredRecord.targetCount, 2);
  assert.equal(expiredRecord.ledgerEntryId, null);

  // Late event targeting yesterday's expired participation cannot advance progress or award points.
  const lateEvent = await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: device1,
    data: { offerId: 'earbuds', participationId: day1ParticipationId },
  });
  assert.equal(lateEvent.outcome, 'expired');
  assert.equal(lateEvent.updates[0].progressCount, 1);
  assert.equal(lateEvent.updates[0].awardedPoints, 0);

  // Join on 2026-12-06 and complete 2/2 deals; duplicate & 3rd deal do not exceed target or reward.
  const day2Joined = await request('/loyalty/missions/deal-explorer/join', {
    method: 'POST',
    token: device1,
  });
  assert.equal(day2Joined.outcome, 'joined');
  const day2ParticipationId = day2Joined.participation.id;

  const day2First = await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: device1,
    data: { offerId: 'thermos' },
  });
  assert.equal(day2First.outcome, 'progressed');
  assert.equal(day2First.updates[0].progressCount, 1);

  const day2SecondParallel = await Promise.all([
    ...Array.from({ length: 4 }, () =>
      request('/loyalty/missions/deal-views', {
        method: 'POST',
        token: device1,
        data: { offerId: 'earbuds' },
      }),
    ),
    ...Array.from({ length: 4 }, () =>
      request('/loyalty/missions/deal-views', {
        method: 'POST',
        token: device2,
        data: { offerId: 'earbuds' },
      }),
    ),
  ]);
  assert.equal(day2SecondParallel.filter((r) => r.outcome === 'completed').length, 1);
  const [completedWinner] = day2SecondParallel.filter((r) => r.outcome === 'completed');
  assert.equal(completedWinner.updates[0].awardedPoints, 20);
  assert.equal(completedWinner.updates[0].progressCount, 2);
  assert.ok(completedWinner.updates[0].ledgerEntryId);

  // Viewing a 3rd active deal after completion keeps progress at 2/2 and awards 0 extra points.
  const extraDeal = await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: device1,
    data: { offerId: 'sunscreen' },
  });
  assert.equal(extraDeal.outcome, 'already_completed');
  assert.equal(extraDeal.updates[0].progressCount, 2);
  assert.equal(extraDeal.updates[0].awardedPoints, 0);

  const walletEnd = await request('/account/points-wallet', { token: device1 });
  assert.equal(walletEnd.balances.available, walletStart.balances.available + 20);
  const missionEntries = walletEnd.entries.filter(
    (entry) => entry.missionParticipationId === day2ParticipationId,
  );
  assert.equal(missionEntries.length, 1);
  assert.equal(missionEntries[0].points, 20);
  assert.equal(missionEntries[0].missionTitle, 'Nhiệm vụ 2026-12-06 · Khám phá 2 deal còn hạn');
  assert.equal(missionEntries[0].ruleVersion, 1);
  assert.match(missionEntries[0].reason, /Khám phá 2 deal còn hạn \(2\/2, thể lệ v1\)/);
});

test('đơn mua đủ chuẩn, đơn chưa đủ chuẩn, sự kiện lặp và thay đổi phiên bản thể lệ giữ đúng lịch sử', async (t) => {
  const [memberB, support] = await Promise.all([
    signIn('demo-b'),
    signIn('demo-support'),
  ]);

  t.after(async () => {
    await request('/loyalty/mock-clock', { method: 'POST', token: support, data: { at: null } });
    await request('/loyalty/missions/mock-rule', { method: 'POST', token: support, data: { reset: true } });
  });

  await request('/loyalty/missions/mock-rule', { method: 'POST', token: support, data: { reset: true } });
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-08T03:00:00Z' },
  });

  const walletBefore = await request('/account/points-wallet', { token: memberB });

  // Join qualifying-order under v1 (targetCount: 1, minOrderPoints: 100, rewardPoints: 35),
  // leaving deal-explorer unstarted on 2026-12-08.
  const joinedOrderV1 = await request('/loyalty/missions/qualifying-order/join', {
    method: 'POST',
    token: memberB,
  });
  assert.equal(joinedOrderV1.outcome, 'joined');
  assert.equal(joinedOrderV1.participation.ruleVersion, 1);
  assert.equal(joinedOrderV1.participation.minOrderPoints, 100);
  assert.equal(joinedOrderV1.participation.rewardPoints, 35);
  const v1OrderParticipationId = joinedOrderV1.participation.id;

  // 1) Unmatched order does not attribute or advance progress.
  await createMockOrder(memberB, 'shopee', 'unmatched');

  // 2) Pending Lazada order (80 points) is not yet approved -> order_not_approved.
  const lazadaOrder1 = await createMockOrder(memberB, 'lazada', 'matched');
  const pendingAttempt = await request('/loyalty/missions/order-events', {
    method: 'POST',
    token: memberB,
    data: { orderLineId: lazadaOrder1.lines[0].id },
  });
  assert.equal(pendingAttempt.outcome, 'order_not_approved');
  assert.equal(pendingAttempt.updates[0].progressCount, 0);

  // 3) Settling Lazada order as approved yields 80 points (< 100 v1 threshold) -> insufficient_order.
  await request(`/affiliate/orders/${lazadaOrder1.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: memberB,
    data: { scenario: 'approved' },
  });
  const insufficientAttempt = await request('/loyalty/missions/order-events', {
    method: 'POST',
    token: memberB,
    data: { orderLineId: lazadaOrder1.lines[0].id },
  });
  assert.equal(insufficientAttempt.outcome, 'insufficient_order');
  assert.equal(insufficientAttempt.updates[0].progressCount, 0);

  // 4) Rejected Shopee order -> order_not_approved.
  const rejectedOrder = await createMockOrder(memberB, 'shopee', 'matched');
  await request(`/affiliate/orders/${rejectedOrder.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: memberB,
    data: { scenario: 'rejected' },
  });
  const rejectedAttempt = await request('/loyalty/missions/order-events', {
    method: 'POST',
    token: memberB,
    data: { orderLineId: rejectedOrder.lines[0].id },
  });
  assert.equal(rejectedAttempt.outcome, 'order_not_approved');

  // Permission & validation checks for POST /loyalty/missions/mock-rule.
  await request('/loyalty/missions/mock-rule', {
    method: 'POST',
    token: memberB,
    data: { reset: true },
    status: 403,
  });
  for (const invalid of [
    { timeZone: 'Bad/Zone', missions: [{ key: 'm1', title: 'A', description: 'B', eventKind: 'deal_view', targetCount: 1, rewardPoints: 10 }] },
    { timeZone: 'UTC', endsAt: '2026-12-10T10:00:00', missions: [{ key: 'm1', title: 'A', description: 'B', eventKind: 'deal_view', targetCount: 1, rewardPoints: 10 }] },
    { timeZone: 'UTC', missions: [{ key: 'm1', title: 'A', description: 'B', eventKind: 'qualifying_order', targetCount: 1, minOrderPoints: 0, rewardPoints: 10 }] },
  ]) {
    await request('/loyalty/missions/mock-rule', {
      method: 'POST',
      token: support,
      data: invalid,
      status: 400,
    });
  }

  // Publish rule v2 mid-day:
  // - deal-explorer: targetCount 1, rewardPoints 25
  // - qualifying-order: targetCount 2, minOrderPoints 80, rewardPoints 60
  const ruleV2 = await request('/loyalty/missions/mock-rule', {
    method: 'POST',
    token: support,
    data: {
      title: 'Nhiệm vụ chiến dịch v2',
      timeZone: 'Asia/Ho_Chi_Minh',
      missions: [
        {
          key: 'deal-explorer',
          title: 'Khám phá nhanh 1 deal',
          description: 'Xem 1 deal còn hạn trong ngày.',
          eventKind: 'deal_view',
          targetCount: 1,
          rewardPoints: 25,
        },
        {
          key: 'qualifying-order',
          title: '2 đơn mua từ 80 điểm',
          description: 'Có 2 đơn được duyệt từ 80 điểm trở lên trong ngày.',
          eventKind: 'qualifying_order',
          targetCount: 2,
          minOrderPoints: 80,
          rewardPoints: 60,
        },
      ],
    },
  });
  assert.equal(ruleV2.rule.version, 2);

  // Verify rule version pinning on 2026-12-08:
  // - qualifying-order (already started) stays locked to v1 (target 1, min 100, reward 35)
  // - deal-explorer (not yet started) immediately reflects v2 (target 1, reward 25)
  const afterV2State = await request('/loyalty/missions', { token: memberB });
  const orderMissionPinned = afterV2State.missions.find((m) => m.missionKey === 'qualifying-order');
  const dealMissionNew = afterV2State.missions.find((m) => m.missionKey === 'deal-explorer');
  assert.equal(orderMissionPinned.ruleVersion, 1);
  assert.equal(orderMissionPinned.ruleLocked, true);
  assert.equal(orderMissionPinned.targetCount, 1);
  assert.equal(orderMissionPinned.minOrderPoints, 100);
  assert.equal(orderMissionPinned.rewardPoints, 35);
  assert.equal(dealMissionNew.ruleVersion, 2);
  assert.equal(dealMissionNew.ruleLocked, false);
  assert.equal(dealMissionNew.targetCount, 1);
  assert.equal(dealMissionNew.rewardPoints, 25);

  // Join deal-explorer now -> locks v2 and completes in 1 deal (+25 points).
  await request('/loyalty/missions/deal-explorer/join', { method: 'POST', token: memberB });
  const v2DealDone = await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: memberB,
    data: { offerId: 'sunscreen' },
  });
  assert.equal(v2DealDone.outcome, 'completed');
  assert.equal(v2DealDone.updates[0].ruleVersion, 2);
  assert.equal(v2DealDone.updates[0].awardedPoints, 25);

  // Multi-line Shopee order (120 main + 30 accessory) against locked v1 qualifying-order:
  // Approving ONLY the 30-point accessory line keeps progress at 0/1 (< 100);
  // Approving the 120-point main line brings order total to 150 >= 100 -> completes v1 (1/1, +35 points)!
  const multiShopee = await createMockOrder(memberB, 'shopee', 'matched-multi-line');
  const accessoryLine = multiShopee.lines.find((line) => line.productName === 'Phụ kiện mẫu');
  const mainLine = multiShopee.lines.find((line) => line.productName !== 'Phụ kiện mẫu');

  await request(`/affiliate/orders/${accessoryLine.id}/mock-settlement`, {
    method: 'POST',
    token: memberB,
    data: { scenario: 'approved' },
  });
  const afterAccessoryOnly = await request('/loyalty/missions', { token: memberB });
  const stillIncomplete = afterAccessoryOnly.missions.find((m) => m.missionKey === 'qualifying-order');
  assert.equal(stillIncomplete.state, 'in_progress');
  assert.equal(stillIncomplete.progressCount, 0);

  await request(`/affiliate/orders/${mainLine.id}/mock-settlement`, {
    method: 'POST',
    token: memberB,
    data: { scenario: 'approved' },
  });
  const afterMainLine = await request('/loyalty/missions', { token: memberB });
  const completedV1Order = afterMainLine.missions.find((m) => m.missionKey === 'qualifying-order');
  assert.equal(completedV1Order.state, 'completed');
  assert.equal(completedV1Order.progressCount, 1);
  assert.equal(completedV1Order.targetCount, 1);
  assert.equal(completedV1Order.ruleVersion, 1);
  assert.equal(completedV1Order.rewardPoints, 35);

  // Replaying marketplace approval events, calling order-events concurrently, and approving
  // another Shopee order on the same day must NOT increase progress or credit extra points.
  const replayEventId = randomUUID();
  await request(`/affiliate/orders/${mainLine.id}/mock-events`, {
    method: 'POST',
    token: memberB,
    data: { eventId: replayEventId, version: 4, status: 'approved' },
  });
  await request(`/affiliate/orders/${mainLine.id}/mock-events`, {
    method: 'POST',
    token: memberB,
    data: { eventId: replayEventId, version: 4, status: 'approved' },
  });
  const duplicateOrderChecks = await Promise.all(
    Array.from({ length: 4 }, () =>
      request('/loyalty/missions/order-events', {
        method: 'POST',
        token: memberB,
        data: { orderLineId: mainLine.id },
      }),
    ),
  );
  assert.ok(duplicateOrderChecks.every((r) => r.outcome === 'duplicate_event'));

  const extraShopee = await createMockOrder(memberB, 'shopee', 'matched');
  await request(`/affiliate/orders/${extraShopee.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: memberB,
    data: { scenario: 'approved' },
  });
  const extraOrderAttempt = await request('/loyalty/missions/order-events', {
    method: 'POST',
    token: memberB,
    data: { orderLineId: extraShopee.lines[0].id },
  });
  assert.equal(extraOrderAttempt.outcome, 'already_completed');
  assert.equal(extraOrderAttempt.updates[0].progressCount, 1);

  // Next day (2026-12-09): qualifying-order now uses v2 (targetCount: 2, minOrderPoints: 80, rewardPoints: 60).
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-09T03:00:00Z' },
  });
  const day2Joined = await request('/loyalty/missions/qualifying-order/join', {
    method: 'POST',
    token: memberB,
  });
  assert.equal(day2Joined.outcome, 'joined');
  assert.equal(day2Joined.participation.ruleVersion, 2);
  assert.equal(day2Joined.participation.targetCount, 2);
  assert.equal(day2Joined.participation.minOrderPoints, 80);
  assert.equal(day2Joined.participation.rewardPoints, 60);
  const v2OrderParticipationId = day2Joined.participation.id;

  // Under v2, an 80-point Lazada order NOW qualifies -> 1/2 (in_progress).
  const day2Lazada = await createMockOrder(memberB, 'lazada', 'matched');
  await request(`/affiliate/orders/${day2Lazada.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: memberB,
    data: { scenario: 'approved' },
  });
  const afterFirstV2Order = await request('/loyalty/missions', { token: memberB });
  const v2OrderProgress = afterFirstV2Order.missions.find((m) => m.missionKey === 'qualifying-order');
  assert.equal(v2OrderProgress.state, 'in_progress');
  assert.equal(v2OrderProgress.progressCount, 1);
  assert.equal(v2OrderProgress.targetCount, 2);

  // Re-submitting the same Lazada order does NOT advance to 2/2.
  const sameOrderReplay = await request('/loyalty/missions/order-events', {
    method: 'POST',
    token: memberB,
    data: { orderLineId: day2Lazada.lines[0].id },
  });
  assert.equal(sameOrderReplay.outcome, 'duplicate_event');
  assert.equal(sameOrderReplay.updates[0].progressCount, 1);

  // Approving a 100-point TikTok Shop order completes 2/2 and awards +60 points under v2.
  const day2Tiktok = await createMockOrder(memberB, 'tiktok-shop', 'matched');
  await request(`/affiliate/orders/${day2Tiktok.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: memberB,
    data: { scenario: 'approved' },
  });
  const afterSecondV2Order = await request('/loyalty/missions', { token: memberB });
  const v2OrderDone = afterSecondV2Order.missions.find((m) => m.missionKey === 'qualifying-order');
  assert.equal(v2OrderDone.state, 'completed');
  assert.equal(v2OrderDone.progressCount, 2);
  assert.equal(v2OrderDone.rewardPoints, 60);

  // Publish v3 with an explicit campaign endsAt and verify campaign-level expiration.
  await request('/loyalty/missions/mock-rule', {
    method: 'POST',
    token: support,
    data: {
      title: 'Nhiệm vụ ngắn hạn v3',
      timeZone: 'Asia/Ho_Chi_Minh',
      endsAt: '2026-12-10T05:00:00Z',
      missions: [
        {
          key: 'deal-explorer',
          title: 'Flash deal sáng',
          description: 'Xem 1 deal trước 12:00.',
          eventKind: 'deal_view',
          targetCount: 1,
          rewardPoints: 15,
        },
      ],
    },
  });
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-10T06:00:00Z' },
  });
  const expiredCampaignState = await request('/loyalty/missions', { token: memberB });
  assert.equal(expiredCampaignState.campaign.expired, true);
  assert.equal(expiredCampaignState.missions[0].state, 'expired');
  const joinAfterCampaignEnd = await request('/loyalty/missions/deal-explorer/join', {
    method: 'POST',
    token: memberB,
  });
  assert.equal(joinAfterCampaignEnd.outcome, 'expired');
  assert.equal(joinAfterCampaignEnd.participation, null);

  // Verify Points Wallet contains exact single ledger entries for each completed participation
  // and preserves v1 vs v2 rule versions.
  const walletAfter = await request('/account/points-wallet', { token: memberB });
  const expectedOrderCredits = 80 + 150 + 120 + 80 + 100;
  const expectedMissionCredits = 25 + 35 + 60;
  assert.equal(
    walletAfter.balances.available,
    walletBefore.balances.available + expectedOrderCredits + expectedMissionCredits,
  );
  const v1OrderEntries = walletAfter.entries.filter(
    (e) => e.missionParticipationId === v1OrderParticipationId,
  );
  const v2OrderEntries = walletAfter.entries.filter(
    (e) => e.missionParticipationId === v2OrderParticipationId,
  );
  assert.equal(v1OrderEntries.length, 1);
  assert.equal(v1OrderEntries[0].points, 35);
  assert.equal(v1OrderEntries[0].ruleVersion, 1);
  assert.equal(v2OrderEntries.length, 1);
  assert.equal(v2OrderEntries[0].points, 60);
  assert.equal(v2OrderEntries[0].ruleVersion, 2);
});

