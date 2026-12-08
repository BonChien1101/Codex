const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const basePath = '/loyalty/reward-events';
const activeEventKey = 'vong-quay-san-sale-mau';
const endedEventKey = 'lac-hop-qua-cuoi-tuan-mau';
const fortuneBagEventKey = 'tui-than-tai';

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
  assert.equal(response.status, status, `${method} ${path} -> ${response.status}: ${JSON.stringify(body)}`);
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

test('Sự kiện có thưởng dùng Thể lệ mẫu được duyệt, tái lập ca thành công, hết lượt, phát lại và không ghi trùng Phần thưởng sự kiện', async (t) => {
  await request(basePath, { status: 401 });
  await request(`${basePath}/${activeEventKey}/play`, {
    method: 'POST',
    data: { requestId: randomUUID() },
    status: 401,
  });
  await request(`${basePath}/mock-event`, {
    method: 'POST',
    data: { reset: true },
    status: 401,
  });

  const memberCred = uniqueMember('ev-a');
  const [device1, device2, support] = await Promise.all([
    signIn(memberCred),
    signIn(memberCred),
    signIn('demo-support'),
  ]);

  t.after(async () => {
    await request('/loyalty/mock-clock', { method: 'POST', token: support, data: { at: null } });
    await request(`${basePath}/mock-event`, { method: 'POST', token: support, data: { reset: true } });
  });

  await request(`${basePath}/mock-event`, { method: 'POST', token: support, data: { reset: true } });
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-07T08:00:00Z' },
  });

  await request(`${basePath}/mock-event`, {
    method: 'POST',
    token: device1,
    data: { reset: true },
    status: 403,
  });
  await request(`${basePath}/khong-ton-tai`, { token: device1, status: 404 });
  await request(`${basePath}?event=khong-ton-tai`, { token: device1, status: 404 });
  await request(`${basePath}/${activeEventKey}/play`, {
    method: 'POST',
    token: device1,
    data: { requestId: 'not-a-uuid' },
    status: 400,
  });
  await request(`${basePath}/${activeEventKey}/play`, {
    method: 'POST',
    token: device1,
    data: { requestId: randomUUID(), mockOutcome: 'unknown_outcome' },
    status: 400,
  });

  // 1) Initial catalog inspects approved sample rule v1 (2 turns/day in Asia/Ho_Chi_Minh),
  //    seeded ended event, and Túi Thần Tài pending mechanism check.
  const initial = await request(basePath, { token: device1 });
  assert.equal(initial.selectedEventKey, activeEventKey);
  assert.equal(initial.event.key, activeEventKey);
  assert.equal(initial.event.approvalStatus, 'approved_sample');
  assert.equal(initial.event.availability, 'open');
  assert.equal(initial.event.canPlay, true);
  assert.equal(initial.event.rule.version, 1);
  assert.equal(initial.event.rule.timeZone, 'Asia/Ho_Chi_Minh');
  assert.equal(initial.event.rule.today, '2026-12-07');
  assert.equal(initial.event.rule.turnsPerDay, 2);
  assert.equal(initial.event.rule.turnsUsedToday, 0);
  assert.equal(initial.event.rule.turnsRemaining, 2);
  assert.equal(initial.events.length, 3);

  // 2) Turn 1: concurrent replay of the SAME requestId across 2 devices -> 1 'played' and 5 'replayed',
  //    consuming only 1 turn and writing exactly 1 ledger entry (+30 points).
  const turn1ReqId = randomUUID();
  const parallelReplays = await Promise.all([
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/${activeEventKey}/play`, {
        method: 'POST',
        token: device1,
        data: { requestId: turn1ReqId, mockOutcome: 'bonus_30' },
      }),
    ),
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/${activeEventKey}/play`, {
        method: 'POST',
        token: device2,
        data: { requestId: turn1ReqId, mockOutcome: 'bonus_30' },
      }),
    ),
  ]);
  assert.equal(parallelReplays.filter((res) => res.outcome === 'played').length, 1);
  assert.equal(parallelReplays.filter((res) => res.outcome === 'replayed').length, 5);

  const [firstWin] = parallelReplays.filter((res) => res.outcome === 'played');
  assert.equal(firstWin.play.turnNumber, 1);
  assert.equal(firstWin.play.maxTurns, 2);
  assert.equal(firstWin.play.outcomeKey, 'bonus_30');
  assert.equal(firstWin.play.rewardPoints, 30);
  assert.match(firstWin.play.code, /^SKCT-\d+$/);
  assert.ok(firstWin.play.ledgerEntryId);
  assert.ok(parallelReplays.every(
    (res) => res.play.id === firstWin.play.id && res.play.ledgerEntryId === firstWin.play.ledgerEntryId,
  ));
  assert.equal(firstWin.event.rule.turnsUsedToday, 1);
  assert.equal(firstWin.event.rule.turnsRemaining, 1);

  // Reusing the same requestId for a different outcome or different event is rejected with 409
  await request(`${basePath}/${activeEventKey}/play`, {
    method: 'POST',
    token: device1,
    data: { requestId: turn1ReqId, mockOutcome: 'bonus_15' },
    status: 409,
  });
  await request(`${basePath}/${endedEventKey}/play`, {
    method: 'POST',
    token: device1,
    data: { requestId: turn1ReqId },
    status: 409,
  });

  // 3) Turn 2 (last remaining turn): 6 DIFFERENT requestIds racing concurrently for the final turn ->
  //    exactly 1 'played' (0-point 'good_luck' outcome) and 5 'out_of_turns'!
  const raceCandidates = Array.from({ length: 6 }, () => randomUUID());
  const raceResults = await Promise.all(
    raceCandidates.map((reqId, index) =>
      request(`${basePath}/${activeEventKey}/play`, {
        method: 'POST',
        token: index % 2 === 0 ? device1 : device2,
        data: { requestId: reqId, mockOutcome: 'good_luck' },
      }),
    ),
  );
  assert.equal(raceResults.filter((res) => res.outcome === 'played').length, 1);
  assert.equal(raceResults.filter((res) => res.outcome === 'out_of_turns').length, 5);

  const [secondTurn] = raceResults.filter((res) => res.outcome === 'played');
  assert.equal(secondTurn.play.turnNumber, 2);
  assert.equal(secondTurn.play.outcomeKey, 'good_luck');
  assert.equal(secondTurn.play.rewardPoints, 0);
  assert.equal(secondTurn.play.ledgerEntryId, null);
  assert.equal(secondTurn.event.availability, 'out_of_turns');
  assert.equal(secondTurn.event.canPlay, false);
  assert.equal(secondTurn.event.rule.turnsUsedToday, 2);
  assert.equal(secondTurn.event.rule.turnsRemaining, 0);

  // 4) Out-of-turns on subsequent fresh requestId, while replaying turn1ReqId or secondTurn.play.requestId
  //    STILL succeeds with 'replayed' without adding turns or duplicate points!
  const outOfTurns = await request(`${basePath}/${activeEventKey}/play`, {
    method: 'POST',
    token: device1,
    data: { requestId: randomUUID(), mockOutcome: 'bonus_15' },
  });
  assert.equal(outOfTurns.outcome, 'out_of_turns');
  assert.equal(outOfTurns.eligible, false);
  assert.equal(outOfTurns.play, null);

  const replayAfterExhaustion = await request(`${basePath}/${activeEventKey}/play`, {
    method: 'POST',
    token: device2,
    data: { requestId: turn1ReqId, mockOutcome: 'bonus_30' },
  });
  assert.equal(replayAfterExhaustion.outcome, 'replayed');
  assert.equal(replayAfterExhaustion.replayed, true);
  assert.equal(replayAfterExhaustion.play.id, firstWin.play.id);

  // 5) Points Wallet has ONLY 1 ledger entry (+30 available points, 0-point turn does not clutter ledger)
  const wallet = await request('/account/points-wallet', { token: device1 });
  assert.equal(wallet.balances.available, 30);
  const eventEntries = wallet.entries.filter((entry) => entry.rewardEventPlayId !== undefined);
  assert.equal(eventEntries.length, 1);
  assert.equal(eventEntries[0].id, firstWin.play.ledgerEntryId);
  assert.equal(eventEntries[0].rewardEventPlayId, firstWin.play.id);
  assert.equal(eventEntries[0].rewardEventPlayCode, firstWin.play.code);
  assert.equal(eventEntries[0].rewardEventKey, activeEventKey);
  assert.equal(eventEntries[0].points, 30);
  assert.equal(eventEntries[0].balance, 'available');
  assert.match(eventEntries[0].rewardEventTitle, /^Sự kiện có thưởng SKCT-\d+ · Vòng quay săn sale mẫu$/);

  // Event history lists both Turn 2 (0 points) and Turn 1 (+30 points)
  const afterDay1 = await request(basePath, { token: device1 });
  assert.equal(afterDay1.history.length, 2);
  assert.deepEqual(
    afterDay1.history.map((item) => [item.turnNumber, item.outcomeKey, item.rewardPoints]),
    [
      [2, 'good_luck', 0],
      [1, 'bonus_30', 30],
    ],
  );
});

test('Ca hết kỳ, đổi sang ngày chiến dịch mới, khóa phiên bản thể lệ và chặn Túi Thần Tài chờ đối chiếu cơ chế hoạt động tái lập', async (t) => {
  const memberCred = uniqueMember('ev-b');
  const [member, support] = await Promise.all([
    signIn(memberCred),
    signIn('demo-support'),
  ]);

  t.after(async () => {
    await request('/loyalty/mock-clock', { method: 'POST', token: support, data: { at: null } });
    await request(`${basePath}/mock-event`, { method: 'POST', token: support, data: { reset: true } });
  });

  await request(`${basePath}/mock-event`, { method: 'POST', token: support, data: { reset: true } });
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-07T16:59:50Z' }, // 23:59:50 in Asia/Ho_Chi_Minh (2026-12-07)
  });

  // 1) Seeded ended event ('lac-hop-qua-cuoi-tuan-mau') deterministically reports 'period_ended'
  const endedView = await request(`${basePath}?event=${endedEventKey}`, { token: member });
  assert.equal(endedView.event.key, endedEventKey);
  assert.equal(endedView.event.approvalStatus, 'approved_sample');
  assert.equal(endedView.event.availability, 'period_ended');
  assert.equal(endedView.event.canPlay, false);

  const endedPlay = await request(`${basePath}/${endedEventKey}/play`, {
    method: 'POST',
    token: member,
    data: { requestId: randomUUID() },
  });
  assert.equal(endedPlay.outcome, 'period_ended');
  assert.equal(endedPlay.eligible, false);
  assert.equal(endedPlay.play, null);

  // 2) Túi Thần Tài ('tui-than-tai') is pending mechanism verification: cannot play AND cannot be enabled
  const fortuneBagView = await request(`${basePath}?event=${fortuneBagEventKey}`, { token: member });
  assert.equal(fortuneBagView.event.key, fortuneBagEventKey);
  assert.equal(fortuneBagView.event.approvalStatus, 'pending_mechanism_check');
  assert.equal(fortuneBagView.event.availability, 'pending_mechanism_check');
  assert.equal(fortuneBagView.event.canPlay, false);
  assert.equal(fortuneBagView.event.rule, null);
  assert.match(fortuneBagView.event.mechanismNote, /Túi Thần Tài/);

  const fortuneBagPlay = await request(`${basePath}/${fortuneBagEventKey}/play`, {
    method: 'POST',
    token: member,
    data: { requestId: randomUUID() },
  });
  assert.equal(fortuneBagPlay.outcome, 'pending_mechanism_check');
  assert.equal(fortuneBagPlay.eligible, false);
  assert.equal(fortuneBagPlay.play, null);

  await request(`${basePath}/mock-event`, {
    method: 'POST',
    token: support,
    data: { eventKey: fortuneBagEventKey, enabled: true },
    status: 409,
  });
  await request(`${basePath}/mock-event`, {
    method: 'POST',
    token: support,
    data: {
      eventKey: fortuneBagEventKey,
      rule: {
        title: 'Thể lệ chưa đối chiếu',
        timeZone: 'Asia/Ho_Chi_Minh',
        turnsPerDay: 1,
        outcomes: [{ key: 'bag_50', label: '+50 điểm', rewardPoints: 50, weight: 1 }],
      },
    },
    status: 409,
  });

  // 3) Play auto mode at 23:59:50 VN time (2026-12-07) under rule v1 -> deterministic Turn 1 (+15 points)
  const day1AutoReq = randomUUID();
  const day1Play = await request(`${basePath}/${activeEventKey}/play`, {
    method: 'POST',
    token: member,
    data: { requestId: day1AutoReq },
  });
  assert.equal(day1Play.outcome, 'played');
  assert.equal(day1Play.play.playDate, '2026-12-07');
  assert.equal(day1Play.play.ruleVersion, 1);
  assert.equal(day1Play.play.outcomeKey, 'bonus_15');
  assert.equal(day1Play.play.rewardPoints, 15);

  // 4) Publish approved sample rule v2 (1 turn/day, +45 points, endsAt = 2026-12-08T10:00:00Z)
  const configuredV2 = await request(`${basePath}/mock-event`, {
    method: 'POST',
    token: support,
    data: {
      eventKey: activeEventKey,
      enabled: true,
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-08T10:00:00Z',
      rule: {
        title: 'Thể lệ mẫu vòng quay v2',
        timeZone: 'Asia/Ho_Chi_Minh',
        turnsPerDay: 1,
        outcomes: [
          { key: 'flash_45', label: 'Thưởng Flash 45 điểm khả dụng', rewardPoints: 45, weight: 3 },
          { key: 'good_luck', label: 'Chúc may mắn lần sau', rewardPoints: 0, weight: 1 },
        ],
      },
    },
  });
  assert.equal(configuredV2.event.rule.version, 2);
  assert.equal(configuredV2.event.rule.turnsPerDay, 1);

  // Move 20 seconds forward -> 00:00:10 on 2026-12-08 in Asia/Ho_Chi_Minh: new day resets turns (1/1 available)
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-07T17:00:10Z' },
  });
  const day2Play = await request(`${basePath}/${activeEventKey}/play`, {
    method: 'POST',
    token: member,
    data: { requestId: randomUUID() },
  });
  assert.equal(day2Play.outcome, 'played');
  assert.equal(day2Play.play.playDate, '2026-12-08');
  assert.equal(day2Play.play.ruleVersion, 2);
  assert.equal(day2Play.play.outcomeKey, 'flash_45');
  assert.equal(day2Play.play.rewardPoints, 45);

  // Earlier v1 play in history preserves ruleVersion = 1 and rewardPoints = 15
  const day1HistoryItem = day2Play.history.find((item) => item.id === day1Play.play.id);
  assert.equal(day1HistoryItem.ruleVersion, 1);
  assert.equal(day1HistoryItem.rewardPoints, 15);

  // Move past endsAt (2026-12-08T10:05:00Z) -> active event transitions to 'period_ended',
  // while replaying day1AutoReq STILL returns the original receipt without duplicating points!
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-08T10:05:00Z' },
  });
  const afterPeriodEnd = await request(`${basePath}/${activeEventKey}/play`, {
    method: 'POST',
    token: member,
    data: { requestId: randomUUID() },
  });
  assert.equal(afterPeriodEnd.outcome, 'period_ended');
  assert.equal(afterPeriodEnd.eligible, false);
  assert.equal(afterPeriodEnd.play, null);

  const replayAfterEnd = await request(`${basePath}/${activeEventKey}/play`, {
    method: 'POST',
    token: member,
    data: { requestId: day1AutoReq },
  });
  assert.equal(replayAfterEnd.outcome, 'replayed');
  assert.equal(replayAfterEnd.play.id, day1Play.play.id);

  const wallet = await request('/account/points-wallet', { token: member });
  assert.equal(wallet.balances.available, 15 + 45);
  assert.equal(
    wallet.entries.filter((entry) => entry.rewardEventPlayId !== undefined).length,
    2,
  );
});

