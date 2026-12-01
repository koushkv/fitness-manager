"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { ChevronDown, Menu, Plus, X } from "lucide-react";
import { Logo } from "@/components/Logo";

type Item = { href: string; label: string; desc?: string };
type Group = { label: string; items: Item[]; match: string[] };

const GROUPS: Group[] = [
  {
    label: "Training",
    match: ["/training", "/calendar", "/activities", "/fitness", "/progress"],
    items: [
      { href: "/training", label: "Training Log", desc: "Week-by-week view of every session" },
      { href: "/calendar", label: "Calendar", desc: "Month view with daily totals" },
      { href: "/activities", label: "My Activities", desc: "Search, filter and edit" },
      { href: "/fitness", label: "Fitness & Freshness", desc: "Fitness, fatigue and form over time" },
      { href: "/progress", label: "Progress & Goals", desc: "Weekly, monthly and yearly totals" },
    ],
  },
  {
    label: "Performance",
    match: ["/insights", "/records", "/plan"],
    items: [
      { href: "/insights", label: "Predictions & Targets", desc: "VO2max, race times, stamina, strength, weight" },
      { href: "/plan", label: "Training Plan", desc: "Periodised plan for your goal race" },
      { href: "/records", label: "Personal Records", desc: "Best efforts and power curve" },
    ],
  },
  {
    label: "Maps",
    match: ["/heatmap", "/routes", "/segments"],
    items: [
      { href: "/heatmap", label: "Personal Heatmap", desc: "Everywhere you've been" },
      { href: "/routes", label: "Routes", desc: "Plan and export routes" },
      { href: "/segments", label: "Segments", desc: "Your own timed sections" },
    ],
  },
  {
    label: "Body",
    match: ["/body", "/strength"],
    items: [
      { href: "/body", label: "Weight & Recovery", desc: "Weight, resting HR, HRV, sleep" },
      { href: "/strength", label: "Strength", desc: "Lifts, volume and estimated 1RM" },
    ],
  },
];

function useCloseOnNavigate(close: () => void) {
  const pathname = usePathname();
  const ref = useRef(pathname);
  useEffect(() => {
    if (ref.current !== pathname) {
      ref.current = pathname;
      close();
    }
  }, [pathname, close]);
}

function Dropdown({ group, active }: { group: Group; active: boolean }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useCloseOnNavigate(() => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={wrap} className="relative" onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onMouseEnter={() => setOpen(true)}
        className={clsx(
          "flex h-14 items-center gap-1 border-b-2 px-3 text-sm font-medium",
          active ? "border-brand-600 text-ink" : "border-transparent text-muted hover:text-ink",
        )}
      >
        {group.label}
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
      {open ? (
        <div className="absolute left-0 top-full z-50 w-72 rounded-b-lg border border-line bg-white py-1 shadow-lg">
          {group.items.map((it) => (
            <Link key={it.href} href={it.href} className="block px-4 py-2 hover:bg-canvas">
              <div className="text-sm font-medium text-ink">{it.label}</div>
              {it.desc ? <div className="text-xs text-muted">{it.desc}</div> : null}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function UserMenu({ name, logout }: { name: string; logout: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useCloseOnNavigate(() => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Account menu"
        className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-800"
      >
        {initials || "?"}
      </button>
      {open ? (
        <div className="absolute right-0 top-11 z-50 w-56 rounded-lg border border-line bg-white py-1 shadow-lg">
          <div className="border-b border-line px-4 py-2 text-sm font-semibold">{name}</div>
          <Link href="/settings" className="block px-4 py-2 text-sm hover:bg-canvas">
            Settings &amp; zones
          </Link>
          <Link href="/settings/sync" className="block px-4 py-2 text-sm hover:bg-canvas">
            Apple Health sync
          </Link>
          <Link href="/gear" className="block px-4 py-2 text-sm hover:bg-canvas">
            Gear
          </Link>
          <Link href="/settings/data" className="block px-4 py-2 text-sm hover:bg-canvas">
            Import / export data
          </Link>
          <form action={logout}>
            <button type="submit" className="block w-full px-4 py-2 text-left text-sm hover:bg-canvas">
              Log out
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

export function TopNav({ name, logout }: { name: string; logout: () => Promise<void> }) {
  const pathname = usePathname();
  const [mobile, setMobile] = useState(false);
  useCloseOnNavigate(() => setMobile(false));
  const isActive = (g: Group) => g.match.some((m) => pathname === m || pathname.startsWith(`${m}/`));
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4">
        <button
          type="button"
          className="-ml-1 mr-1 rounded p-1.5 text-muted hover:bg-canvas lg:hidden"
          aria-label="Open menu"
          onClick={() => setMobile((m) => !m)}
        >
          {mobile ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
        <Logo />
        <nav className="ml-6 hidden items-center lg:flex">
          <Link
            href="/"
            className={clsx(
              "flex h-14 items-center border-b-2 px-3 text-sm font-medium",
              pathname === "/" ? "border-brand-600 text-ink" : "border-transparent text-muted hover:text-ink",
            )}
          >
            Dashboard
          </Link>
          {GROUPS.map((g) => (
            <Dropdown key={g.label} group={g} active={isActive(g)} />
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <Link
            href="/upload"
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand-600 px-3 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">Upload</span>
          </Link>
          <UserMenu name={name} logout={logout} />
        </div>
      </div>
      {mobile ? (
        <div className="max-h-[calc(100vh-3.5rem)] overflow-y-auto border-t border-line bg-white px-4 pb-4 lg:hidden">
          <Link href="/" className="block py-2 text-sm font-semibold">
            Dashboard
          </Link>
          {GROUPS.map((g) => (
            <div key={g.label} className="mt-2">
              <div className="py-1 text-xs font-semibold uppercase tracking-wide text-faint">{g.label}</div>
              {g.items.map((it) => (
                <Link key={it.href} href={it.href} className="block py-1.5 pl-2 text-sm text-ink">
                  {it.label}
                </Link>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </header>
  );
}
