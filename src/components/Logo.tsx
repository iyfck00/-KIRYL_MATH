export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="logo">
      <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
        <path d="M24 5 6 12l18 7 18-7z" fill="var(--forest)" /><path d="M13 17v5c0 2 5 4 11 4s11-2 11-4v-5l-11 4z" fill="var(--sage)" />
        <path d="M38 13v8" stroke="var(--forest)" strokeWidth="2" /><circle cx="38" cy="23" r="1.8" fill="var(--forest)" />
        <path d="M14 29v15M14 37l14-8M18 34l12 10" stroke="var(--forest)" strokeWidth="4.5" strokeLinecap="round" fill="none" />
      </svg>
      <b>KIRYL_MATH</b>
    </span>
  );
}
