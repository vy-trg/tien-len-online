import { Badge, ErrorLine, LanguageToggle } from "../components/Common";
import { useI18n } from "../i18nContext";
import type { MessageKey } from "../i18n";
import type { StateView } from "../protocol";

interface Props {
  view: StateView;
  error: string | null;
  again(): void;
  leave(): void;
}

export function Results({ view, error, again, leave }: Props) {
  const { t } = useI18n();
  const isHost = view.host === view.seat;
  return (
    <main className="screen results">
      <div className="top-bar">
        <h1 className="screen-title">{t("results.title")}</h1>
        <LanguageToggle />
      </div>

      <ol className="podium">
        {view.finishOrder.map((seat, index) => {
          const player = view.players.find((p) => p.seat === seat);
          if (!player) return null;
          return (
            <li key={seat} className="podium-row" data-me={seat === view.seat || undefined}>
              <span className="place">{t(`results.place.${index + 1}` as MessageKey)}</span>
              <span className="seat-name">{player.name}</span>
              {seat === view.seat && <Badge>{t("badge.you")}</Badge>}
              {player.bot && <Badge>{t("badge.bot")}</Badge>}
              {player.left && <Badge tone="warn">{t("badge.left")}</Badge>}
            </li>
          );
        })}
      </ol>

      <div className="actions">
        {isHost ? (
          <button type="button" className="btn btn-primary" onClick={again}>
            {t("results.playAgain")}
          </button>
        ) : (
          <p className="hint">{t("results.waitHost")}</p>
        )}
        <button type="button" className="btn btn-quiet" onClick={leave}>
          {t("results.leave")}
        </button>
        <ErrorLine code={error} />
      </div>
    </main>
  );
}
