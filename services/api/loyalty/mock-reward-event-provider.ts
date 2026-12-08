import { createHash } from 'node:crypto';

import { BadRequestException, Injectable } from '@nestjs/common';

export interface RewardEventOutcomeOption {
  key: string;
  sortOrder: number;
  label: string;
  rewardPoints: number;
  weight: number;
}

export interface MockRewardDrawInput {
  outcomes: RewardEventOutcomeOption[];
  turnNumber: number;
  mockOutcome: string;
  seed?: string | null;
}

@Injectable()
export class MockRewardEventProvider {
  draw({ outcomes, turnNumber, mockOutcome, seed }: MockRewardDrawInput): RewardEventOutcomeOption {
    if (outcomes.length === 0) {
      throw new BadRequestException('Thể lệ sự kiện chưa có danh mục kết quả thưởng.');
    }
    const ordered = [...outcomes].sort((first, second) => first.sortOrder - second.sortOrder);

    if (mockOutcome !== 'auto') {
      const matched = ordered.find((item) => item.key === mockOutcome);
      if (!matched) {
        throw new BadRequestException('Kết quả mô phỏng không thuộc thể lệ đang áp dụng.');
      }
      return matched;
    }

    if (seed && seed.length > 0) {
      const totalWeight = ordered.reduce((sum, item) => sum + item.weight, 0);
      const digest = createHash('sha256').update(seed).digest();
      let cursor = digest.readUInt32BE(0) % totalWeight;
      for (const option of ordered) {
        if (cursor < option.weight) {
          return option;
        }
        cursor -= option.weight;
      }
      return ordered[ordered.length - 1];
    }

    const index = (Math.max(1, turnNumber) - 1) % ordered.length;
    return ordered[index];
  }
}

