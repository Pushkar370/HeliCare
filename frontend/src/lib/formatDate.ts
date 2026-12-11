const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatFriendlyDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!m) return isoDate;
  const year = Number(m[1]);
  const month = MONTHS[Number(m[2]) - 1] ?? m[2];
  const day = Number(m[3]);
  return `${day} ${month} ${year}`;
}

export function formatFriendlyDayMonth(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!m) return isoDate;
  const month = MONTHS[Number(m[2]) - 1] ?? m[2];
  const day = Number(m[3]);
  return `${day} ${month}`;
}

export function formatTime12h(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const h24 = Number(m[1]);
  const min = m[2];
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${min} ${period}`;
}

export function formatDateAndTimeRange(isoDate: string, startHHMM: string, endHHMM?: string): string {
  const dayMonth = formatFriendlyDayMonth(isoDate);
  if (!endHHMM) {
    return `${dayMonth}, ${formatTime12h(startHHMM)}`;
  }
  return `${dayMonth}, ${formatTime12h(startHHMM)} – ${formatTime12h(endHHMM)}`;
}

// --- Real UTC -> Asia/Kolkata (IST) Formatters ---

const istDatePartsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const istDateLabelFmt = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const istDayMonthFmt = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
});

const istWeekdayDayMonthFmt = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

const istTimeFmt = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

function toValidDate(iso: string): Date | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function getTodayIstDateStr(now: Date = new Date()): string {
  return istDatePartsFmt.format(now);
}

export function formatIstDate(isoUtc: string): string {
  const d = toValidDate(isoUtc);
  if (!d) return isoUtc;
  return istDateLabelFmt.format(d);
}

export function formatIstTimeOnly(isoUtc: string): string {
  const d = toValidDate(isoUtc);
  if (!d) return isoUtc;
  return istTimeFmt.format(d).replace(/\b(am|pm)\b/i, (m) => m.toUpperCase());
}

export function formatIstShortDateTime(isoUtc: string): string {
  const d = toValidDate(isoUtc);
  if (!d) return isoUtc;
  return `${istDayMonthFmt.format(d)}, ${formatIstTimeOnly(isoUtc)} IST`;
}

export function formatIstDateTime(isoUtc: string): string {
  const d = toValidDate(isoUtc);
  if (!d) return isoUtc;
  return `${istDateLabelFmt.format(d)}, ${formatIstTimeOnly(isoUtc)} IST`;
}

export function formatIstSlotRange(slotStartIso: string, slotEndIso: string): string {
  const dStart = toValidDate(slotStartIso);
  const dEnd = toValidDate(slotEndIso);
  if (!dStart || !dEnd) return slotStartIso;
  return `${istDayMonthFmt.format(dStart)}, ${formatIstTimeOnly(slotStartIso)} – ${formatIstTimeOnly(slotEndIso)} IST`;
}

export function formatIstCalendarHeading(yyyyMmDd: string): string {
  const d = toValidDate(`${yyyyMmDd}T00:00:00+05:30`);
  if (!d) return yyyyMmDd;
  return istWeekdayDayMonthFmt.format(d);
}

export function hoursUntil(isoUtc: string): number {
  const d = toValidDate(isoUtc);
  if (!d) return -1;
  return (d.getTime() - Date.now()) / (60 * 60 * 1000);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${Math.round(bytes / (102.4 * 1024)) / 10} MB`;
}
