const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const basePath = '/loyalty/community-missions';
const assetsDir = join(__dirname, '../../../apps/mobile/assets/offers');
const sampleJpg = readFileSync(join(assetsDir, 'thermos.jpg'));
const sampleMp4 = readFileSync(join(assetsDir, 'thermos.mp4'));
const pngMinimal = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex',
);

const seededShopeeMissionId = '0195f000-0000-7000-8000-000000000101';
const seededLazadaMissionId = '0195f000-0000-7000-8000-000000000102';
const seededExpiredMissionId = '0195f000-0000-7000-8000-000000000103';

async function rawRequest(path, { method = 'GET', token, body, status = 200 } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  let payload = body;
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(api + path, { method, headers, body: payload });
  assert.equal(
    response.status,
    status,
    response.status === status ? '' : `Expected ${status}, got ${response.status}: ${await response.text()}`,
  );
  return response;
}

async function jsonRequest(path, options) {
  const response = await rawRequest(path, options);
  return response.json();
}

async function signIn(credential) {
  const { token } = await jsonRequest('/auth/session', {
    method: 'POST',
    body: { credential },
    status: 201,
  });
  return token;
}

function uploadEvidence(claimId, token, status, fields = {}, file = sampleJpg, mime = 'image/jpeg') {
  const form = new FormData();
  const merged = {
    requestId: randomUUID(),
    fileName: mime === 'video/mp4' ? 'minh-chung.mp4' : 'minh-chung.jpg',
    ...fields,
  };
  for (const [key, value] of Object.entries(merged)) {
    if (value !== undefined && value !== null) {
      form.set(key, String(value));
    }
  }
  if (file !== null) {
    form.set('evidence', new Blob([file], { type: mime }), merged.fileName);
  }
  return rawRequest(`${basePath}/claims/${claimId}/evidence`, {
    method: 'POST',
    token,
    body: form,
    status,
  });
}

test('kiểm tra phân quyền xem bằng chứng, ca cần bổ sung, duyệt thưởng một lần và từ chối', async (t) => {
  // Unauthenticated checks across all endpoints
  await rawRequest(basePath, { status: 401 });
  await rawRequest(basePath, { method: 'POST', body: {}, status: 401 });
  await rawRequest(`${basePath}/review-queue`, { status: 401 });
  await rawRequest(`${basePath}/mock-rule`, { method: 'POST', body: { reset: true }, status: 401 });
  await rawRequest(`${basePath}/${seededShopeeMissionId}/claim`, { method: 'POST', status: 401 });
  await rawRequest(`${basePath}/claims/${randomUUID()}`, { status: 401 });
  await uploadEvidence(randomUUID(), null, 401);
  await rawRequest(`${basePath}/claims/${randomUUID()}/evidence/${randomUUID()}`, { status: 401 });
  await rawRequest(`${basePath}/claims/${randomUUID()}/mock-review`, { method: 'POST', status: 401 });
  await rawRequest(`${basePath}/claims/${randomUUID()}/mock-request-evidence`, { method: 'POST', body: {}, status: 401 });
  await rawRequest(`${basePath}/claims/${randomUUID()}/mock-decision`, { method: 'POST', body: { outcome: 'approved' }, status: 401 });

  const [memberA, memberB1, memberB2, support] = await Promise.all([
    signIn('demo-a'),
    signIn('demo-b'),
    signIn('demo-b'),
    signIn('demo-support'),
  ]);

  t.after(async () => {
    await jsonRequest('/loyalty/mock-clock', { method: 'POST', token: support, body: { at: null } });
    await jsonRequest(`${basePath}/mock-rule`, { method: 'POST', token: support, body: { reset: true } });
  });

  await jsonRequest(`${basePath}/mock-rule`, { method: 'POST', token: support, body: { reset: true } });
  await jsonRequest('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    body: { at: '2026-12-05T09:00:00Z' },
  });

  // Customers cannot access support-only endpoints
  await rawRequest(`${basePath}/review-queue`, { token: memberA, status: 403 });
  await rawRequest(`${basePath}/mock-rule`, { method: 'POST', token: memberA, body: { reset: true }, status: 403 });

  // Expired seeded mission cannot be claimed
  const initialA = await jsonRequest(basePath, { token: memberA });
  const expiredSeed = initialA.missions.find((m) => m.id === seededExpiredMissionId);
  assert.ok(expiredSeed);
  assert.equal(expiredSeed.state, 'expired');
  await rawRequest(`${basePath}/${seededExpiredMissionId}/claim`, {
    method: 'POST',
    token: memberA,
    status: 409,
  });

  // Validation errors when creating a community mission
  for (const invalidBody of [
    { requestId: 'bad', title: 'Hợp lệ', description: 'Mô tả đủ dài', requirements: 'Ảnh rõ nét' },
    { requestId: randomUUID(), title: 'A', description: 'Mô tả đủ dài', requirements: 'Ảnh rõ nét' },
    { requestId: randomUUID(), title: 'Kiểm tra mã', description: 'Mô tả đủ dài', requirements: 'Ảnh rõ nét', referenceUrl: 'ftp://bad.example.com' },
    { requestId: randomUUID(), title: 'Kiểm tra mã', description: 'Mô tả đủ dài', requirements: 'Ảnh rõ nét', expiresAt: '2026-12-05T08:59:00Z' },
    { requestId: randomUUID(), title: 'Kiểm tra mã', description: 'Mô tả đủ dài', requirements: 'Ảnh rõ nét', maxClaims: 51 },
  ]) {
    await rawRequest(basePath, { method: 'POST', token: memberA, body: invalidBody, status: 400 });
  }

  // Member A creates a community mission (idempotent across parallel retries, maxClaims = 1)
  const createRequestId = randomUUID();
  const createPayload = {
    requestId: createRequestId,
    title: 'Xác nhận mã giảm giá gian hàng chính hãng',
    description: 'Quay video hoặc chụp ảnh áp mã thành công tại bước thanh toán để cộng đồng tham khảo.',
    requirements: 'Video MP4 hoặc ảnh JPG/PNG rõ tên shop và số tiền giảm.',
    referenceUrl: 'https://shopee.vn/product/1001/2001',
    maxClaims: 1,
    expiresAt: '2026-12-07T09:00:00Z',
  };
  const createResults = await Promise.all(
    Array.from({ length: 3 }, () =>
      jsonRequest(basePath, { method: 'POST', token: memberA, body: createPayload, status: 201 }),
    ),
  );
  assert.equal(createResults.filter((r) => r.outcome === 'created').length, 1);
  assert.equal(createResults.filter((r) => r.outcome === 'already_created').length, 2);
  const createdMission = createResults[0].mission;
  assert.match(createdMission.code, /^NVCD-\d+$/);
  assert.equal(createdMission.rewardPoints, 25);
  assert.equal(createdMission.ruleVersion, 1);
  assert.equal(createdMission.isCreator, true);

  // Reusing same requestId with different title fails with 409
  await rawRequest(basePath, {
    method: 'POST',
    token: memberA,
    body: { ...createPayload, title: 'Tiêu đề khác' },
    status: 409,
  });

  // Creator A cannot claim their own mission
  await rawRequest(`${basePath}/${createdMission.id}/claim`, {
    method: 'POST',
    token: memberA,
    status: 409,
  });

  // Member B claims A's mission concurrently across 2 devices -> exactly 1 claim
  const walletBStart = await jsonRequest('/account/points-wallet', { token: memberB1 });
  const claimCalls = await Promise.all([
    ...Array.from({ length: 3 }, () =>
      jsonRequest(`${basePath}/${createdMission.id}/claim`, { method: 'POST', token: memberB1 }),
    ),
    ...Array.from({ length: 3 }, () =>
      jsonRequest(`${basePath}/${createdMission.id}/claim`, { method: 'POST', token: memberB2 }),
    ),
  ]);
  assert.equal(claimCalls.filter((r) => r.outcome === 'claimed').length, 1);
  assert.equal(claimCalls.filter((r) => r.outcome === 'already_claimed').length, 5);
  const claimB = claimCalls[0].claim;
  assert.match(claimB.code, /^HSNV-\d+$/);
  assert.equal(claimB.status, 'claimed');
  assert.equal(claimB.rewardPoints, 25);

  // Mission had maxClaims = 1, so another account (support) trying to claim gets 409 full
  await rawRequest(`${basePath}/${createdMission.id}/claim`, {
    method: 'POST',
    token: support,
    status: 409,
  });

  // Support cannot review/approve/request-evidence before initial evidence is uploaded
  await rawRequest(`${basePath}/claims/${claimB.id}/mock-request-evidence`, {
    method: 'POST',
    token: support,
    body: {},
    status: 409,
  });
  await rawRequest(`${basePath}/claims/${claimB.id}/mock-decision`, {
    method: 'POST',
    token: support,
    body: { outcome: 'approved' },
    status: 409,
  });

  // Upload validation, simulated failure, and idempotent video (MP4) upload by Member B
  const initialUploadReqId = randomUUID();
  await uploadEvidence(claimB.id, memberB1, 400, { requestId: initialUploadReqId }, null);
  await uploadEvidence(claimB.id, memberB1, 400, { requestId: initialUploadReqId }, Buffer.from('not-media'));
  await uploadEvidence(claimB.id, memberB1, 413, { requestId: initialUploadReqId }, Buffer.alloc(5 * 1024 * 1024 + 1));
  await uploadEvidence(
    claimB.id,
    memberB1,
    503,
    { requestId: initialUploadReqId, simulateUploadFailure: 'true' },
    sampleMp4,
    'video/mp4',
  );

  // Non-owners (including mission creator A and support) cannot upload evidence to B's claim
  await uploadEvidence(claimB.id, memberA, 404, {}, sampleMp4, 'video/mp4');
  await uploadEvidence(claimB.id, support, 404, {}, sampleMp4, 'video/mp4');

  const [submitted1, submitted2] = await Promise.all([
    (await uploadEvidence(
      claimB.id,
      memberB1,
      201,
      { requestId: initialUploadReqId, fileName: 'video-ap-ma.mp4', note: 'Video quay màn hình áp mã' },
      sampleMp4,
      'video/mp4',
    )).json(),
    (await uploadEvidence(
      claimB.id,
      memberB2,
      201,
      { requestId: initialUploadReqId, fileName: 'video-ap-ma.mp4', note: 'Video quay màn hình áp mã' },
      sampleMp4,
      'video/mp4',
    )).json(),
  ]);
  assert.deepEqual(submitted2, submitted1);
  assert.equal(submitted1.status, 'submitted');
  assert.equal(submitted1.evidence.length, 1);
  assert.equal(submitted1.evidence[0].contentType, 'video/mp4');
  assert.equal(submitted1.evidence[0].roundKind, 'initial');

  // Cannot upload a 2nd time while status is 'submitted' with a new requestId
  await uploadEvidence(claimB.id, memberB1, 409, { requestId: randomUUID() }, sampleJpg);

  // STRICT EVIDENCE ACCESS CONTROL:
  // - Mission creator A (who is a regular customer, NOT the claim owner and NOT support) gets 404!
  // - Submitter B and Support get 200 with private headers and exact MP4 bytes!
  const firstEvidenceId = submitted1.evidence[0].id;
  const firstEvidencePath = `${basePath}/claims/${claimB.id}/evidence/${firstEvidenceId}`;
  await rawRequest(`${basePath}/claims/${claimB.id}`, { token: memberA, status: 404 });
  await rawRequest(firstEvidencePath, { token: memberA, status: 404 });
  await rawRequest(`${basePath}/claims/${randomUUID()}/evidence/${firstEvidenceId}`, { token: memberB1, status: 404 });

  for (const authorizedToken of [memberB1, support]) {
    const fileRes = await rawRequest(firstEvidencePath, { token: authorizedToken, status: 200 });
    assert.equal(fileRes.headers.get('content-type'), 'video/mp4');
    assert.equal(fileRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(fileRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(fileRes.headers.get('content-disposition'), /^attachment;/);
    assert.deepEqual(Buffer.from(await fileRes.arrayBuffer()), sampleMp4);
  }

  // Review flow: mock-review -> mock-request-evidence (ca cần bổ sung) -> supplement PNG/JPG -> approve!
  await rawRequest(`${basePath}/claims/${claimB.id}/mock-review`, { method: 'POST', token: memberB1, status: 403 });
  const underReview = await jsonRequest(`${basePath}/claims/${claimB.id}/mock-review`, {
    method: 'POST',
    token: support,
  });
  assert.equal(underReview.status, 'under_review');

  const requestedSupplement = await jsonRequest(`${basePath}/claims/${claimB.id}/mock-request-evidence`, {
    method: 'POST',
    token: support,
    body: {
      note: 'Vui lòng bổ sung thêm ảnh chụp rõ dòng mã giảm giá đã áp dụng.',
      deadlineAt: '2026-12-08T09:00:00Z',
    },
  });
  assert.equal(requestedSupplement.status, 'evidence_requested');
  assert.equal(
    requestedSupplement.reviewNote,
    'Vui lòng bổ sung thêm ảnh chụp rõ dòng mã giảm giá đã áp dụng.',
  );

  // Cannot approve while waiting for supplemental evidence
  await rawRequest(`${basePath}/claims/${claimB.id}/mock-decision`, {
    method: 'POST',
    token: support,
    body: { outcome: 'approved' },
    status: 409,
  });

  // Member B uploads supplemental PNG/JPG evidence
  const suppReqId = randomUUID();
  const [supp1, supp2] = await Promise.all([
    (await uploadEvidence(
      claimB.id,
      memberB1,
      201,
      { requestId: suppReqId, fileName: 'anh-bo-sung.png', note: 'Ảnh chụp chi tiết mã giảm' },
      pngMinimal,
      'image/png',
    )).json(),
    (await uploadEvidence(
      claimB.id,
      memberB2,
      201,
      { requestId: suppReqId, fileName: 'anh-bo-sung.png', note: 'Ảnh chụp chi tiết mã giảm' },
      pngMinimal,
      'image/png',
    )).json(),
  ]);
  assert.deepEqual(supp2, supp1);
  assert.equal(supp1.status, 'evidence_received');
  assert.equal(supp1.evidence.length, 2);
  assert.equal(supp1.evidence[1].roundKind, 'supplement');
  assert.equal(supp1.evidence[1].contentType, 'image/png');

  // Verify access control on supplemental evidence too
  const secondEvidencePath = `${basePath}/claims/${claimB.id}/evidence/${supp1.evidence[1].id}`;
  await rawRequest(secondEvidencePath, { token: memberA, status: 404 });
  for (const authorizedToken of [memberB1, support]) {
    const pngRes = await rawRequest(secondEvidencePath, { token: authorizedToken, status: 200 });
    assert.equal(pngRes.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await pngRes.arrayBuffer()), pngMinimal);
  }

  // Approve concurrently 6 times -> strictly ONE reward entry (+25 available points)
  await rawRequest(`${basePath}/claims/${claimB.id}/mock-decision`, {
    method: 'POST',
    token: support,
    body: { outcome: 'invalid' },
    status: 400,
  });
  const approvals = await Promise.all(
    Array.from({ length: 6 }, () =>
      jsonRequest(`${basePath}/claims/${claimB.id}/mock-decision`, {
        method: 'POST',
        token: support,
        body: { outcome: 'approved', message: 'Đã đối chiếu đầy đủ video và ảnh bổ sung.' },
      }),
    ),
  );
  const [approvedClaim] = approvals;
  assert.ok(approvals.every((item) =>
    item.status === 'approved'
    && item.decision.adjustment.id === approvedClaim.decision.adjustment.id
    && item.decision.adjustment.points === 25,
  ));
  assert.deepEqual(approvedClaim.history.map((h) => h.status), [
    'claimed',
    'submitted',
    'under_review',
    'evidence_requested',
    'evidence_received',
    'approved',
  ]);

  // Cannot reject or request supplement after approval
  await rawRequest(`${basePath}/claims/${claimB.id}/mock-decision`, {
    method: 'POST',
    token: support,
    body: { outcome: 'rejected' },
    status: 409,
  });
  await rawRequest(`${basePath}/claims/${claimB.id}/mock-request-evidence`, {
    method: 'POST',
    token: support,
    body: { note: 'Thêm ảnh' },
    status: 409,
  });

  const walletBAfterFirst = await jsonRequest('/account/points-wallet', { token: memberB1 });
  assert.equal(walletBAfterFirst.balances.available, walletBStart.balances.available + 25);
  const bClaimEntries = walletBAfterFirst.entries.filter(
    (e) => e.communityMissionClaimId === claimB.id,
  );
  assert.equal(bClaimEntries.length, 1);
  assert.equal(bClaimEntries[0].points, 25);
  assert.equal(bClaimEntries[0].communityMissionClaimCode, claimB.code);

  // Completing a SECOND distinct eligible mission (seededShopeeMissionId, +45 points) creates 1 reward for it too
  const secondClaimRes = await jsonRequest(`${basePath}/${seededShopeeMissionId}/claim`, {
    method: 'POST',
    token: memberB1,
  });
  const secondClaim = secondClaimRes.claim;
  await uploadEvidence(secondClaim.id, memberB1, 201, { fileName: 'shopee-deal.jpg' }, sampleJpg);
  // Check memberB's evidence is hidden from memberA (404)
  const secondDetail = await jsonRequest(`${basePath}/claims/${secondClaim.id}`, { token: memberB1 });
  await rawRequest(
    `${basePath}/claims/${secondClaim.id}/evidence/${secondDetail.evidence[0].id}`,
    { token: memberA, status: 404 },
  );
  await jsonRequest(`${basePath}/claims/${secondClaim.id}/mock-decision`, {
    method: 'POST',
    token: support,
    body: { outcome: 'approved' },
  });

  // Rejection case on 3rd mission (seededLazadaMissionId, +60 points) creates ZERO reward entries
  const rejectedClaimRes = await jsonRequest(`${basePath}/${seededLazadaMissionId}/claim`, {
    method: 'POST',
    token: memberB1,
  });
  const rejectedClaim = rejectedClaimRes.claim;
  await uploadEvidence(rejectedClaim.id, memberB1, 201, { fileName: 'lazada-mo.jpg' }, sampleJpg);
  const [rejected1, rejected2] = await Promise.all([
    jsonRequest(`${basePath}/claims/${rejectedClaim.id}/mock-decision`, {
      method: 'POST',
      token: support,
      body: { outcome: 'rejected', message: 'Ảnh chụp không đúng sản phẩm trong nhiệm vụ.' },
    }),
    jsonRequest(`${basePath}/claims/${rejectedClaim.id}/mock-decision`, {
      method: 'POST',
      token: support,
      body: { outcome: 'rejected', message: 'Ảnh chụp không đúng sản phẩm trong nhiệm vụ.' },
    }),
  ]);
  assert.deepEqual(rejected2, rejected1);
  assert.equal(rejected1.status, 'rejected');
  assert.equal(rejected1.decision.outcome, 'rejected');
  assert.equal(rejected1.decision.adjustment, null);

  const walletBFinal = await jsonRequest('/account/points-wallet', { token: memberB1 });
  assert.equal(walletBFinal.balances.available, walletBStart.balances.available + 25 + 45);
  assert.equal(
    walletBFinal.entries.filter((e) => e.communityMissionClaimId === secondClaim.id).length,
    1,
  );
  assert.equal(
    walletBFinal.entries.some((e) => e.communityMissionClaimId === rejectedClaim.id),
    false,
  );
});

test('xử lý các ca hết hạn nộp ban đầu, hết hạn bổ sung và giữ phiên bản thể lệ đã khóa', async (t) => {
  const [memberA, memberB, support] = await Promise.all([
    signIn('demo-a'),
    signIn('demo-b'),
    signIn('demo-support'),
  ]);

  t.after(async () => {
    await jsonRequest('/loyalty/mock-clock', { method: 'POST', token: support, body: { at: null } });
    await jsonRequest(`${basePath}/mock-rule`, { method: 'POST', token: support, body: { reset: true } });
  });

  await jsonRequest(`${basePath}/mock-rule`, { method: 'POST', token: support, body: { reset: true } });
  await jsonRequest('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    body: { at: '2026-12-10T02:00:00Z' },
  });

  const walletAStart = await jsonRequest('/account/points-wallet', { token: memberA });

  // Member B creates two short-lived missions under rule v1 (+25 points):
  // - Mission 1: expires at 04:00Z (for testing initial submission expiration)
  // - Mission 2: expires at 06:00Z (for testing supplement expiration)
  // - Mission 3: expires at 12:00Z (for testing rule v1 pinning when v2 is published)
  const m1 = (await jsonRequest(basePath, {
    method: 'POST',
    token: memberB,
    status: 201,
    body: {
      requestId: randomUUID(),
      title: 'Nhiệm vụ thử hết hạn nộp lần đầu',
      description: 'Kiểm tra ca nhận nhiệm vụ nhưng quá hạn chưa gửi minh chứng.',
      requirements: 'Ảnh chụp màn hình hợp lệ.',
      expiresAt: '2026-12-10T04:00:00Z',
    },
  })).mission;

  const m2 = (await jsonRequest(basePath, {
    method: 'POST',
    token: memberB,
    status: 201,
    body: {
      requestId: randomUUID(),
      title: 'Nhiệm vụ thử hết hạn bổ sung minh chứng',
      description: 'Kiểm tra ca được yêu cầu bổ sung nhưng để quá hạn bổ sung.',
      requirements: 'Ảnh hoặc video bổ sung rõ nét.',
      expiresAt: '2026-12-10T06:00:00Z',
    },
  })).mission;

  const m3 = (await jsonRequest(basePath, {
    method: 'POST',
    token: memberB,
    status: 201,
    body: {
      requestId: randomUUID(),
      title: 'Nhiệm vụ thử khóa phiên bản thể lệ v1',
      description: 'Kiểm tra lượt nhận giữ nguyên mức thưởng thể lệ v1 khi sang v2.',
      requirements: 'Ảnh chụp ưu đãi.',
      expiresAt: '2026-12-10T12:00:00Z',
    },
  })).mission;

  // Member A claims all three at 02:00Z
  const c1 = (await jsonRequest(`${basePath}/${m1.id}/claim`, { method: 'POST', token: memberA })).claim;
  const c2 = (await jsonRequest(`${basePath}/${m2.id}/claim`, { method: 'POST', token: memberA })).claim;
  const c3 = (await jsonRequest(`${basePath}/${m3.id}/claim`, { method: 'POST', token: memberA })).claim;

  // On c2: Member A uploads initial evidence at 02:00Z, and Support requests supplement due by 05:00Z
  await uploadEvidence(c2.id, memberA, 201, { fileName: 'lan-dau.jpg' }, sampleJpg);
  await jsonRequest(`${basePath}/claims/${c2.id}/mock-request-evidence`, {
    method: 'POST',
    token: support,
    body: {
      note: 'Cần bổ sung video quay trực tiếp trước 12:00 giờ Việt Nam.',
      deadlineAt: '2026-12-10T05:00:00Z',
    },
  });

  // Advance clock to 04:30Z -> c1 (claimed, due 04:00Z) expires; c2 (due 05:00Z) still open for supplement
  await jsonRequest('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    body: { at: '2026-12-10T04:30:00Z' },
  });

  // Late initial upload on c1 fails with 409 and persists 'expired' state
  await uploadEvidence(c1.id, memberA, 409, { fileName: 'tre-han.jpg' }, sampleJpg);
  const c1Expired = await jsonRequest(`${basePath}/claims/${c1.id}`, { token: memberA });
  assert.equal(c1Expired.status, 'expired');
  assert.deepEqual(c1Expired.history.map((h) => h.status), ['claimed', 'expired']);
  await rawRequest(`${basePath}/claims/${c1.id}/mock-decision`, {
    method: 'POST',
    token: support,
    body: { outcome: 'approved' },
    status: 409,
  });

  // Advance clock to 05:15Z -> c2 (evidence_requested, due 05:00Z) now expires!
  await jsonRequest('/loyalty/mock-clock', {
    method: 'POST',
    token: support,
    body: { at: '2026-12-10T05:15:00Z' },
  });

  await uploadEvidence(c2.id, memberA, 409, { fileName: 'bo-sung-tre.mp4' }, sampleMp4, 'video/mp4');
  const c2Expired = await jsonRequest(`${basePath}/claims/${c2.id}`, { token: memberA });
  assert.equal(c2Expired.status, 'expired');
  assert.deepEqual(c2Expired.history.map((h) => h.status), [
    'claimed',
    'submitted',
    'evidence_requested',
    'expired',
  ]);
  await rawRequest(`${basePath}/claims/${c2.id}/mock-decision`, {
    method: 'POST',
    token: support,
    body: { outcome: 'approved' },
    status: 409,
  });

  // Publish rule v2 (memberRewardPoints: 40, allowMemberCreate: false)
  const ruleV2 = await jsonRequest(`${basePath}/mock-rule`, {
    method: 'POST',
    token: support,
    body: {
      title: 'Nhiệm vụ cộng đồng v2',
      timeZone: 'Asia/Ho_Chi_Minh',
      allowMemberCreate: false,
      memberRewardPoints: 40,
      maxClaimsLimit: 10,
      supplementHours: 12,
    },
  });
  assert.equal(ruleV2.rule.version, 2);

  // Member creation is now closed under v2
  await rawRequest(basePath, {
    method: 'POST',
    token: memberB,
    body: {
      requestId: randomUUID(),
      title: 'Thử tạo khi đang đóng',
      description: 'Không được tạo khi allowMemberCreate = false.',
      requirements: 'Ảnh chụp.',
      durationHours: 24,
    },
    status: 409,
  });

  // c3 (claimed under v1) still completes and awards +25 points with ruleVersion = 1!
  await uploadEvidence(c3.id, memberA, 201, { fileName: 'hop-le-v1.jpg' }, sampleJpg);
  const c3Approved = await jsonRequest(`${basePath}/claims/${c3.id}/mock-decision`, {
    method: 'POST',
    token: support,
    body: { outcome: 'approved' },
  });
  assert.equal(c3Approved.status, 'approved');
  assert.equal(c3Approved.ruleVersion, 1);
  assert.equal(c3Approved.decision.adjustment.points, 25);

  const walletAEnd = await jsonRequest('/account/points-wallet', { token: memberA });
  assert.equal(walletAEnd.balances.available, walletAStart.balances.available + 25);
  assert.equal(walletAEnd.entries.some((e) => e.communityMissionClaimId === c1.id), false);
  assert.equal(walletAEnd.entries.some((e) => e.communityMissionClaimId === c2.id), false);
  const c3Entries = walletAEnd.entries.filter((e) => e.communityMissionClaimId === c3.id);
  assert.equal(c3Entries.length, 1);
  assert.equal(c3Entries[0].ruleVersion, 1);
});

