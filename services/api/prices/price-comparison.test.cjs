const assert = require('node:assert/strict');
const { test } = require('node:test');

const { MockPriceProvider } = require('../../../build/backend/api/prices/mock-price-provider.js');
const { PriceComparisonService } = require('../../../build/backend/api/prices/price-comparison.service.js');

const baseUrl = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';
const route = '/price-comparison';

async function request(path, status = 200) {
  const response = await fetch(baseUrl + route + path);
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return body;
}

test('guest search matches Vietnamese names with or without accents', async () => {
  const { products } = await request('?q=' + encodeURIComponent('  SUA tuoi khong duong  '));
  assert.deepEqual(products, [{
    id: 'vinamilk',
    name: 'Sữa tươi Vinamilk không đường',
    packages: [
      { id: '180ml', label: '1 hộp × 180 ml' },
      { id: '4x180ml', label: '4 hộp × 180 ml' },
      { id: '1l', label: '1 hộp × 1 lít' },
    ],
  }]);
  const rice = await request('?q=' + encodeURIComponent('gạo ST25'));
  assert.deepEqual(rice.products.map(({ id }) => id), ['gao-st25']);
  assert.deepEqual(await request('?q=xyz'), { products: [] });
  await request('?q=gao&q=sua', 400);
  await request('?q=' + 'a'.repeat(121), 400);
});

test('daily window includes day 29 and excludes old and missing prices from statistics', () => {
  const service = new PriceComparisonService(new MockPriceProvider());
  const { window, channels: [supermarket, marketplace] } = service.compare(
    'vinamilk', '180ml', new Date('2026-11-30T17:00:00Z'),
  );
  assert.deepEqual(window, { from: '2026-11-02', to: '2026-12-01', days: 30 });
  assert.equal(supermarket.lowestVnd, 8_000);
  assert.deepEqual(supermarket.popularVnd, [8_500]);
  assert.equal(supermarket.sampleCount, 3);
  assert.equal(supermarket.observations[1].source, 'Bách Hóa Xanh');
  assert.equal(marketplace.lowestVnd, 7_000);
  assert.deepEqual(marketplace.popularVnd, [7_500]);
  assert.equal(marketplace.sampleCount, 3);
  assert.deepEqual(marketplace.observations.slice(2), [
    { source: 'Lazada', observedOn: '2026-11-23', priceVnd: 7_500, stale: false },
    { source: 'Shopee', observedOn: '2026-11-02', priceVnd: 7_500, stale: false },
    { source: 'Shopee', observedOn: '2026-11-01', priceVnd: 4_500, stale: true },
  ]);
  assert.equal(marketplace.observations[1].priceVnd, null);
});

test('API compares equivalent units and keeps different pack counts separate', async () => {
  const { channels: milkPack } = await request('/vinamilk/4x180ml');
  assert.deepEqual(milkPack.map(({ lowestVnd }) => lowestVnd), [30_000, 26_000]);
  assert.deepEqual(milkPack.map(({ observations }) => observations.length), [1, 1]);
  assert.deepEqual(milkPack.map(({ popularVnd }) => popularVnd), [[], []]);
  const { channels: rice } = await request('/gao-st25/5kg');
  assert.deepEqual(rice.map(({ lowestVnd }) => lowestVnd), [169_000, 151_000]);
  await request('/vinamilk/5kg', 404);
  await request('/unknown/180ml', 404);
});

test('API exposes stale-only and empty channels without a price summary', async () => {
  const { channels: [supermarket, marketplace] } = await request('/vinamilk/1l');
  assert.equal(supermarket.lowestVnd, 34_000);
  assert.equal(marketplace.lowestVnd, null);
  assert.equal(marketplace.sampleCount, 0);
  assert.deepEqual(marketplace.popularVnd, []);
  assert.equal(marketplace.observations.length, 1);
  assert.equal(marketplace.observations[0].stale, true);
  const { channels } = await request('/gao-st25/2kg');
  assert.deepEqual(channels.map(({ lowestVnd }) => lowestVnd), [null, null]);
  assert.deepEqual(channels.map(({ observations }) => observations), [[], []]);
});
