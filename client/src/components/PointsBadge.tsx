import { useI18n } from "../i18nContext";
import type { WaiterView } from "../protocol";
import { Badge } from "./Common";
import { signed } from "./signed";

/** The points of the match, or without one those of the room. */
export function usePoints(inMatch: boolean) {
  const { t } = useI18n();
  return ({ score, points }: Pick<WaiterView, "score" | "points">): string => {
    const n = inMatch ? points : score;
    const count = inMatch && n >= 0 ? n : signed(n);
    return t(Math.abs(n) === 1 ? "match.pointsOne" : "match.pointsMany", { count });
  };
}

export function PointsBadge(props: { inMatch: boolean; score: number; points: number }) {
  return <Badge>{usePoints(props.inMatch)(props)}</Badge>;
}
