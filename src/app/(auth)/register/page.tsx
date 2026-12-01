import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { connection } from "next/server";
import { isDbConfigured } from "@/lib/db";
import { ownerExists } from "@/lib/auth/registration";
import { OwnerSetupForm } from "../AuthForms";

export const metadata: Metadata = { title: "Create your login" };

/** First-run only: creates the single owner login. Gone once the owner exists. */
export default async function OwnerSetupPage() {
  await connection();
  if (!isDbConfigured()) redirect("/setup");
  if (await ownerExists()) redirect("/login");
  return (
    <div>
      <h1 className="mb-1 text-2xl font-bold tracking-tight">Create your login</h1>
      <p className="mb-6 text-sm text-muted">
        This is a single-person app. The login you create now is the only one; this page closes permanently
        afterwards. You can change the password later in Settings.
      </p>
      <OwnerSetupForm />
    </div>
  );
}
