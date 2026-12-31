import type { MessageKey } from "../i18n";
import { useI18n } from "../i18nContext";
import type { StateView } from "../protocol";
import { signed } from "./signed";

/** Who won the match, for everyone at the table. */
export function MatchWinner({ view, celebrate }: { view: StateView; celebrate: boolean }) {
  const { t } = useI18n();
  const winner = view.players.find((p) => p.seat === view.match?.winner);
  if (!winner) return null;
  return (
    <div className="match-winner">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 4h10v6a5 5 0 0 1-10 0ZM7 6H3.5v1.5A3.5 3.5 0 0 0 7 11m10-5h3.5v1.5A3.5 3.5 0 0 1 17 11m-5 4v4m-4 1h8" />
      </svg>
      <p id="result-message" className="result-message" data-celebrate={celebrate || undefined}>
        {winner.seat === view.seat ? t("match.youWon") : t("match.otherWon", { name: winner.name })}
      </p>
    </div>
  );
}

/** The points of the match after a game: what this game gave, the totals and what is missing. */
export function MatchTable({ view }: { view: StateView }) {
  const { t, lang } = useI18n();
  const { match } = view;
  if (!match?.points || !match.lastGame) return null;
  const { target, points, lastGame, winner, gone = [] } = match;
  const over = winner !== null;
  // Without a bot that was added since. Who left during the game comes last, without a place.
  const rows = view.players
    .filter((p) => p.seat < lastGame.length)
    .map((p) => ({
      ...p,
      total: points[p.seat] ?? 0,
      won: lastGame[p.seat] ?? 0,
      out: gone.includes(p.seat),
    }))
    .sort((a, b) => Number(a.out) - Number(b.out) || b.total - a.total);
  const ranked = rows.filter((p) => !p.out);
  const top = ranked[0]?.total ?? 0;
  const leaders = ranked.filter((p) => p.total === top).map((p) => p.name);
  const place = (total: number) => 1 + ranked.filter((p) => p.total > total).length;
  const title = over ? t("match.standings") : t("match.title", { target });
  return (
    <section>
      <h2 id="match-points">{title}</h2>
      {!over && top >= target && leaders.length > 1 && (
        <p className="tie-note">
          {t("match.tied", {
            names: new Intl.ListFormat(lang).format(leaders),
            count: top,
          })}
        </p>
      )}
      <table className="match-table" aria-labelledby="match-points">
        <thead>
          <tr>
            {over && <th scope="col">{t("match.place")}</th>}
            <th scope="col" className="name">
              {t("match.player")}
            </th>
            <th scope="col">{t("match.thisGame")}</th>
            <th scope="col">{t("match.total")}</th>
            {!over && <th scope="col">{t("match.toGo")}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr
              key={p.seat}
              data-me={p.seat === view.seat || undefined}
              data-winner={p.seat === winner || undefined}
            >
              {over && <td>{p.out ? "–" : t(`results.place.${place(p.total)}` as MessageKey)}</td>}
              <th scope="row">{p.name}</th>
              <td>{signed(p.won)}</td>
              <td className="total">{p.total < 0 ? signed(p.total) : p.total}</td>
              {!over && <td>{p.out ? "–" : Math.max(0, target - p.total)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
