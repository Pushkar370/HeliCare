export function BrandMark({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width="26"
        height="26"
        viewBox="0 0 26 26"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          width="26"
          height="26"
          rx="6"
          fill={light ? '#5EEAD4' : '#0F5C4D'}
        />
        <path
          d="M13 6.5V19.5M6.5 13H19.5"
          stroke={light ? '#0C141D' : '#FFFFFF'}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
      <span
        className={`whitespace-nowrap text-title-md font-semibold tracking-tight ${
          light ? 'text-hero-ink' : 'text-ink-primary'
        }`}
      >
        Heli Care
      </span>
    </span>
  );
}
