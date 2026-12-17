export interface ContrastPair {
  label: string;
  fg: string;
  bg: string;
  minRatio: number;
  note: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4),
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getContrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export const PALETTE_CONTRAST_AUDIT: ContrastPair[] = [
  { label: 'Primary ink on Warm Limestone', fg: '#1C2622', bg: '#FAF8F4', minRatio: 4.5, note: 'Body & headings' },
  { label: 'Primary ink on Pure White', fg: '#1C2622', bg: '#FFFFFF', minRatio: 4.5, note: 'Cards, inputs, tables' },
  { label: 'Secondary ink on Warm Limestone', fg: '#4C5B54', bg: '#FAF8F4', minRatio: 4.5, note: 'Supporting copy' },
  { label: 'Secondary ink on Pure White', fg: '#4C5B54', bg: '#FFFFFF', minRatio: 4.5, note: 'Labels & captions' },
  { label: 'Secondary ink on Warm Oatmeal', fg: '#4C5B54', bg: '#F2EFE8', minRatio: 4.5, note: 'Timestamps & sublabels' },
  { label: 'Disabled ink on disabled bg', fg: '#55645D', bg: '#F2EFE8', minRatio: 4.5, note: 'Legible disabled controls' },
  { label: 'White on Deep Clinical Pine', fg: '#FFFFFF', bg: '#0F5C4D', minRatio: 4.5, note: 'Primary CTAs, Doctor rail & Security band' },
  { label: 'Secondary copy on Deep Pine', fg: '#D3E6DF', bg: '#0F5C4D', minRatio: 4.5, note: 'Security & Privacy card copy' },
  { label: 'Brand ink on brand tint', fg: '#0F5C4D', bg: '#E7F2EE', minRatio: 4.5, note: 'Active nav, verified badges & tabs' },
  { label: 'Terracotta accent on Warm Limestone', fg: '#A64428', bg: '#FAF8F4', minRatio: 4.5, note: 'Hero eyebrow & format callouts' },
  { label: 'Terracotta ink on warm tint', fg: '#A64428', bg: '#FAEDE9', minRatio: 4.5, note: 'Secondary warm highlights' },
  { label: 'Success ink on tint', fg: '#176042', bg: '#E8F4EE', minRatio: 4.5, note: 'Confirmed & completed states' },
  { label: 'Warning ink on tint', fg: '#8A4F00', bg: '#FDF3DF', minRatio: 4.5, note: 'Pending & unverified banners' },
  { label: 'Danger ink on tint', fg: '#B42318', bg: '#FEF2F2', minRatio: 4.5, note: 'Errors & cancellations' },
  { label: 'Control border on Pure White (1.4.11)', fg: '#7E7B72', bg: '#FFFFFF', minRatio: 3.0, note: 'Inputs & buttons' },
];
