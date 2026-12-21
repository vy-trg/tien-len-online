import type { Card } from "@tien-len/rules";
import en from "./locales/en.json";
import vi from "./locales/vi.json";
import { readStorage, writeStorage } from "./storage";

export type Lang = "en" | "vi";
export type MessageKey = keyof typeof en;
export type Params = Record<string, string | number>;

const dictionaries: Record<Lang, Record<string, string>> = { en, vi };
const LANG_KEY = "tienlen.lang";

/** Looks `key` up (English if the language lacks it, the key itself if nobody has it). */
export function translate(lang: Lang, key: MessageKey, params?: Params): string {
  const message = dictionaries[lang][key] ?? dictionaries.en[key] ?? key;
  if (!params) return message;
  return message.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}

export const detectLanguage = (navigatorLanguage: string | undefined): Lang =>
  navigatorLanguage?.toLowerCase().startsWith("vi") ? "vi" : "en";

export function loadLanguage(navigatorLanguage: string | undefined): Lang {
  const saved = readStorage(LANG_KEY);
  return saved === "en" || saved === "vi" ? saved : detectLanguage(navigatorLanguage);
}

export const saveLanguage = (lang: Lang): void => writeStorage(LANG_KEY, lang);

const RANK_WORDS = new Set([11, 12, 13, 14]);

/** "3 of spades" / "3 bích". Rank 15 is the card called 2. */
export function cardLabel(lang: Lang, card: Card): string {
  const rank = RANK_WORDS.has(card.rank)
    ? translate(lang, `rank.${card.rank}` as MessageKey)
    : String(card.rank === 15 ? 2 : card.rank);
  return translate(lang, "card.label", {
    rank,
    suit: translate(lang, `suit.${card.suit}` as MessageKey),
  });
}

/** The translated reason for a server error code; unknown codes get a generic message. */
export function errorMessage(lang: Lang, code: string): string {
  const key = `error.${code}`;
  return translate(lang, (key in en ? key : "error.UNKNOWN") as MessageKey);
}
