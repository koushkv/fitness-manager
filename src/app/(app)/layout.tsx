import { requireUser } from "@/lib/auth/dal";
import { TopNav } from "@/components/nav/TopNav";
import { logout } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="min-h-screen">
      <TopNav name={user.name} logout={logout} />
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-7xl px-4 pb-8 pt-4 text-xs text-faint">
        All figures are computed from your own recorded data. Estimates name their method and inputs.
      </footer>
    </div>
  );
}
