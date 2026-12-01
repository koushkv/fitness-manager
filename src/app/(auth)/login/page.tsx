import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { connection } from "next/server";
import { isDbConfigured } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/dal";
import { ownerExists } from "@/lib/auth/registration";
import { LoginForm } from "../AuthForms";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  await connection();
  if (!isDbConfigured()) redirect("/setup");
  if (!(await ownerExists())) redirect("/register");
  if (await getCurrentUser()) redirect("/");
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  return (
    <div>
      <h1 className="mb-1 text-2xl font-bold tracking-tight">Log in</h1>
      <p className="mb-6 text-sm text-muted">Private training log and performance analysis.</p>
      <LoginForm next={next} />
    </div>
  );
}
