const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const basePath = '/loyalty/deal-shares';
const activeCampaignKey = 'bang-vang-dot-1';
const disabledCampaignKey = 'bang-vang-dot-mau-tat';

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

async function createOfferOrder(token, offerId, { shareOpenId, scenario = 'matched' } = {}) {
  const preview = await request('/affiliate/preview', {
    method: 'POST',
    data: { offerId },
  });
  const click = await request('/affiliate/clicks', {
    method: 'POST',
    token,
    data: {
      offerId,
      requestId: preview.requestId,
      expectedProductUrl: preview.productUrl,
      ...(shareOpenId !== undefined ? { shareOpenId } : {}),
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

test('Chiến dịch chia sẻ deal, Liên kết chia sẻ deal và Lượt mở liên kết chia sẻ tách lượt mở khỏi Đơn chia sẻ đủ điều kiện và hỗ trợ bật/tắt chiến dịch', async (t) => {
  await request(basePath, { status: 401 });
  await request(`${basePath}/links`, { method: 'POST', data: { offerId: 'thermos' }, status: 401 });
  await request(`${basePath}/open`, { method: 'POST', data: { codeOrUrl: 'DEAL-TEST' }, status: 401 });
  await request(`${basePath}/order-events`, {
    method: 'POST',
    data: { orderLineId: randomUUID() },
    status: 401,
  });
  await request(`${basePath}/mock-campaign`, { method: 'POST', data: { reset: true }, status: 401 });

  const sharerACred = uniqueMember('shr-a');
  const buyerBCred = uniqueMember('buy-b');
  const buyerCCred = uniqueMember('buy-c');

  const [sharerA1, sharerA2, buyerB, buyerC, support] = await Promise.all([
    signIn(sharerACred),
    signIn(sharerACred),
    signIn(buyerBCred),
    signIn(buyerCCred),
    signIn('demo-support'),
  ]);

  t.after(async () => {
    await request('/loyalty/mock-clock', { method: 'POST', token: support, data: { at: null } });
    await request(`${basePath}/mock-campaign`, { method: 'POST', token: support, data: { reset: true } });
  });

  await request(`${basePath}/mock-campaign`, { method: 'POST', token: support, data: { reset: true } });
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-06T08:00:00Z' },
  });

  // Customer cannot mutate campaign configuration
  await request(`${basePath}/mock-campaign`, {
    method: 'POST',
    token: sharerA1,
    data: { reset: true },
    status: 403,
  });

  // 1) Seeded fixture contains both an enabled campaign and a disabled campaign
  const initial = await request(basePath, { token: sharerA1 });
  assert.equal(initial.campaign.key, activeCampaignKey);
  assert.equal(initial.campaign.enabled, true);
  assert.equal(initial.campaign.ruleVersion, 1);
  assert.equal(initial.campaign.minOrderPoints, 100);
  assert.equal(initial.campaign.sharerRewardPoints, 40);

  const disabledSummary = initial.campaigns.find((item) => item.key === disabledCampaignKey);
  assert.ok(disabledSummary, 'Expected seeded disabled campaign in fixture');
  assert.equal(disabledSummary.enabled, false);

  const disabledView = await request(`${basePath}?campaign=${disabledCampaignKey}`, { token: sharerA1 });
  assert.equal(disabledView.campaign.key, disabledCampaignKey);
  assert.equal(disabledView.campaign.enabled, false);
  assert.equal(disabledView.campaign.sampleDisabledCode, 'SHARE-TAT-MAU');

  // Cannot create link or open sample link on disabled campaign
  const disabledCreate = await request(`${basePath}/links`, {
    method: 'POST',
    token: sharerA1,
    data: { campaignKey: disabledCampaignKey, offerId: 'thermos' },
  });
  assert.equal(disabledCreate.outcome, 'campaign_disabled');
  assert.equal(disabledCreate.link, null);

  const disabledOpen = await request(`${basePath}/open`, {
    method: 'POST',
    token: buyerB,
    data: { codeOrUrl: 'http://127.0.0.1:8080/#/share/SHARE-TAT-MAU' },
  });
  assert.equal(disabledOpen.outcome, 'campaign_disabled');
  assert.equal(disabledOpen.eligible, false);
  assert.equal(disabledOpen.open, null);

  // Rejects non-deal vouchers and expired deals
  await request(`${basePath}/links`, {
    method: 'POST',
    token: sharerA1,
    data: { offerId: 'home-20k' },
    status: 404,
  });
  await request(`${basePath}/links`, {
    method: 'POST',
    token: sharerA1,
    data: { offerId: 'tote' },
    status: 409,
  });

  // 2) Concurrent share link creation across 2 devices creates exactly 1 link
  const customCode = `DEAL-${randomUUID().slice(0, 6).toUpperCase()}`;
  const linkResults = await Promise.all([
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/links`, {
        method: 'POST',
        token: sharerA1,
        data: { offerId: 'thermos', code: customCode.toLowerCase() },
      }),
    ),
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/links`, {
        method: 'POST',
        token: sharerA2,
        data: { offerId: 'thermos', code: customCode },
      }),
    ),
  ]);
  assert.equal(linkResults.filter((item) => item.outcome === 'created').length, 1);
  assert.equal(linkResults.filter((item) => item.outcome === 'already_exists').length, 5);
  const shareLink = linkResults[0].link;
  assert.equal(shareLink.code, customCode);
  assert.ok(shareLink.shareUrl.includes(`/share/${customCode}`));

  // Self-open is rejected and does not increment openCount
  const selfOpen = await request(`${basePath}/open`, {
    method: 'POST',
    token: sharerA1,
    data: { codeOrUrl: shareLink.shareUrl },
  });
  assert.equal(selfOpen.outcome, 'self_share');
  assert.equal(selfOpen.eligible, false);
  assert.equal(selfOpen.open, null);

  // Unknown share code returns link_not_found
  const missingOpen = await request(`${basePath}/open`, {
    method: 'POST',
    token: buyerB,
    data: { codeOrUrl: 'DEAL-KHONGTONTAI' },
  });
  assert.equal(missingOpen.outcome, 'link_not_found');
  assert.equal(missingOpen.eligible, false);

  // 3) Toggle active campaign OFF -> opening existing link is rejected; toggle ON -> opening succeeds
  await request(`${basePath}/mock-campaign`, {
    method: 'POST',
    token: support,
    data: { campaignKey: activeCampaignKey, enabled: false },
  });
  const pausedOpen = await request(`${basePath}/open`, {
    method: 'POST',
    token: buyerB,
    data: { codeOrUrl: shareLink.shareUrl },
  });
  assert.equal(pausedOpen.outcome, 'campaign_disabled');
  assert.equal(pausedOpen.eligible, false);

  const stateWhilePaused = await request(basePath, { token: sharerA1 });
  assert.equal(stateWhilePaused.campaign.enabled, false);
  assert.equal(stateWhilePaused.mySummary.openCount, 0);

  await request(`${basePath}/mock-campaign`, {
    method: 'POST',
    token: support,
    data: { campaignKey: activeCampaignKey, enabled: true },
  });

  // 4) Multiple opens (with idempotent requestId replay + distinct opens) increase openCount ONLY,
  //    keeping qualifyingOrders = 0 and earnedPoints = 0
  const openReqId = randomUUID();
  const [openBFirst, openBReplay] = await Promise.all([
    request(`${basePath}/open`, {
      method: 'POST',
      token: buyerB,
      data: { codeOrUrl: `Săn deal ngay: ${shareLink.shareUrl}`, requestId: openReqId },
    }),
    request(`${basePath}/open`, {
      method: 'POST',
      token: buyerB,
      data: { codeOrUrl: customCode, requestId: openReqId },
    }),
  ]);
  assert.equal(
    [openBFirst.outcome, openBReplay.outcome].sort().join(','),
    'already_opened,opened',
  );
  assert.equal(openBFirst.open.id, openBReplay.open.id);

  // Buyer C opens twice without placing any order
  await request(`${basePath}/open`, {
    method: 'POST',
    token: buyerC,
    data: { codeOrUrl: shareLink.shareUrl },
  });
  await request(`${basePath}/open`, {
    method: 'POST',
    token: buyerC,
    data: { codeOrUrl: customCode },
  });

  const afterOpensOnly = await request(basePath, { token: sharerA1 });
  assert.equal(afterOpensOnly.mySummary.openCount, 3);
  assert.equal(afterOpensOnly.mySummary.uniqueOpeners, 2);
  assert.equal(afterOpensOnly.mySummary.pendingOrders, 0);
  assert.equal(afterOpensOnly.mySummary.qualifyingOrders, 0);
  assert.equal(afterOpensOnly.mySummary.earnedPoints, 0);

  const sharerWalletBeforeOrder = await request('/account/points-wallet', { token: sharerA1 });
  assert.equal(sharerWalletBeforeOrder.balances.available, 0);
  assert.equal(sharerWalletBeforeOrder.entries.length, 0);
});

test('Đơn chia sẻ đủ điều kiện chỉ được tính một lần và Bảng vàng khớp tiến độ cùng kết quả đối soát theo từng chiến dịch', async (t) => {
  const sharerACred = uniqueMember('rank-a');
  const sharerBCred = uniqueMember('rank-b');
  const sharerCCred = uniqueMember('rank-c');
  const buyer1Cred = uniqueMember('buyer-1');
  const buyer2Cred = uniqueMember('buyer-2');
  const buyer3Cred = uniqueMember('buyer-3');

  const [sharerA, sharerB, sharerC, buyer1, buyer2, buyer3, support] = await Promise.all([
    signIn(sharerACred),
    signIn(sharerBCred),
    signIn(sharerCCred),
    signIn(buyer1Cred),
    signIn(buyer2Cred),
    signIn(buyer3Cred),
    signIn('demo-support'),
  ]);

  t.after(async () => {
    await request('/loyalty/mock-clock', { method: 'POST', token: support, data: { at: null } });
    await request(`${basePath}/mock-campaign`, { method: 'POST', token: support, data: { reset: true } });
  });

  await request(`${basePath}/mock-campaign`, { method: 'POST', token: support, data: { reset: true } });
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-06T09:00:00Z' },
  });

  // Create isolated campaign to verify deterministic Bảng vàng from rank #1..#3
  const isolatedKey = `bang-vang-kiem-thu-${randomUUID().slice(0, 6)}`;
  await request(`${basePath}/mock-campaign`, {
    method: 'POST',
    token: support,
    data: {
      campaignKey: isolatedKey,
      title: 'Bảng vàng kiểm thử đối soát',
      description: 'Chiến dịch kiểm thử xếp hạng và đối soát đơn chia sẻ.',
      enabled: true,
      rule: {
        timeZone: 'Asia/Ho_Chi_Minh',
        minOrderPoints: 100,
        sharerRewardPoints: 40,
        attributionHours: 72,
        maxRewardedOrdersPerSharer: 50,
      },
    },
  });

  const [linkA, linkB, linkC] = await Promise.all([
    request(`${basePath}/links`, {
      method: 'POST',
      token: sharerA,
      data: { campaignKey: isolatedKey, offerId: 'thermos' }, // Shopee 120 pts
    }),
    request(`${basePath}/links`, {
      method: 'POST',
      token: sharerB,
      data: { campaignKey: isolatedKey, offerId: 'sunscreen' }, // TikTok Shop 100 pts
    }),
    request(`${basePath}/links`, {
      method: 'POST',
      token: sharerC,
      data: { campaignKey: isolatedKey, offerId: 'earbuds' }, // Lazada 80 pts (< 100 minOrderPoints)
    }),
  ]);

  // Sharer C gets 4 link opens + 1 unmatched order + 1 approved Lazada order (80 < 100 -> insufficient)
  const openC1 = await request(`${basePath}/open`, {
    method: 'POST',
    token: buyer1,
    data: { codeOrUrl: linkC.link.shareUrl },
  });
  await request(`${basePath}/open`, { method: 'POST', token: buyer2, data: { codeOrUrl: linkC.link.code } });
  await request(`${basePath}/open`, { method: 'POST', token: buyer3, data: { codeOrUrl: linkC.link.code } });
  await request(`${basePath}/open`, { method: 'POST', token: sharerA, data: { codeOrUrl: linkC.link.code } });

  const unmatchedC = await createOfferOrder(buyer1, 'earbuds', {
    shareOpenId: openC1.open.id,
    scenario: 'unmatched',
  });
  assert.equal(unmatchedC.matched, false);

  const lowPointsOrderC = await createOfferOrder(buyer1, 'earbuds', {
    shareOpenId: openC1.open.id,
    scenario: 'matched',
  });
  // Before settlement, Sharer C shows 1 pending order and 0 qualifying orders
  const stateCPending = await request(`${basePath}?campaign=${isolatedKey}`, { token: sharerC });
  assert.equal(stateCPending.mySummary.openCount, 4);
  assert.equal(stateCPending.mySummary.pendingOrders, 1);
  assert.equal(stateCPending.mySummary.qualifyingOrders, 0);

  // Settle Lazada 80 pts -> insufficient_order (< 100 pts)
  await request(`/affiliate/orders/${lowPointsOrderC.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: buyer1,
    data: { scenario: 'approved' },
  });
  const stateCInsufficient = await request(`${basePath}?campaign=${isolatedKey}`, { token: sharerC });
  assert.equal(stateCInsufficient.mySummary.pendingOrders, 0);
  assert.equal(stateCInsufficient.mySummary.qualifyingOrders, 0);
  assert.equal(stateCInsufficient.mySummary.ineligibleOrders, 1);
  assert.equal(stateCInsufficient.mySummary.earnedPoints, 0);
  assert.match(stateCInsufficient.mySharedOrders[0].lastNote, /80\/100/);

  // Sharer B gets 1 qualifying order (TikTok Shop 100 pts >= 100) + 1 rejected order
  const openB1 = await request(`${basePath}/open`, {
    method: 'POST',
    token: buyer1,
    data: { codeOrUrl: linkB.link.shareUrl },
  });
  const openB2 = await request(`${basePath}/open`, {
    method: 'POST',
    token: buyer2,
    data: { codeOrUrl: linkB.link.shareUrl },
  });
  const orderBApproved = await createOfferOrder(buyer1, 'sunscreen', {
    shareOpenId: openB1.open.id,
    scenario: 'matched',
  });
  const orderBRejected = await createOfferOrder(buyer2, 'sunscreen', {
    shareOpenId: openB2.open.id,
    scenario: 'matched',
  });
  await request(`/affiliate/orders/${orderBApproved.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: buyer1,
    data: { scenario: 'approved' },
  });
  await request(`/affiliate/orders/${orderBRejected.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: buyer2,
    data: { scenario: 'rejected' },
  });

  // Check Bảng vàng: Sharer B (1 qualifying order, +40 pts, 2 opens) MUST rank #1 above Sharer C (0 qualifying, 4 opens)
  const boardAfterB = await request(`${basePath}?campaign=${isolatedKey}`, { token: sharerB });
  assert.equal(boardAfterB.mySummary.rank, 1);
  assert.equal(boardAfterB.mySummary.qualifyingOrders, 1);
  assert.equal(boardAfterB.mySummary.ineligibleOrders, 1);
  assert.equal(boardAfterB.mySummary.earnedPoints, 40);
  assert.equal(boardAfterB.leaderboard[0].isCurrentUser, true);
  assert.equal(boardAfterB.leaderboard[0].qualifyingOrders, 1);
  const entryC = boardAfterB.leaderboard.find((row) => row.openCount === 4);
  assert.ok(entryC);
  assert.ok(entryC.rank > 1);
  assert.equal(entryC.qualifyingOrders, 0);

  // Now test "Đơn được tính một lần" on Sharer A with a 2-line order (120 + 30 pts) + concurrent event replays!
  const openA1 = await request(`${basePath}/open`, {
    method: 'POST',
    token: buyer1,
    data: { codeOrUrl: linkA.link.shareUrl },
  });
  // Lock check: openA1 locked rule v1 (min 100, reward +40). Now publish rule v2 (min 80, reward +65, window 1h)
  await request(`${basePath}/mock-campaign`, {
    method: 'POST',
    token: support,
    data: {
      campaignKey: isolatedKey,
      enabled: true,
      rule: {
        timeZone: 'Asia/Ho_Chi_Minh',
        minOrderPoints: 80,
        sharerRewardPoints: 65,
        attributionHours: 1,
        maxRewardedOrdersPerSharer: 50,
      },
    },
  });

  const multiLineOrderA1 = await createOfferOrder(buyer1, 'thermos', {
    shareOpenId: openA1.open.id,
    scenario: 'matched-multi-line',
  });
  assert.equal(multiLineOrderA1.lines.length, 2);

  // Approve line 1 (120 pts) -> qualifies under locked rule v1 (+40 pts, NOT +65!)
  await request(`/affiliate/orders/${multiLineOrderA1.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: buyer1,
    data: { scenario: 'approved' },
  });
  // Approve line 2 (30 pts) of the SAME orderNumber -> MUST NOT count a second order or second reward!
  await request(`/affiliate/orders/${multiLineOrderA1.lines[1].id}/mock-settlement`, {
    method: 'POST',
    token: buyer1,
    data: { scenario: 'approved' },
  });
  // Replay order-events concurrently across both lines 6 times -> STILL counted once!
  const replayUpdates = await Promise.all([
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/order-events`, {
        method: 'POST',
        token: buyer1,
        data: { orderLineId: multiLineOrderA1.lines[0].id },
      }),
    ),
    ...Array.from({ length: 3 }, () =>
      request(`${basePath}/order-events`, {
        method: 'POST',
        token: buyer1,
        data: { orderLineId: multiLineOrderA1.lines[1].id },
      }),
    ),
  ]);
  assert.ok(replayUpdates.every((res) => res.outcome === 'already_qualified'));

  const walletAAfterOrder1 = await request('/account/points-wallet', { token: sharerA });
  assert.equal(walletAAfterOrder1.balances.available, 40);
  const shareEntriesA1 = walletAAfterOrder1.entries.filter((e) => e.dealShareOrderId);
  assert.equal(shareEntriesA1.length, 1);
  assert.equal(shareEntriesA1[0].points, 40);
  assert.equal(shareEntriesA1[0].ruleVersion, 1);

  // Buyer 2 opens Sharer A's link under v2 (window 1h: expires 10:00Z, reward +65), places order in time!
  const openA2 = await request(`${basePath}/open`, {
    method: 'POST',
    token: buyer2,
    data: { codeOrUrl: linkA.link.shareUrl },
  });
  assert.equal(openA2.open.ruleVersion, 2);
  assert.equal(openA2.open.sharerRewardPoints, 65);

  // Buyer 3 also opens Sharer A's link under v2 at 09:00Z, but waits until 10:05Z (expired!)
  const openA3 = await request(`${basePath}/open`, {
    method: 'POST',
    token: buyer3,
    data: { codeOrUrl: linkA.link.shareUrl },
  });

  const orderA2 = await createOfferOrder(buyer2, 'thermos', {
    shareOpenId: openA2.open.id,
    scenario: 'matched',
  });
  await request(`/affiliate/orders/${orderA2.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: buyer2,
    data: { scenario: 'approved' },
  });

  // Advance clock past v2's 1-hour attribution window -> Buyer 3's order becomes expired (0 pts)
  await request('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    data: { at: '2026-12-06T10:05:00Z' },
  });
  const orderA3Expired = await createOfferOrder(buyer3, 'thermos', {
    shareOpenId: openA3.open.id,
    scenario: 'matched',
  });
  await request(`/affiliate/orders/${orderA3Expired.lines[0].id}/mock-settlement`, {
    method: 'POST',
    token: buyer3,
    data: { scenario: 'approved' },
  });

  // Sharer A now has 2 qualifying orders (40 + 65 = 105 pts) + 1 expired order -> Rank #1 on Bảng vàng!
  const boardWithAAtTop = await request(`${basePath}?campaign=${isolatedKey}`, { token: sharerA });
  assert.equal(boardWithAAtTop.mySummary.rank, 1);
  assert.equal(boardWithAAtTop.mySummary.qualifyingOrders, 2);
  assert.equal(boardWithAAtTop.mySummary.ineligibleOrders, 1);
  assert.equal(boardWithAAtTop.mySummary.earnedPoints, 105);
  assert.equal(boardWithAAtTop.leaderboard.length, 3);
  assert.deepEqual(
    boardWithAAtTop.leaderboard.map((row) => ({
      rank: row.rank,
      qualifyingOrders: row.qualifyingOrders,
      earnedPoints: row.earnedPoints,
    })),
    [
      { rank: 1, qualifyingOrders: 2, earnedPoints: 105 },
      { rank: 2, qualifyingOrders: 1, earnedPoints: 40 },
      { rank: 3, qualifyingOrders: 0, earnedPoints: 0 },
    ],
  );

  // Default campaign leaderboard is isolated from isolatedKey
  const defaultCampaignView = await request(`${basePath}?campaign=${activeCampaignKey}`, { token: sharerA });
  assert.equal(defaultCampaignView.mySummary.qualifyingOrders, 0);
  assert.equal(defaultCampaignView.mySummary.earnedPoints, 0);

  // Returning ONLY accessory line 2 (30 pts) of multiLineOrderA1 leaves 120 >= 100 -> STILL qualified!
  await request(`/affiliate/orders/${multiLineOrderA1.lines[1].id}/mock-events`, {
    method: 'POST',
    token: buyer1,
    data: { eventId: `return-accessory-${randomUUID()}`, version: 3, status: 'returned' },
  });
  const boardAfterPartialReturn = await request(`${basePath}?campaign=${isolatedKey}`, { token: sharerA });
  assert.equal(boardAfterPartialReturn.mySummary.qualifyingOrders, 2);
  assert.equal(boardAfterPartialReturn.mySummary.earnedPoints, 105);

  // Returning main line 1 (120 pts) of multiLineOrderA1 AND returning orderA2 drops both below threshold ->
  // rewards revoked (-40 and -65) once each, and Sharer A drops below Sharer B on Bảng vàng!
  await request(`/affiliate/orders/${multiLineOrderA1.lines[0].id}/mock-events`, {
    method: 'POST',
    token: buyer1,
    data: { eventId: `return-main-${randomUUID()}`, version: 3, status: 'returned' },
  });
  await request(`/affiliate/orders/${orderA2.lines[0].id}/mock-events`, {
    method: 'POST',
    token: buyer2,
    data: { eventId: `return-a2-${randomUUID()}`, version: 3, status: 'returned' },
  });
  // Replay order-events after revocation -> idempotent, no second deduction!
  const revokeReplay = await request(`${basePath}/order-events`, {
    method: 'POST',
    token: buyer2,
    data: { orderLineId: orderA2.lines[0].id },
  });
  assert.equal(revokeReplay.outcome, 'already_revoked');

  const walletAAfterReturns = await request('/account/points-wallet', { token: sharerA });
  assert.equal(walletAAfterReturns.balances.available, 0);
  assert.equal(walletAAfterReturns.pointsDebt, 0);

  const boardAfterFullReturns = await request(`${basePath}?campaign=${isolatedKey}`, { token: sharerB });
  assert.equal(boardAfterFullReturns.mySummary.rank, 1);
  assert.equal(boardAfterFullReturns.leaderboard[0].isCurrentUser, true);
  assert.equal(boardAfterFullReturns.leaderboard[0].qualifyingOrders, 1);
  assert.equal(boardAfterFullReturns.leaderboard[0].earnedPoints, 40);
});

