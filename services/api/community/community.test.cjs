const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const feed = '/community/posts';
const sample = readFileSync(join(__dirname, '../../../apps/mobile/assets/offers/thermos.jpg'));

async function request(path, status, { token, method, body } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch(api + path, { method, headers, body });
  const matches = [].concat(status).includes(response.status);
  assert.ok(matches, matches ? '' : `Expected ${status}, got ${response.status}: ${await response.text()}`);
  return response;
}

async function signIn(credential) {
  const response = await request('/auth/session', 201, { method: 'POST', body: { credential } });
  return (await response.json()).token;
}

async function posts(path = feed, token) {
  return (await (await request(path, 200, { token })).json()).posts;
}

function upload(path, status, token, bytes = sample) {
  const body = new FormData();
  body.set('image', new Blob([bytes], { type: 'image/jpeg' }), 'sample.jpg');
  return request(`${path}/image`, status, { token, method: 'PUT', body });
}

test('draft, review, public feed and link respect the same permissions for the post and image', async () => {
  const [owner, other, support] = await Promise.all(['demo-a', 'demo-b', 'demo-support'].map(signIn));
  const id = randomUUID();
  const path = `${feed}/${id}`;
  const imagePath = `${path}/image`;
  const mine = `${feed}/mine`;
  const body = { title: 'Ưu đãi cuối tuần', body: 'Đính kèm ảnh và liên kết.', linkUrl: 'https://example.com/deal' };
  const save = { token: owner, method: 'PUT', body };
  const submit = { token: owner, method: 'POST' };
  const moderation = (status, token = support) => ({ token, method: 'POST', body: { status } });

  async function assertPrivate(status) {
    for (const token of [undefined, other]) {
      await request(path, 404, { token });
      await request(imagePath, 404, { token });
    }
    assert.equal((await (await request(path, 200, { token: owner })).json()).status, status);
    await request(imagePath, 200, { token: owner });
    assert.ok(!(await posts()).some((post) => post.id === id));
  }

  await request(path, 401, { ...save, token: undefined });
  const draft = await (await request(path, 200, save)).json();
  assert.equal(draft.status, 'draft');
  await request(path, 200, save);
  await upload(path, 204, owner);
  await assertPrivate('draft');
  await request(path, 404, { token: support });
  assert.equal((await posts(mine, owner)).filter((post) => post.id === id).length, 1);
  assert.ok(!(await posts(mine, other)).some((post) => post.id === id));
  await request(`${path}/mock-moderation`, 404, moderation('published'));

  await request(`${path}/submit`, 200, submit);
  const pending = await (await request(`${path}/submit`, 200, submit)).json();
  assert.equal(pending.status, 'pending');
  assert.equal(pending.linkUrl, body.linkUrl);
  assert.equal(pending.hasImage, true);
  await assertPrivate('pending');
  await request(path, 200, { token: support });
  await request(imagePath, 200, { token: support });
  await request(`${path}/mock-moderation`, 403, moderation('published', other));
  await request(path, 409, save);
  await upload(path, 409, owner);

  await request(`${path}/mock-moderation`, 200, moderation('published'));
  await request(`${path}/mock-moderation`, 200, moderation('published'));
  assert.equal((await posts()).filter((post) => post.id === id).length, 1);
  const published = await request(path, 200);
  assert.equal((await published.json()).status, 'published');
  assert.equal(published.headers.get('cache-control'), 'private, no-store');
  const image = await request(imagePath, 200);
  assert.equal(image.headers.get('content-type'), 'image/jpeg');
  assert.equal(image.headers.get('cache-control'), 'private, no-store');
  assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), sample);

  await request(`${path}/mock-moderation`, 200, moderation('hidden'));
  await request(`${path}/mock-moderation`, 200, moderation('hidden'));
  await assertPrivate('hidden');
  await request(path, 200, { token: support });
  await request(imagePath, 200, { token: support });
  await request(`${path}/mock-moderation`, 409, moderation('published'));
  const replay = await (await request(`${path}/submit`, 200, submit)).json();
  assert.equal(replay.status, 'hidden');
});

test('validates links and uploads and only lets the owner edit their draft', async () => {
  const [owner, other] = await Promise.all(['demo-a', 'demo-b'].map(signIn));
  const path = `${feed}/${randomUUID()}`;
  const put = (status, body, token = owner) => request(path, status, { token, method: 'PUT', body });
  const draft = { title: '', body: '', linkUrl: '' };

  await put(400, { ...draft, linkUrl: 'javascript:alert(1)' });
  await put(400, { ...draft, linkUrl: 'https://name:password@example.com/' });
  await put(400, { ...draft, title: 'x'.repeat(121) });
  await put(200, draft);
  await request(`${path}/submit`, 400, { token: owner, method: 'POST' });
  await request(`${path}/submit`, 404, { token: other, method: 'POST' });
  await put(404, { ...draft, title: 'Bài của người khác' }, other);
  await upload(path, 404, other);
  await upload(path, 400, owner, Buffer.from('<html>Mẫu sai định dạng</html>'));
  await upload(path, 413, owner, Buffer.alloc(5 * 1024 * 1024 + 1));
  await request(`${path}/image`, 404, { token: owner });

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9rsAAAAASUVORK5CYII=', 'base64');
  await upload(path, 204, owner, png);
  const image = await request(`${path}/image`, 200, { token: owner });
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  await request(`${path}/image`, 204, { token: owner, method: 'DELETE' });
  await request(`${path}/image`, 404, { token: owner });
});

async function communityInteractionFixture() {
  const [owner, other, support] = await Promise.all(['demo-a', 'demo-b', 'demo-support'].map(signIn));
  const path = `${feed}/${randomUUID()}`;
  const put = (suffix, status, token, body) =>
    request(`${path}/${suffix}`, status, { token, method: 'PUT', body });
  const moderate = (status) => request(`${path}/mock-moderation`, 200, {
    token: support, method: 'POST', body: { status },
  });
  const detail = async (token) => (await (await request(path, 200, { token })).json()).interactions;
  await request(path, 200, {
    token: owner, method: 'PUT', body: { title: 'Tương tác mẫu', body: 'Bài kiểm thử' },
  });
  await request(`${path}/submit`, 200, { token: owner, method: 'POST' });
  return { path, owner, other, put, moderate, detail };
}

test('each account has one vote across concurrent replays, changes of direction and cancellation', async (t) => {
  const { owner, other, put, moderate, detail } = await communityInteractionFixture();
  await moderate('published');
  t.after(() => moderate('hidden'));
  const vote = (value, token = owner, status = 204) => put('vote', status, token, { value });

  await vote(2, owner, 400);
  await vote('1', owner, 400);
  await Promise.all([vote(1), vote(1), vote(1)]);
  assert.equal((await detail(owner)).score, 1);
  assert.equal((await detail(owner)).viewerVote, 1);
  assert.equal((await detail(other)).viewerVote, 0);

  await Promise.all([vote(-1), vote(-1), vote(1, other)]);
  assert.equal((await detail(owner)).viewerVote, -1);
  assert.equal((await detail(other)).viewerVote, 1);
  assert.equal((await detail()).score, 0);
  await Promise.all([vote(0), vote(0)]);
  assert.equal((await detail(await signIn('demo-a'))).viewerVote, 0);
  assert.equal((await detail()).score, 1);
});

test('comments, private bookmarks and public share links respect publication and survive a new session', async () => {
  const { path, owner, other, put, moderate, detail } = await communityInteractionFixture();
  const comment = `comments/${randomUUID()}`;
  const share = `${path}/share`;
  const savedPath = `${feed}/saved`;
  const isSaved = async (token) =>
    (await posts(savedPath, token)).some((post) => `${feed}/${post.id}` === path);

  await request(share, 404);
  await put('vote', 404, owner, { value: 1 });
  await put('bookmark', 404, owner, { saved: true });
  await put(comment, 404, owner, { body: 'Bài chờ duyệt' });
  assert.equal(await detail(owner), null);
  await moderate('published');

  await request(savedPath, 401);
  await put('vote', 401, undefined, { value: 1 });
  await put('bookmark', 401, undefined, { saved: true });
  await put(comment, 401, undefined, { body: 'Khách' });
  await put('bookmark', 400, owner, { saved: 'true' });
  await put(comment, 400, owner, { body: '   ' });
  await put(comment, 400, owner, { body: 'a'.repeat(1001) });
  await Promise.all([
    put('bookmark', 204, owner, { saved: true }),
    put('bookmark', 204, owner, { saved: true }),
    put(comment, 204, owner, { body: '  Mẹo hay!  ' }),
    put(comment, 204, owner, { body: '  Mẹo hay!  ' }),
  ]);
  await put(comment, 204, other, { body: 'Cảm ơn!' });

  const reopened = await signIn('demo-a');
  assert.equal(await isSaved(reopened), true);
  assert.equal(await isSaved(other), false);
  assert.equal((await detail(reopened)).saved, true);
  assert.equal((await detail()).saved, false);
  assert.deepEqual((await detail()).comments.map(({ body }) => body), ['Mẹo hay!', 'Cảm ơn!']);
  const response = await request(share, 200);
  assert.deepEqual(await response.json(), { path });
  await request(path, 200);

  await Promise.all([
    put('bookmark', 204, reopened, { saved: false }),
    put('bookmark', 204, reopened, { saved: false }),
  ]);
  assert.equal(await isSaved(owner), false);
  assert.equal((await detail(owner)).saved, false);
  await put('bookmark', 204, owner, { saved: true });
  await moderate('hidden');
  assert.equal(await isSaved(owner), false);
  assert.equal(await detail(owner), null);
  await request(path, 404);
  await request(share, 404);
  await put('vote', 404, owner, { value: 0 });
  await put('bookmark', 404, owner, { saved: true });
  await put(comment, 404, owner, { body: 'Bài đã ẩn' });
});

test('reports and moderation are role-gated and hiding removes every public read', async () => {
  const [owner, reporter, support] = await Promise.all(['demo-a', 'demo-b', 'demo-support'].map(signIn));
  const id = randomUUID();
  const path = `${feed}/${id}`;
  const admin = '/admin/moderation';
  const casePath = `${admin}/posts/${id}/decisions`;
  const report = (status, reason, token = reporter) =>
    request(`${path}/reports`, status, { token: token ?? undefined, method: 'POST', body: { reason } });
  const decide = (status, action, reason, reportIds, token = support) =>
    request(casePath, status, { token: token ?? undefined, method: 'POST', body: { action, reason, reportIds } });
  const findCase = async () => (await posts(`${admin}/queue`, support)).find((post) => post.id === id);
  const history = async (token) => {
    const response = await request(`${admin}/history`, 200, { token });
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    return (await response.json()).decisions.filter(({ postId }) => postId === id);
  };

  for (const route of ['queue', 'history']) {
    await request(`${admin}/${route}`, 401);
    await request(`${admin}/${route}`, 403, { token: reporter });
  }
  await decide(401, 'hidden', 'Lý do', [], null);
  await decide(403, 'hidden', 'Lý do', [], reporter);
  await request(path, 200, {
    token: owner, method: 'PUT', body: { title: 'Bài cần kiểm duyệt', body: 'Nội dung mẫu' },
  });
  await upload(path, 204, owner);
  assert.equal(await findCase(), undefined);
  await report(404, 'Bài nháp');
  await request(`${path}/submit`, 200, { token: owner, method: 'POST' });
  assert.deepEqual((await findCase()).reports, []);
  await report(404, 'Chưa công khai');
  await decide(400, 'published', '   ', []);
  await decide(204, 'published', ' Đã kiểm tra nội dung. ', []);
  assert.equal(await findCase(), undefined);
  await request(path, 200);
  await request(`${path}/image`, 200);
  const shared = await (await request(`${path}/share`, 200)).json();
  assert.equal(shared.path, path);
  await request(`${path}/bookmark`, 204, { token: reporter, method: 'PUT', body: { saved: true } });

  await report(401, 'Cần kiểm tra', null);
  await report(400, '   ');
  await report(400, 'x'.repeat(501));
  await report(400, 'Lý do\0 không hợp lệ');
  await Promise.all([report(204, ' Liên kết không còn hiệu lực. '), report(204, ' Liên kết không còn hiệu lực. ')]);
  await report(204, 'Gửi lại từ cùng tài khoản');
  const first = (await findCase()).reports;
  assert.equal(first.length, 1);
  assert.equal(first[0].reason, 'Liên kết không còn hiệu lực.');
  assert.ok(first[0].reporterName);
  assert.ok(Number.isFinite(Date.parse(first[0].createdAt)));

  await report(204, 'Ảnh cần xác minh.', owner);
  await decide(409, 'keep', 'Đã kiểm tra báo cáo đầu tiên.', first.map(({ id }) => id));
  const current = (await findCase()).reports.map(({ id }) => id);
  assert.equal(current.length, 2);
  const concurrent = await Promise.all([1, 2].map(() =>
    decide([204, 409], 'hidden', '  Liên kết dẫn sai ưu đãi. ', current),
  ));
  assert.deepEqual(concurrent.map(({ status }) => status).sort(), [204, 409]);

  assert.equal(await findCase(), undefined);
  assert.ok(!(await posts()).some((post) => post.id === id));
  assert.ok(!(await posts(`${feed}/saved`, reporter)).some((post) => post.id === id));
  await request(shared.path, 404);
  await request(shared.path, 404, { token: reporter });
  await request(`${path}/share`, 404);
  await request(`${path}/image`, 404);
  await report(404, 'Bài đã ẩn');
  const post = await (await request(path, 200, { token: owner })).json();
  assert.equal(post.status, 'hidden');

  const session = await (await request('/auth/session', 200, { token: support })).json();
  const decisions = await history(await signIn('demo-support'));
  assert.deepEqual(decisions.map(({ action, reason }) => [action, reason]), [
    ['hidden', 'Liên kết dẫn sai ưu đãi.'], ['published', 'Đã kiểm tra nội dung.'],
  ]);
  for (const decision of decisions) {
    assert.equal(decision.actorId, session.account.id);
    assert.equal(decision.actorName, session.account.displayName);
    assert.ok(Number.isFinite(Date.parse(decision.decidedAt)));
  }
});

test('keeping a reported post closes its reports without hiding it', async () => {
  const { path, owner, other, moderate } = await communityInteractionFixture();
  const support = await signIn('demo-support');
  const id = path.split('/').at(-1);
  const admin = '/admin/moderation';
  const findCase = async () => (await posts(`${admin}/queue`, support)).find((post) => post.id === id);
  const report = (token) => request(`${path}/reports`, 204, {
    token, method: 'POST', body: { reason: 'Kiểm tra liên kết.' },
  });
  await moderate('published');
  await report(other);
  const reportIds = (await findCase()).reports.map(({ id }) => id);
  await request(`${admin}/posts/${id}/decisions`, 204, {
    token: support, method: 'POST', body: { action: 'keep', reason: 'Liên kết hoạt động.', reportIds },
  });
  assert.equal(await findCase(), undefined);
  await request(path, 200);
  await request(`${path}/share`, 200);
  assert.ok((await posts()).some((post) => post.id === id));
  await report(other);
  assert.equal(await findCase(), undefined);
  await report(owner);
  assert.equal((await findCase()).reports.length, 1);
  await moderate('hidden');
  assert.equal(await findCase(), undefined);
});
