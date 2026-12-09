/**
 * Asia/Kolkata (IST, UTC+05:30, no DST) timezone helpers.
 * Database stores all timestamps in UTC; clinic schedules and date queries
 * operate on Asia/Kolkata calendar days and local wall-clock times.
 */
const IST_OFFSET_MS = 330 * 60 * 1000;

export function istDateToDayOfWeek(dateStr: string): number {
  const noonIst = new Date(`${dateStr}T12:00:00+05:30`);
  if (Number.isNaN(noonIst.getTime())) {
    throw new Error(`Invalid date string: ${dateStr}`);
  }
  return noonIst.getUTCDay();
}

export function istDateTimeToUtc(dateStr: string, timeStr: string): Date {
  const clean = timeStr.trim();
  if (clean === '24:00' || clean === '24:00:00') {
    const startOfDay = new Date(`${dateStr}T00:00:00+05:30`);
    return new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);
  }
  const parts = clean.split(':');
  const hh = parts[0]?.padStart(2, '0') ?? '00';
  const mm = parts[1]?.padStart(2, '0') ?? '00';
  const ss = parts[2]?.padStart(2, '0') ?? '00';
  const d = new Date(`${dateStr}T${hh}:${mm}:${ss}+05:30`);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid IST date/time: ${dateStr} ${timeStr}`);
  }
  return d;
}

export function istDateToUtcBounds(dateStr: string): {
  startUtc: Date;
  endUtc: Date;
  dayOfWeek: number;
} {
  const startUtc = new Date(`${dateStr}T00:00:00+05:30`);
  if (Number.isNaN(startUtc.getTime())) {
    throw new Error(`Invalid date string: ${dateStr}`);
  }
  return {
    startUtc,
    endUtc: new Date(startUtc.getTime() + 24 * 60 * 60 * 1000),
    dayOfWeek: istDateToDayOfWeek(dateStr),
  };
}

export function addDaysToIstDate(dateStr: string, days: number): string {
  const base = new Date(`${dateStr}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function utcToIstParts(utcDate: Date): {
  dateStr: string;
  dayOfWeek: number;
  minutesFromMidnight: number;
  hhmm: string;
} {
  const ist = new Date(utcDate.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  const hh = ist.getUTCHours();
  const mm = ist.getUTCMinutes();
  return {
    dateStr: `${year}-${month}-${day}`,
    dayOfWeek: ist.getUTCDay(),
    minutesFromMidnight: hh * 60 + mm,
    hhmm: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
  };
}

export function timeStrToMinutes(timeStr: string): number {
  const [hRaw, mRaw] = timeStr.split(':');
  return Number(hRaw) * 60 + Number(mRaw);
}
