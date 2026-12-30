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
      className="kabuki-peek w-[76px] min-[360px]:w-24 h-auto select-none pointer-events-none block"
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
  changingCaption?: boolean;
}> = ({ label = 'Thinking…', size = 26, sublabel, changingCaption }) => (
  <span className="inline-flex items-center gap-2.5" aria-live={changingCaption ? "off" : "polite"} aria-busy="true">
    <span className="daruma-wobble">
      <DarumaIcon size={size} eyes={1} />
    </span>
    <span key={changingCaption ? label : undefined} className={changingCaption ? "chat-caption flex flex-col leading-tight" : "flex flex-col leading-tight"}>
      <span className="text-[14.5px] font-medium text-[var(--ink)]">{label}</span>
      {sublabel ? (
        <span lang={changingCaption ? "ja" : undefined} className="text-[11px] text-[var(--ink-muted)]">{sublabel}</span>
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
        <ShinkansenIcon className="-ml-1 h-4 w-7 -scale-x-100 text-[var(--ink)]" />
      </div>
    </div>
    {label ? (
      <p className="mt-1 text-center text-[12px] font-medium text-[var(--ink-muted)]">
        {label}
      </p>
    ) : null}
  </div>
);

export const WavingNekoIcon: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 40, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 select-none ${className}`}
    aria-hidden="true"
  >
    {/* Waving raised left paw (viewer's right), anchored deep inside torso so rotation never opens a gap */}
    <g className="neko-wave-paw">
      <path
        d="M27.6 29.2L32.8 25.4C34.2 24.4 34.8 22.8 34.7 20.4C34.6 18 35.8 15.8 38.2 15.5C40.5 15.2 42 16.9 41.7 19.1C41.4 21 40.3 22.4 40 24.7C39.6 28.9 37.6 32.8 34.2 35.3C31.8 37.1 28.9 37.4 27.4 36Z"
        fill="#FFFFFF"
        stroke="var(--neko-outline)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Delicate inner-paw curl crease */}
      <path
        d="M36.3 19.3C37.1 20.2 38.6 20.3 39.4 19.4"
        stroke="#18181B"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </g>

    {/* Sitting plump body */}
    <path
      d="M14.2 24.8C11.1 28.4 9.2 33.8 9.4 38.6C9.5 41.7 11.4 43.4 14.3 43.4H28.7C31.7 43.4 33.5 41.4 33.4 37.8C33.3 33.2 31.4 28.4 28.1 24.8Z"
      fill="#FFFFFF"
      stroke="var(--neko-outline)"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />

    {/* Crisp minimalist front-leg creases (two continuous strokes) */}
    <path
      d="M14.5 33.6C15 36.8 15.5 39.8 15.9 42.5"
      stroke="#18181B"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M20.6 33.2C20.6 36.4 20.5 39.1 20.4 40.9C20.4 42.2 21.4 42.8 23.2 42.8H24.6"
      stroke="#18181B"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Vermilion curved collar */}
    <path
      d="M13 24.2C17.2 27.6 24.8 27.6 29 24.2L28.5 27C24.4 30.2 17.6 30.2 13.5 27Z"
      fill="#F05A46"
    />

    {/* Clean flat gold bell */}
    <circle cx="21" cy="29.3" r="2.8" fill="#F5B82E" />

    {/* Seamless head + rounded pointed ears */}
    <path
      d="M21 9.5C22.9 9.5 24.5 9.7 25.4 10C27.2 7.6 29.2 5.6 30.3 5.4C31.4 5.2 31.9 7.8 31.8 11.4C31.8 12.6 31.7 13.5 31.6 14.2C32.4 15.8 32.7 17.6 32.4 19.6C31.7 23.8 27.2 26.6 21 26.6C14.8 26.6 10.3 23.8 9.6 19.6C9.3 17.6 9.6 15.8 10.4 14.2C10.3 13.5 10.2 12.6 10.2 11.4C10.1 7.8 10.6 5.2 11.7 5.4C12.8 5.6 14.8 7.6 16.6 10C17.5 9.7 19.1 9.5 21 9.5Z"
      fill="#FFFFFF"
      stroke="var(--neko-outline)"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />

    {/* Vermilion rounded-triangle inner ears */}
    <path
      d="M12.2 8Q12.5 7.3 13.1 7.8L16.1 10.7Q16.6 11.2 15.9 11.6L12.7 12.8Q12 13 12 12.3Z"
      fill="#F05A46"
    />
    <path
      d="M29.8 8Q29.5 7.3 28.9 7.8L25.9 10.7Q25.4 11.2 26.1 11.6L29.3 12.8Q30 13 30 12.3Z"
      fill="#F05A46"
    />

    {/* Happy arched eyes (^ ^) */}
    <path
      d="M14.3 17.3C15.2 15.3 17.7 15.3 18.6 17.3"
      stroke="#18181B"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path
      d="M23.4 17.3C24.3 15.3 26.8 15.3 27.7 17.3"
      stroke="#18181B"
      strokeWidth="2"
      strokeLinecap="round"
    />

    {/* Minimalist rounded nose + connected w smile */}
    <path
      d="M19.8 19.1C20.4 18.8 21.6 18.8 22.2 19.1C22.4 19.4 21.6 20.5 21 20.6C20.4 20.5 19.6 19.4 19.8 19.1Z"
      fill="#18181B"
    />
    <path
      d="M17.5 21.6C18.4 23 20.1 23 21 21.1C21.9 23 23.6 23 24.5 21.6"
      stroke="#18181B"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const SittingNekoIcon: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 40, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 select-none ${className}`}
    aria-hidden="true"
  >
    {/* Symmetrical plump sitting body */}
    <path
      d="M16.2 24.8C13.2 28.4 11.4 33.8 11.6 38.6C11.7 41.7 13.7 43.4 16.6 43.4H31.4C34.3 43.4 36.3 41.7 36.4 38.6C36.6 33.8 34.8 28.4 31.8 24.8Z"
      fill="#FFFFFF"
      stroke="var(--neko-outline)"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />

    {/* Neat symmetrical front-paw creases */}
    <path
      d="M17.8 35.2C18.1 37.8 18.4 40.2 18.5 42.5"
      stroke="#18181B"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M24 35.6V42.5"
      stroke="#18181B"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M30.2 35.2C29.9 37.8 29.6 40.2 29.5 42.5"
      stroke="#18181B"
      strokeWidth="1.8"
      strokeLinecap="round"
    />

    {/* Vermilion curved collar */}
    <path
      d="M16 24.2C20.2 27.6 27.8 27.6 32 24.2L31.5 27C27.4 30.2 20.6 30.2 16.5 27Z"
      fill="#F05A46"
    />

    {/* Clean flat gold bell */}
    <circle cx="24" cy="29.3" r="2.8" fill="#F5B82E" />

    {/* Seamless head + rounded pointed ears */}
    <path
      d="M24 9.5C25.9 9.5 27.5 9.7 28.4 10C30.2 7.6 32.2 5.6 33.3 5.4C34.4 5.2 34.9 7.8 34.8 11.4C34.8 12.6 34.7 13.5 34.6 14.2C35.4 15.8 35.7 17.6 35.4 19.6C34.7 23.8 30.2 26.6 24 26.6C17.8 26.6 13.3 23.8 12.6 19.6C12.3 17.6 12.6 15.8 13.4 14.2C13.3 13.5 13.2 12.6 13.2 11.4C13.1 7.8 13.6 5.2 14.7 5.4C15.8 5.6 17.8 7.6 19.6 10C20.5 9.7 22.1 9.5 24 9.5Z"
      fill="#FFFFFF"
      stroke="var(--neko-outline)"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />

    {/* Vermilion rounded-triangle inner ears */}
    <path
      d="M15.2 8Q15.5 7.3 16.1 7.8L19.1 10.7Q19.6 11.2 18.9 11.6L15.7 12.8Q15 13 15 12.3Z"
      fill="#F05A46"
    />
    <path
      d="M32.8 8Q32.5 7.3 31.9 7.8L28.9 10.7Q28.4 11.2 29.1 11.6L32.3 12.8Q33 13 33 12.3Z"
      fill="#F05A46"
    />

    {/* Happy arched eyes (^ ^) */}
    <path
      d="M17.3 17.3C18.2 15.3 20.7 15.3 21.6 17.3"
      stroke="#18181B"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path
      d="M26.4 17.3C27.3 15.3 29.8 15.3 30.7 17.3"
      stroke="#18181B"
      strokeWidth="2"
      strokeLinecap="round"
    />

    {/* Minimalist rounded nose + connected w smile */}
    <path
      d="M22.8 19.1C23.4 18.8 24.6 18.8 25.2 19.1C25.4 19.4 24.6 20.5 24 20.6C23.4 20.5 22.6 19.4 22.8 19.1Z"
      fill="#18181B"
    />
    <path
      d="M20.5 21.6C21.4 23 23.1 23 24 21.1C24.9 23 26.6 23 27.5 21.6"
      stroke="#18181B"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const KobanCoinIcon: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 28, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 select-none ${className}`}
    aria-hidden="true"
  >
    {/* Outer beveled gold oval rim */}
    <rect x="7" y="2.5" width="22" height="31" rx="10.5" fill="#D97706" />
    {/* Flat warm gold Koban face */}
    <rect x="8.6" y="4.1" width="18.8" height="27.8" rx="9.1" fill="#F5B82E" />
    {/* Subtle upper-left specular glint */}
    <path
      d="M12.2 10.6C12.2 8 14.3 6.2 17 6.2H19"
      stroke="#FEF08A"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeOpacity="0.8"
    />
    {/* Traditional stamped horizontal ridges */}
    <path
      d="M11.6 10.2H24.4M11 13.8H25M11 22.2H25M11.6 25.8H24.4"
      stroke="#B45309"
      strokeWidth="1.15"
      strokeLinecap="round"
      strokeOpacity="0.55"
    />
    {/* Center crest diamond/oval plate */}
    <rect x="13.4" y="15.2" width="9.2" height="5.6" rx="2.8" fill="#D97706" fillOpacity="0.45" />
    <circle cx="18" cy="18" r="1.4" fill="#92400E" fillOpacity="0.7" />
  </svg>
);

export const WavingNekoLoader: React.FC<{
  label?: string;
  sublabel?: string;
  size?: number;
}> = ({ label = 'Opening chat…', sublabel = 'いらっしゃいませ', size = 38 }) => (
  <span className="inline-flex items-center gap-3" aria-live="polite" aria-busy="true">
    <WavingNekoIcon size={size} />
    <span className="flex flex-col text-left leading-tight">
      <span className="text-[14.5px] font-semibold text-[var(--ink)]">{label}</span>
      {sublabel ? (
        <span className="mt-0.5 text-[11px] text-[var(--ink-muted)]">{sublabel}</span>
      ) : null}
    </span>
  </span>
);
