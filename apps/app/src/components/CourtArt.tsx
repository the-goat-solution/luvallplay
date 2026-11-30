// A badminton court from above, in lines, behind the status card on Home:
// the outer lines, the singles side lines, the short and long service lines,
// the centre lines and the net, drawn to the court's real proportions
// (13.4 × 6.1 m, in 10cm units). Decorative: it takes the colour it is set
// in and is hidden from screen readers.
export function CourtArt({ className }: { className?: string }) {
  return (
    <svg className={className ? `court-art ${className}` : "court-art"} viewBox="0 0 134 61" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="square" aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="133" height="60" pathLength="1" />
      {/* Singles side lines. */}
      <path d="M0.5 5.1h133M0.5 55.9h133" pathLength="1" />
      {/* Long service lines for doubles, and the short service lines. */}
      <path d="M7.6 0.5v60M126.4 0.5v60M47.2 5.1v50.8M86.8 5.1v50.8" pathLength="1" />
      {/* Centre lines, behind the short service lines. */}
      <path d="M0.5 30.5h46.7M86.8 30.5h46.7" pathLength="1" />
      {/* The net. */}
      <path className="court-net" d="M67 0.5v60" strokeDasharray="2 2" />
    </svg>
  );
}
