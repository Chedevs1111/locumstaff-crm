/** The LocumStaff mark, The Listener: a stethoscope in one line, ending in a gold chest piece that beats. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`overflow-visible ${className ?? ''}`}
      aria-hidden="true"
    >
      <path className="brand-line" pathLength="1" d="M10 6V13A10.5 10.5 0 0 0 31 13V6" />
      <path className="brand-line" pathLength="1" d="M20.5 24V45A12 12 0 0 0 32.5 57H37A12.5 12.5 0 0 0 49.5 44.5V42" />
      <circle className="brand-chest" cx="49.5" cy="31" r="8" stroke="#e9b63a" />
    </svg>
  );
}
