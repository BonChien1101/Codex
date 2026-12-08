import { Injectable, NotFoundException } from '@nestjs/common';

import { daysBefore, MockPriceProvider, priceChannels, PricePackage } from './mock-price-provider';

const vietnamDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const windowDays = 30;

@Injectable()
export class PriceComparisonService {
  constructor(private readonly provider: MockPriceProvider) {}

  search(query: string) {
    const words = searchText(query).split(/\s+/);
    return {
      products: this.provider.products
        .filter(({ name }) => words.every((word) => searchText(name).includes(word)))
        .map(({ id, name, packages }) => ({ id, name, packages: packages.map(packageSummary) })),
    };
  }

  compare(productId: string, packageId: string, now = new Date()) {
    const product = this.provider.products.find(({ id }) => id === productId);
    const size = product?.packages.find(({ id }) => id === packageId);
    if (!product || !size) throw new NotFoundException('Không tìm thấy quy cách này.');

    const to = vietnamDate.format(now);
    const from = daysBefore(to, windowDays - 1);
    const observations = this.provider.observations(product.id, to)
      .filter((entry) => samePackage(entry.size, size) && entry.observedOn <= to)
      .sort((first, second) => second.observedOn.localeCompare(first.observedOn));

    return {
      product: { id: product.id, name: product.name },
      package: packageSummary(size),
      window: { from, to, days: windowDays },
      channels: priceChannels.map((channel) => {
        const entries = observations
          .filter((entry) => entry.channel === channel)
          .map(({ source, observedOn, priceVnd }) => ({
            source, observedOn, priceVnd, stale: observedOn < from,
          }));
        const prices = entries.flatMap(({ stale, priceVnd }) =>
          stale || priceVnd === null ? [] : [priceVnd],
        );
        const frequencies = new Map<number, number>();
        for (const price of prices) frequencies.set(price, (frequencies.get(price) ?? 0) + 1);
        const highestFrequency = Math.max(1, ...frequencies.values());
        return {
          channel,
          sampleCount: prices.length,
          lowestVnd: prices.length ? Math.min(...prices) : null,
          popularVnd: [...frequencies]
            .filter(([, frequency]) => frequency > 1 && frequency === highestFrequency)
            .map(([price]) => price)
            .sort((first, second) => first - second),
          observations: entries,
        };
      }),
    };
  }
}

function searchText(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd').trim();
}

function packageSummary({ id, label }: { id: string; label: string }) {
  return { id, label };
}

const units = {
  ml: { base: 'ml', scale: 1 },
  l: { base: 'ml', scale: 1_000 },
  g: { base: 'g', scale: 1 },
  kg: { base: 'g', scale: 1_000 },
};

function samePackage(first: PricePackage, second: PricePackage) {
  const firstUnit = units[first.unit];
  const secondUnit = units[second.unit];
  return first.count === second.count &&
    firstUnit.base === secondUnit.base &&
    first.amount * firstUnit.scale === second.amount * secondUnit.scale;
}
