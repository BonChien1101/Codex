const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const path = '/account/notifications';

async function request(url, { method = 'GET', token, data, status = 200 } = {}) {
  const response = await fetch(api + url, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(data && { 'Content-Type': 'application/json' }),
    },
    body: data && JSON.stringify(data),
  });
  const body = response.status === 204 ? undefined : await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return body;
}

async function account(t, credential) {
  const { token } = await request('/auth/session', { method: 'POST', data: { credential }, status: 201 });
  const settings = () => request(path + '/settings', { token });
  const save = (enabled, level, categoryIds, status) => request(path + '/settings', {
    method: 'PUT', token, data: { enabled, level, categoryIds }, status,
  });
  const initial = await settings();
  t.after(() => save(initial.enabled, initial.level, initial.categories
    .filter(({ followed }) => followed).map(({ id }) => id)));
  return {
    settings,
    save,
    inbox: async () => (await request(path, { token })).notifications,
    publish: (data, status) => request(path + '/mock-events', { method: 'POST', token, data, status }),
    read: (id, status = 204) => request(`${path}/${id}/read`, { method: 'PUT', token, status }),
  };
}

test('notification preferences are private, persistent and saved as one update', async (t) => {
  await request(path + '/settings', { status: 401 });
  await request(path, { status: 401 });
  await request(path + '/mock-events', { method: 'POST', status: 401 });

  const a = await account(t, 'demo-a');
  const b = await account(t, 'demo-b');
  const currentB = await b.settings();
  const saved = await a.save(true, 'priority', ['tech', 'home']);
  assert.equal(saved.enabled, true);
  assert.equal(saved.level, 'priority');
  assert.deepEqual(saved.categories.filter(({ followed }) => followed).map(({ id }) => id), ['home', 'tech']);
  assert.deepEqual(await a.settings(), saved);
  await a.save(false, 'all', ['does-not-exist'], 400);
  await a.save(true, 'all', ['tech', 'tech'], 400);
  assert.deepEqual(await a.settings(), saved);
  assert.deepEqual(await b.settings(), currentB);
});

test('Mock Push Provider filters recipients by follow, alert level and opt-in', async (t) => {
  const a = await account(t, 'demo-a');
  const b = await account(t, 'demo-b');
  await a.save(true, 'priority', ['home', 'tech']);
  await b.save(true, 'all', ['tech']);

  const normal = { eventId: randomUUID(), dealId: 'earbuds', priority: false };
  assert.deepEqual(await a.publish(normal), { outcome: 'published', delivery: null });
  assert.equal((await b.inbox()).find(({ id }) => id === normal.eventId)?.dealId, 'earbuds');
  assert.equal((await a.inbox()).some(({ id }) => id === normal.eventId), false);

  const priority = { eventId: randomUUID(), dealId: 'thermos', priority: true };
  assert.deepEqual(await a.publish(priority), {
    outcome: 'published', delivery: { id: priority.eventId, title: 'Bình giữ nhiệt' },
  });
  assert.equal((await b.inbox()).some(({ id }) => id === priority.eventId), false);

  await a.save(true, 'all', ['home']);
  await b.save(false, 'all', ['tech']);
  const optedOut = { ...normal, eventId: randomUUID() };
  assert.equal((await a.publish(optedOut)).delivery, null);
  assert.equal((await a.inbox()).some(({ id }) => id === optedOut.eventId), false);
  assert.equal((await b.inbox()).some(({ id }) => id === optedOut.eventId), false);
  await b.save(true, 'all', ['tech']);
  assert.equal((await b.publish(optedOut)).outcome, 'duplicate');
  assert.equal((await b.inbox()).some(({ id }) => id === optedOut.eventId), false);
});

test('parallel replay produces one notification per account and read is private and idempotent', async (t) => {
  const a = await account(t, 'demo-a');
  const b = await account(t, 'demo-b');
  await a.save(true, 'all', ['home']);
  await b.save(true, 'all', ['tech']);
  const event = { eventId: randomUUID(), dealId: 'thermos', priority: false };

  const responses = await Promise.all(Array.from({ length: 8 }, () => a.publish(event)));
  assert.equal(responses.filter(({ outcome }) => outcome === 'published').length, 1);
  assert.equal(responses.filter(({ delivery }) => delivery?.id === event.eventId).length, 1);
  assert.equal(responses.filter(({ outcome }) => outcome === 'duplicate').length, 7);
  await a.publish({ ...event, priority: true }, 409);
  assert.equal((await a.inbox()).filter(({ id }) => id === event.eventId).length, 1);
  await b.read(event.eventId, 404);
  await a.read(event.eventId);
  const readAt = (await a.inbox()).find(({ id }) => id === event.eventId).readAt;
  assert.ok(readAt);
  await a.read(event.eventId);
  assert.equal((await a.inbox()).find(({ id }) => id === event.eventId).readAt, readAt);
});

test('an old notification retains the exact expired deal and hidden offers or vouchers are excluded', async (t) => {
  const a = await account(t, 'demo-a');
  await a.save(true, 'all', ['fashion']);
  const event = { eventId: randomUUID(), dealId: 'tote', priority: false };
  assert.equal((await a.publish(event)).delivery?.id, event.eventId);
  const notification = (await a.inbox()).find(({ id }) => id === event.eventId);
  assert.equal(notification.readAt, null);
  assert.equal(notification.categoryName, 'Thời trang');
  const deal = await request('/offers/' + notification.dealId);
  assert.equal(deal.id, 'tote');
  assert.equal(deal.title, notification.title);
  assert.equal(deal.expired, true);
  assert.ok(Date.parse(notification.occurredAt) < Date.parse(deal.expiresAt));

  for (const dealId of ['hidden-deal', 'fashion-30k', 'missing']) {
    await a.publish({ ...event, dealId, eventId: randomUUID() }, 404);
  }
});
