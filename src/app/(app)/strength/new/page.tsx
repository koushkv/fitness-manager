import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { strengthSets } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import { localDateKey } from "@/lib/format";
import { Card, CardBody, PageHeader } from "@/components/ui";
import { StrengthLogger } from "./StrengthLogger";

export const metadata: Metadata = { title: "Log strength workout" };

export default async function NewStrengthPage() {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const recent = await db
    .select({ exercise: strengthSets.exercise })
    .from(strengthSets)
    .where(eq(strengthSets.userId, user.id))
    .orderBy(desc(strengthSets.performedAt))
    .limit(200);
  const recentExercises = [...new Set(recent.map((r) => r.exercise))];
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Log strength workout" subtitle="Sets, reps and load feed your estimated 1RM, volume and training load." />
      <Card>
        <CardBody>
          <StrengthLogger today={localDateKey(new Date(), ctx.tz)} units={ctx.units} recentExercises={recentExercises} />
        </CardBody>
      </Card>
    </div>
  );
}
