import { Injectable } from '@nestjs/common';

type Unit = 'ml' | 'l' | 'g' | 'kg';

export interface PricePackage {
  count: number;
  amount: number;
  unit: Unit;
}

interface CatalogPackage extends PricePackage {
  id: string;
  label: string;
}

interface PriceProduct {
  id: string;
  name: string;
  packages: readonly CatalogPackage[];
}

export const priceChannels = ['supermarket', 'marketplace'] as const;
export type PriceChannel = (typeof priceChannels)[number];

const milk = { id: '180ml', label: '1 hộp × 180 ml', count: 1, amount: 180, unit: 'ml' } as const;
const milkPack = { id: '4x180ml', label: '4 hộp × 180 ml', count: 4, amount: 180, unit: 'ml' } as const;
const largeMilk = { id: '1l', label: '1 hộp × 1 lít', count: 1, amount: 1, unit: 'l' } as const;
const riceBag = { id: '5kg', label: '1 túi × 5 kg', count: 1, amount: 5, unit: 'kg' } as const;
const smallRiceBag = { id: '2kg', label: '1 túi × 2 kg', count: 1, amount: 2, unit: 'kg' } as const;

const products: readonly PriceProduct[] = [
  { id: 'vinamilk', name: 'Sữa tươi Vinamilk không đường', packages: [milk, milkPack, largeMilk] },
  { id: 'gao-st25', name: 'Gạo ST25', packages: [riceBag, smallRiceBag] },
];

const sources = {
  coop: { name: 'Co.opmart', channel: 'supermarket' },
  bhx: { name: 'Bách Hóa Xanh', channel: 'supermarket' },
  shopee: { name: 'Shopee', channel: 'marketplace' },
  lazada: { name: 'Lazada', channel: 'marketplace' },
} as const;

// Offsets use Vietnam calendar days relative to the date of the demo.
const fixtures: ReadonlyArray<[
  productId: string,
  size: PricePackage,
  source: keyof typeof sources,
  daysAgo: number,
  priceVnd: number | null,
]> = [
  ['vinamilk', milk, 'coop', 1, 8_000],
  ['vinamilk', { count: 1, amount: 0.18, unit: 'l' }, 'bhx', 3, 8_500],
  ['vinamilk', milk, 'coop', 6, 8_500],
  ['vinamilk', milk, 'shopee', 2, 7_000],
  ['vinamilk', milk, 'lazada', 8, 7_500],
  ['vinamilk', milk, 'shopee', 29, 7_500],
  ['vinamilk', milk, 'shopee', 30, 4_500],
  ['vinamilk', milk, 'lazada', 4, null],
  ['vinamilk', milkPack, 'bhx', 1, 30_000],
  ['vinamilk', milkPack, 'lazada', 3, 26_000],
  ['vinamilk', { count: 1, amount: 720, unit: 'ml' }, 'shopee', 1, 5_000],
  ['vinamilk', { count: 1, amount: 1_000, unit: 'ml' }, 'coop', 0, 34_000],
  ['vinamilk', largeMilk, 'shopee', 35, 27_000],
  ['gao-st25', riceBag, 'bhx', 1, 169_000],
  ['gao-st25', { count: 1, amount: 5_000, unit: 'g' }, 'shopee', 2, 151_000],
];

@Injectable()
export class MockPriceProvider {
  readonly products = products;

  observations(productId: string, today: string) {
    return fixtures
      .filter(([id]) => id === productId)
      .map(([, size, source, daysAgo, priceVnd]) => ({
        size,
        source: sources[source].name,
        channel: sources[source].channel,
        observedOn: daysBefore(today, daysAgo),
        priceVnd,
      }));
  }
}

export function daysBefore(date: string, days: number) {
  const value = new Date(date);
  value.setUTCDate(value.getUTCDate() - days);
  return value.toISOString().slice(0, 10);
}
