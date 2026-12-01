import { Activity, Bike, Dumbbell, Footprints, Mountain, PersonStanding, Ship, Snowflake, Waves, Flower2 } from "lucide-react";
import clsx from "clsx";
import { isSport, SPORTS } from "@/lib/analysis/sports";

export function SportIcon({ sport, className }: { sport: string; className?: string }) {
  const icon = isSport(sport) ? SPORTS[sport].icon : "workout";
  const cls = clsx("h-5 w-5", className);
  switch (icon) {
    case "run":
      return <Footprints className={cls} />;
    case "ride":
      return <Bike className={cls} />;
    case "walk":
      return <PersonStanding className={cls} />;
    case "hike":
      return <Mountain className={cls} />;
    case "swim":
      return <Waves className={cls} />;
    case "strength":
      return <Dumbbell className={cls} />;
    case "row":
      return <Ship className={cls} />;
    case "yoga":
      return <Flower2 className={cls} />;
    default:
      return sport === "ski" ? <Snowflake className={cls} /> : <Activity className={cls} />;
  }
}
