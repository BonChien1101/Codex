const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const {
  ASSISTANT_GUIDES,
  ASSISTANT_PRESET_QUESTIONS,
  MockAiProvider,
} = require('../../../build/backend/api/assistant/mock-ai-provider.js');

const baseUrl = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';

async function requestJson(path, options = {}, expectedStatus = 200) {
  const response = await fetch(baseUrl + path, options);
  const body = await response.json();
  assert.equal(response.status, expectedStatus, JSON.stringify(body));
  return body;
}

const sampleCatalog = {
  offers: [
    {
      id: 'thermos',
      kind: 'deal',
      title: 'Bình giữ nhiệt',
      description: 'Bình inox 500 ml',
      marketplaceId: 'shopee',
      marketplaceName: 'Shopee',
      categoryId: 'home',
      categoryName: 'Nhà cửa',
      priceVnd: 159_000,
      voucherCode: null,
      terms: 'Áp dụng cho bình inox 500 ml tại gian hàng Shopee tham gia.',
      expired: false,
      sortOrder: 1,
    },
    {
      id: 'partial-deal',
      kind: 'deal',
      title: 'Giá đỡ điện thoại bàn làm việc',
      description: 'Hợp kim nhôm gấp gọn',
      marketplaceId: 'lazada',
      marketplaceName: 'Lazada',
      categoryId: 'tech',
      categoryName: 'Công nghệ',
      priceVnd: null,
      voucherCode: null,
      terms: null,
      expired: false,
      sortOrder: 2,
    },
    {
      id: 'tote',
      kind: 'deal',
      title: 'Túi tote canvas',
      description: 'Túi vải có ngăn trong',
      marketplaceId: 'shopee',
      marketplaceName: 'Shopee',
      categoryId: 'fashion',
      categoryName: 'Thời trang',
      priceVnd: 89_000,
      voucherCode: null,
      terms: 'Áp dụng cho túi tote canvas có ngăn trong.',
      expired: true,
      sortOrder: 4,
    },
    {
      id: 'home-20k',
      kind: 'voucher',
      title: 'Giảm 20.000 ₫ đồ gia dụng',
      description: 'Đơn từ 199.000 ₫',
      marketplaceId: 'shopee',
      marketplaceName: 'Shopee',
      categoryId: 'home',
      categoryName: 'Nhà cửa',
      priceVnd: null,
      voucherCode: 'NOTI20K',
      terms: 'Áp dụng cho đơn đồ gia dụng từ 199.000 ₫, mỗi tài khoản dùng một lần.',
      expired: false,
      sortOrder: 5,
    },
  ],
};

test('MockAiProvider produces deterministic answers on replay, including accents/casing and missing metadata', () => {
  const provider = new MockAiProvider();
  assert.ok(ASSISTANT_PRESET_QUESTIONS.length >= 6);
  assert.ok(ASSISTANT_GUIDES.length >= 6);

  const firstRun = ASSISTANT_PRESET_QUESTIONS.map(({ question }) =>
    provider.answer(question, sampleCatalog),
  );
  const secondRun = ASSISTANT_PRESET_QUESTIONS.map(({ question }) =>
    provider.answer(question, sampleCatalog),
  );
  assert.deepEqual(firstRun, secondRun);

  const accented = provider.answer('  Bình   giữ nhiệt Shopee còn hạn không? ', sampleCatalog);
  const unaccented = provider.answer('binh giu nhiet shopee con han khong', sampleCatalog);
  assert.equal(accented.intent, 'deal_lookup');
  assert.equal(accented.status, 'answered');
  assert.deepEqual(
    accented.deals.map(({ id }) => id),
    unaccented.deals.map(({ id }) => id),
  );
  assert.ok(accented.deals.some(({ id }) => id === 'thermos'));

  const partial = provider.answer('Có deal giá đỡ điện thoại không?', sampleCatalog);
  const partialReplay = provider.answer('Có deal giá đỡ điện thoại không?', sampleCatalog);
  assert.deepEqual(partial, partialReplay);
  assert.equal(partial.status, 'answered');
  assert.equal(partial.deals[0].id, 'partial-deal');
  assert.equal(partial.deals[0].hasTerms, false);
  assert.equal(partial.deals[0].termsSummary, 'Chưa có điều kiện chi tiết trên dữ liệu ưu đãi.');
  assert.equal(partial.deals[0].valueLabel, 'Chưa ghi nhận mức giá hoặc mã');
});

test('MockAiProvider deterministically handles empty catalog, missing deals, expired-only deals, and unsupported policies', () => {
  const provider = new MockAiProvider();

  const emptyCatalogReply = provider.answer('Có deal nào còn hạn không?', { offers: [] });
  assert.deepEqual(emptyCatalogReply, provider.answer('Có deal nào còn hạn không?', { offers: [] }));
  assert.equal(emptyCatalogReply.status, 'insufficient_data');
  assert.equal(emptyCatalogReply.missingDataReason, 'empty_catalog');
  assert.deepEqual(emptyCatalogReply.deals, []);
  assert.ok(emptyCatalogReply.sources.some((s) => s.kind === 'guide'));
  assert.ok(emptyCatalogReply.suggestedActions.some((a) => a.route === '/deals'));

  const missingProduct = provider.answer('Có deal tủ lạnh Side by Side Inverter nào không?', sampleCatalog);
  assert.equal(missingProduct.status, 'insufficient_data');
  assert.equal(missingProduct.missingDataReason, 'no_matching_offers');
  assert.deepEqual(missingProduct.deals, []);
  assert.ok(missingProduct.sources.some((s) => s.route === '/assistant/guides/find-deals'));

  const expiredOnly = provider.answer('Deal túi tote canvas hiện còn hạn áp dụng không?', sampleCatalog);
  assert.equal(expiredOnly.status, 'insufficient_data');
  assert.equal(expiredOnly.missingDataReason, 'only_expired_offers');
  assert.equal(expiredOnly.deals.length, 1);
  assert.equal(expiredOnly.deals[0].id, 'tote');
  assert.equal(expiredOnly.deals[0].expired, true);
  assert.equal(expiredOnly.deals[0].route, '/offers/tote');

  const unsupported = provider.answer('Noti có hỗ trợ rút điểm về tài khoản ngân hàng không?', sampleCatalog);
  assert.equal(unsupported.status, 'insufficient_data');
  assert.equal(unsupported.missingDataReason, 'unsupported_policy');
  assert.ok(unsupported.sources.some((s) => s.route === '/assistant/guides/redeem-rewards'));
  assert.ok(unsupported.suggestedActions.some((a) => a.route === '/rewards'));

  const unknown = provider.answer('xyz123 khong ro noi dung', sampleCatalog);
  assert.equal(unknown.status, 'insufficient_data');
  assert.equal(unknown.missingDataReason, 'no_matching_knowledge');
  assert.ok(unknown.sources.length >= 1);
  assert.ok(unknown.suggestedActions.length >= 1);
});

test('Guest API serves overview, openable guide/offer sources, navigation routes, and deterministic replay without account or AI key', async () => {
  const overview = await requestJson('/assistant/overview');
  assert.equal(overview.provider.name, 'MockAiProvider');
  assert.equal(overview.provider.requiresAccount, false);
  assert.equal(overview.provider.requiresApiKey, false);
  assert.equal(overview.provider.deterministic, true);
  assert.ok(overview.presetQuestions.length >= 6);
  assert.ok(overview.guides.length >= 6);

  // Deal lookup as guest returns active public deals, hides hidden/scheduled offers, and every card/source opens
  const dealReply = await requestJson('/assistant/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question: 'Có deal bình giữ nhiệt hoặc mã giảm giá Shopee nào còn hạn không?',
    }),
  });
  assert.equal(dealReply.status, 'answered');
  assert.equal(dealReply.intent, 'deal_lookup');
  const dealIds = dealReply.deals.map((d) => d.id);
  assert.ok(dealIds.includes('thermos'));
  assert.ok(dealIds.includes('home-20k'));
  assert.ok(!dealIds.includes('hidden-deal'));
  assert.ok(!dealIds.includes('scheduled-flash-deal'));

  for (const deal of dealReply.deals) {
    const offerDetail = await requestJson(deal.route);
    assert.equal(offerDetail.id, deal.id);
  }
  for (const source of dealReply.sources) {
    const opened = await requestJson(source.route);
    assert.equal(opened.id, source.id);
  }

  // Usage questions route to the right screens and openable guide sources
  const earnReply = await requestJson('/assistant/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question: 'Làm sao dán link mua hàng tích điểm và khi nào điểm được duyệt?',
    }),
  });
  assert.equal(earnReply.status, 'answered');
  assert.equal(earnReply.intent, 'usage_guide');
  assert.ok(earnReply.suggestedActions.some((a) => a.route === '/purchase'));
  assert.ok(earnReply.sources.some((s) => s.route === '/assistant/guides/earn-points'));
  const guideDetail = await requestJson('/assistant/guides/earn-points');
  assert.equal(guideDetail.id, 'earn-points');
  assert.ok(Array.isArray(guideDetail.steps) && guideDetail.steps.length >= 3);

  await requestJson('/assistant/guides/khong-ton-tai', {}, 404);

  // Replay endpoint runs the question set deterministically across invocations
  const replayFirst = await requestJson('/assistant/replay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const replaySecond = await requestJson('/assistant/replay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(replayFirst.deterministic, true);
  assert.ok(replayFirst.insufficientDataCount >= 2);
  assert.deepEqual(replayFirst, replaySecond);

  // Boundary validation
  await requestJson(
    '/assistant/ask',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '   ' }),
    },
    400,
  );
  await requestJson(
    '/assistant/ask',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'a'.repeat(301) }),
    },
    400,
  );
});

async function signInDemo(credential) {
  const session = await requestJson(
    '/auth/session',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential }),
    },
    201,
  );
  return {
    token: session.token,
    account: session.account,
    headers: {
      Authorization: `Bearer ${session.token}`,
      'Content-Type': 'application/json',
    },
  };
}

async function clearAccountReminders(headers) {
  const current = await requestJson('/account/sale-reminders', { headers });
  for (const item of current.reminders) {
    if (item.state === 'scheduled') {
      await fetch(`${baseUrl}/account/sale-reminders/${item.id}`, {
        method: 'DELETE',
        headers,
      });
    }
  }
}

test('MockAiProvider plans deterministic sale reminder proposals without breaking how-to guides or expired/missing deal checks', () => {
  const provider = new MockAiProvider();
  const morningUtc = new Date('2026-12-09T03:00:00.000Z'); // 10:00:00 in Asia/Ho_Chi_Minh

  const noonPlan = provider.answer(
    'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00',
    sampleCatalog,
    { referenceNow: morningUtc, timeZone: 'Asia/Ho_Chi_Minh' },
  );
  assert.equal(noonPlan.intent, 'action_proposal');
  assert.equal(noonPlan.status, 'action_proposed');
  assert.ok(noonPlan.proposalDraft);
  assert.equal(noonPlan.proposalDraft.offerId, 'thermos');
  assert.equal(noonPlan.proposalDraft.offerTitle, 'Bình giữ nhiệt');
  assert.equal(noonPlan.proposalDraft.triggerAt, '2026-12-09T05:00:00.000Z');
  assert.equal(noonPlan.proposalDraft.timeZone, 'Asia/Ho_Chi_Minh');
  assert.deepEqual(
    noonPlan,
    provider.answer('Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00', sampleCatalog, {
      referenceNow: morningUtc,
      timeZone: 'Asia/Ho_Chi_Minh',
    }),
  );

  // When 12:00 today has already passed (13:00 local = 06:00Z), rolls to next day 12:00 local (05:00Z)
  const afternoonUtc = new Date('2026-12-09T06:00:00.000Z');
  const nextDayNoonPlan = provider.answer(
    'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00',
    sampleCatalog,
    { referenceNow: afternoonUtc, timeZone: 'Asia/Ho_Chi_Minh' },
  );
  assert.equal(nextDayNoonPlan.intent, 'action_proposal');
  assert.equal(nextDayNoonPlan.proposalDraft.triggerAt, '2026-12-10T05:00:00.000Z');

  // Relative durations (with and without Vietnamese accents)
  const after30Sec = provider.answer(
    'Nhắc giờ sale Bình giữ nhiệt sau 30 giây',
    sampleCatalog,
    { referenceNow: morningUtc, timeZone: 'Asia/Ho_Chi_Minh' },
  );
  assert.equal(after30Sec.intent, 'action_proposal');
  assert.equal(after30Sec.proposalDraft.offerId, 'thermos');
  assert.equal(after30Sec.proposalDraft.triggerAt, '2026-12-09T03:00:30.000Z');

  const after15MinUnaccented = provider.answer(
    'dat lich nhac gio sale binh giu nhiet sau 15 phut',
    sampleCatalog,
    { referenceNow: morningUtc, timeZone: 'Asia/Ho_Chi_Minh' },
  );
  assert.equal(after15MinUnaccented.intent, 'action_proposal');
  assert.equal(after15MinUnaccented.proposalDraft.offerId, 'thermos');
  assert.equal(after15MinUnaccented.proposalDraft.triggerAt, '2026-12-09T03:15:00.000Z');

  // How-to questions remain usage_guide and do not create an action proposal
  const howToReminder = provider.answer(
    'Làm sao đặt lịch nhắc ở Đồng hồ săn sale?',
    sampleCatalog,
    { referenceNow: morningUtc, timeZone: 'Asia/Ho_Chi_Minh' },
  );
  assert.equal(howToReminder.intent, 'usage_guide');
  assert.equal(howToReminder.status, 'answered');
  assert.equal(howToReminder.proposalDraft ?? null, null);

  // Expired deals and missing products do not create action proposals
  const expiredReminder = provider.answer(
    'Nhắc tôi săn sale Túi tote canvas lúc 12:00',
    sampleCatalog,
    { referenceNow: morningUtc, timeZone: 'Asia/Ho_Chi_Minh' },
  );
  assert.equal(expiredReminder.status, 'insufficient_data');
  assert.equal(expiredReminder.missingDataReason, 'only_expired_offers');
  assert.equal(expiredReminder.proposalDraft ?? null, null);

  const missingReminder = provider.answer(
    'Nhắc tôi săn sale tủ lạnh Side by Side lúc 12:00',
    sampleCatalog,
    { referenceNow: morningUtc, timeZone: 'Asia/Ho_Chi_Minh' },
  );
  assert.equal(missingReminder.status, 'insufficient_data');
  assert.equal(missingReminder.missingDataReason, 'no_matching_offers');
  assert.equal(missingReminder.proposalDraft ?? null, null);
});

test('Previewing, cancelling, or expiring an action proposal never creates a sale reminder', async () => {
  const operator = await signInDemo('demo-operator');
  const memberA = await signInDemo('demo-a');

  await requestJson('/admin/operations/mock-clock', {
    method: 'POST',
    headers: operator.headers,
    body: JSON.stringify({ at: '2026-12-09T03:00:00Z' }),
  });

  try {
    await clearAccountReminders(memberA.headers);

    // 1. Preview creates pending confirmation session and 0 reminders
    const previewReply = await requestJson('/assistant/ask', {
      method: 'POST',
      headers: memberA.headers,
      body: JSON.stringify({
        question: 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    assert.equal(previewReply.intent, 'action_proposal');
    assert.equal(previewReply.status, 'action_proposed');
    const proposal = previewReply.actionProposal;
    assert.ok(proposal && proposal.id);
    assert.equal(proposal.status, 'pending');
    assert.equal(proposal.offerId, 'thermos');
    assert.equal(proposal.triggerAt, '2026-12-09T05:00:00.000Z');
    assert.equal(proposal.expiresAt, '2026-12-09T03:05:00.000Z');
    assert.equal(proposal.reminder, null);

    const beforeConfirm = await requestJson('/account/sale-reminders', {
      headers: memberA.headers,
    });
    assert.deepEqual(beforeConfirm.reminders, []);

    // 2. Cancelling transitions proposal to cancelled and leaves 0 reminders; confirming after cancel is rejected (409)
    const cancelled = await requestJson(`/assistant/actions/${proposal.id}/cancel`, {
      method: 'POST',
      headers: memberA.headers,
      body: JSON.stringify({}),
    });
    assert.equal(cancelled.outcome, 'cancelled');
    assert.equal(cancelled.proposal.status, 'cancelled');

    await requestJson(
      `/assistant/actions/${proposal.id}/confirm`,
      {
        method: 'POST',
        headers: memberA.headers,
        body: JSON.stringify({}),
      },
      409,
    );

    const afterCancel = await requestJson('/account/sale-reminders', {
      headers: memberA.headers,
    });
    assert.deepEqual(afterCancel.reminders, []);

    // 3. Expiring confirmation session by advancing clock past expiresAt rejects confirm (409) and leaves 0 reminders
    const secondPreview = await requestJson('/assistant/ask', {
      method: 'POST',
      headers: memberA.headers,
      body: JSON.stringify({
        question: 'Đặt lịch nhắc giờ sale Tai nghe Bluetooth lúc 20:00',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    const expiringId = secondPreview.actionProposal.id;
    assert.equal(secondPreview.actionProposal.status, 'pending');

    await requestJson('/admin/operations/mock-clock', {
      method: 'POST',
      headers: operator.headers,
      body: JSON.stringify({ at: '2026-12-09T03:05:01Z' }),
    });

    await requestJson(
      `/assistant/actions/${expiringId}/confirm`,
      {
        method: 'POST',
        headers: memberA.headers,
        body: JSON.stringify({}),
      },
      409,
    );

    const expiredState = await requestJson(`/assistant/actions/${expiringId}`, {
      headers: memberA.headers,
    });
    assert.equal(expiredState.proposal.status, 'expired');
    assert.equal(expiredState.proposal.reminder, null);

    const afterExpire = await requestJson('/account/sale-reminders', {
      headers: memberA.headers,
    });
    assert.deepEqual(afterExpire.reminders, []);
  } finally {
    await requestJson('/admin/operations/mock-clock', {
      method: 'POST',
      headers: operator.headers,
      body: JSON.stringify({ at: null }),
    });
  }
});

test('Execution re-checks session validity, account ownership, customer role, and offer visibility before saving', async () => {
  const operator = await signInDemo('demo-operator');
  const editor = await signInDemo('demo-editor');
  const support = await signInDemo('demo-support');
  const memberA = await signInDemo('demo-a');
  const memberB = await signInDemo('demo-b');

  await requestJson('/admin/operations/mock-clock', {
    method: 'POST',
    headers: operator.headers,
    body: JSON.stringify({ at: '2026-12-09T03:00:00Z' }),
  });

  let earbudsHidden = false;
  try {
    await clearAccountReminders(memberA.headers);
    await clearAccountReminders(memberB.headers);

    const previewA = await requestJson('/assistant/ask', {
      method: 'POST',
      headers: memberA.headers,
      body: JSON.stringify({
        question: 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    const proposalAId = previewA.actionProposal.id;

    // Guest without token -> 401
    await requestJson(
      `/assistant/actions/${proposalAId}/confirm`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
      401,
    );

    // Different member account (B) cannot confirm or cancel A's proposal -> 403
    await requestJson(
      `/assistant/actions/${proposalAId}/confirm`,
      {
        method: 'POST',
        headers: memberB.headers,
        body: JSON.stringify({}),
      },
      403,
    );
    await requestJson(
      `/assistant/actions/${proposalAId}/cancel`,
      {
        method: 'POST',
        headers: memberB.headers,
        body: JSON.stringify({}),
      },
      403,
    );

    // Non-customer staff roles cannot execute member sale reminder proposals or UI schedule endpoint -> 403
    const guestPreview = await requestJson('/assistant/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    for (const staff of [editor, support, operator]) {
      await requestJson(
        `/assistant/actions/${guestPreview.actionProposal.id}/confirm`,
        {
          method: 'POST',
          headers: staff.headers,
          body: JSON.stringify({}),
        },
        403,
      );
      await requestJson(
        '/account/sale-reminders',
        {
          method: 'POST',
          headers: staff.headers,
          body: JSON.stringify({
            requestId: randomUUID(),
            offerId: 'thermos',
            triggerAt: '2026-12-09T05:00:00.000Z',
            timeZone: 'Asia/Ho_Chi_Minh',
          }),
        },
        403,
      );
    }

    // Member A logs out before confirming -> revoked token fails with 401 at execution time
    const signOutResp = await fetch(`${baseUrl}/auth/session`, {
      method: 'DELETE',
      headers: memberA.headers,
    });
    assert.equal(signOutResp.status, 204);

    await requestJson(
      `/assistant/actions/${proposalAId}/confirm`,
      {
        method: 'POST',
        headers: memberA.headers,
        body: JSON.stringify({}),
      },
      401,
    );

    const memberARelogin = await signInDemo('demo-a');
    const remindersAfterBlocked = await requestJson('/account/sale-reminders', {
      headers: memberARelogin.headers,
    });
    assert.deepEqual(remindersAfterBlocked.reminders, []);

    // Offer hidden after preview is re-checked at execution time and rejected without saving
    const earbudsPreview = await requestJson('/assistant/ask', {
      method: 'POST',
      headers: memberARelogin.headers,
      body: JSON.stringify({
        question: 'Đặt lịch nhắc giờ sale Tai nghe Bluetooth lúc 20:00',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    await requestJson('/admin/deals/offers/earbuds/visibility', {
      method: 'POST',
      headers: editor.headers,
      body: JSON.stringify({
        hidden: true,
        note: 'Ẩn tạm deal tai nghe để kiểm tra quyền & điều kiện thực thi đề xuất trợ lý.',
      }),
    });
    earbudsHidden = true;

    await requestJson(
      `/assistant/actions/${earbudsPreview.actionProposal.id}/confirm`,
      {
        method: 'POST',
        headers: memberARelogin.headers,
        body: JSON.stringify({}),
      },
      409,
    );

    const afterHiddenCheck = await requestJson('/account/sale-reminders', {
      headers: memberARelogin.headers,
    });
    assert.deepEqual(afterHiddenCheck.reminders, []);
  } finally {
    if (earbudsHidden) {
      await requestJson('/admin/deals/offers/earbuds/visibility', {
        method: 'POST',
        headers: editor.headers,
        body: JSON.stringify({
          hidden: false,
          note: 'Mở lại deal tai nghe sau kiểm thử đề xuất trợ lý.',
        }),
      });
    }
    await requestJson('/admin/operations/mock-clock', {
      method: 'POST',
      headers: operator.headers,
      body: JSON.stringify({ at: null }),
    });
  }
});

test('Confirmed proposal shares the UI sale reminder flow, isolates accounts, and deduplicates replayed confirmations', async () => {
  const operator = await signInDemo('demo-operator');
  const memberA = await signInDemo('demo-a');
  const memberB = await signInDemo('demo-b');

  await requestJson('/admin/operations/mock-clock', {
    method: 'POST',
    headers: operator.headers,
    body: JSON.stringify({ at: '2026-12-09T03:00:00Z' }),
  });

  try {
    await clearAccountReminders(memberA.headers);
    await clearAccountReminders(memberB.headers);

    // 1. Direct UI scheduling endpoint (/account/sale-reminders) creates real scheduled reminder and deduplicates replay
    const uiRequestId = randomUUID();
    const uiScheduled = await requestJson('/account/sale-reminders', {
      method: 'POST',
      headers: memberA.headers,
      body: JSON.stringify({
        requestId: uiRequestId,
        offerId: 'earbuds',
        triggerAt: '2026-12-09T13:00:00.000Z',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    assert.equal(uiScheduled.replayed, false);
    assert.equal(uiScheduled.reminder.offerId, 'earbuds');
    assert.equal(uiScheduled.reminder.state, 'scheduled');

    const uiReplayed = await requestJson('/account/sale-reminders', {
      method: 'POST',
      headers: memberA.headers,
      body: JSON.stringify({
        requestId: uiRequestId,
        offerId: 'earbuds',
        triggerAt: '2026-12-09T13:00:00.000Z',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    assert.equal(uiReplayed.replayed, true);
    assert.equal(uiReplayed.reminder.id, uiScheduled.reminder.id);

    // 2. Guest previews proposal, signs in as Member A, and confirms -> uses same sale reminder flow and returns real reminder
    const guestPreview = await requestJson('/assistant/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    const proposalId = guestPreview.actionProposal.id;

    const firstConfirm = await requestJson(`/assistant/actions/${proposalId}/confirm`, {
      method: 'POST',
      headers: memberA.headers,
      body: JSON.stringify({}),
    });
    assert.equal(firstConfirm.outcome, 'confirmed');
    assert.equal(firstConfirm.replayed, false);
    assert.equal(firstConfirm.proposal.status, 'confirmed');
    assert.ok(firstConfirm.reminder.id);
    assert.equal(firstConfirm.reminder.offerId, 'thermos');
    assert.equal(firstConfirm.reminder.offerTitle, 'Bình giữ nhiệt');
    assert.equal(firstConfirm.reminder.triggerAt, '2026-12-09T05:00:00.000Z');
    assert.equal(firstConfirm.reminder.state, 'scheduled');

    // 3. Replaying confirmation (sequentially and concurrently) returns replayed=true with the exact same reminder ID and no duplicates
    const [concurrent1, concurrent2] = await Promise.all([
      requestJson(`/assistant/actions/${proposalId}/confirm`, {
        method: 'POST',
        headers: memberA.headers,
        body: JSON.stringify({}),
      }),
      requestJson(`/assistant/actions/${proposalId}/confirm`, {
        method: 'POST',
        headers: memberA.headers,
        body: JSON.stringify({}),
      }),
    ]);
    assert.equal(concurrent1.replayed, true);
    assert.equal(concurrent2.replayed, true);
    assert.equal(concurrent1.reminder.id, firstConfirm.reminder.id);
    assert.equal(concurrent2.reminder.id, firstConfirm.reminder.id);

    // 4. Confirming another proposal for the exact same active (offerId, triggerAt) also reuses the active reminder without duplicating
    const duplicateSlotPreview = await requestJson('/assistant/ask', {
      method: 'POST',
      headers: memberA.headers,
      body: JSON.stringify({
        question: 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    const duplicateSlotConfirm = await requestJson(
      `/assistant/actions/${duplicateSlotPreview.actionProposal.id}/confirm`,
      {
        method: 'POST',
        headers: memberA.headers,
        body: JSON.stringify({}),
      },
    );
    assert.equal(duplicateSlotConfirm.replayed, true);
    assert.equal(duplicateSlotConfirm.reminder.id, firstConfirm.reminder.id);

    // 5. Verify UI reminder list reflects both reminders (1 thermos + 1 earbuds) for A, and 0 for B
    const listA = await requestJson('/account/sale-reminders', {
      headers: memberA.headers,
    });
    const scheduledA = listA.reminders.filter((r) => r.state === 'scheduled');
    assert.equal(scheduledA.length, 2);
    assert.deepEqual(
      scheduledA.map((r) => r.offerId),
      ['thermos', 'earbuds'],
    );

    const listB = await requestJson('/account/sale-reminders', {
      headers: memberB.headers,
    });
    assert.deepEqual(listB.reminders, []);
  } finally {
    await clearAccountReminders(memberA.headers).catch(() => {});
    await requestJson('/admin/operations/mock-clock', {
      method: 'POST',
      headers: operator.headers,
      body: JSON.stringify({ at: null }),
    });
  }
});

