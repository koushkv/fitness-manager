import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { connection } from "next/server";
import { isDbConfigured } from "@/lib/db";
import { Logo } from "@/components/Logo";

export const metadata: Metadata = { title: "Setup" };

export default async function SetupPage() {
  await connection();
  if (isDbConfigured()) redirect("/login");
  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center px-4">
          <Logo href="/setup" />
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-12">
        <h1 className="text-2xl font-bold tracking-tight">Connect a database</h1>
        <p className="mt-2 text-sm text-muted">
          Your data is stored in PostgreSQL. No database connection string was found, so nothing can be saved yet.
        </p>
        <ol className="mt-6 list-decimal space-y-3 pl-5 text-sm leading-relaxed">
          <li>
            In your Vercel project open <b>Storage</b> → <b>Create Database</b> and pick <b>Neon (Postgres)</b>. Connect
            it to this project for all environments. Vercel adds <code className="rounded bg-white px-1">DATABASE_URL</code>{" "}
            automatically.
          </li>
          <li>
            Or set <code className="rounded bg-white px-1">DATABASE_URL</code> yourself under <b>Settings</b> →{" "}
            <b>Environment Variables</b> (any PostgreSQL 14+ provider works: Neon, Supabase, RDS…).
          </li>
          <li>
            <b>Redeploy</b>. Database tables are created automatically during the build.
          </li>
          <li>Open the site again and create your owner account.</li>
        </ol>
      </main>
    </div>
  );
}
