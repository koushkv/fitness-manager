import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext, type Sourced } from "@/lib/server/athlete";
import { signOutOtherDevices } from "@/lib/actions/settings";
import { formatPace, M_PER_MI, weightValue } from "@/lib/format";
import { paceZones } from "@/lib/analysis/zones";
import { Button, Card, CardBody, CardHeader, Note, PageHeader } from "@/components/ui";
import { DangerZone, PasswordForm, ProfileForm } from "./SettingsForms";

export const metadata: Metadata = { title: "Settings" };

function hint(s: Sourced | null, unit: string, fmt: (v: number) => string = (v) => String(Math.round(v))): string | undefined {
  if (!s) return "Not enough data to estimate";
  if (s.source === "profile") return undefined;
  return `Currently using ${fmt(s.value)} ${unit} — ${s.note ?? s.source}`;
}

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const sp = await searchParams;
  const p = ctx.profile;
  const imperial = ctx.units === "imperial";
  const paceStr = (sPerKm: number) => {
    const s = imperial ? sPerKm * (M_PER_MI / 1000) : sPerKm;
    return `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  };
  const pz = paceZones(ctx.thresholdSpeed?.value ?? null);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="Settings" />
      {sp.welcome ? (
        <Note>
          Welcome! Your login is set up and sign-ups are now closed. Fill in what you know below — every estimate in the app (zones, load,
          calories, VO2max, predictions) uses these values. Then{" "}
          <Link href="/upload" className="font-semibold underline">
            upload your activities
          </Link>
          .
        </Note>
      ) : null}
      <Card>
        <CardHeader title="Profile & physiology" />
        <CardBody>
          <ProfileForm
            values={{
              name: user.name,
              birthDate: p.birthDate ?? "",
              sex: p.sex ?? "",
              height: p.heightCm ? (imperial ? (p.heightCm / 2.54).toFixed(1) : String(Math.round(p.heightCm * 10) / 10)) : "",
              weight: p.weightKg ? weightValue(p.weightKg, ctx.units).toFixed(1) : "",
              maxHr: p.maxHr ? String(p.maxHr) : "",
              restingHr: p.restingHr ? String(p.restingHr) : "",
              lthr: p.lthr ? String(p.lthr) : "",
              ftp: p.ftp ? String(p.ftp) : "",
              thresholdPace: p.thresholdPaceSPerKm ? paceStr(p.thresholdPaceSPerKm) : "",
              hrZoneMethod: p.hrZoneMethod,
              customZones: (p.customHrZones ?? []).map(String),
              units: ctx.units,
              timezone: ctx.tz,
              weekStartsOn: String(ctx.weekStartsOn),
            }}
            hints={{
              maxHr: hint(ctx.maxHr, "bpm"),
              restingHr: hint(ctx.restingHr, "bpm"),
              lthr: hint(ctx.lthr, "bpm"),
              ftp: hint(ctx.ftp, "W"),
              thresholdPace: ctx.thresholdSpeed && ctx.thresholdSpeed.source !== "profile" ? `Currently using ${formatPace(ctx.thresholdSpeed.value, ctx.units)} — ${ctx.thresholdSpeed.note}` : !ctx.thresholdSpeed ? "Not enough data to estimate" : undefined,
              weight: ctx.weight?.source === "measured" ? `Using your logged weight (${weightValue(ctx.weight.value, ctx.units).toFixed(1)}, ${ctx.weight.note})` : undefined,
            }}
          />
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader title="Heart-rate zones" subtitle="As currently applied" />
          <CardBody>
            {ctx.hrZones ? (
              <ul className="tabular space-y-1 text-sm">
                {ctx.hrZones.map((z) => (
                  <li key={z.index} className="flex justify-between">
                    <span>
                      Z{z.index} {z.name}
                    </span>
                    <span className="text-muted">{z.max === Infinity ? `≥ ${z.min}` : z.min === 0 ? `< ${z.max}` : `${z.min}–${z.max - 1}`} bpm</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Set max heart rate or date of birth.</p>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Power zones" subtitle="Coggan, % of FTP" />
          <CardBody>
            {ctx.powerZones ? (
              <ul className="tabular space-y-1 text-sm">
                {ctx.powerZones.map((z) => (
                  <li key={z.index} className="flex justify-between">
                    <span>
                      Z{z.index} {z.name}
                    </span>
                    <span className="text-muted">{z.max === Infinity ? `≥ ${z.min}` : `${z.min}–${z.max - 1}`} W</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Set FTP or upload rides with power.</p>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Pace zones" subtitle="Friel, % of threshold pace" />
          <CardBody>
            {pz ? (
              <ul className="tabular space-y-1 text-sm">
                {pz.map((z) => (
                  <li key={z.index} className="flex justify-between">
                    <span>
                      Z{z.index} {z.name}
                    </span>
                    <span className="text-muted">
                      {z.max === Infinity ? `< ${formatPace(z.min, ctx.units, false)}` : z.min === 0 ? `> ${formatPace(z.max, ctx.units, false)}` : `${formatPace(z.max, ctx.units, false)}–${formatPace(z.min, ctx.units, false)}`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Set threshold pace or record a hard run.</p>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Login & security" subtitle={`Signed in as ${user.email}. This app has exactly one login.`} />
        <CardBody className="space-y-5">
          <PasswordForm />
          <form action={signOutOtherDevices}>
            <Button type="submit" variant="secondary" size="sm">
              Sign out all other devices
            </Button>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Your data" subtitle="Export everything or import more" />
        <CardBody className="flex flex-wrap gap-3 text-sm">
          <Link href="/settings/sync" className="font-medium text-brand-700 hover:underline">
            Apple Health / Apple Watch auto-sync →
          </Link>
          <Link href="/settings/data" className="font-medium text-brand-700 hover:underline">
            Import / export data →
          </Link>
          <Link href="/gear" className="font-medium text-brand-700 hover:underline">
            Manage gear →
          </Link>
        </CardBody>
      </Card>

      <Card className="border-red-200">
        <CardHeader title="Danger zone" />
        <CardBody>
          <DangerZone />
        </CardBody>
      </Card>
    </div>
  );
}
