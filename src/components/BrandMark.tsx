export const BRAND_NAME = 'Cairn';

interface BrandMarkProps {
  className?: string;
  size?: number;
}

/**
 * Cairn mark — three balanced matte stones stacked on a quiet centerline.
 * Represents structured memory markers left by one agent for the next.
 */
export function BrandMark({ className = 'text-[#F2F2F3]', size = 22 }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* Top capstone */}
      <rect x="8.5" y="3.5" width="7" height="4.2" rx="2.1" fill="currentColor" />
      {/* Middle balanced slab */}
      <rect x="5.2" y="9.5" width="13.6" height="4.6" rx="2.3" fill="currentColor" opacity="0.82" />
      {/* Base anchor stone */}
      <rect x="2.8" y="15.9" width="18.4" height="4.8" rx="2.4" fill="currentColor" opacity="0.58" />
    </svg>
  );
}
