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
    viewBox="0 0 144 144"
    fill="none"
    className={`shrink-0 select-none ${className}`}
    aria-hidden="true"
  >
    <ellipse cx="72" cy="132" rx="44" ry="6.5" fill="var(--daruma-shadow)" />
    <g className="daruma-body" strokeLinejoin="round" strokeLinecap="round">
      <path d="M72 10C35 10 13 39 13 81Q13 133 72 133Q131 133 131 81C131 39 109 10 72 10Z" fill="#f54c37" stroke="#202032" strokeWidth="5" />
      <path d="M16 80C25 121 119 124 126 59C136 118 101 131 72 131Q17 131 16 80" fill="#c52725" />
      <path d="M32 38Q41 25 56 22" stroke="#ff9776" strokeWidth="6" />
      <circle cx="67" cy="20" r="2.7" fill="#ffba8f" />
      <path d="M72 32C46 29 27 43 27 63C27 82 43 93 72 93C101 93 117 82 117 63C117 43 98 29 72 32Z" fill="#fff4da" stroke="#202032" strokeWidth="4" />
      <path d="M32 71C48 91 96 91 112 71Q105 91 72 91Q39 91 32 71" fill="#ffdaae" />
      <g className="daruma-face">
        <path d="M67 48Q54 32 39 45L45 45L38 52Q52 45 62 52Q67 54 67 48M77 48Q90 32 105 45L99 45L106 52Q92 45 82 52Q77 54 77 48" fill="#202032" />
        <g className="daruma-eyes" fill="#fffdfa" stroke="#202032" strokeWidth="3.6">
          <circle cx="54" cy="63" r="10.1" />
          <circle cx="90" cy="63" r="10.1" />
        </g>
        <g className="daruma-pupil" opacity={eyes >= 1 ? 1 : 0}>
          <circle cx="54" cy="63" r="9.9" fill="#202032" />
          <circle cx="51" cy="60" r="2.6" fill="#fff" />
        </g>
        <g className="daruma-pupil" opacity={eyes >= 2 ? 1 : 0}>
          <circle cx="90" cy="63" r="9.9" fill="#202032" />
          <circle cx="87" cy="60" r="2.6" fill="#fff" />
        </g>
        <path d="M35 72l7 1m60 0 7-1" stroke="#ff9474" strokeWidth="4.5" />
        <path d="M69 66Q72 62 75 66" stroke="#c56844" strokeWidth="3.7" />
        <path d="M72 73C65 68 61 78 49 78C56 85 66 82 72 77C78 82 88 85 95 78C83 78 79 68 72 73Z" fill="#202032" />
        <path d="M68 85Q72 87 76 85" stroke="#d33b27" strokeWidth="3.3" />
      </g>
      <g fill="#ffcf5b">
        <path d="M45 97Q32 94 25 85Q28 99 45 103M99 97Q112 94 119 85Q116 99 99 103M48 108Q37 106 31 101Q36 111 48 114M96 108Q107 106 113 101Q108 111 96 114" />
      </g>
      {/* Painted 福 stays the same across device fonts. */}
      <g fill="none" stroke="#ffe192" strokeWidth="3.4">
        <path d="M59 99l3 2M56 105h9l-10 10m6-5v12m0-12 5 4M69 99h17M71 104h13v5H71Zm-2 10h17v9H69Zm8.5 0v9m-8.5-4.5h17" />
      </g>
    </g>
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

type NekoProps = { size?: number; className?: string };

export function SittingNekoIcon(props: NekoProps) {
  return <Stationmaster {...props} waving={false} />;
}

export function WavingNekoIcon(props: NekoProps) {
  return <Stationmaster {...props} waving />;
}

function Stationmaster({ size = 40, className = "", waving }: NekoProps & { waving: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 144 144"
      fill="none"
      className={`stationmaster shrink-0 select-none ${className}`}
      data-pose={waving ? "waving" : "sitting"}
      aria-hidden="true"
    >
      <ellipse cx="70" cy="129" rx="46" ry="5" fill="var(--stationmaster-shade)" />
      <g stroke="#202032" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round">
        {!waving && (
          <g className="stationmaster-tail">
            <path d="M84 119C123 133 128 109 119 101C111 94 109 86 118 82" strokeWidth="19" />
            <path d="M84 119C123 133 128 109 119 101C111 94 109 86 118 82" strokeWidth="11.4" stroke="#fff9ed" />
            <path d="M116 99Q108 89 118 82" strokeWidth="11" stroke="#ec8e30" />
          </g>
        )}
        <g className="stationmaster-body">
          <path d="M42 76Q32 91 31 103Q21 110 25 121Q27 128 39 128H89Q102 128 103 118Q104 108 97 103Q95 86 85 76Z" fill="#fffdf6" />
          <path d="M34 101Q31 114 45 120H89Q96 120 100 114Q102 125 91 126H37Q24 126 27 113Z" fill="#eaded4" stroke="none" />
          <path d="M46 103L48 115Q41 117 43 124Q44 129 51 129H60Q65 129 65 123V108" fill="#fffdf6" />
          {!waving && <path d="M83 103L81 115Q89 117 87 124Q86 129 79 129H70Q65 129 65 123V108" fill="#fffdf6" />}
          <path d="M52 127v-4m6 4v-4" strokeWidth="2.5" />
          {!waving && <path d="M73 127v-4m6 4v-4" strokeWidth="2.5" />}
          <path d="M36 80Q65 91 93 80L91 93Q65 106 38 93Z" fill="#f44735" strokeWidth="3.4" />
          <g className="stationmaster-bell">
            <circle cx="65" cy="98" r="9" fill="#ffbf32" strokeWidth="3" />
            <path d="M58 96H72" stroke="#ffe481" strokeWidth="3" />
            <circle cx="65" cy="100" r="2.4" stroke="none" fill="#432b24" />
            <path d="M65 100V106" strokeWidth="2.5" />
          </g>
        </g>
        <g className="stationmaster-head">
          <g className="stationmaster-ear">
            <path d="M24 48Q20 22 24 16Q28 13 52 33L41 51Z" fill="#fff9ed" />
            <path d="M30 41Q28 30 29 26Q36 31 41 37Z" fill="#ff9680" stroke="none" />
          </g>
          <path d="M80 31Q101 13 105 16Q109 20 105 48L87 51Z" fill="#fff9ed" />
          <path d="M99 42Q101 32 100 26Q93 30 88 37Z" fill="#ff9680" stroke="none" />
          <path d="M24 47C16 56 16 72 26 80C36 88 52 90 65 90C80 90 94 88 104 80C114 71 114 57 105 47L91 35C77 28 50 28 38 35Z" fill="#fffdf6" stroke="none" />
          <path d="M21 65Q27 83 65 83Q102 83 109 65Q108 89 65 89Q22 89 21 65" fill="#eaded4" stroke="none" />
          <path d="M24 47C16 56 16 72 26 80C36 88 52 90 65 90C80 90 94 88 104 80C114 71 114 57 105 47M43 32Q65 25 86 32" />
          <g className="stationmaster-face">
            <g strokeWidth="3.5">
              <path d="M26 65L12 62M26 72L13 76M103 65L117 62M103 72L116 76" />
            </g>
            <g fill="#ffafa0" stroke="none">
              <ellipse cx="37" cy="70" rx="7" ry="4" />
              <ellipse cx="93" cy="70" rx="7" ry="4" />
            </g>
            {waving ? (
              <>
                <path d="M39 62Q46 51 53 62M77 62Q84 51 91 62" strokeWidth="4.6" />
                <path d="M58 73Q65 91 72 73L65 70Z" fill="#f9786e" stroke="#292033" strokeWidth="3" />
              </>
            ) : (
              <g className="stationmaster-eyes" fill="#202032" stroke="none">
                <ellipse cx="46" cy="60" rx="5.6" ry="7.6" />
                <ellipse cx="84" cy="60" rx="5.6" ry="7.6" />
                <g fill="#fffcf4">
                  <circle cx="44.6" cy="57.5" r="1.9" />
                  <circle cx="82.6" cy="57.5" r="1.9" />
                </g>
              </g>
            )}
            <path d="M61 66Q65 64 69 66Q70 67 65 71Q60 67 61 66" fill="#292033" stroke="none" />
            <path d="M56 72Q60 78 65 71Q70 78 74 72" strokeWidth="3.3" stroke="#292033" />
          </g>
          <g className="stationmaster-cap">
            <path d="M37 28L31 20Q28 16 35 12C53 2 77 2 95 12Q102 16 99 20L92 29L90 39Q69 47 39 39Z" fill="#273755" />
            <path d="M35 24Q65 15 95 24L94 32Q65 26 36 32Z" fill="#ee4b32" stroke="none" />
            <path d="M33 33Q65 24 97 33C93 47 42 48 33 33Z" fill="#101627" strokeWidth="3" />
            <path d="M42 36Q65 41 88 36" stroke="#58667e" strokeWidth="2.6" />
            <path d="M50 20l15 3 15-3" stroke="#ffd566" strokeWidth="4.6" />
            <circle cx="65" cy="21" r="8.2" fill="#ffcd49" strokeWidth="3" />
            <circle cx="65" cy="21" r="3" fill="#c45229" stroke="none" />
          </g>
        </g>
        {waving && (
          <g className="stationmaster-arm">
            <path d="M90 89C101 86 104 79 105 65H125Q126 97 92 109" fill="#fffdf6" />
            <path d="M103 91Q114 87 121 76C120 89 107 101 97 105Z" fill="#eaded4" stroke="none" />
            <g className="stationmaster-hand">
              <path d="M105 70C100 65 100 55 104 52Q105 46 111 46Q116 40 121 46Q127 46 128 52C134 58 130 69 124 72" fill="#fffdf8" />
              <g fill="#fe9887" stroke="none">
                <ellipse cx="108" cy="55" rx="2.6" ry="3.3" />
                <ellipse cx="116" cy="51.5" rx="2.8" ry="3.4" />
                <ellipse cx="124" cy="55" rx="2.6" ry="3.3" />
                <path d="M109 64Q109 60 112 60Q116 54 120 60Q123 60 123 64Q123 68 116 67Q109 68 109 64" />
              </g>
            </g>
          </g>
        )}
      </g>
      {waving && (
        <g className="stationmaster-greet" fill="#ffb331">
          <path d="M122 15Q124 25 132 26Q124 28 122 38Q120 28 112 26Q120 25 122 15" />
          <path d="M135 9Q136 14 141 15Q136 16 135 22Q134 16 129 15Q134 14 135 9" />
        </g>
      )}
    </svg>
  );
}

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
