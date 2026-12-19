import { useId, type CSSProperties } from 'react';

type Props = {
  color: string;
  emoji: string;
  /** How full, 0..1. */
  fill: number;
  /** Width in px (the height follows). */
  width: number;
  /** Changes to a new number each time money is added: coins drop in. */
  drop?: number;
  /** The goal is reached: a few sparkles. */
  reached?: boolean;
  className?: string;
};

/** Where the liquid sits: bottom of the glass, and its top when the jar is full (SVG units). */
const BOTTOM = 143;
const TOP = 50;
/** A wave two periods wide, so sliding it one period left loops without a seam. */
const WAVE = 'M0 0q15-6 30 0t30 0 30 0 30 0 30 0 30 0 30 0 30 0V130H0Z';

/**
 * A glass jar with a cork lid, drawn in SVG. The liquid rises with `fill` (a transform transition) and its surface
 * waves by sliding one path sideways: transform and opacity only, so it stays cool on a phone. Decorative: the
 * caller labels it.
 */
export function JarArt({ color, emoji, fill, width, drop = 0, reached = false, className }: Props) {
  const id = useId().replace(/:/g, '');
  const level = BOTTOM - Math.max(0, Math.min(1, fill)) * (BOTTOM - TOP);
  const y = fill > 0 ? level : BOTTOM + 14;
  return (
    <svg className={`jr-art${className ? ' ' + className : ''}`} viewBox="0 -22 120 172" width={width} height={(width * 172) / 120} aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={`${id}-in`}><rect x="19" y="37" width="82" height="106" rx="23" /></clipPath>
      </defs>
      <rect x="16" y="34" width="88" height="112" rx="26" fill="#fff" fillOpacity="0.55" />
      <g clipPath={`url(#${id}-in)`}>
        <g className="jr-liquid" style={{ transform: `translateY(${y}px)` }}>
          <path className="jr-wave" d={WAVE} fill={color} />
          <circle cx="40" cy="38" r="3.5" fill="#fff" fillOpacity="0.35" />
          <circle cx="76" cy="58" r="5" fill="#fff" fillOpacity="0.3" />
          <circle cx="58" cy="82" r="2.5" fill="#fff" fillOpacity="0.35" />
        </g>
      </g>
      {drop > 0 && (
        <g key={drop} className="jr-coins" style={{ '--fall': `${Math.max(40, level + 6)}px` } as CSSProperties}>
          {[46, 62, 77].map((x, i) => (
            <g key={x} className="jr-coin" style={{ animationDelay: `${i * 0.16}s` }}>
              <circle cx={x} cy="-12" r="8" fill="#ffd23f" stroke="#1b1653" strokeWidth="2.5" />
              <path d={`M${x - 3} -12h6`} stroke="#b07a00" strokeWidth="2" strokeLinecap="round" />
            </g>
          ))}
        </g>
      )}
      <rect x="16" y="34" width="88" height="112" rx="26" fill="none" stroke="#1b1653" strokeWidth="4" />
      <path d="M28 62v36" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeOpacity="0.7" />
      <rect x="22" y="26" width="76" height="12" rx="6" fill="#fff8e7" stroke="#1b1653" strokeWidth="4" />
      <rect x="28" y="4" width="64" height="26" rx="9" fill="#e0b46f" stroke="#1b1653" strokeWidth="4" />
      <path d="M40 12v10M52 12v10M64 12v10M76 12v10" stroke="#a9742c" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="60" cy="98" r="22" fill="#fff8e7" stroke="#1b1653" strokeWidth="3.5" />
      <text x="60" y="108" textAnchor="middle" fontSize="28">{emoji}</text>
      {reached && (
        <>
          <text className="jr-twinkle" x="6" y="12" fontSize="16">✨</text>
          <text className="jr-twinkle jr-twinkle-b" x="100" y="2" fontSize="14">✨</text>
        </>
      )}
    </svg>
  );
}
