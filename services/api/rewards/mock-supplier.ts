import { randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';

export enum MockSupplierOutcome {
  Unknown = 'unknown',
  Issued = 'issued',
  Failed = 'failed',
}

export type RewardKind = 'voucher' | 'phone_card' | 'physical';

export enum MockDeliveryStatus {
  Preparing = 'preparing',
  Shipping = 'shipping',
  Delivered = 'delivered',
}

const deliveryLabels = {
  [MockDeliveryStatus.Preparing]: 'Chuẩn bị hàng',
  [MockDeliveryStatus.Shipping]: 'Đang giao',
  [MockDeliveryStatus.Delivered]: 'Đã giao',
};

export const mockDeliveryStages = [MockDeliveryStatus.Preparing, MockDeliveryStatus.Shipping, MockDeliveryStatus.Delivered];

@Injectable()
export class MockSupplier {
  fulfill(kind: RewardKind) {
    if (kind === 'physical') {
      return { code: null, deliveryAddress: '12 Đường Mẫu, Phường Demo, TP. Hồ Chí Minh' };
    }
    const prefix = kind === 'phone_card' ? 'MOCK-PHONE' : 'MOCK';
    return { code: `${prefix}-${randomBytes(12).toString('hex').toUpperCase()}`, deliveryAddress: null };
  }

  phoneCardInstructions() {
    return 'Cú pháp nạp minh họa: *100*<mã thẻ>#. Mã thẻ mẫu chỉ dùng để thử luồng đổi quà.';
  }

  deliveryDetails(address: string, status: MockDeliveryStatus) {
    const currentStep = mockDeliveryStages.indexOf(status);
    return {
      address,
      status,
      timeline: mockDeliveryStages.map((step, index) => ({
        status: step,
        label: deliveryLabels[step],
        reached: index <= currentStep,
      })),
    };
  }
}
