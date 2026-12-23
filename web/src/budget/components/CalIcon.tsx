/** A little calendar page showing `day`, or plain dots when no day fits (another month). The 📅 emoji always says 17. */
export function CalIcon({ day }: { day: number | null }) {
  return (
    <svg className="b-calicon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1.5" y="2.5" width="21" height="20" rx="4.5" fill="var(--paper)" />
      <path d="M1.5 8.5V7A4.5 4.5 0 0 1 6 2.5h12A4.5 4.5 0 0 1 22.5 7v1.5z" fill="var(--coral)" />
      <rect x="1.5" y="2.5" width="21" height="20" rx="4.5" fill="none" stroke="var(--ink)" strokeWidth="2" />
      {day !== null
        ? <text x="12" y="19.6" textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--ink)">{day}</text>
        : [7, 12, 17].flatMap((x) => [13, 18].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" fill="var(--ink)" />))}
    </svg>
  );
}
