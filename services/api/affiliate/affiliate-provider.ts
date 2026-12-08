export const marketplaceNames = {
  shopee: 'Shopee',
  lazada: 'Lazada',
  'tiktok-shop': 'TikTok Shop',
};

export type AffiliateMarketplace = keyof typeof marketplaceNames;
export type MockOrderScenario = 'matched' | 'unmatched' | 'matched-multi-line';
export type SettlementStatus = 'approved' | 'rejected';
export type ReconciliationStatus = SettlementStatus | 'returned';
export type OrderStatus = 'pending' | ReconciliationStatus;
export type ReturnPolicy = 'carry-debt' | 'waive-shortfall';

interface OrderLineFixture {
  sourceLineId: string;
  productName: string;
  points: number;
}

const orderFixtures: Record<AffiliateMarketplace, { productName: string; points: number }> = {
  shopee: { productName: 'Bình giữ nhiệt', points: 120 },
  lazada: { productName: 'Tai nghe', points: 80 },
  'tiktok-shop': { productName: 'Kem chống nắng', points: 100 },
};

export interface MockSuggestedEvent {
  eventId: string;
  version: number;
  status: ReconciliationStatus;
  reason: string;
  label: string;
}

export interface MockPartnerFeedInspection {
  provider: 'mock-affiliate-provider';
  marketplaceId: AffiliateMarketplace;
  marketplaceName: string;
  orderNumber: string;
  sourceLineId: string;
  currentVersion: number;
  nextVersion: number;
  attributionState: 'matched' | 'unmatched_click' | 'unrecorded';
  points: number;
  partnerSummary: string;
  suggestedEvents: MockSuggestedEvent[];
}

export abstract class AffiliateProvider {
  abstract marketplace(url: URL): AffiliateMarketplace | undefined;
  abstract destinations(clickId: string): { mockPath: string; webPath: string };
  abstract mockOrder(marketplaceId: AffiliateMarketplace, clickId: string, scenario: MockOrderScenario): {
    orderNumber: string;
    reportedClickId: string | null;
    lines: OrderLineFixture[];
  };
  abstract mockReconciliationReason(status: ReconciliationStatus): string;
  abstract inspectMockPartnerFeed(params: {
    marketplaceId: AffiliateMarketplace;
    orderNumber: string;
    sourceLineId?: string;
    currentVersion?: number;
    attributionState: 'matched' | 'unmatched_click' | 'unrecorded';
    points?: number;
  }): MockPartnerFeedInspection;
}

const shortPath = /^\/[\w-]+\/?$/;
const shopeePath = /^\/(?:product\/\d+\/\d+|[^/]+-i\.\d+\.\d+)\/?$/;
const lazadaPath = /^\/products\/[^/]+\.html\/?$/;
const tiktokPath = /^\/(?:view\/product\/\d+|shop\/(?:[a-z]{2}\/)?pdp\/(?:[^/]+\/)?\d+)\/?$/;

const linkFormats: ReadonlyMap<string, [AffiliateMarketplace, RegExp]> = new Map([
  ['shopee.vn', ['shopee', shopeePath]],
  ['www.shopee.vn', ['shopee', shopeePath]],
  ['s.shopee.vn', ['shopee', shortPath]],
  ['shope.ee', ['shopee', shortPath]],
  ['lazada.vn', ['lazada', lazadaPath]],
  ['www.lazada.vn', ['lazada', lazadaPath]],
  ['s.lazada.vn', ['lazada', shortPath]],
  ['www.tiktok.com', ['tiktok-shop', tiktokPath]],
  ['tiktok.com', ['tiktok-shop', tiktokPath]],
  ['shop.tiktok.com', ['tiktok-shop', tiktokPath]],
  ['vt.tiktok.com', ['tiktok-shop', shortPath]],
  ['vm.tiktok.com', ['tiktok-shop', shortPath]],
]);

export class MockAffiliateProvider extends AffiliateProvider {
  marketplace(url: URL) {
    const format = linkFormats.get(url.hostname);
    return format?.[1].test(url.pathname) ? format[0] : undefined;
  }

  destinations(clickId: string) {
    return {
      mockPath: `/affiliate/mock/${clickId}`,
      webPath: `/affiliate/web/${clickId}`,
    };
  }

  mockOrder(marketplaceId: AffiliateMarketplace, clickId: string, scenario: MockOrderScenario) {
    const lines = [{ sourceLineId: '1', ...orderFixtures[marketplaceId] }];
    if (scenario === 'matched-multi-line') {
      lines.push({ sourceLineId: '2', productName: 'Phụ kiện mẫu', points: 30 });
    }
    return {
      orderNumber: `MOCK-${scenario.toUpperCase()}-${clickId}`,
      reportedClickId: scenario === 'unmatched' ? null : clickId,
      lines,
    };
  }

  mockReconciliationReason(status: ReconciliationStatus) {
    return {
      approved: 'Sàn xác nhận đơn đủ điều kiện tích điểm.',
      rejected: 'Sàn xác nhận đơn đã bị hủy.',
      returned: 'Sàn xác nhận hoàn dòng đơn. Điểm của dòng này được thu hồi.',
    }[status];
  }

  inspectMockPartnerFeed(params: {
    marketplaceId: AffiliateMarketplace;
    orderNumber: string;
    sourceLineId?: string;
    currentVersion?: number;
    attributionState: 'matched' | 'unmatched_click' | 'unrecorded';
    points?: number;
  }): MockPartnerFeedInspection {
    const sourceLineId = params.sourceLineId ?? '1';
    const currentVersion = params.currentVersion ?? 1;
    const nextVersion = currentVersion + 1;
    const points = params.points ?? orderFixtures[params.marketplaceId].points;
    const safeOrderToken = params.orderNumber.replace(/[^\w-]/g, '-').slice(0, 64) || 'order';
    const safeLineToken = sourceLineId.replace(/[^\w-]/g, '-') || '1';
    const prefix = `mock-admin:${params.marketplaceId}:${safeOrderToken}:${safeLineToken}:v${nextVersion}`;

    const partnerSummary =
      params.attributionState === 'matched'
        ? `Báo cáo mẫu ${marketplaceNames[params.marketplaceId]} ghi nhận dòng đơn #${sourceLineId} (${points} điểm) khớp mã lượt nhấp Noti, phiên bản nguồn hiện tại v${currentVersion}.`
        : params.attributionState === 'unmatched_click'
          ? `Báo cáo mẫu ${marketplaceNames[params.marketplaceId]} có mã đơn ${params.orderNumber} nhưng thiếu tham số lượt nhấp Noti nên chưa tự gắn tài khoản.`
          : `Báo cáo mẫu ${marketplaceNames[params.marketplaceId]} chưa có dòng đơn tự động cho mã ${params.orderNumber}; nhân sự hỗ trợ đối chiếu minh chứng của chủ hồ sơ để kết luận.`;

    return {
      provider: 'mock-affiliate-provider',
      marketplaceId: params.marketplaceId,
      marketplaceName: marketplaceNames[params.marketplaceId],
      orderNumber: params.orderNumber,
      sourceLineId,
      currentVersion,
      nextVersion,
      attributionState: params.attributionState,
      points,
      partnerSummary,
      suggestedEvents: [
        {
          eventId: `${prefix}:approved`,
          version: nextVersion,
          status: 'approved',
          reason: this.mockReconciliationReason('approved'),
          label: 'Sự kiện duyệt điểm (approved)',
        },
        {
          eventId: `${prefix}:rejected`,
          version: nextVersion,
          status: 'rejected',
          reason: this.mockReconciliationReason('rejected'),
          label: 'Sự kiện hủy / từ chối đơn (rejected)',
        },
        {
          eventId: `${prefix}:returned`,
          version: nextVersion,
          status: 'returned',
          reason: this.mockReconciliationReason('returned'),
          label: 'Sự kiện hoàn dòng đơn (returned)',
        },
      ],
    };
  }
}
