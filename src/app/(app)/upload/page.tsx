import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import { localDateKey } from "@/lib/format";
import { Card, CardBody, PageHeader, TabLinks } from "@/components/ui";
import { FileUploader } from "./FileUploader";
import { AppleHealthImport } from "./AppleHealthImport";
import { ManualEntry } from "./ManualEntry";

export const metadata: Metadata = { title: "Upload" };

export default async function UploadPage({ searchParams }: PageProps<"/upload">) {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const sp = await searchParams;
  const tab = sp.tab === "apple" || sp.tab === "manual" ? sp.tab : "files";
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Add activities"
        subtitle="Every number in this app is computed from what you upload here — nothing is simulated."
      />
      <TabLinks
        active={tab}
        tabs={[
          { key: "files", label: "Files (FIT / GPX / TCX)", href: "/upload" },
          { key: "apple", label: "Apple Health / Apple Watch", href: "/upload?tab=apple" },
          { key: "manual", label: "Manual entry", href: "/upload?tab=manual" },
        ]}
      />
      <Card>
        <CardBody>
          {tab === "files" ? <FileUploader units={ctx.units} /> : null}
          {tab === "apple" ? <AppleHealthImport /> : null}
          {tab === "manual" ? <ManualEntry units={ctx.units} today={localDateKey(new Date(), ctx.tz)} /> : null}
        </CardBody>
      </Card>
      <p className="mt-4 text-xs text-muted">
        Logging a gym session with sets and reps? Use{" "}
        <Link href="/strength/new" className="text-brand-700 hover:underline">
          Log strength workout
        </Link>
        .
      </p>
    </div>
  );
}
