import { useI18n } from "../i18nContext";
import type { StateView } from "../protocol";

/** A player's points in the match, to put next to their name. Nothing in a room without a limit. */
export function MatchPoints({ view, seat }: { view: StateView; seat: number }) {
  const { t } = useI18n();
  const count = view.match?.points?.[seat];
  if (count === undefined) return null;
  const label = t(count === 1 ? "match.pointsOne" : "match.pointsMany", { count });
  return (
    <span className="match-points" role="img" aria-label={label} title={label}>
      {count < 0 ? `−${-count}` : count}
    </span>
  );
}
