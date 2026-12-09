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
