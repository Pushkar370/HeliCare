import { describe, expect, it, vi } from 'vitest';
import {
  formatBytes,
  formatDateAndTimeRange,
  formatFriendlyDate,
  formatFriendlyDayMonth,
  formatIstCalendarHeading,
  formatIstDate,
  formatIstDateTime,
  formatIstShortDateTime,
  formatIstSlotRange,
  formatIstTimeOnly,
  formatTime12h,
  getTodayIstDateStr,
  hoursUntil,
} from './formatDate';

describe('formatDate (Indian / IST formatting)', () => {
  it('formats YYYY-MM-DD in Indian date style', () => {
    expect(formatFriendlyDate('1994-05-14')).toBe('14 May 1994');
    expect(formatFriendlyDayMonth('2026-12-09')).toBe('9 Dec');
  });

  it('converts 24h strings to 12h AM/PM', () => {
    expect(formatTime12h('16:00')).toBe('4:00 PM');
    expect(formatTime12h('00:05')).toBe('12:05 AM');
    expect(formatTime12h('12:30')).toBe('12:30 PM');
  });

  it('formats UTC timestamps cleanly in Asia/Kolkata (IST, UTC+5:30)', () => {
    const utcIso = '2026-12-09T10:30:00.000Z';
    expect(formatIstTimeOnly(utcIso).toUpperCase()).toBe('4:00 PM');
    expect(formatIstDate(utcIso)).toBe('9 Dec 2026');
    expect(formatIstShortDateTime(utcIso).toUpperCase()).toBe('9 DEC, 4:00 PM IST');
    expect(formatIstDateTime(utcIso).toUpperCase()).toBe('9 DEC 2026, 4:00 PM IST');
  });

  it('rolls UTC midnight-adjacent timestamps to the correct IST calendar date', () => {
    // 20:00 UTC on Dec 9 is 01:30 AM IST on Dec 10
    const utcLate = '2026-12-09T20:00:00.000Z';
    expect(formatIstDate(utcLate)).toBe('10 Dec 2026');
    expect(formatIstTimeOnly(utcLate).toUpperCase()).toBe('1:30 AM');
  });

  it('formats slot ranges and calendar headings accurately', () => {
    const start = '2026-12-09T10:30:00.000Z';
    const end = '2026-12-09T11:00:00.000Z';
    expect(formatIstSlotRange(start, end).toUpperCase()).toBe('9 DEC, 4:00 PM – 4:30 PM IST');
    expect(formatIstCalendarHeading('2026-12-09')).toBe('Wed, 9 Dec');
    expect(formatDateAndTimeRange('2026-12-09', '16:00')).toBe('9 Dec, 4:00 PM');
  });

  it('returns invalid inputs unchanged and calculates hoursUntil / bytes safely', () => {
    expect(formatFriendlyDate('not-a-date')).toBe('not-a-date');
    expect(formatIstTimeOnly('bad-iso')).toBe('bad-iso');
    expect(hoursUntil('bad-iso')).toBe(-1);

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-09T10:00:00.000Z'));
    expect(getTodayIstDateStr()).toBe('2026-12-09');
    expect(hoursUntil('2026-12-09T13:00:00.000Z')).toBeCloseTo(3, 5);
    vi.useRealTimers();

    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(1024 * 1024 * 1.5)).toBe('1.5 MB');
  });
});
