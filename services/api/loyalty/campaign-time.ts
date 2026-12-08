import { BadRequestException, Injectable } from '@nestjs/common';

const dayMs = 24 * 60 * 60 * 1000;
const explicitOffsetPattern = /(?:Z|[+-]\d{2}:\d{2})$/i;

export interface CampaignCalendar {
  today: string;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
}

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || timeZone.length > 100 || /\s/.test(timeZone)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

function formatUtcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function zonedWallClockMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcMs));
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return Date.UTC(
    read('year'),
    read('month') - 1,
    read('day'),
    read('hour'),
    read('minute'),
    read('second'),
  );
}

export function campaignDayEndUtc(dateIso: string, timeZone: string): Date {
  const [year, month, day] = dateIso.split('-').map(Number);
  const nextDayMidnightGuess = Date.UTC(year, month - 1, day + 1, 0, 0, 0, 0);
  const firstOffset = zonedWallClockMs(nextDayMidnightGuess, timeZone) - nextDayMidnightGuess;
  const candidate = nextDayMidnightGuess - firstOffset;
  const secondOffset = zonedWallClockMs(candidate, timeZone) - candidate;
  return new Date(nextDayMidnightGuess - secondOffset);
}

export function parseExplicitIsoInstant(at: unknown, label: string): Date {
  if (typeof at !== 'string' || !explicitOffsetPattern.test(at.trim())) {
    throw new BadRequestException(`${label} phải là chuỗi ISO-8601 có múi giờ.`);
  }
  const parsed = Date.parse(at.trim());
  if (!Number.isFinite(parsed)) {
    throw new BadRequestException(`${label} không hợp lệ.`);
  }
  return new Date(parsed);
}

export function campaignCalendar(instant: Date, timeZone: string): CampaignCalendar {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  const todayUtcMs = Date.UTC(year, month - 1, day);
  const today = formatUtcDate(todayUtcMs);

  const weekday = new Date(todayUtcMs).getUTCDay();
  const mondayOffset = (weekday + 6) % 7;
  const periodStartMs = todayUtcMs - mondayOffset * dayMs;
  const periodEndMs = periodStartMs + 6 * dayMs;

  const thursdayMs = periodStartMs + 3 * dayMs;
  const isoYear = new Date(thursdayMs).getUTCFullYear();
  const jan4Ms = Date.UTC(isoYear, 0, 4);
  const jan4MondayOffset = (new Date(jan4Ms).getUTCDay() + 6) % 7;
  const week1MondayMs = jan4Ms - jan4MondayOffset * dayMs;
  const isoWeek = 1 + Math.round((periodStartMs - week1MondayMs) / (7 * dayMs));

  return {
    today,
    periodKey: `${isoYear}-W${String(isoWeek).padStart(2, '0')}`,
    periodStart: formatUtcDate(periodStartMs),
    periodEnd: formatUtcDate(periodEndMs),
  };
}

@Injectable()
export class LoyaltyClock {
  private mockedAt: Date | null = null;

  constructor() {
    const initial = process.env.NOTI_MOCK_CAMPAIGN_NOW;
    if (initial) {
      this.set(initial);
    }
  }

  now(): Date {
    return this.mockedAt ? new Date(this.mockedAt.getTime()) : new Date();
  }

  mockedIso(): string | null {
    return this.mockedAt ? this.mockedAt.toISOString() : null;
  }

  set(at: unknown): string | null {
    if (at === null) {
      this.mockedAt = null;
      return null;
    }
    if (typeof at !== 'string' || !explicitOffsetPattern.test(at.trim())) {
      throw new BadRequestException('Thời điểm mô phỏng phải là chuỗi ISO-8601 có múi giờ hoặc null.');
    }
    const parsed = Date.parse(at.trim());
    if (!Number.isFinite(parsed)) {
      throw new BadRequestException('Thời điểm mô phỏng không hợp lệ.');
    }
    this.mockedAt = new Date(parsed);
    return this.mockedAt.toISOString();
  }
}

