const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const adminBase = '/admin/reconciliation';
const assets = join(__dirname, '../../../apps/mobile/assets/offers');
const sampleJpg = readFileSync(join(assets, 'thermos.jpg'));
const sampleMp4 = readFileSync(join(assets, 'thermos.mp4'));

async function request(path, { method = 'GET', token, data, status = 200 } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (data instanceof FormData) {
    body = data;
  } else if (data !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(data);
  }
  const response = await fetch(api + path, { method, headers, body });
  const contentType = response.headers.get('content-type') ?? '';
  let parsed;
  if (contentType.includes('application/json')) {
    parsed = await response.json();
  } else if (
    contentType.startsWith('image/')
    || contentType.startsWith('video/')
    || contentType.includes('octet-stream')
  ) {
    parsed = Buffer.from(await response.arrayBuffer());
  } else {
    parsed = await response.text();
  }
  assert.equal(
    response.status,
    status,
    `${method} ${path} -> ${response.status}: ${
      Buffer.isBuffer(parsed) ? `<${parsed.length} bytes>` : typeof parsed === 'string' ? parsed : JSON.stringify(parsed)
    }`,
  );
  return { body: parsed, headers: response.headers };
}

async function signIn(credential, expectedStatus = 201) {
  const { body } = await request('/auth/session', {
    method: 'POST',
    data: { credential },
    status: expectedStatus,
  });
  return body;
}

function offsetDate(isoDate, days) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function submitOrderComplaint(token, fields, file = sampleJpg, fileName = 'Hoa-don.jpg') {
  const form = new FormData();
  form.set('requestId', fields.requestId ?? randomUUID());
  form.set('marketplaceId', fields.marketplaceId ?? 'shopee');
  form.set('orderNumber', fields.orderNumber);
  form.set('orderedOn', fields.orderedOn);
  form.set('fileName', fileName);
  form.set('evidence', new Blob([file]), fileName);
  return (await request('/order-complaints', {
    method: 'POST',
    token,
    data: form,
    status: 201,
  })).body;
}

async function supplementComplaintEvidence(token, complaintId, file = sampleMp4, fileName = 'Quay-man-hinh.mp4') {
  const form = new FormData();
  form.set('requestId', randomUUID());
  form.set('fileName', fileName);
  form.set('evidence', new Blob([file]), fileName);
  return (await request(`/order-complaints/${complaintId}/evidence`, {
    method: 'POST',
    token,
    data: form,
    status: 201,
  })).body;
}

test('Chỉ Nhân sự hỗ trợ (support) được phép truy cập dữ liệu đối soát đơn, Hồ sơ khiếu nại, minh chứng riêng tư và lịch sử quyết định', async (t) => {
  const html = await request(adminBase);
  assert.match(html.headers.get('content-type') ?? '', /text\/html/);
  assert.match(html.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  const js = await request(`${adminBase}/reconciliation.js`);
  assert.match(js.headers.get('content-type') ?? '', /javascript/);
  const css = await request(`${adminBase}/reconciliation.css`);
  assert.match(css.headers.get('content-type') ?? '', /text\/css/);

  const [customerA, customerB, editorSession, supportSession] = await Promise.all([
    signIn('demo-a'),
    signIn('demo-b'),
    signIn('demo-editor'),
    signIn('demo-support'),
  ]);
  assert.equal(supportSession.account.role, 'support');
  const support = supportSession.token;

  t.after(async () => {
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: support,
      data: { reset: true },
    });
  });

  const seededOrderId = '0195f000-0000-4000-8000-000000000403';
  const seededComplaintId = '0195f000-0000-4000-8000-000000000405';
  const seededEvidenceId = '0195f000-0000-4000-8000-000000000407';

  // 1) Guest receives 401 on every administrative endpoint
  await request(`${adminBase}/orders`, { status: 401 });
  await request(`${adminBase}/orders/${seededOrderId}`, { status: 401 });
  await request(`${adminBase}/orders/${seededOrderId}/events`, {
    method: 'POST',
    data: { eventId: 'unauth-evt', version: 2, status: 'approved', note: 'Thử không phiên' },
    status: 401,
  });
  await request(`${adminBase}/complaints`, { status: 401 });
  await request(`${adminBase}/complaints/${seededComplaintId}`, { status: 401 });
  await request(`${adminBase}/complaints/${seededComplaintId}/evidence/${seededEvidenceId}`, { status: 401 });
  await request(`${adminBase}/complaints/${seededComplaintId}/respond`, {
    method: 'POST',
    data: { action: 'under_review', note: 'Thử không phiên' },
    status: 401,
  });
  await request(`${adminBase}/complaints/${seededComplaintId}/decide`, {
    method: 'POST',
    data: { outcome: 'approved', note: 'Thử không phiên' },
    status: 401,
  });
  await request(`${adminBase}/history`, { status: 401 });
  await request(`${adminBase}/mock-reset`, { method: 'POST', data: { reset: true }, status: 401 });

  // 2) Customers AND Deal Editor receive 403 on every administrative endpoint
  for (const unauthorizedToken of [customerA.token, customerB.token, editorSession.token]) {
    await request(`${adminBase}/orders`, { token: unauthorizedToken, status: 403 });
    await request(`${adminBase}/orders/${seededOrderId}`, { token: unauthorizedToken, status: 403 });
    await request(`${adminBase}/orders/${seededOrderId}/events`, {
      method: 'POST',
      token: unauthorizedToken,
      data: { eventId: 'forbid-evt', version: 2, status: 'approved', note: 'Thử trái phép' },
      status: 403,
    });
    await request(`${adminBase}/complaints`, { token: unauthorizedToken, status: 403 });
    await request(`${adminBase}/complaints/${seededComplaintId}`, { token: unauthorizedToken, status: 403 });
    await request(`${adminBase}/complaints/${seededComplaintId}/evidence/${seededEvidenceId}`, {
      token: unauthorizedToken,
      status: 403,
    });
    await request(`${adminBase}/complaints/${seededComplaintId}/respond`, {
      method: 'POST',
      token: unauthorizedToken,
      data: { action: 'under_review', note: 'Thử trái phép' },
      status: 403,
    });
    await request(`${adminBase}/complaints/${seededComplaintId}/decide`, {
      method: 'POST',
      token: unauthorizedToken,
      data: { outcome: 'approved', note: 'Thử trái phép' },
      status: 403,
    });
    await request(`${adminBase}/history`, { token: unauthorizedToken, status: 403 });
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: unauthorizedToken,
      data: { reset: true },
      status: 403,
    });
  }

  // Editor also cannot read another member's private complaint evidence on the customer endpoint
  await request(`/order-complaints/${seededComplaintId}/evidence/${seededEvidenceId}`, {
    token: editorSession.token,
    status: 404,
  });

  // 3) Support can query seeded demo-c orders, complaint detail, and private PNG evidence
  const seededOrders = (await request(`${adminBase}/orders?q=MOCK-SEED-SHOPEE-C1`, { token: support })).body;
  assert.equal(seededOrders.orders.length, 1);
  assert.equal(seededOrders.orders[0].id, seededOrderId);
  assert.equal(seededOrders.orders[0].owner.displayName, 'Tài khoản C');
  assert.equal(seededOrders.orders[0].matched, true);
  assert.equal(seededOrders.orders[0].points, 120);

  const seededComplaints = (await request(`${adminBase}/complaints?q=SHOP-CHUA-KHOP-C1`, { token: support })).body;
  assert.equal(seededComplaints.complaints.length, 1);
  assert.equal(seededComplaints.complaints[0].id, seededComplaintId);
  assert.equal(seededComplaints.complaints[0].owner.displayName, 'Tài khoản C');

  const evidence = await request(
    `${adminBase}/complaints/${seededComplaintId}/evidence/${seededEvidenceId}`,
    { token: support },
  );
  assert.equal(evidence.headers.get('content-type'), 'image/png');
  assert.equal(evidence.headers.get('cache-control'), 'private, no-store');
  assert.equal(evidence.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(Buffer.isBuffer(evidence.body) && evidence.body.length > 32);
});

test('Tìm Dòng đơn, đọc Sự kiện đối soát đối tác mock, đối soát / hoàn hàng đồng bộ sang Ví điểm chủ đơn và phát lại giữ đúng một bút toán', async (t) => {
  const memberSubject = `demo-user-ord-${randomUUID().slice(0, 8)}`;
  const [memberSession, supportSession] = await Promise.all([
    signIn(memberSubject),
    signIn('demo-support'),
  ]);
  const member = memberSession.token;
  const support = supportSession.token;

  t.after(async () => {
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: support,
      data: { reset: true },
    });
  });

  // Member creates a multi-line matched Shopee order (120 + 30 pending points) and an unmatched Lazada order
  const shopeeQuote = (await request('/affiliate/preview', {
    method: 'POST',
    data: { offerId: 'thermos' },
  })).body;
  const shopeeClick = (await request('/affiliate/clicks', {
    method: 'POST',
    token: member,
    data: {
      offerId: 'thermos',
      requestId: shopeeQuote.requestId,
      expectedProductUrl: shopeeQuote.productUrl,
    },
    status: 201,
  })).body;
  const matchedOrder = (await request(`/affiliate/clicks/${shopeeClick.id}/mock-orders`, {
    method: 'POST',
    token: member,
    data: { scenario: 'matched-multi-line' },
    status: 201,
  })).body;

  const lazadaUrl = 'https://www.lazada.vn/products/noti-tai-nghe-i2002.html';
  const lazadaQuote = (await request('/affiliate/preview', {
    method: 'POST',
    data: { url: lazadaUrl },
  })).body;
  const lazadaClick = (await request('/affiliate/clicks', {
    method: 'POST',
    token: member,
    data: {
      url: lazadaUrl,
      requestId: lazadaQuote.requestId,
      expectedProductUrl: lazadaQuote.productUrl,
    },
    status: 201,
  })).body;
  const unmatchedOrder = (await request(`/affiliate/clicks/${lazadaClick.id}/mock-orders`, {
    method: 'POST',
    token: member,
    data: { scenario: 'unmatched' },
    status: 201,
  })).body;

  // Support searches matched & unmatched order lines
  const foundMatched = (await request(
    `${adminBase}/orders?q=${encodeURIComponent(matchedOrder.orderNumber)}&marketplaceId=shopee&status=pending`,
    { token: support },
  )).body;
  assert.equal(foundMatched.orders.length, 2);
  const line1 = foundMatched.orders.find((item) => item.sourceLineId === '1');
  const line2 = foundMatched.orders.find((item) => item.sourceLineId === '2');
  assert.ok(line1 && line2);
  assert.equal(line1.owner.id, memberSession.account.id);
  assert.equal(line1.points, 120);
  assert.equal(line2.points, 30);

  const foundUnmatched = (await request(
    `${adminBase}/orders?q=${encodeURIComponent(unmatchedOrder.orderNumber)}&status=unmatched`,
    { token: support },
  )).body;
  assert.equal(foundUnmatched.orders.length, 1);
  assert.equal(foundUnmatched.orders[0].matched, false);
  assert.equal(foundUnmatched.orders[0].owner, null);

  // Unmatched order line cannot be settled directly without click attribution
  await request(`${adminBase}/orders/${foundUnmatched.orders[0].id}/events`, {
    method: 'POST',
    token: support,
    data: {
      eventId: `evt-unmatched-${randomUUID().slice(0, 8)}`,
      version: 2,
      status: 'approved',
      note: 'Thử đối soát đơn chưa khớp',
    },
    status: 409,
  });

  // Read order line detail & mock partner feed
  const detailBefore = (await request(`${adminBase}/orders/${line1.id}`, { token: support })).body;
  assert.equal(detailBefore.order.id, line1.id);
  assert.equal(detailBefore.order.owner.wallet.pending, 150);
  assert.equal(detailBefore.order.owner.wallet.available, 0);
  assert.ok(Array.isArray(detailBefore.mockFeed.suggestedEvents));
  const approveSuggestion = detailBefore.mockFeed.suggestedEvents.find((evt) => evt.status === 'approved');
  assert.ok(approveSuggestion);
  assert.equal(approveSuggestion.version, 2);

  // Validation: empty note rejected (400)
  await request(`${adminBase}/orders/${line1.id}/events`, {
    method: 'POST',
    token: support,
    data: { ...approveSuggestion, note: '   ' },
    status: 400,
  });

  // Apply mock approval event across 4 concurrent requests -> 1 applied, 3 duplicate replays, 1 ledger credit!
  const approvePayload = {
    eventId: approveSuggestion.eventId,
    version: approveSuggestion.version,
    status: 'approved',
    note: 'Đối soát báo cáo Shopee xác nhận giao hàng thành công dòng 1.',
  };
  const burst = await Promise.all(
    Array.from({ length: 4 }, async () =>
      (await request(`${adminBase}/orders/${line1.id}/events`, {
        method: 'POST',
        token: support,
        data: approvePayload,
      })).body,
    ),
  );
  assert.deepEqual(
    burst.map((res) => [res.outcome, res.replayed]).sort(),
    [
      ['applied', false],
      ['duplicate', true],
      ['duplicate', true],
      ['duplicate', true],
    ],
  );
  const appliedLogId = burst[0].log.id;
  assert.ok(burst.every((res) => res.log.id === appliedLogId && res.order.status === 'approved'));

  // Reusing same eventId with conflicting status returns 409
  await request(`${adminBase}/orders/${line1.id}/events`, {
    method: 'POST',
    token: support,
    data: { ...approvePayload, status: 'rejected' },
    status: 409,
  });

  // Member's wallet immediately reflects +120 available and +30 pending (line 2 untouched) with 1 unique available credit
  const memberWalletAfterApprove = (await request('/account/points-wallet', { token: member })).body;
  assert.deepEqual(memberWalletAfterApprove.balances, { available: 120, pending: 30 });
  const line1AvailableEntries = memberWalletAfterApprove.entries.filter(
    (entry) => entry.orderLineId === line1.id && entry.balance === 'available',
  );
  assert.equal(line1AvailableEntries.length, 1);
  assert.equal(line1AvailableEntries[0].points, 120);
  assert.equal(burst[0].log.ledgerEntryId, line1AvailableEntries[0].id);
  assert.equal(burst[0].log.pointsDelta, 120);

  // Out-of-order stale mock event (version 1 <= current sourceVersion 2) is recorded as stale without changing balance
  const staleRes = (await request(`${adminBase}/orders/${line1.id}/events`, {
    method: 'POST',
    token: support,
    data: {
      eventId: `mock-stale-${randomUUID().slice(0, 8)}`,
      version: 1,
      status: 'rejected',
      note: 'Kiểm tra sự kiện đối tác đến trễ phiên bản cũ.',
    },
  })).body;
  assert.equal(staleRes.outcome, 'stale');
  assert.equal(staleRes.replayed, false);
  assert.equal(staleRes.log.pointsDelta, 0);
  assert.equal(staleRes.log.ledgerEntryId, null);
  assert.deepEqual((await request('/account/points-wallet', { token: member })).body.balances, {
    available: 120,
    pending: 30,
  });

  // Return event (version 3, returned) revokes only line 1 (-120 available) and traces in audit history
  const returnRes = (await request(`${adminBase}/orders/${line1.id}/events`, {
    method: 'POST',
    token: support,
    data: {
      eventId: `mock-return-${randomUUID().slice(0, 8)}`,
      version: 3,
      status: 'returned',
      note: 'Sàn gửi sự kiện hoàn dòng đơn 1 sau duyệt.',
    },
  })).body;
  assert.equal(returnRes.outcome, 'applied');
  assert.equal(returnRes.order.status, 'returned');
  assert.equal(returnRes.log.pointsDelta, -120);

  const memberWalletAfterReturn = (await request('/account/points-wallet', { token: member })).body;
  assert.deepEqual(memberWalletAfterReturn.balances, { available: 0, pending: 30 });
  assert.equal(memberWalletAfterReturn.orders.find((o) => o.id === line1.id).status, 'returned');
  assert.equal(memberWalletAfterReturn.orders.find((o) => o.id === line2.id).status, 'pending');

  const orderHistory = (await request(`${adminBase}/history?orderLineId=${line1.id}`, { token: support })).body;
  assert.deepEqual(
    orderHistory.logs.map((entry) => [entry.action, entry.outcome, entry.pointsDelta]),
    [
      ['reconcile_returned', 'applied', -120],
      ['reconcile_rejected', 'stale', 0],
      ['reconcile_approved', 'applied', 120],
    ],
  );
  for (const log of orderHistory.logs) {
    assert.equal(log.actorId, supportSession.account.id);
    assert.equal(log.actorName, 'Hỗ trợ mẫu');
    assert.equal(log.actorRole, 'support');
    assert.equal(log.ownerAccountId, memberSession.account.id);
  }
});

test('Tìm Hồ sơ khiếu nại, phản hồi yêu cầu minh chứng, duyệt/từ chối hiện trong app chủ hồ sơ và gửi lại tác vụ điều chỉnh giữ một bút toán duy nhất', async (t) => {
  const memberSubject = `demo-user-cmp-${randomUUID().slice(0, 8)}`;
  const [memberSession, supportSession] = await Promise.all([
    signIn(memberSubject),
    signIn('demo-support'),
  ]);
  const member = memberSession.token;
  const support = supportSession.token;

  t.after(async () => {
    await request(`${adminBase}/mock-reset`, {
      method: 'POST',
      token: support,
      data: { reset: true },
    });
  });

  const policies = (await request('/order-complaints/policies', { token: member })).body;
  const orderedOn = offsetDate(policies.today, -5);
  const missingOrderNumber = `SHOP-MISSING-${randomUUID().slice(0, 8).toUpperCase()}`;

  const createdCase = await submitOrderComplaint(member, {
    marketplaceId: 'shopee',
    orderNumber: missingOrderNumber,
    orderedOn,
  });

  // 1) Support searches complaint by case code and by order number
  const byCode = (await request(`${adminBase}/complaints?q=${encodeURIComponent(createdCase.code)}`, {
    token: support,
  })).body;
  assert.equal(byCode.complaints.length, 1);
  assert.equal(byCode.complaints[0].id, createdCase.id);
  assert.equal(byCode.complaints[0].owner.id, memberSession.account.id);

  // 2) Support marks under_review with response note, then requests supplemental evidence (with replay check)
  const reviewNote = 'Đã tiếp nhận hồ sơ và đang tra cứu lịch sử đối soát từ Shopee.';
  const reviewed = (await request(`${adminBase}/complaints/${createdCase.id}/respond`, {
    method: 'POST',
    token: support,
    data: {
      requestId: randomUUID(),
      action: 'under_review',
      note: reviewNote,
    },
  })).body;
  assert.equal(reviewed.replayed, false);
  assert.equal(reviewed.complaint.status, 'under_review');

  const evidenceReqId = randomUUID();
  const evidenceReqNote = 'Vui lòng bổ sung video hoặc ảnh chụp rõ mã đơn hàng và trạng thái đã giao trên Shopee.';
  const reqEv1 = (await request(`${adminBase}/complaints/${createdCase.id}/respond`, {
    method: 'POST',
    token: support,
    data: {
      requestId: evidenceReqId,
      action: 'evidence_requested',
      note: evidenceReqNote,
    },
  })).body;
  const reqEvReplay = (await request(`${adminBase}/complaints/${createdCase.id}/respond`, {
    method: 'POST',
    token: support,
    data: {
      requestId: evidenceReqId,
      action: 'evidence_requested',
      note: evidenceReqNote,
    },
  })).body;
  assert.equal(reqEv1.replayed, false);
  assert.equal(reqEvReplay.replayed, true);
  assert.equal(reqEvReplay.log.id, reqEv1.log.id);

  // Conflicting payload with same requestId returns 409
  await request(`${adminBase}/complaints/${createdCase.id}/respond`, {
    method: 'POST',
    token: support,
    data: {
      requestId: evidenceReqId,
      action: 'under_review',
      note: 'Nội dung khác',
    },
    status: 409,
  });

  // Owner's app endpoint (/order-complaints/:id) immediately shows status and staff response notes!
  const memberViewWaiting = (await request(`/order-complaints/${createdCase.id}`, { token: member })).body;
  assert.equal(memberViewWaiting.status, 'evidence_requested');
  assert.deepEqual(
    memberViewWaiting.history.map((h) => [h.status, h.note ?? null]),
    [
      ['submitted', null],
      ['under_review', reviewNote],
      ['evidence_requested', evidenceReqNote],
    ],
  );

  // Cannot finalize decision while waiting for supplemental evidence
  await request(`${adminBase}/complaints/${createdCase.id}/decide`, {
    method: 'POST',
    token: support,
    data: {
      requestId: randomUUID(),
      outcome: 'approved',
      note: 'Thử duyệt sớm khi chưa nhận minh chứng bổ sung',
    },
    status: 409,
  });

  // 3) Owner uploads supplemental MP4 evidence in app -> Support downloads and verifies MP4
  const afterSupplement = await supplementComplaintEvidence(member, createdCase.id, sampleMp4, 'Bang-chung.mp4');
  assert.equal(afterSupplement.status, 'evidence_received');
  const mp4Meta = afterSupplement.evidence.find((e) => e.contentType === 'video/mp4');
  assert.ok(mp4Meta);
  const downloadedMp4 = await request(
    `${adminBase}/complaints/${createdCase.id}/evidence/${mp4Meta.id}`,
    { token: support },
  );
  assert.equal(downloadedMp4.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(downloadedMp4.body, sampleMp4);

  // 4) Support approves complaint with +140 adjustment points — sent 5 times concurrently + 1 sequential replay!
  const decideReqId = randomUUID();
  const approvalNote = 'Đã xác minh video đơn Shopee hợp lệ, duyệt bù 140 điểm khả dụng vào Ví điểm.';
  const decisionPayload = {
    requestId: decideReqId,
    outcome: 'approved',
    adjustmentPoints: 140,
    note: approvalNote,
  };
  const decisionBurst = await Promise.all(
    Array.from({ length: 5 }, async () =>
      (await request(`${adminBase}/complaints/${createdCase.id}/decide`, {
        method: 'POST',
        token: support,
        data: decisionPayload,
      })).body,
    ),
  );
  const sequentialReplay = (await request(`${adminBase}/complaints/${createdCase.id}/decide`, {
    method: 'POST',
    token: support,
    data: { outcome: 'approved', adjustmentPoints: 140, note: approvalNote },
  })).body;

  assert.equal(decisionBurst.filter((r) => r.replayed === false).length, 1);
  assert.equal(decisionBurst.filter((r) => r.replayed === true).length, 4);
  assert.equal(sequentialReplay.replayed, true);

  const adjustment = sequentialReplay.complaint.decision.adjustment;
  assert.ok(adjustment);
  assert.equal(adjustment.points, 140);
  assert.ok(decisionBurst.every((r) => r.complaint.decision.adjustment.id === adjustment.id));

  // Conflicting decision outcome or different adjustmentPoints after resolution is rejected (409)
  await request(`${adminBase}/complaints/${createdCase.id}/decide`, {
    method: 'POST',
    token: support,
    data: { outcome: 'rejected', note: 'Thử đổi sang từ chối' },
    status: 409,
  });
  await request(`${adminBase}/complaints/${createdCase.id}/decide`, {
    method: 'POST',
    token: support,
    data: { outcome: 'approved', adjustmentPoints: 200, note: 'Thử đổi mức điểm bù' },
    status: 409,
  });

  // Owner's app (/order-complaints/:id & /account/points-wallet) sees decision + strictly ONE ledger entry!
  const memberViewResolved = (await request(`/order-complaints/${createdCase.id}`, { token: member })).body;
  assert.equal(memberViewResolved.status, 'resolved');
  assert.equal(memberViewResolved.decision.outcome, 'approved');
  assert.match(memberViewResolved.decision.message, /140|Bù điểm/);
  assert.deepEqual(memberViewResolved.decision.adjustment, adjustment);

  const memberWallet = (await request('/account/points-wallet', { token: member })).body;
  assert.equal(memberWallet.balances.available, 140);
  const complaintEntries = memberWallet.entries.filter((e) => e.complaintId === createdCase.id);
  assert.equal(complaintEntries.length, 1);
  assert.equal(complaintEntries[0].id, adjustment.id);
  assert.equal(complaintEntries[0].points, 140);
  assert.equal(complaintEntries[0].complaintCode, createdCase.code);

  // Audit trail traces all 3 actions on this complaint with single ledgerEntryId
  const caseLogs = (await request(`${adminBase}/history?complaintId=${createdCase.id}`, { token: support })).body;
  assert.deepEqual(
    caseLogs.logs.map((l) => [l.action, l.pointsDelta, l.ledgerEntryId]),
    [
      ['complaint_approved', 140, adjustment.id],
      ['complaint_request_evidence', 0, null],
      ['complaint_review', 0, null],
    ],
  );

  // Duplicate second complaint for the SAME unmatched order keeps strictly ONE ledger entry
  const duplicateOrderCase = await submitOrderComplaint(member, {
    marketplaceId: 'shopee',
    orderNumber: missingOrderNumber,
    orderedOn,
  });
  const dupDecision = (await request(`${adminBase}/complaints/${duplicateOrderCase.id}/decide`, {
    method: 'POST',
    token: support,
    data: {
      outcome: 'approved',
      adjustmentPoints: 140,
      note: 'Đối chiếu hồ sơ trùng mã đơn đã bù trước đó.',
    },
  })).body;
  assert.equal(dupDecision.complaint.decision.adjustment, null);
  assert.equal((await request('/account/points-wallet', { token: member })).body.balances.available, 140);

  // 5) Gift complaint refund & rejected complaint flow
  const gift = (await request('/rewards/demo-phone-card-20k/redeem', {
    method: 'POST',
    token: member,
    data: { requestId: randomUUID() },
  })).body;
  assert.equal(gift.status, 'issued');
  assert.equal((await request('/account/points-wallet', { token: member })).body.balances.available, 100);

  const giftForm = new FormData();
  giftForm.set('requestId', randomUUID());
  giftForm.set('giftId', gift.id);
  giftForm.set('fileName', 'The-loi.jpg');
  giftForm.set('evidence', new Blob([sampleJpg]), 'The-loi.jpg');
  const giftCase = (await request('/order-complaints/gifts', {
    method: 'POST',
    token: member,
    data: giftForm,
    status: 201,
  })).body;

  const giftReqId = randomUUID();
  const [giftApproved, giftReplay] = await Promise.all(
    [1, 2].map(async () =>
      (await request(`${adminBase}/complaints/${giftCase.id}/decide`, {
        method: 'POST',
        token: support,
        data: {
          requestId: giftReqId,
          outcome: 'approved',
          note: 'Xác nhận mã thẻ điện thoại lỗi, hoàn lại 40 điểm đổi quà.',
        },
      })).body,
    ),
  );
  assert.equal(giftApproved.complaint.decision.adjustment.points, 40);
  assert.equal(giftReplay.complaint.decision.adjustment.id, giftApproved.complaint.decision.adjustment.id);

  // Rejected complaint case leaves balance at 140
  const rejectedOrderCase = await submitOrderComplaint(member, {
    marketplaceId: 'lazada',
    orderNumber: `LAZ-REJECT-${randomUUID().slice(0, 6)}`,
    orderedOn,
  });
  const rejectedDecision = (await request(`${adminBase}/complaints/${rejectedOrderCase.id}/decide`, {
    method: 'POST',
    token: support,
    data: {
      requestId: randomUUID(),
      outcome: 'rejected',
      note: 'Ảnh chụp không khớp mã đơn Lazada đã khai báo.',
    },
  })).body;
  assert.equal(rejectedDecision.complaint.decision.outcome, 'rejected');
  assert.equal(rejectedDecision.complaint.decision.adjustment, null);
  assert.match(rejectedDecision.complaint.decision.message, /không khớp mã đơn Lazada/);
  assert.equal((await request('/account/points-wallet', { token: member })).body.balances.available, 140);
});
