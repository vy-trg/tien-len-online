import { useEffect, useState } from "react";
import { ConnectionBanner, Toast } from "./components/Common";
import { SoundProvider } from "./components/Sound";
import { Stage } from "./components/Stage";
import { isFull } from "./game/roomPeople";
import { useGameFlow } from "./game/useGameFlow";
import { useGameSounds } from "./game/useGameSounds";
import { I18nProvider, useI18n } from "./i18nContext";
import type { Store } from "./net/store";
import { useStoreState } from "./net/useStore";
import { Home } from "./screens/Home";
import { Lobby } from "./screens/Lobby";
import { Practice } from "./screens/Practice";
import { Results } from "./screens/Results";
import { Rules } from "./screens/Rules";
import { autoText, Table } from "./screens/Table";
import { Tutorial } from "./screens/Tutorial";
import { Waiting } from "./screens/Waiting";

/** Connecting longer than this usually means that a sleeping host is starting up. */
const WAKING_AFTER_MS = 3000;

/** True once `flag` has been on for `ms`, so a blip of a reconnect does not flash a banner. */
function useAfterDelay(flag: boolean, ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!flag) return setLate(false);
    if (ms === 0) return setLate(true);
    const id = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(id);
  }, [flag, ms]);
  return flag && late;
}

/** The invitation in the URL is used up or turned down. */
function forgetInvite() {
  const url = new URL(location.href);
  url.searchParams.delete("room");
  history.replaceState(history.state, "", url);
}

interface Props {
  store: Store;
  /** How long the connection must be down before the banner shows. */
  bannerDelayMs?: number;
}

export function App(props: Props) {
  return (
    <I18nProvider>
      <SoundProvider>
        <Screens {...props} />
      </SoundProvider>
    </I18nProvider>
  );
}

function Screens({ store, bannerDelayMs = 800 }: Props) {
  const { t } = useI18n();
  const state = useStoreState(store);
  const connecting = state.wanted && !state.connected;
  const showBanner = useAfterDelay(connecting || state.starting || state.kicked, bannerDelayMs);
  const waking = useAfterDelay(connecting, WAKING_AFTER_MS);
  const { view, waiting, session, error, notice } = state;
  const { clockFrom, moved, connection: viaConnection } = state;
  const { flow, takeFocus } = useGameFlow(view, {
    connection: viaConnection,
    waiting: waiting !== null,
    stale: clockFrom === null,
  });
  useGameSounds(flow, { clockFrom, moved });
  const initialCode = new URLSearchParams(location.search).get("room") ?? "";

  const [page, setPage] = useState<"home" | "rules" | "tutorial" | "practice" | "practiceRules">(
    "home",
  );
  /** The room phase the full rules were opened in; the next phase takes over the screen. */
  const [rulesIn, setRulesIn] = useState<string | null>(null);
  const inRoom = view ?? waiting;
  const code = session?.code ?? "";
  const phaseId = inRoom && `${code}/${inRoom.gameId}/${inRoom.phase}`;
  const rulesInRoom = phaseId !== null && rulesIn === phaseId;
  // Rules, tutorial and practice need no server, so a lost connection does not matter there.
  const offlinePage = !inRoom && !session && page !== "home";
  useEffect(() => {
    document.documentElement.scrollTop = 0;
  }, [page, rulesInRoom]);
  useEffect(() => {
    if (offlinePage) store.cancelEntry();
  }, [offlinePage, store]);
  // The view only arrives once the seat is ours, so a failed or pending rejoin keeps the invitation.
  const seatedByInvite = inRoom !== null && session?.code === initialCode.toUpperCase();
  useEffect(() => {
    if (seatedByInvite) forgetInvite();
  }, [seatedByInvite]);
  const goHome = () => setPage("home");
  /** Passes on the result of a create or join; in a room, the old invitation must not come back. */
  async function entered(entry: Promise<boolean>) {
    const ok = await entry;
    if (ok) forgetInvite();
    return ok;
  }
  const goTutorial = () => setPage("tutorial");

  /** The table itself tells a player who is still in the game about their own automatic play. */
  function autoPlayNews(): string | null {
    const { auto } = state;
    if (!auto || !view) return null;
    if (auto.seat !== view.seat) {
      return autoText(t, auto.cards, view.players.find((p) => p.seat === auto.seat)?.name ?? "");
    }
    return view.phase === "playing" && view.hand.length > 0 ? null : autoText(t, auto.cards);
  }
  const { left, joined } = state;
  const news = left
    ? t("table.playerLeft", { name: left.name })
    : joined
      ? t(joined.back ? "table.playerBack" : "table.playerJoined", { name: joined.name })
      : autoPlayNews();

  let screen;
  if (offlinePage) {
    screen =
      page === "rules" || page === "practiceRules" ? (
        <Rules onHome={goHome} onTutorial={goTutorial} />
      ) : page === "tutorial" ? (
        <Tutorial onHome={goHome} onPractice={() => setPage("practice")} />
      ) : (
        <Practice onHome={goHome} onFullRules={() => setPage("practiceRules")} />
      );
  } else if (!inRoom) {
    screen = session ? (
      <main className="screen">
        <p className="hint" role="status">
          {t("common.loading")}
        </p>
      </main>
    ) : (
      <Home
        create={(name) => entered(store.create(name))}
        join={(code, name) => entered(store.join(code, name))}
        error={error}
        notice={notice}
        initialCode={initialCode}
        onLeaveInvite={() => {
          store.cancelEntry();
          forgetInvite();
        }}
        onRules={() => setPage("rules")}
        onTutorial={goTutorial}
      />
    );
  } else if (rulesInRoom) {
    screen = <Rules onHome={() => setRulesIn(null)} inRoom />;
  } else if (!view) {
    screen = waiting && (
      <Waiting
        view={waiting}
        code={code}
        error={error}
        again={store.again}
        leave={store.leave}
        addBot={store.addBot}
        pickBot={store.pickBot}
        setTimer={store.setTimer}
        setMatch={store.setMatch}
        onFullRules={() => setRulesIn(phaseId)}
      />
    );
  } else if (view.phase === "lobby") {
    screen = (
      <Lobby
        view={view}
        code={code}
        error={error}
        addBot={store.addBot}
        start={store.start}
        leave={store.leave}
        setTimer={store.setTimer}
        setMatch={store.setMatch}
        onFullRules={() => setRulesIn(phaseId)}
      />
    );
  } else if (view.phase === "playing" || flow.held) {
    screen = (
      <Table
        view={flow.held ?? view}
        flow={flow}
        error={error}
        play={async (cards) => (await store.play(cards)).ok}
        pass={store.pass}
        pause={store.pause}
        resume={store.resume}
        leave={store.leave}
        clockFrom={state.clockFrom}
        invite={{ code, full: isFull(view) }}
      />
    );
  } else {
    screen = (
      <Results
        view={view}
        code={code}
        error={error}
        again={store.again}
        addBot={store.addBot}
        pickBot={store.pickBot}
        leave={store.leave}
        setTimer={store.setTimer}
        setMatch={store.setMatch}
        onFullRules={() => setRulesIn(phaseId)}
        takeFocus={takeFocus}
      />
    );
  }

  /** The table, and what is opened from it, follows the table's direction. */
  const onStage = offlinePage
    ? page === "practice" || page === "practiceRules"
    : view !== null && view.phase !== "lobby";
  const status = state.kicked
    ? "kicked"
    : waking
      ? "waking"
      : session
        ? "reconnecting"
        : "connecting";
  const connection =
    showBanner && !offlinePage
      ? {
          text: t(`banner.${status}`),
          onReconnect: state.kicked ? store.reconnect : undefined,
        }
      : null;
  const toast = state.reconnected ? (state.connected ? t("toast.reconnected") : null) : news;
  return onStage ? (
    <Stage connection={connection} toast={toast}>
      {screen}
    </Stage>
  ) : (
    <>
      <ConnectionBanner connection={connection} />
      {toast && <Toast>{toast}</Toast>}
      {screen}
    </>
  );
}
