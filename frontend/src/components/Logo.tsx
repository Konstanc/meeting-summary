import { useId } from "react";

interface LogoProps {
  className?: string;
}

/**
 * Brand mark: a white page with a quill pen. Purely decorative because the
 * product name is always rendered next to it; keep in sync with
 * `public/favicon.svg`.
 */
export function Logo({ className = "h-8 w-8" }: LogoProps) {
  const gradientId = useId();

  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366F1" />
          <stop offset="1" stopColor="#4338CA" />
        </linearGradient>
      </defs>

      <rect width="64" height="64" rx="14" fill={`url(#${gradientId})`} />

      {/* Page shadow */}
      <path
        d="M19.5 15H37L45.5 23.5V50A4 4 0 0 1 41.5 54H19.5A4 4 0 0 1 15.5 50V19A4 4 0 0 1 19.5 15Z"
        fill="#312E81"
        opacity="0.35"
      />

      {/* Page with folded corner */}
      <path
        d="M18 13H35.5L44 21.5V48A4 4 0 0 1 40 52H18A4 4 0 0 1 14 48V17A4 4 0 0 1 18 13Z"
        fill="#FFFFFF"
      />
      <path d="M35.5 13L44 21.5H37.5A2 2 0 0 1 35.5 19.5Z" fill="#C7D2FE" />
      <path
        d="M20 29H31M20 35H28M20 41H25"
        fill="none"
        stroke="#A5B4FC"
        strokeWidth="2.2"
        strokeLinecap="round"
      />

      {/* Quill writing across the page */}
      <g transform="translate(25 16) scale(1.5)">
        <path
          d="M12.67 19a2 2 0 0 0 1.416-.588l6.154-6.172a6 6 0 0 0-8.49-8.49L5.586 9.914A2 2 0 0 0 5 11.328V18a1 1 0 0 0 1 1z"
          fill="#FBBF24"
          stroke="#B45309"
          strokeWidth="0.7"
          strokeLinejoin="round"
        />
        <path
          d="M16 8L2 22"
          fill="none"
          stroke="#78350F"
          strokeWidth="1.15"
          strokeLinecap="round"
        />
        <path
          d="M17.5 15H9"
          fill="none"
          stroke="#78350F"
          strokeWidth="1.15"
          strokeLinecap="round"
        />
        <path
          d="M1.8 22.2L0.4 25.2L3.4 23.8Z"
          fill="#FBBF24"
          stroke="#78350F"
          strokeWidth="0.7"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
