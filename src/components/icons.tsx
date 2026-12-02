/** Hairline icons drawn on a 16 px grid. Decorative: always aria-hidden. */

interface IconProps {
  className?: string;
}

export function ArrowRight({ className }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" className={className}>
      <path d="M2.5 8h10M9 4.5 12.5 8 9 11.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="square" />
    </svg>
  );
}

export function ArrowUpRight({ className }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" className={className}>
      <path d="M4.5 11.5 11 5M5.5 4.5H11.5V10.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="square" />
    </svg>
  );
}

export function CloseIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" className={className}>
      <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.25" strokeLinecap="square" />
    </svg>
  );
}

/** A tiny antenna with two arcs, for the team radio. */
export function RadioIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" className={className}>
      <path d="M8 9v5.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="square" />
      <circle cx="8" cy="7.5" r="1.25" fill="currentColor" />
      <path d="M5.2 4.7a4 4 0 0 0 0 5.6M10.8 4.7a4 4 0 0 1 0 5.6M3.1 2.6a7 7 0 0 0 0 9.8M12.9 2.6a7 7 0 0 1 0 9.8" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

export function SearchIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" className={className}>
      <circle cx="7" cy="7" r="4.25" stroke="currentColor" strokeWidth="1.25" />
      <path d="m10.25 10.25 3.25 3.25" stroke="currentColor" strokeWidth="1.25" strokeLinecap="square" />
    </svg>
  );
}
