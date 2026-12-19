import React from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

/**
 * Iconic Swiss-minimal monochrome Folio monogram:
 * A precision-folded folio sheet with an architectural corner crease
 * and fine editorial text rules — pure black/grey in Light Mode,
 * crisp white/grey in Dark Mode.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 24, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-label="Folio PDF Studio"
  >
    {/* Outer precision squircle */}
    <rect
      x="1"
      y="1"
      width="30"
      height="30"
      rx="8"
      className="fill-neutral-950 dark:fill-white stroke-neutral-800/80 dark:stroke-neutral-200"
      strokeWidth="1"
    />
    {/* Main folded folio sheet silhouette */}
    <path
      d="M9.5 7.5C9.5 6.94772 9.94772 6.5 10.5 6.5H18.25L23.5 11.75V24.5C23.5 25.0523 23.0523 25.5 22.5 25.5H10.5C9.94772 25.5 9.5 25.0523 9.5 24.5V7.5Z"
      className="fill-white dark:fill-black"
    />
    {/* Architectural folded corner crease (cool neutral grey) */}
    <path
      d="M18.25 6.5V10.75C18.25 11.3023 18.6977 11.75 19.25 11.75H23.5L18.25 6.5Z"
      className="fill-neutral-400 dark:fill-neutral-500"
    />
    {/* Precision editorial lines + typographic F-bar negative cutout */}
    <rect x="12.25" y="13.75" width="7.5" height="1.75" rx="0.875" className="fill-neutral-950 dark:fill-white" />
    <rect x="12.25" y="17.25" width="5.5" height="1.75" rx="0.875" className="fill-neutral-500 dark:fill-neutral-400" />
    <circle cx="13.25" cy="21.75" r="1.15" className="fill-neutral-950 dark:fill-white" />
    <rect x="15.5" y="20.9" width="4.25" height="1.7" rx="0.85" className="fill-neutral-300 dark:fill-neutral-700" />
  </svg>
);
