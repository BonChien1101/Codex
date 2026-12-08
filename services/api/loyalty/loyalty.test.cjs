const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';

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

async function earnApprovedOrder(token, scenario = 'matched') {
  const url = 'https://shopee.vn/product/1001/2001';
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
  for (const line of lines) {
    await request(`/affiliate/orders/${line.id}/mock-settlement`, {
      method: 'POST',
      token,
      data: { scenario: 'approved' },
    });
  }
  return order.orderNumber;
}

test('campaign timezone governs day and weekly period, and two devices cannot claim twice', async (t) => {
  await request('/loyalty/check-in', { status: 401 });
  await request('/loyalty/check-in', { method: 'POST', status: 401 });
  await request('/loyalty/mock-clock', { method: 'POST', data: { at: null }, status: 401 });
  await request('/loyalty/mock-rule', { method: 'POST', data: { reset: true }, status: 401 });

  const [device1, device2, support] = await Promise.all([
    signIn('demo-a'),
    signIn('demo-a'),
    signIn('demo-support'),
  ]);
  assert.notEqual(device1, device2);

  t.after(async () => {
    await request('/loyalty/mock-clock', { method: 'POST', token: support, data: { at: null } });
    await request('/loyalty/mock-rule', { method: 'POST', token: support, data: { reset: true } });
  });

  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: device1,
    data: { at: '2026-12-06T16:59:50Z' },
    status: 403,
  });
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-06T23:59:50' },
    status: 400,
  });

  // 2026-12-06T16:59:50Z is 23:59:50 Sunday in Asia/Ho_Chi_Minh (period 2026-W49),
  // even though UTC+9 devices are already on Monday 2026-12-07.
  const sundayNight = await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-06T16:59:50Z' },
  });
  assert.equal(sundayNight.campaign.timeZone, 'Asia/Ho_Chi_Minh');
  assert.equal(sundayNight.campaign.today, '2026-12-06');
  assert.equal(sundayNight.campaign.periodKey, '2026-W49');
  assert.equal(sundayNight.campaign.periodStart, '2026-11-30');
  assert.equal(sundayNight.campaign.periodEnd, '2026-12-06');

  const walletBefore = await request('/account/points-wallet', { token: device1 });
  const initialState = await request('/loyalty/check-in', { token: device1 });
  assert.equal(initialState.membership.currentTier.key, 'bronze');
  assert.equal(initialState.membership.currentTier.name, 'Đồng');
  assert.equal(initialState.status.checkedInToday, false);
  assert.equal(initialState.status.todayDayNumber, 1);
  assert.deepEqual(initialState.status.todayPoints, { base: 10, bonus: 0, total: 10 });

  const parallelClaims = await Promise.all([
    ...Array.from({ length: 4 }, () =>
      request('/loyalty/check-in', { method: 'POST', token: device1 }),
    ),
    ...Array.from({ length: 4 }, () =>
      request('/loyalty/check-in', { method: 'POST', token: device2 }),
    ),
  ]);
  assert.equal(parallelClaims.filter((res) => res.outcome === 'claimed').length, 1);
  assert.equal(parallelClaims.filter((res) => res.outcome === 'already_claimed').length, 7);

  const [winner] = parallelClaims.filter((res) => res.outcome === 'claimed');
  assert.ok(parallelClaims.every(
    (res) => res.checkIn.id === winner.checkIn.id &&
      res.checkIn.ledgerEntryId === winner.checkIn.ledgerEntryId,
  ));
  assert.equal(winner.checkIn.date, '2026-12-06');
  assert.equal(winner.checkIn.periodKey, '2026-W49');
  assert.equal(winner.checkIn.dayNumber, 1);
  assert.equal(winner.checkIn.totalPoints, 10);

  const device2View = await request('/loyalty/check-in', { token: device2 });
  assert.equal(device2View.status.checkedInToday, true);
  assert.equal(device2View.status.claimedDaysInPeriod, 1);

  const walletAfterSunday = await request('/account/points-wallet', { token: device2 });
  assert.equal(walletAfterSunday.balances.available, walletBefore.balances.available + 10);
  assert.equal(
    walletAfterSunday.entries.filter((entry) => entry.checkInId === winner.checkIn.id).length,
    1,
  );

  // 20 seconds later (2026-12-06T17:00:10Z): UTC is STILL 2026-12-06,
  // but Asia/Ho_Chi_Minh crosses midnight into Monday 2026-12-07 and new period 2026-W50.
  const mondayMidnight = await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-06T17:00:10Z' },
  });
  assert.equal(mondayMidnight.campaign.today, '2026-12-07');
  assert.equal(mondayMidnight.campaign.periodKey, '2026-W50');
  assert.equal(mondayMidnight.campaign.periodStart, '2026-12-07');
  assert.equal(mondayMidnight.campaign.periodEnd, '2026-12-13');

  const mondayState = await request('/loyalty/check-in', { token: device1 });
  assert.equal(mondayState.status.checkedInToday, false);
  assert.equal(mondayState.status.claimedDaysInPeriod, 0);
  assert.equal(mondayState.status.todayDayNumber, 1);

  const mondayClaim = await request('/loyalty/check-in', { method: 'POST', token: device1 });
  assert.equal(mondayClaim.outcome, 'claimed');
  assert.equal(mondayClaim.checkIn.periodKey, '2026-W50');
  assert.equal(mondayClaim.checkIn.dayNumber, 1);
  assert.equal(mondayClaim.checkIn.totalPoints, 10);

  // Next day in the same period (Tuesday 2026-12-08 in Asia/Ho_Chi_Minh) advances to Day 2 (+15).
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-07T17:00:10Z' },
  });
  const tuesdayClaim = await request('/loyalty/check-in', { method: 'POST', token: device2 });
  assert.equal(tuesdayClaim.outcome, 'claimed');
  assert.equal(tuesdayClaim.checkIn.periodKey, '2026-W50');
  assert.equal(tuesdayClaim.checkIn.dayNumber, 2);
  assert.equal(tuesdayClaim.checkIn.basePoints, 15);
  assert.equal(tuesdayClaim.checkIn.totalPoints, 15);
  assert.equal(tuesdayClaim.status.claimedDaysInPeriod, 2);
});

test('points match configured membership tiers and rules, and ledger entries appear in Points Wallet', async (t) => {
  const [memberB, support] = await Promise.all([
    signIn('demo-b'),
    signIn('demo-support'),
  ]);

  t.after(async () => {
    await request('/loyalty/mock-clock', { method: 'POST', token: support, data: { at: null } });
    await request('/loyalty/mock-rule', { method: 'POST', token: support, data: { reset: true } });
  });

  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-09T02:00:00Z' },
  });

  // Approve a Shopee order (+120 points) -> reaches Silver tier (minPoints: 100, bonus: +5).
  await earnApprovedOrder(memberB, 'matched');
  // Spending 40 points on a phone card reward must NOT downgrade qualifying tier points.
  await request('/rewards/demo-phone-card-20k/redeem', {
    method: 'POST',
    token: memberB,
    data: { requestId: randomUUID() },
  });

  const silverStatus = await request('/loyalty/check-in', { token: memberB });
  assert.equal(silverStatus.membership.qualifyingPoints, 120);
  assert.equal(silverStatus.membership.availablePoints, 80);
  assert.equal(silverStatus.membership.currentTier.key, 'silver');
  assert.equal(silverStatus.membership.currentTier.name, 'Bạc');
  assert.equal(silverStatus.membership.nextTier.key, 'gold');
  assert.equal(silverStatus.membership.nextTier.pointsNeeded, 130);
  assert.deepEqual(silverStatus.status.todayPoints, { base: 10, bonus: 5, total: 15 });

  const silverClaim = await request('/loyalty/check-in', { method: 'POST', token: memberB });
  assert.equal(silverClaim.outcome, 'claimed');
  assert.equal(silverClaim.checkIn.tierName, 'Bạc');
  assert.equal(silverClaim.checkIn.basePoints, 10);
  assert.equal(silverClaim.checkIn.bonusPoints, 5);
  assert.equal(silverClaim.checkIn.totalPoints, 15);
  assert.equal(silverClaim.checkIn.ruleVersion, 1);

  // Approve a two-line order (+150 points -> qualifyingPoints = 120 + 15 + 150 = 285 >= 250 -> Gold tier).
  await earnApprovedOrder(memberB, 'matched-multi-line');
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-10T02:00:00Z' },
  });

  const goldStatus = await request('/loyalty/check-in', { token: memberB });
  assert.equal(goldStatus.membership.qualifyingPoints, 285);
  assert.equal(goldStatus.membership.currentTier.key, 'gold');
  assert.equal(goldStatus.membership.currentTier.name, 'Vàng');
  assert.equal(goldStatus.membership.nextTier, null);
  assert.deepEqual(goldStatus.status.todayPoints, { base: 15, bonus: 15, total: 30 });

  const goldClaim = await request('/loyalty/check-in', { method: 'POST', token: memberB });
  assert.equal(goldClaim.outcome, 'claimed');
  assert.equal(goldClaim.checkIn.dayNumber, 2);
  assert.equal(goldClaim.checkIn.totalPoints, 30);

  // Validate rule configuration errors and publish custom rule v2 with UTC timezone.
  await request('/loyalty/mock-rule', {
    method: 'POST',
    token: memberB,
    data: { reset: true },
    status: 403,
  });
  for (const invalid of [
    { timeZone: 'Invalid/Zone', dailyPoints: [5, 5, 5, 5, 5, 5, 5], tiers: [{ key: 'a', name: 'A', minPoints: 0, bonusPoints: 0, benefits: 'x' }] },
    { timeZone: 'UTC', dailyPoints: [5, 5, 5], tiers: [{ key: 'a', name: 'A', minPoints: 0, bonusPoints: 0, benefits: 'x' }] },
    { timeZone: 'UTC', dailyPoints: [5, 5, 5, 5, 5, 5, 5], tiers: [{ key: 'a', name: 'A', minPoints: 10, bonusPoints: 0, benefits: 'x' }] },
  ]) {
    await request('/loyalty/mock-rule', { method: 'POST', token: support, data: invalid, status: 400 });
  }

  const configured = await request('/loyalty/mock-rule', {
    method: 'POST',
    token: support,
    data: {
      title: 'Chiến dịch điểm danh đặc biệt',
      timeZone: 'UTC',
      dailyPoints: [20, 25, 30, 35, 40, 45, 80],
      tiers: [
        { key: 'starter', name: 'Khởi đầu', minPoints: 0, bonusPoints: 2, benefits: 'Cộng 2 điểm.' },
        { key: 'elite', name: 'Tinh anh', minPoints: 200, bonusPoints: 25, benefits: 'Cộng 25 điểm.' },
      ],
    },
  });
  assert.equal(configured.rule.version, 2);

  // At 2026-12-10T20:00:00Z: Asia/Ho_Chi_Minh would be 2026-12-11, but rule v2 uses UTC so today is 2026-12-10
  // (already claimed above!). Moving to 2026-12-11T01:00:00Z unlocks Day 3 under rule v2 (30 + 25 = 55).
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-10T20:00:00Z' },
  });
  const duplicateUnderUtc = await request('/loyalty/check-in', { method: 'POST', token: memberB });
  assert.equal(duplicateUnderUtc.outcome, 'already_claimed');

  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-11T01:00:00Z' },
  });
  const v2Claim = await request('/loyalty/check-in', { method: 'POST', token: memberB });
  assert.equal(v2Claim.outcome, 'claimed');
  assert.equal(v2Claim.checkIn.dayNumber, 3);
  assert.equal(v2Claim.checkIn.tierName, 'Tinh anh');
  assert.equal(v2Claim.checkIn.basePoints, 30);
  assert.equal(v2Claim.checkIn.bonusPoints, 25);
  assert.equal(v2Claim.checkIn.totalPoints, 55);
  assert.equal(v2Claim.checkIn.ruleVersion, 2);

  // Earlier v1 milestones in the same period preserve their exact points and ruleVersion = 1.
  assert.deepEqual(
    v2Claim.milestones.slice(0, 3).map((m) => [m.dayNumber, m.totalPoints, m.ruleVersion, m.state]),
    [
      [1, 15, 1, 'claimed'],
      [2, 30, 1, 'claimed'],
      [3, 55, 2, 'claimed'],
    ],
  );

  // Verify all check-in ledger entries are readable and accurate in Points Wallet.
  const wallet = await request('/account/points-wallet', { token: memberB });
  assert.equal(wallet.balances.available, 80 + 15 + 150 + 30 + 55);
  const checkInEntries = wallet.entries.filter((entry) => entry.checkInId !== undefined);
  assert.deepEqual(
    checkInEntries.map((entry) => ({
      id: entry.id,
      checkInId: entry.checkInId,
      balance: entry.balance,
      points: entry.points,
      title: entry.checkInTitle,
      tier: entry.tierName,
      ruleVersion: entry.ruleVersion,
    })),
    [
      {
        id: v2Claim.checkIn.ledgerEntryId,
        checkInId: v2Claim.checkIn.id,
        balance: 'available',
        points: 55,
        title: 'Điểm danh 2026-W50 · Ngày 3',
        tier: 'Tinh anh',
        ruleVersion: 2,
      },
      {
        id: goldClaim.checkIn.ledgerEntryId,
        checkInId: goldClaim.checkIn.id,
        balance: 'available',
        points: 30,
        title: 'Điểm danh 2026-W50 · Ngày 2',
        tier: 'Vàng',
        ruleVersion: 1,
      },
      {
        id: silverClaim.checkIn.ledgerEntryId,
        checkInId: silverClaim.checkIn.id,
        balance: 'available',
        points: 15,
        title: 'Điểm danh 2026-W50 · Ngày 1',
        tier: 'Bạc',
        ruleVersion: 1,
      },
    ],
  );
  assert.match(checkInEntries[0].reason, /30 điểm mốc ngày \+ 25 điểm hạng Tinh anh, thể lệ v2/);
});
