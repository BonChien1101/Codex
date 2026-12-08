const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const adminBase = '/admin/deals';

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

test('Phân quyền Biên tập viên tách biệt với khách/hỗ trợ và ghi Nhật ký biên tập deal cho mọi thay đổi nội dung', async (t) => {
  const html = await request(adminBase);
  assert.match(html.headers.get('content-type') ?? '', /text\/html/);
  assert.match(html.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  const js = await request(`${adminBase}/deals.js`);
  assert.match(js.headers.get('content-type') ?? '', /javascript/);
  const css = await request(`${adminBase}/deals.css`);
  assert.match(css.headers.get('content-type') ?? '', /text\/css/);

  const [customerA, customerB, support, editorSession] = await Promise.all([
    signIn('demo-a'),
    signIn('demo-b'),
    signIn('demo-support'),
    signIn('demo-editor'),
  ]);
  assert.equal(editorSession.account.role, 'editor');
  assert.equal(editorSession.account.displayName, 'Biên tập viên mẫu');

  const editor = editorSession.token;
  const offerId = `deal-audit-${randomUUID().slice(0, 8)}`;

  t.after(async () => {
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: editor,
      data: { reset: true },
    });
  });

  // 1) Guest receives 401 on every administrative endpoint
  await request(`${adminBase}/offers`, { status: 401 });
  await request(`${adminBase}/history`, { status: 401 });
  await request(`${adminBase}/offers`, {
    method: 'POST',
    data: { title: 'Chưa đăng nhập' },
    status: 401,
  });
  await request(`${adminBase}/offers/thermos`, {
    method: 'PUT',
    data: { title: 'Chưa đăng nhập' },
    status: 401,
  });
  await request(`${adminBase}/offers/thermos/visibility`, {
    method: 'POST',
    data: { hidden: true, note: 'Ẩn thử' },
    status: 401,
  });
  await request(`${adminBase}/mock-clock`, {
    method: 'POST',
    data: { at: null },
    status: 401,
  });

  // 2) Customers AND Support are denied (403) on Deal Editorial API,
  //    while Editor is denied (403) on Community Moderation API.
  for (const unauthorizedToken of [customerA.token, customerB.token, support.token]) {
    await request(`${adminBase}/offers`, { token: unauthorizedToken, status: 403 });
    await request(`${adminBase}/history`, { token: unauthorizedToken, status: 403 });
    await request(`${adminBase}/offers`, {
      method: 'POST',
      token: unauthorizedToken,
      data: {
        id: offerId,
        kind: 'deal',
        title: 'Không đủ quyền',
        description: 'Thử đăng deal từ tài khoản không có vai trò editor',
        marketplaceId: 'shopee',
        categoryId: 'home',
        priceVnd: 99000,
        expiresAt: '2026-12-20T10:00:00+07:00',
        note: 'Thử quyền',
      },
      status: 403,
    });
    await request(`${adminBase}/offers/thermos/visibility`, {
      method: 'POST',
      token: unauthorizedToken,
      data: { hidden: true, note: 'Thử ẩn trái phép' },
      status: 403,
    });
  }
  await request('/admin/moderation/queue', { token: editor, status: 403 });

  // 3) Input validation checks (audit note required, valid schedule intervals, marketplace URL match)
  await request(`${adminBase}/mock-clock`, {
    method: 'POST',
    token: editor,
    data: { at: '2026-12-08T09:00:00+07:00' },
  });

  const basePayload = {
    id: offerId,
    kind: 'deal',
    title: 'Nồi chiên không dầu 5L',
    description: 'Bản dung tích lớn giảm sâu khung giờ sáng',
    marketplaceId: 'shopee',
    categoryId: 'home',
    priceVnd: 899000,
    affiliateUrl: 'https://shopee.vn/product/1001/9901',
    terms: 'Áp dụng tối đa 1 sản phẩm mỗi tài khoản tại gian hàng chính hãng.',
    startsAt: '2026-12-08T09:00:00+07:00',
    expiresAt: '2026-12-10T23:59:00+07:00',
    sortOrder: 0,
    note: '  Đăng mới ưu đãi gia dụng khung giờ sáng.  ',
  };

  await request(`${adminBase}/offers`, {
    method: 'POST',
    token: editor,
    data: { ...basePayload, note: '   ' },
    status: 400,
  });
  await request(`${adminBase}/offers`, {
    method: 'POST',
    token: editor,
    data: { ...basePayload, expiresAt: '2026-12-08T08:59:00+07:00' },
    status: 400,
  });
  await request(`${adminBase}/offers`, {
    method: 'POST',
    token: editor,
    data: { ...basePayload, hideAt: '2026-12-08T08:30:00+07:00' },
    status: 400,
  });
  await request(`${adminBase}/offers`, {
    method: 'POST',
    token: editor,
    data: { ...basePayload, startsAt: '2026-12-08T09:00:00' }, // missing offset
    status: 400,
  });
  await request(`${adminBase}/offers`, {
    method: 'POST',
    token: editor,
    data: { ...basePayload, affiliateUrl: 'https://www.lazada.vn/products/sai-san-i2002.html' },
    status: 400,
  });

  // 4) Create, duplicate check, update, hide, and unhide all write detailed editorial audit logs
  const created = (await request(`${adminBase}/offers`, {
    method: 'POST',
    token: editor,
    data: basePayload,
    status: 201,
  })).body;
  assert.equal(created.offer.id, offerId);
  assert.equal(created.offer.status, 'active');
  assert.equal(created.log.action, 'created');
  assert.equal(created.log.note, 'Đăng mới ưu đãi gia dụng khung giờ sáng.');

  await request(`${adminBase}/offers`, {
    method: 'POST',
    token: editor,
    data: basePayload,
    status: 409,
  });

  const updated = (await request(`${adminBase}/offers/${offerId}`, {
    method: 'PUT',
    token: editor,
    data: {
      ...basePayload,
      title: 'Nồi chiên không dầu 5L bản Pro',
      priceVnd: 849000,
      note: 'Điều chỉnh giảm thêm 50.000 ₫ và cập nhật tên phiên bản.',
    },
  })).body;
  assert.equal(updated.offer.title, 'Nồi chiên không dầu 5L bản Pro');
  assert.equal(updated.offer.priceVnd, 849000);
  assert.equal(updated.log.action, 'updated');
  assert.ok(updated.log.changedFields.includes('title'));
  assert.ok(updated.log.changedFields.includes('priceVnd'));

  const hiddenRes = (await request(`${adminBase}/offers/${offerId}/visibility`, {
    method: 'POST',
    token: editor,
    data: { hidden: true, note: 'Tạm ẩn ưu đãi do gian hàng hết suất.' },
  })).body;
  assert.equal(hiddenRes.offer.hidden, true);
  assert.equal(hiddenRes.offer.status, 'hidden');
  assert.equal(hiddenRes.log.action, 'hidden');

  const unhiddenRes = (await request(`${adminBase}/offers/${offerId}/visibility`, {
    method: 'POST',
    token: editor,
    data: { hidden: false, note: 'Mở lại ưu đãi sau khi gian hàng bổ sung tồn.' },
  })).body;
  assert.equal(unhiddenRes.offer.hidden, false);
  assert.equal(unhiddenRes.offer.status, 'active');
  assert.equal(unhiddenRes.log.action, 'unhidden');

  const history = (await request(`${adminBase}/history?offerId=${offerId}`, { token: editor })).body;
  assert.deepEqual(
    history.logs.map((entry) => [entry.action, entry.note]),
    [
      ['unhidden', 'Mở lại ưu đãi sau khi gian hàng bổ sung tồn.'],
      ['hidden', 'Tạm ẩn ưu đãi do gian hàng hết suất.'],
      ['updated', 'Điều chỉnh giảm thêm 50.000 ₫ và cập nhật tên phiên bản.'],
      ['created', 'Đăng mới ưu đãi gia dụng khung giờ sáng.'],
    ],
  );
  for (const entry of history.logs) {
    assert.equal(entry.offerId, offerId);
    assert.equal(entry.actorId, editorSession.account.id);
    assert.equal(entry.actorName, 'Biên tập viên mẫu');
    assert.equal(entry.actorRole, 'editor');
    assert.ok(Number.isFinite(Date.parse(entry.recordedAt)));
    assert.equal(typeof entry.snapshot, 'object');
  }
});

test('Lên lịch mở và ẩn deal theo thời gian local đồng bộ nhất quán trên Trang chủ, Deal Feed, liên kết chi tiết và luồng mua tích điểm', async (t) => {
  const [editorSession, memberSession] = await Promise.all([
    signIn('demo-editor'),
    signIn('demo-a'),
  ]);
  const editor = editorSession.token;
  const member = memberSession.token;
  const dealId = `flash-local-${randomUUID().slice(0, 8)}`;
  const tokyoVoucherId = `voucher-tokyo-${randomUUID().slice(0, 8)}`;

  t.after(async () => {
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: editor,
      data: { reset: true },
    });
  });

  // Start local clock at 09:30:00 Vietnam time (UTC+07:00 -> 02:30:00Z)
  await request(`${adminBase}/mock-clock`, {
    method: 'POST',
    token: editor,
    data: { at: '2026-12-08T09:30:00+07:00' },
  });

  // Schedule a deal for 10:00:00+07:00, auto-hide at 11:30:00+07:00, expire at 14:00:00+07:00
  const scheduled = (await request(`${adminBase}/offers`, {
    method: 'POST',
    token: editor,
    data: {
      id: dealId,
      kind: 'deal',
      title: 'Bàn phím cơ không dây Flash 10h',
      description: 'Mở bán đúng 10:00 giờ Việt Nam và tự ẩn lúc 11:30',
      marketplaceId: 'lazada',
      categoryId: 'tech',
      priceVnd: 459000,
      affiliateUrl: 'https://www.lazada.vn/products/ban-phim-flash-i9031.html',
      terms: 'Áp dụng khung 10:00 - 11:30 giờ địa phương.',
      startsAt: '2026-12-08T10:00:00+07:00',
      hideAt: '2026-12-08T11:30:00+07:00',
      expiresAt: '2026-12-08T14:00:00+07:00',
      sortOrder: -5,
      note: 'Lên lịch mở 10:00 và tự động ẩn 11:30 theo giờ local.',
    },
    status: 201,
  })).body;
  assert.equal(scheduled.offer.status, 'scheduled');
  assert.equal(scheduled.offer.publicVisible, false);
  assert.equal(scheduled.log.action, 'scheduled');

  // Also schedule a voucher from a UTC+09:00 browser local clock (12:00+09:00 === 10:00+07:00 === 03:00Z)
  await request(`${adminBase}/offers`, {
    method: 'POST',
    token: editor,
    data: {
      id: tokyoVoucherId,
      kind: 'voucher',
      title: 'Mã giảm 40K mở theo múi giờ +09:00',
      description: 'Kiểm chứng quy đổi đồng nhất giữa các múi giờ local',
      marketplaceId: 'tiktok-shop',
      categoryId: 'fashion',
      voucherCode: 'LOCAL40K',
      startsAt: '2026-12-08T12:00:00+09:00',
      expiresAt: '2026-12-08T18:00:00+09:00',
      sortOrder: -4,
      note: 'Lên lịch từ trình duyệt múi giờ UTC+09:00.',
    },
    status: 201,
  });

  // 1) At 09:59:59+07:00 (1 second before scheduled local start): hidden from /home, /deals, /offers/:id, and affiliate
  await request(`${adminBase}/mock-clock`, {
    method: 'POST',
    token: editor,
    data: { at: '2026-12-08T09:59:59+07:00' },
  });

  const homeBefore = (await request('/home')).body;
  assert.ok(!homeBefore.offers.some((item) => item.id === dealId));
  assert.ok(!homeBefore.offers.some((item) => item.id === tokyoVoucherId));

  const feedBefore = (await request('/deals')).body;
  assert.ok(!feedBefore.offers.some((item) => item.id === dealId));
  const searchBefore = (await request('/deals?q=ban%20phim%20co%20khong%20day')).body;
  assert.equal(searchBefore.offers.length, 0);

  await request(`/offers/${dealId}`, { status: 404 });
  await request(`/offers/${tokyoVoucherId}`, { status: 404 });
  await request('/affiliate/preview', {
    method: 'POST',
    data: { offerId: dealId },
    status: 404,
  });
  await request('/loyalty/missions/deal-views', {
    method: 'POST',
    token: member,
    data: { offerId: dealId },
    status: 404,
  });

  // 2) At 10:00:00+07:00 (exact scheduled local start; also 12:00:00+09:00): both open immediately!
  await request(`${adminBase}/mock-clock`, {
    method: 'POST',
    token: editor,
    data: { at: '2026-12-08T10:00:00+07:00' },
  });

  const homeOpen = (await request('/home')).body;
  const homeDeal = homeOpen.offers.find((item) => item.id === dealId);
  assert.ok(homeDeal);
  assert.equal(homeDeal.expired, false);
  assert.equal(homeDeal.priceVnd, 459000);
  assert.ok(homeOpen.offers.some((item) => item.id === tokyoVoucherId));

  const feedOpen = (await request('/deals')).body;
  assert.equal(feedOpen.offers[0].id, dealId);

  const detailOpen = (await request(`/offers/${dealId}`)).body;
  assert.equal(detailOpen.title, 'Bàn phím cơ không dây Flash 10h');
  assert.equal(detailOpen.expired, false);
  assert.equal(detailOpen.hasAffiliateLink, true);
  assert.equal(detailOpen.marketplaceName, 'Lazada');

  const voucherOpen = (await request(`/offers/${tokyoVoucherId}`)).body;
  assert.equal(voucherOpen.voucherCode, 'LOCAL40K');
  assert.equal(voucherOpen.expired, false);

  const previewOpen = (await request('/affiliate/preview', {
    method: 'POST',
    data: { offerId: dealId },
  })).body;
  assert.equal(previewOpen.marketplaceId, 'lazada');

  // 3) At 11:30:00+07:00 (exact local auto-hide instant `hideAt`): deal automatically hides from feed & detail link!
  await request(`${adminBase}/mock-clock`, {
    method: 'POST',
    token: editor,
    data: { at: '2026-12-08T11:30:00+07:00' },
  });

  const adminAtAutoHide = (await request(`${adminBase}/offers`, { token: editor })).body;
  const adminDealState = adminAtAutoHide.offers.find((item) => item.id === dealId);
  assert.equal(adminDealState.status, 'hidden');
  assert.equal(adminDealState.hiddenReason, 'scheduled_hide');
  assert.equal(adminDealState.publicVisible, false);

  const homeAtHide = (await request('/home')).body;
  assert.ok(!homeAtHide.offers.some((item) => item.id === dealId));
  const feedAtHide = (await request('/deals?q=ban%20phim%20co%20khong%20day')).body;
  assert.equal(feedAtHide.offers.length, 0);
  await request(`/offers/${dealId}`, { status: 404 });
  await request('/affiliate/preview', {
    method: 'POST',
    data: { offerId: dealId },
    status: 404,
  });

  // 4) Editor re-opens the deal (clears scheduled hide), then at 14:05:00+07:00 it shows as expired (`expired: true`),
  //    and manual hide removes it completely from `/home`, `/deals`, and `/offers/:id`!
  await request(`${adminBase}/offers/${dealId}/visibility`, {
    method: 'POST',
    token: editor,
    data: { hidden: false, note: 'Mở lại sau khung ẩn tự động để người dùng xem đến khi hết hạn.' },
  });
  const detailReopened = (await request(`/offers/${dealId}`)).body;
  assert.equal(detailReopened.expired, false);

  await request(`${adminBase}/mock-clock`, {
    method: 'POST',
    token: editor,
    data: { at: '2026-12-08T14:05:00+07:00' },
  });
  const detailExpired = (await request(`/offers/${dealId}`)).body;
  assert.equal(detailExpired.expired, true);
  await request('/affiliate/preview', {
    method: 'POST',
    data: { offerId: dealId },
    status: 409,
  });

  await request(`${adminBase}/offers/${dealId}/visibility`, {
    method: 'POST',
    token: editor,
    data: { hidden: true, note: 'Ẩn hẳn deal sau khi chương trình kết thúc.' },
  });
  assert.ok(!(await request('/home')).body.offers.some((item) => item.id === dealId));
  assert.ok(!(await request('/deals')).body.offers.some((item) => item.id === dealId));
  await request(`/offers/${dealId}`, { status: 404 });
});
