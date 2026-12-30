/* eslint-disable @next/next/no-img-element -- tiny static PNGs, two theme variants swapped with CSS */
/** Alumnx AI Labs logo, with a cream-lettered variant for dark mode. The source is 153x41 (trimmed), so keep it at most ~32 px tall. */
export default function Logo({ className = "h-8", label = true }: { className?: string; label?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <img src="/brand/alumnx-logo.png" alt="Alumnx AI Labs" width={153} height={41} className={`w-auto dark:hidden ${className}`} />
      <img src="/brand/alumnx-logo-dark.png" alt="Alumnx AI Labs" width={153} height={41} className={`hidden w-auto dark:block ${className}`} />
      {label && <span className="border-l border-line pl-2.5 text-sm text-muted">Assistant</span>}
    </span>
  );
}
