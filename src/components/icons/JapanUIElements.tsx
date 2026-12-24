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

export const KabukiYoooPeek: React.FC<{ onClick?: () => void }> = ({ onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title="ヨォォォ！"
    className="group relative inline-flex items-end gap-1.5 select-none focus:outline-none"
  >
    <span className="mb-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider bg-[#2C2C2E]/95 text-[#FF9F0A] border border-white/10 shadow-sm transition-transform duration-200 group-hover:-translate-y-0.5">
      ヨォォォ!
    </span>
    <svg
      width="44"
      height="36"
      viewBox="0 0 64 52"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="transition-transform duration-200 origin-bottom group-hover:scale-105"
    >
      <path
        d="M22 14C22 6 30 2 38 3C45 4 49 9 48 15L44 18H24L22 14Z"
        fill="#141416"
        stroke="#FFFFFF"
        strokeOpacity="0.2"
        strokeWidth="1.2"
      />
      <path d="M18 32C18 20 24 13 34 13C44 13 49 20 49 32V52H18V32Z" fill="#F5EFE6" />
      <path d="M18 24C20 20 22 17 24 15V31L20 34L18 24Z" fill="#141416" />
      <path d="M49 24C47 20 45 17 43 15V31L47 34L49 24Z" fill="#141416" />
      <path d="M23 25L31 28.5" stroke="#141416" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M44 25L36 28.5" stroke="#141416" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M23 29.5L30.5 31.5L29 34L23.5 32.5L23 29.5Z" stroke="#E60012" strokeWidth="1.4" fill="#FFFFFF" />
      <circle cx="27.5" cy="31.5" r="1.4" fill="#141416" />
      <path d="M44 29.5L36.5 31.5L38 34L43.5 32.5L44 29.5Z" stroke="#E60012" strokeWidth="1.4" fill="#FFFFFF" />
      <circle cx="39.5" cy="31.5" r="1.4" fill="#141416" />
      <path d="M33.5 29V39L31 40.5" stroke="#141416" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M25 45.5C29 43.5 38 43.5 42 45.5" stroke="#141416" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  </button>
);
