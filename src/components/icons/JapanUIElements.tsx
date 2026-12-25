import React from 'react';

export const TOKYO_METRO_COLORS: Record<string, string> = {
  G: '#F39700', // Ginza (Orange)
  M: '#E60012', // Marunouchi (Red)
  F: '#9C5E31', // Fukutoshin (Brown)
  Z: '#8F76D6', // Hanzomon (Violet)
  H: '#B5B5AC', // Hibiya (Silver)
  Y: '#C1A470', // Yurakucho (Gold)
  JY: '#80C342', // Yamanote (Leaf Green)
  SP: '#00A0E9', // Sapporo / Shinkansen (Blue)
};

interface StationBadgeProps {
  code: string;
  number?: string;
  color?: string;
  size?: number;
}

export const JapanStationBadge: React.FC<StationBadgeProps> = ({
  code,
  number,
  color,
  size = 38,
}) => {
  const ringColor = color || TOKYO_METRO_COLORS[code.toUpperCase()] || '#E60012';
  const isStacked = Boolean(number);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 select-none"
    >
      <circle cx="20" cy="20" r="17.5" fill="#FFFFFF" stroke={ringColor} strokeWidth="4.2" />
      {isStacked ? (
        <>
          <text
            x="20"
            y="16.5"
            textAnchor="middle"
            fill="#000000"
            fontSize="8.5"
            fontWeight="800"
            fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Display', Inter, sans-serif"
            letterSpacing="-0.02em"
          >
            {code.toUpperCase()}
          </text>
          <text
            x="20"
            y="28.5"
            textAnchor="middle"
            fill="#000000"
            fontSize="12.5"
            fontWeight="900"
            fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Display', Inter, sans-serif"
            letterSpacing="-0.04em"
          >
            {number}
          </text>
        </>
      ) : (
        <text
          x="20"
          y="26.5"
          textAnchor="middle"
          fill="#000000"
          fontSize="19"
          fontWeight="900"
          fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Display', Inter, sans-serif"
        >
          {code.toUpperCase()}
        </text>
      )}
    </svg>
  );
};

export const ShinkansenIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 28 20" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
    <path
      d="M2 14.5H26V16.5C26 17.0523 25.5523 17.5 25 17.5H3C2.44772 17.5 2 17.0523 2 16.5V14.5Z"
      fill="currentColor"
      fillOpacity="0.4"
    />
    <path
      d="M26 5.5H13.5C9.5 5.5 5.2 8.2 2.4 11.8C1.9 12.45 2.35 13.5 3.15 13.5H26V5.5Z"
      fill="currentColor"
    />
    <path d="M11.5 7.5H15.5V10H9.2C9.8 8.9 10.6 8.1 11.5 7.5Z" fill="#0A84FF" />
    <rect x="17.5" y="7.5" width="3" height="2.5" rx="0.6" fill="#0A84FF" />
    <rect x="22" y="7.5" width="2.5" height="2.5" rx="0.6" fill="#0A84FF" />
    <path d="M5.5 11.8H26" stroke="#0A84FF" strokeWidth="1.2" />
  </svg>
);

export const MtFujiWatermark: React.FC<{ className?: string }> = ({ className = 'w-44 h-20' }) => (
  <svg viewBox="0 0 200 90" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
    <defs>
      <linearGradient id="fujiBody" x1="100" y1="12" x2="100" y2="88" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FFFFFF" stopOpacity="0.16" />
        <stop offset="1" stopColor="#FFFFFF" stopOpacity="0.01" />
      </linearGradient>
    </defs>
    <path
      d="M84 14C87 12.5 113 12.5 116 14C132 42 162 72 196 86H4C38 72 68 42 84 14Z"
      fill="url(#fujiBody)"
    />
    <path
      d="M84 14C87 12.5 113 12.5 116 14C121 23 127 32 133 40L123 35L114 43L104 34L95 42L86 35L74 41C79 32 82 23 84 14Z"
      fill="#FFFFFF"
      fillOpacity="0.22"
    />
  </svg>
);

export const SakuraIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
    {[0, 72, 144, 216, 288].map((angle) => (
      <path
        key={angle}
        d="M12 11.5C10.2 8.5 9.2 5.2 10.6 3.2C11.1 2.5 11.6 3.4 12 4.3C12.4 3.4 12.9 2.5 13.4 3.2C14.8 5.2 13.8 8.5 12 11.5Z"
        fill="#FF7EB6"
        transform={`rotate(${angle} 12 12)`}
      />
    ))}
    <circle cx="12" cy="12" r="1.6" fill="#FFD1E6" />
  </svg>
);

export const SakuraPetal: React.FC<{ className?: string }> = ({ className = 'w-3 h-3' }) => (
  <svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
    <path
      d="M8 1C5 4.5 3.5 9.5 6.2 13.2C6.9 14.1 7.6 12.9 8 11.8C8.4 12.9 9.1 14.1 9.8 13.2C12.5 9.5 11 4.5 8 1Z"
      fill="#FF7EB6"
      fillOpacity="0.55"
    />
  </svg>
);

export const KabukiYoooPeek: React.FC<{ onClick?: () => void; ariaLabel?: string }> = ({ onClick, ariaLabel = 'Play Kabuki greeting' }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    title="ヨォォォ！"
    className="absolute bottom-full right-16 mb-[-1px] z-20 translate-y-[4px] select-none focus:outline-none"
  >
    <img
      src="/images/yooo-peek.png"
      alt="Yooooo"
      className="w-24 h-auto select-none pointer-events-none block"
    />
  </button>
);

export const ToriiIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <path d="M2.5 5.8C7.2 7.1 16.8 7.1 21.5 5.8" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
    <path d="M5.2 10.6H18.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <path d="M7.6 6.8V20M16.4 6.8V20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <path d="M12 6.8V10.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const OmikujiIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <path d="M7 6.5L12 3L17 6.5V19.5C17 20.328 16.328 21 15.5 21H8.5C7.672 21 7 20.328 7 19.5V6.5Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    <circle cx="12" cy="7.5" r="1.2" fill="currentColor" />
    <path d="M10 12.2H14M10 15.4H14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

export const DarumaIcon: React.FC<{
  size?: number;
  eyes?: 0 | 1 | 2;
  className?: string;
}> = ({ size = 28, eyes = 1, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 select-none ${className}`}
    aria-hidden="true"
  >
    {/* Flat weighted base shadow */}
    <ellipse cx="20" cy="36.2" rx="11.5" ry="2.2" fill="#000000" fillOpacity="0.28" />
    {/* Round vermilion Daruma body */}
    <path
      d="M20 4.5C11.2 4.5 5.5 11.4 5.5 21C5.5 29.5 10.6 35.5 20 35.5C29.4 35.5 34.5 29.5 34.5 21C34.5 11.4 28.8 4.5 20 4.5Z"
      fill="#F05A46"
    />
    {/* Subtle highlight arc */}
    <path
      d="M11 11.8C12.8 8.7 16 7 19.5 6.8"
      stroke="#FF8D7D"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeOpacity="0.6"
    />
    {/* Cream painted face oval */}
    <path
      d="M10.5 17.6C10.5 12.9 14.5 10.4 20 10.4C25.5 10.4 29.5 12.9 29.5 17.6C29.5 22.1 25.5 24.4 20 24.4C14.5 24.4 10.5 22.1 10.5 17.6Z"
      fill="#F5EBDC"
    />
    {/* Bold black crane eyebrows */}
    <path d="M12.6 14.2C14.2 12.6 16.7 12.7 18.2 14.3" stroke="#181818" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M27.4 14.2C25.8 12.6 23.3 12.7 21.8 14.3" stroke="#181818" strokeWidth="1.8" strokeLinecap="round" />
    {/* Eyes: 0=wish unpainted, 1=left painted, 2=both painted */}
    <circle cx="15.8" cy="17.8" r="2.7" fill={eyes >= 1 ? '#181818' : '#FFFFFF'} stroke="#181818" strokeWidth="1.1" />
    {eyes >= 1 ? <circle cx="15" cy="16.9" r="0.8" fill="#FFFFFF" /> : null}
    <circle cx="24.2" cy="17.8" r="2.7" fill={eyes >= 2 ? '#181818' : '#FFFFFF'} stroke="#181818" strokeWidth="1.1" />
    {eyes >= 2 ? <circle cx="23.4" cy="16.9" r="0.8" fill="#FFFFFF" /> : null}
    {/* Tortoise mustache / mouth */}
    <path d="M14.2 21.9C16.2 20.6 23.8 20.6 25.8 21.9" stroke="#181818" strokeWidth="1.6" strokeLinecap="round" />
    {/* Gold belly stripes */}
    <path d="M14.6 28.4C16.6 27.6 23.4 27.6 25.4 28.4" stroke="#EAB308" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M16.2 31.6C17.8 31 22.2 31 23.8 31.6" stroke="#EAB308" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const DarumaLoader: React.FC<{
  label?: string;
  size?: number;
  sublabel?: string;
}> = ({ label = 'Thinking…', size = 26, sublabel }) => (
  <span className="inline-flex items-center gap-2.5" aria-live="polite" aria-busy="true">
    <span className="daruma-wobble">
      <DarumaIcon size={size} eyes={1} />
    </span>
    <span className="flex flex-col leading-tight">
      <span className="text-[14.5px] font-medium text-[var(--ink)]">{label}</span>
      {sublabel ? (
        <span className="text-[11px] text-[var(--ink-muted)]">{sublabel}</span>
      ) : null}
    </span>
  </span>
);

export const ShinkansenProgressBar: React.FC<{
  label?: string;
  className?: string;
}> = ({ label, className = '' }) => (
  <div className={`w-full ${className}`} role="status" aria-live="polite" aria-busy="true">
    <div className="relative h-5 w-full overflow-hidden">
      {/* Rail line */}
      <div className="absolute inset-x-0 bottom-1 h-[2px] rounded-full bg-white/[0.12]" />
      {/* Gliding bullet train */}
      <div className="shinkansen-dash absolute bottom-[5px] left-0 flex items-end">
        <span className="h-[2px] w-10 rounded-full bg-gradient-to-r from-transparent to-[var(--tokyo)]/70" />
        <ShinkansenIcon className="-ml-1 h-4 w-7 text-[var(--ink)]" />
      </div>
    </div>
    {label ? (
      <p className="mt-1 text-center text-[12px] font-medium text-[var(--ink-muted)]">
        {label}
      </p>
    ) : null}
  </div>
);
