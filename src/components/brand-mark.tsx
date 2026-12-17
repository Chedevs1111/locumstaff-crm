/** The LocumStaff mark: a medical cross with its missing arm filled in gold. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M26 4h12a4 4 0 0 1 4 4v10.5a3.5 3.5 0 0 0-3.5 3.5v20a3.5 3.5 0 0 0 3.5 3.5V56a4 4 0 0 1-4 4H26a4 4 0 0 1-4-4V42H8a4 4 0 0 1-4-4V26a4 4 0 0 1 4-4h14V8a4 4 0 0 1 4-4Z"
      />
      <rect x="42.5" y="22" width="17.5" height="20" rx="4" fill="#e9b63a" />
    </svg>
  );
}
