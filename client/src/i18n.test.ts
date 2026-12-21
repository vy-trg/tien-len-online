import { afterEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODES } from "../../server/src/errors";
import en from "./locales/en.json";
import vi_ from "./locales/vi.json";
import {
  cardLabel,
  detectLanguage,
  loadLanguage,
  saveLanguage,
  translate,
  type Lang,
} from "./i18n";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("locale files", () => {
  it("en.json and vi.json have exactly the same keys", () => {
    expect(Object.keys(vi_).sort()).toEqual(Object.keys(en).sort());
  });

  it("no value is empty", () => {
    for (const [name, dict] of [
      ["en", en],
      ["vi", vi_],
    ] as const) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value.trim(), `${name}.${key}`).not.toBe("");
      }
    }
  });

  it("each message uses the same {placeholders} in both languages", () => {
    const vi = vi_ as Record<string, string>;
    for (const [key, value] of Object.entries(en)) {
      expect(placeholders(vi[key] as string), key).toEqual(placeholders(value));
    }
  });

  it("every server error code and rules reject reason has a translation", () => {
    for (const code of ERROR_CODES) {
      expect(en, code).toHaveProperty(`error.${code}`);
      expect(vi_, code).toHaveProperty(`error.${code}`);
    }
  });

  it("uses the agreed Vietnamese terms", () => {
    expect(vi_["action.pass"]).toBe("Bỏ lượt");
    expect(vi_["action.play"]).toBe("Đánh");
    expect(vi_["combo.chop"]).toBe("Chặt");
    expect(vi_["combo.doubleStraight"]).toBe("Đôi thông");
    expect(vi_["combo.four"]).toBe("Tứ quý");
    expect(vi_["combo.straight"]).toBe("Sảnh");
    expect(vi_["combo.pair"]).toBe("Đôi");
    expect(vi_["combo.triple"]).toBe("Sám");
    expect(vi_["combo.single"]).toBe("Rác");
    expect([0, 1, 2, 3].map((s) => vi_[`suit.${s}` as keyof typeof vi_])).toEqual([
      "bích",
      "chuồn",
      "rô",
      "cơ",
    ]);
    expect(en["action.pass"]).toBe("Pass");
    expect(en["action.play"]).toBe("Play");
  });

  it("shows the no-money note on Home in both languages", () => {
    expect(en["home.noMoney"]).toBe("No real money, no betting, no coins for sale");
    expect(vi_["home.noMoney"]).toBeTruthy();
  });
});

describe("translate", () => {
  it("looks the key up and fills {params}", () => {
    expect(translate("en", "table.turnOther", { name: "An" })).toBe("An's turn");
    expect(translate("vi", "table.turnOther", { name: "An" })).toContain("An");
  });

  it("leaves unknown placeholders alone and falls back to the key for unknown keys", () => {
    expect(translate("en", "table.turnOther")).toContain("{name}");
    expect(translate("en", "nope.nothing" as never)).toBe("nope.nothing");
  });
});

describe("cardLabel", () => {
  it('reads like "3 of spades" in English and "3 bích" in Vietnamese', () => {
    expect(cardLabel("en", { rank: 3, suit: 0 })).toBe("3 of spades");
    expect(cardLabel("vi", { rank: 3, suit: 0 })).toBe("3 bích");
    expect(cardLabel("en", { rank: 14, suit: 3 })).toBe("ace of hearts");
    expect(cardLabel("en", { rank: 15, suit: 1 })).toBe("2 of clubs");
    expect(cardLabel("en", { rank: 11, suit: 2 })).toBe("jack of diamonds");
    expect(cardLabel("vi", { rank: 12, suit: 2 })).toBe("đầm rô");
    expect(cardLabel("vi", { rank: 10, suit: 3 })).toBe("10 cơ");
  });
});

describe("language choice", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  const pick = (navigatorLang: string | undefined): Lang => detectLanguage(navigatorLang);

  it("defaults to Vietnamese for vi*, English otherwise", () => {
    expect(pick("vi")).toBe("vi");
    expect(pick("vi-VN")).toBe("vi");
    expect(pick("en-US")).toBe("en");
    expect(pick("fr")).toBe("en");
    expect(pick(undefined)).toBe("en");
  });

  it("a saved choice beats the browser language", () => {
    saveLanguage("en");
    expect(loadLanguage("vi-VN")).toBe("en");
    saveLanguage("vi");
    expect(loadLanguage("en-US")).toBe("vi");
  });

  it("ignores a garbage saved value", () => {
    localStorage.setItem("tienlen.lang", "klingon");
    expect(loadLanguage("vi")).toBe("vi");
  });

  it("does not crash when localStorage throws", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(loadLanguage("vi-VN")).toBe("vi");
    expect(() => saveLanguage("en")).not.toThrow();
  });
});
