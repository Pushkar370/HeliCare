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
  { label: 'Primary ink on canvas', fg: '#111C18', bg: '#F7F8F6', minRatio: 4.5, note: 'Body & headings' },
  { label: 'Primary ink on surface', fg: '#111C18', bg: '#FFFFFF', minRatio: 4.5, note: 'Cards, inputs, tables' },
  { label: 'Secondary ink on canvas', fg: '#4A5952', bg: '#F7F8F6', minRatio: 4.5, note: 'Supporting copy' },
  { label: 'Muted ink on surface (adjusted)', fg: '#4E5E56', bg: '#FFFFFF', minRatio: 4.5, note: 'Darkened from #5A6B62' },
  { label: 'Muted ink on subtle bg', fg: '#4E5E56', bg: '#EEF1ED', minRatio: 4.5, note: 'Timestamps & sublabels' },
  { label: 'Disabled ink on disabled bg', fg: '#4D5C54', bg: '#EEF1ED', minRatio: 4.5, note: 'Legible disabled controls' },
  { label: 'White on Clinical Pine', fg: '#FFFFFF', bg: '#0F5C4D', minRatio: 4.5, note: 'Doctor rail & Pine CTA' },
  { label: 'White on Trust Cobalt', fg: '#FFFFFF', bg: '#1B5E9E', minRatio: 4.5, note: 'Primary action buttons' },
  { label: 'Action ink on action tint', fg: '#1B5E9E', bg: '#EBF3FB', minRatio: 4.5, note: 'Active nav & cobalt badges' },
  { label: 'Brand ink on brand tint', fg: '#0F5C4D', bg: '#E6F0ED', minRatio: 4.5, note: 'Verified badges & tabs' },
  { label: 'Success ink on tint (adjusted)', fg: '#116240', bg: '#E7F5EE', minRatio: 4.5, note: 'Darkened from #16794F' },
  { label: 'Warning ink on tint (adjusted)', fg: '#92400E', bg: '#FEF3C7', minRatio: 4.5, note: 'Darkened from #B45309' },
  { label: 'Danger ink on tint', fg: '#B42318', bg: '#FEE4E2', minRatio: 4.5, note: 'Errors & cancellations' },
  { label: 'Control border on surface (1.4.11)', fg: '#7A8A82', bg: '#FFFFFF', minRatio: 3.0, note: 'Darkened from #8C9B93' },
  { label: 'Hero ink on Obsidian', fg: '#F4F7F6', bg: '#0C141D', minRatio: 4.5, note: 'Landing hero display' },
  { label: 'Hero muted on Obsidian', fg: '#9FB2AC', bg: '#0C141D', minRatio: 4.5, note: 'Landing hero subtitle' },
  { label: 'Hero accent on Obsidian', fg: '#5EEAD4', bg: '#0C141D', minRatio: 4.5, note: 'Hero highlight cue' },
];
