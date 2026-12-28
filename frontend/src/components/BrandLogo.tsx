import { useState } from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'w-7 h-7 text-xs rounded-lg',
  md: 'w-8 h-8 text-sm rounded-lg',
  lg: 'w-10 h-10 text-base rounded-xl',
};

/**
 * Displays `/logo.png` (place your custom logo at `frontend/public/logo.png`).
 * Automatically falls back to the Warm Ivory QODEX monogram if no logo image is present yet.
 */
export function BrandLogo({ size = 'sm', className = '' }: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!imgFailed) {
    return (
      <img
        src="/logo.png"
        alt="QODEX"
        onError={() => setImgFailed(true)}
        className={`${SIZE_CLASSES[size]} object-cover shrink-0 border border-ivory/20 bg-obsidian-900 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label="QODEX"
      className={`${SIZE_CLASSES[size]} shrink-0 bg-ivory/10 border border-ivory/25 flex items-center justify-center font-mono font-bold text-ivory select-none ${className}`}
    >
      Q
    </div>
  );
}

