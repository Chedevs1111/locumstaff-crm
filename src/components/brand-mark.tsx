/** The LocumStaff mark: two interlocking links that make a medical cross. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" strokeWidth="7" className={className} aria-hidden="true">
      <g stroke="currentColor">
        <path d="M42 17V15A10 10 0 0 0 22 15V37" />
        <path d="M22 47V49A10 10 0 0 0 42 49V27" />
      </g>
      <g stroke="#e9b63a">
        <path d="M27 22H49A10 10 0 0 1 49 42H47" />
        <path d="M37 42H15A10 10 0 0 1 15 22H17" />
      </g>
    </svg>
  );
}
