import Link from "next/link";

export function LogoMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#0a8575" />
      <path
        d="M5 19h5l3-8 4 13 3-9 2 4h5"
        fill="none"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2" aria-label="Fitness Manager home">
      <LogoMark />
      <span className="text-[15px] font-extrabold uppercase tracking-wide text-ink">
        Fitness<span className="text-brand-600">Manager</span>
      </span>
    </Link>
  );
}
