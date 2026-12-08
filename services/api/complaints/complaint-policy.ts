import { BadRequestException } from '@nestjs/common';

import { AffiliateMarketplace, marketplaceNames } from '../affiliate/affiliate-provider';

const day = 24 * 60 * 60 * 1000;
const vietnamOffset = 7 * 60 * 60 * 1000;

const windows = {
  shopee: { waitDays: 2, deadlineDays: 30 },
  lazada: { waitDays: 3, deadlineDays: 45 },
  'tiktok-shop': { waitDays: 1, deadlineDays: 14 },
} satisfies Record<AffiliateMarketplace, { waitDays: number; deadlineDays: number }>;

export const evidenceMaxBytes = 5 * 1024 * 1024;

function isoDate(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

export function complaintPolicies() {
  return {
    today: isoDate(Date.now() + vietnamOffset),
    evidenceMaxBytes,
    marketplaces: (Object.keys(windows) as AffiliateMarketplace[]).map((id) => ({
      id,
      name: marketplaceNames[id],
      ...windows[id],
    })),
  };
}

export function validateOrder(marketplace: unknown, order: unknown, date: unknown) {
  if (typeof marketplace !== 'string' || !Object.hasOwn(windows, marketplace)) {
    throw new BadRequestException('Chọn sàn hợp lệ.');
  }
  const marketplaceId = marketplace as AffiliateMarketplace;
  const orderNumber = typeof order === 'string' ? order.trim() : '';
  if (!orderNumber || orderNumber.length > 100 || /\p{Cc}/u.test(orderNumber)) {
    throw new BadRequestException('Nhập mã đơn hợp lệ, tối đa 100 ký tự.');
  }
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || date.startsWith('0000') || !Number.isFinite(Date.parse(date))
      || isoDate(Date.parse(date)) !== date) {
    throw new BadRequestException('Chọn ngày đặt hàng hợp lệ.');
  }
  return { marketplaceId, orderNumber, orderedOn: date };
}

export function requireEligible(marketplace: AffiliateMarketplace, orderedOn: string) {
  const { waitDays, deadlineDays } = windows[marketplace];
  const placed = Date.parse(orderedOn);
  const today = isoDate(Date.now() + vietnamOffset);
  if (orderedOn > today) {
    throw new BadRequestException('Ngày đặt hàng phải từ hôm nay trở về trước.');
  }
  const opensOn = isoDate(placed + waitDays * day);
  const closesOn = isoDate(placed + deadlineDays * day);
  if (today < opensOn || today > closesOn) {
    throw new BadRequestException({
      code: today < opensOn ? 'too_early' : 'expired',
      message: today < opensOn ? 'Chưa đến ngày mở khiếu nại.' : 'Đã hết hạn khiếu nại.',
      opensOn,
      closesOn,
    });
  }
}
