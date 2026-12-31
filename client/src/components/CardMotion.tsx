import { Component, useEffect, useLayoutEffect, useRef } from "react";
import { DEAL_FLIGHT_MS, DEAL_STEP_MS, type Flow } from "../game/flow";
import { positionOf } from "../game/seats";
import { useI18n } from "../i18nContext";
import type { StateView } from "../protocol";
import { prefersReducedMotion } from "./Confetti";
import { useStage } from "./Stage";

const PLAY_MS = 260;
const CLEAR_MS = 520;
const SLAM_MS = 330;
const SHAKE_MS = 300;
const KNOCK_MS = 380;
const WORD_MS = 1100;
const FADE_MS = 150;
const SPARKS = 14;
/** How far a selected card stands above the others, see .hand-card in the CSS. */
const LIFT = 14;
const EASE_OUT = "cubic-bezier(0.2, 0.8, 0.2, 1)";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where an element is on the stage. A rotated table is turned with CSS, which offsetLeft and
 * offsetTop ignore, unlike getBoundingClientRect.
 */
function boxOn(stage: HTMLElement, element: HTMLElement): Box {
  const box = { x: 0, y: 0, w: element.offsetWidth, h: element.offsetHeight };
  for (let e: Element | null = element; e instanceof HTMLElement && e !== stage;) {
    box.x += e.offsetLeft;
    box.y += e.offsetTop;
    const parent: Element | null = e.offsetParent;
    if (parent && parent !== stage) {
      box.x += parent.clientLeft;
      box.y += parent.clientTop;
    }
    e = parent;
  }
  return box;
}

const middle = ({ x, y, w, h }: Box) => ({ x: x + w / 2, y: y + h / 2 });

/** Moves something that lies at `at` so that its middle is on the middle of `to`. */
function onto(at: Box, to: Box, scale: number, more = ""): string {
  const [a, b] = [middle(at), middle(to)];
  return `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(${scale}) ${more}`;
}

/** The cards as they were just before the last change; the page no longer has them after it. */
interface Before {
  /** By image, in the hand. */
  hand: Map<string, Box>;
  /** The play on the table, then the earlier ones. */
  table: { card: HTMLElement; box: Box; earlier: boolean }[];
}

const all = (root: ParentNode, selector: string) => [
  ...root.querySelectorAll<HTMLElement>(selector),
];
const imageOf = (card: HTMLElement) =>
  (card.matches("img") ? card : card.querySelector("img"))?.getAttribute("src") ?? "";

function remember(stage: HTMLElement): Before {
  const hand = new Map<string, Box>();
  for (const card of all(stage, ".hand-card")) {
    const box = boxOn(stage, card);
    if (card.getAttribute("aria-pressed") === "true") box.y -= LIFT;
    hand.set(imageOf(card), box);
  }
  const lying = (selector: string, earlier: boolean) =>
    all(stage, selector).map((card) => ({
      card: card.cloneNode(true) as HTMLElement,
      box: boxOn(stage, card),
      earlier,
    }));
  return {
    hand,
    table: [...lying(".table-play .table-card", false), ...lying(".earlier .mini-card", true)],
  };
}

const cardBack = () => {
  const back = document.createElement("span");
  back.className = "card-back";
  return back;
};

/** Everything that moves now, so that it can end at once. */
class Flights {
  private animations: Animation[] = [];

  constructor(
    private readonly stage: HTMLElement,
    private readonly layer: HTMLElement,
  ) {}

  stop() {
    for (const animation of this.animations) animation.cancel();
    this.layer.replaceChildren();
  }

  animate(element: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
    const animation = element.animate(frames, { fill: "backwards", ...options });
    this.animations.push(animation);
    return animation;
  }

  /** The real card is there from the start, also for screen readers; it only shows later. */
  private hide(elements: Element[], ms: number) {
    for (const e of elements) this.animate(e, [{ opacity: 0 }, { opacity: 0 }], { duration: ms });
  }

  private fadeIn(elements: Element[]) {
    for (const e of elements) this.animate(e, [{ opacity: 0 }, {}], { duration: FADE_MS });
  }

  /** "The table is empty" would show between the cards that still fly over it. */
  private showTextAfter(ms: number) {
    const text = this.find(".table-empty");
    if (text) this.animate(text, [{ opacity: 0 }, {}], { duration: FADE_MS, delay: ms });
  }

  /** Puts a thing on the layer until its animation is over. */
  private launch(
    box: Box,
    content: HTMLElement[],
    frames: Keyframe[],
    options: KeyframeAnimationOptions,
    className = "flight",
  ) {
    const flight = document.createElement("div");
    flight.className = className;
    Object.assign(flight.style, {
      left: `${box.x}px`,
      top: `${box.y}px`,
      width: `${box.w}px`,
      height: `${box.h}px`,
    });
    flight.style.setProperty("--mini-w", `${box.w}px`);
    flight.append(...content);
    this.layer.append(flight);
    this.animate(flight, frames, { fill: "both", ...options }).onfinish = () => flight.remove();
  }

  /** Turns a card over around its long side; `from` and `to` are parts of the whole flight. */
  private turnOver(
    [hides, shows]: [HTMLElement, HTMLElement],
    [from, to]: [number, number],
    options: KeyframeAnimationOptions,
  ) {
    const half = (from + to) / 2;
    const flat = { transform: "scaleX(0)" };
    const open = { transform: "scaleX(1)" };
    const fill = "both";
    this.animate(hides, [open, { ...open, offset: from }, { ...flat, offset: half }, flat], {
      ...options,
      fill,
    });
    this.animate(shows, [flat, { ...flat, offset: half }, { ...open, offset: to }, open], {
      ...options,
      fill,
    });
  }

  private find(selector: string): HTMLElement | null {
    return this.stage.querySelector<HTMLElement>(selector);
  }

  private felt(): Box | null {
    const felt = this.find(".felt");
    return felt && boxOn(this.stage, felt);
  }

  private seat(position: string): Box | null {
    const avatar = this.find(
      position === "me" ? ".me .avatar" : `.opponent[data-at="${position}"] .avatar`,
    );
    return avatar && boxOn(this.stage, avatar);
  }

  deal(reduced: boolean) {
    const hand = all(this.stage, ".hand-card");
    const fans = all(this.stage, ".opponent .fan").map((fan) => all(fan, ".card-back"));
    if (reduced) return this.fadeIn([...hand, ...fans.flat()]);
    const felt = this.felt();
    if (!felt) return;
    const send = (cards: HTMLElement[], faceUp: boolean) =>
      cards.forEach((card, i) => {
        const box = boxOn(this.stage, card);
        const timing = { duration: DEAL_FLIGHT_MS, delay: i * DEAL_STEP_MS };
        const back = cardBack();
        const image = faceUp ? card.querySelector("img") : null;
        const face = image && (image.cloneNode() as HTMLElement);
        this.launch(
          box,
          face ? [back, face] : [back],
          [{ transform: onto(box, felt, faceUp ? 0.75 : 1.5) }, { transform: "none" }],
          { ...timing, easing: "ease-out" },
        );
        if (face) this.turnOver([back, face], [0.3, 0.9], timing);
        this.hide([card], timing.delay + timing.duration);
      });
    fans.forEach((cards) => send(cards, false));
    send(hand, true);
    const most = Math.max(hand.length, ...fans.map((cards) => cards.length));
    this.showTextAfter((most - 1) * DEAL_STEP_MS + DEAL_FLIGHT_MS);
  }

  play(before: Before, chop: boolean, word: string, reduced: boolean) {
    const played = this.find(".table-play");
    if (!played) return;
    const label = this.find(".chop");
    if (reduced) return this.fadeIn([played, ...(label ? [label] : [])]);
    const seat = this.seat(played.dataset.from ?? "");
    const cards = all(played, ".table-card");
    const ms = chop ? SLAM_MS : PLAY_MS;
    if (chop) this.knockAway(before);
    for (const card of cards) {
      const box = boxOn(this.stage, card);
      const inHand = played.dataset.from === "me" ? before.hand.get(imageOf(card)) : undefined;
      const from = inHand ?? seat;
      if (!from) continue;
      const start = { transform: onto(box, from, inHand ? from.w / box.w : 0.35) };
      this.launch(
        box,
        [card.cloneNode() as HTMLElement],
        chop
          ? [
              { ...start, easing: "ease-out" },
              { transform: "scale(1.55)", offset: 0.6, easing: "ease-in" },
              { transform: "none" },
            ]
          : [start, { transform: "none" }],
        { duration: ms, easing: chop ? "linear" : EASE_OUT },
      );
    }
    this.hide(cards, ms);
    if (chop) this.impact(boxOn(this.stage, played), word, label);
  }

  /** The beaten cards lie where they were until the chop lands on them. */
  private knockAway({ table }: Before) {
    const beaten = table.filter(({ earlier }) => !earlier);
    beaten.forEach(({ card, box }, i) => {
      const side = i - (beaten.length - 1) / 2 || (i % 2 ? 0.5 : -0.5);
      const away = `translate(${Math.sign(side) * 1.6 * box.w + side * box.w * 0.5}px, ${-0.7 * box.h}px)`;
      this.launch(
        box,
        [card],
        [
          { transform: "none", opacity: 1 },
          { transform: `${away} rotate(${side * 70}deg)`, opacity: 0 },
        ],
        { duration: KNOCK_MS, delay: SLAM_MS, easing: "ease-out" },
      );
    });
    // They are among the earlier plays now, but only once they are gone from the middle.
    this.hide(all(this.stage, ".earlier-play").slice(-1), SLAM_MS + KNOCK_MS / 2);
  }

  private impact(cards: Box, word: string, label: HTMLElement | null) {
    const felt = this.find(".felt");
    if (!felt) return;
    const shake = [0, -7, 6, -5, 4, -2, 0].map((x, i) => ({
      transform: `translate(${x}px, ${i % 2 ? 3 : -2}px)`,
    }));
    this.animate(felt, [...shake.slice(0, -1), { transform: "none" }], {
      duration: SHAKE_MS,
      delay: SLAM_MS,
      fill: "none",
    });

    const centre = middle(cards);
    const around = (size: number) => ({
      x: centre.x - size / 2,
      y: centre.y - size / 2,
      w: size,
      h: size,
    });
    const reach = Math.min(cards.w, cards.h) * 0.9;
    this.launch(
      around(reach),
      [],
      [
        { transform: "scale(0.3)", opacity: 1 },
        { transform: "scale(1.7)", opacity: 0 },
      ],
      { duration: 450, delay: SLAM_MS, easing: "ease-out", fill: "none" },
      "chop-ring",
    );
    for (let i = 0; i < SPARKS; i++) {
      const turn = `rotate(${(360 / SPARKS) * i}deg)`;
      const far = reach * (0.8 + ((i * 7) % 5) * 0.12);
      this.launch(
        around(6),
        [],
        [
          { transform: `${turn} translateX(${reach * 0.25}px)`, opacity: 1 },
          { transform: `${turn} translateX(${far}px) scale(0.3)`, opacity: 0 },
        ],
        { duration: 480, delay: SLAM_MS, easing: "ease-out", fill: "none" },
        "chop-spark",
      );
    }

    const text = document.createElement("p");
    text.textContent = word;
    this.launch(
      boxOn(this.stage, felt),
      [text],
      [
        { transform: "scale(0.5)", opacity: 0 },
        { transform: "scale(1.1)", opacity: 1, offset: 0.12 },
        { transform: "none", opacity: 1, offset: 0.2 },
        { transform: "none", opacity: 1, offset: 0.85 },
        { transform: "none", opacity: 0 },
      ],
      { duration: WORD_MS, delay: SLAM_MS },
      "chop-word",
    );
    if (label) this.hide([label], SLAM_MS + WORD_MS);
  }

  clear({ table }: Before, leader: string, reduced: boolean) {
    const felt = this.felt();
    const to = this.seat(leader);
    if (!felt || !to) return;
    if (!reduced) this.showTextAfter(CLEAR_MS);
    // The play on the table last, so that it stays on top.
    [...table].reverse().forEach(({ card, box }, i) => {
      if (reduced) {
        return this.launch(box, [card], [{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS });
      }
      const back = cardBack();
      const size = to.w / box.w;
      this.launch(
        box,
        [back, card],
        [
          { transform: "none", easing: "ease-in-out" },
          { transform: onto(box, felt, 1, `rotate(${(i % 5) * 3 - 6}deg)`), offset: 0.38 },
          {
            transform: onto(box, felt, 1, `rotate(${(i % 5) * 3 - 6}deg)`),
            offset: 0.58,
            easing: "ease-in",
          },
          { transform: onto(box, to, Math.min(1, size * 0.6)), opacity: 1, offset: 0.92 },
          { transform: onto(box, to, Math.min(1, size * 0.5)), opacity: 0 },
        ],
        { duration: CLEAR_MS },
      );
      this.turnOver([card, back], [0.34, 0.58], { duration: CLEAR_MS });
    });
  }
}

/** Calls `take` when `moves` changed, while the page still shows the state before it. */
class BeforeMove extends Component<{ moves: number; take(): void }> {
  override getSnapshotBeforeUpdate(prev: { moves: number }) {
    if (prev.moves !== this.props.moves) this.props.take();
    return null;
  }
  override componentDidUpdate() {}
  override render() {
    return null;
  }
}

/**
 * Copies of the cards that fly above the table when the game changes. The table under them is
 * always the newest one and can be used at once: the copies take no taps, and a new change removes
 * them.
 */
export function CardMotion({ view, flow }: { view: StateView; flow: Flow }) {
  const { t } = useI18n();
  const { layout, rotated } = useStage();
  const layer = useRef<HTMLDivElement>(null);
  const before = useRef<Before | null>(null);
  const flights = useRef<Flights | null>(null);
  const { moves, dealSkipped } = flow;
  const stageOf = () => layer.current?.closest<HTMLElement>(".stage") ?? null;

  function start() {
    const stage = stageOf();
    const { changes } = flow;
    if (!stage || !layer.current || typeof stage.animate !== "function") return;
    const now = new Flights(stage, layer.current);
    flights.current = now;
    const reduced = prefersReducedMotion();
    if (changes.deal) return now.deal(reduced);
    if (!before.current) return;
    if (changes.play || changes.chop) {
      now.play(before.current, changes.chop, t("table.chop"), reduced);
    } else if (changes.clear && view.whoseTurn !== null) {
      const leader = positionOf(view.whoseTurn, view.seat, view.players.length);
      now.clear(before.current, leader, reduced);
    }
  }

  useLayoutEffect(() => {
    if (moves === 0) return;
    // The new cards are measured first, which can take another render. Still before the next paint.
    const id = requestAnimationFrame(start);
    return () => {
      cancelAnimationFrame(id);
      flights.current?.stop();
      flights.current = null;
    };
    // Only a new move starts something, not a new language or a pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves]);

  useEffect(() => {
    // Without a tap the last cards land by themselves, and the text on the table fades in.
    if (dealSkipped) flights.current?.stop();
  }, [dealSkipped]);

  // The places are no longer right once the table is turned.
  useEffect(() => () => flights.current?.stop(), [layout, rotated]);

  return (
    <>
      <BeforeMove
        moves={moves}
        take={() => {
          const stage = stageOf();
          before.current = stage && remember(stage);
        }}
      />
      <div ref={layer} className="flights" aria-hidden="true" />
    </>
  );
}
