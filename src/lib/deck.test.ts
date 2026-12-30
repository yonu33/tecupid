import { describe, expect, it } from "vitest";
import { CARDS } from "../data/cards";
import { DEPARTMENTS } from "../data/departments";
import { TECHNOLOGIES } from "../data/technologies";
import {
  arrange,
  BEGINNER_MAX_LEVEL,
  buildDeck,
  cardsForLevel,
  CORE_DOMAIN_TAGS,
  DEFAULT_QUOTA,
  followUpCards,
  MAX_FOLLOW_UPS,
  MAX_SAME_AXIS_RUN,
  optimizeNextCard,
} from "./deck";

/** テスト用の決定的な乱数 */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe("buildDeck", () => {
  it("軸ごとの枚数どおりに、重複なく選ぶ", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const deck = buildDeck(CARDS, DEFAULT_QUOTA, seeded(seed));
      const total = Object.values(DEFAULT_QUOTA).reduce((a, b) => a + b, 0);
      expect(deck).toHaveLength(total);
      expect(new Set(deck.map((c) => c.id)).size).toBe(total);
      for (const [axis, n] of Object.entries(DEFAULT_QUOTA)) {
        expect(deck.filter((c) => c.axis === axis)).toHaveLength(n);
      }
    }
  });

  it("同じ軸のカードが続きすぎない", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const deck = buildDeck(CARDS, DEFAULT_QUOTA, seeded(seed));
      let run = 1;
      for (let i = 1; i < deck.length; i++) {
        run = deck[i].axis === deck[i - 1].axis ? run + 1 : 1;
        expect(run, `seed ${seed} の ${i} 枚目`).toBeLessThanOrEqual(MAX_SAME_AXIS_RUN);
      }
    }
  });
});

describe("buildDeck の部門", () => {
  it("どの部門についても、関心を聞くカードが必ず 1 枚以上入る", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const deck = buildDeck(CARDS, DEFAULT_QUOTA, seeded(seed));
      for (const d of DEPARTMENTS) {
        if (d.interestTags === null) continue;
        const tags = d.interestTags;
        const found = deck.some((c) => tags.some((t) => (c.tags[t] ?? 0) > 0));
        expect(found, `seed ${seed}: ${d.id} の関心を聞くカードがない`).toBe(true);
      }
    }
  });

  it("部門の専用カードは最初の山札に入らない", () => {
    const deck = buildDeck(CARDS, DEFAULT_QUOTA, seeded(1));
    expect(deck.filter((c) => c.axis === "department")).toHaveLength(0);
  });

  it("主要な分野（Webフロント/バックエンド/モバイル/低レイヤなど）が必ず 1 枚以上入る", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const deck = buildDeck(CARDS, DEFAULT_QUOTA, seeded(seed));
      for (const tag of CORE_DOMAIN_TAGS) {
        const found = deck.some((c) => (c.tags[tag] ?? 0) > 0);
        expect(found, `seed ${seed}: ${tag} のカードがない`).toBe(true);
      }
    }
  });
});

describe("cardsForLevel", () => {
  it(`LV.${BEGINNER_MAX_LEVEL} 以下では専門用語の多いカードを外し、それより上ではすべて出す`, () => {
    expect(cardsForLevel(CARDS, BEGINNER_MAX_LEVEL).some((c) => c.advanced)).toBe(false);
    expect(cardsForLevel(CARDS, BEGINNER_MAX_LEVEL + 1)).toEqual(CARDS);
  });

  it("初心者向けのカードだけでも、軸ごとの枚数を満たした山札を作れる", () => {
    const beginnerCards = cardsForLevel(CARDS, 0);
    for (let seed = 1; seed <= 20; seed++) {
      const deck = buildDeck(beginnerCards, DEFAULT_QUOTA, seeded(seed));
      for (const [axis, n] of Object.entries(DEFAULT_QUOTA)) {
        expect(deck.filter((c) => c.axis === axis)).toHaveLength(n);
      }
    }
  });
});

describe("followUpCards", () => {
  it("関心のある部門の専用カードを、最大枚数まで返す", () => {
    const cards = followUpCards([{ cardId: "d14", liked: true }], CARDS, MAX_FOLLOW_UPS, seeded(1));
    expect(cards).toHaveLength(MAX_FOLLOW_UPS);
    expect(cards.every((c) => c.department === "infra")).toBe(true);
  });

  it("条件（requires）のあるカードは、その好みがあるときだけ返す", () => {
    const platformCards = (likeIds: string[]) =>
      followUpCards(
        likeIds.map((cardId) => ({ cardId, liked: true })),
        CARDS,
        10,
        seeded(1),
      )
        .filter((c) => c.requires === "mobile")
        .map((c) => c.id)
        .sort();
    // Web にだけ関心がある人には、iPhone 向けや Android 向けのカードは出さない
    expect(platformCards(["d01"])).toEqual([]);
    // スマホアプリに関心がある人には出す
    expect(platformCards(["d03"])).toEqual(["p01", "p02"]);
  });

  it("関心のある部門がなければ、何も返さない", () => {
    expect(followUpCards([{ cardId: "d14", liked: false }], CARDS)).toEqual([]);
  });

  it("答えたカードは返さない", () => {
    const answers = [
      { cardId: "d14", liked: true },
      { cardId: "i01", liked: true },
      { cardId: "i02", liked: false },
      { cardId: "i03", liked: true },
    ];
    const ids = followUpCards(answers, CARDS, 10).map((c) => c.id);
    expect(ids.sort()).toEqual(["i04", "i05", "i06"]);
  });
});

describe("arrange", () => {
  it("避けられない場合は、そのまま並べる", () => {
    const same = CARDS.filter((c) => c.axis === "language").slice(0, 4);
    expect(arrange(same)).toHaveLength(4);
  });
});

describe("optimizeNextCard", () => {
  it("上位候補の差がつく未回答カードを次に出し、山札の重複を作らない", () => {
    const deck = buildDeck(CARDS, DEFAULT_QUOTA, seeded(7));
    const langIndex = deck.findIndex((c, i) => i >= 3 && c.axis === "language");
    expect(langIndex).toBeGreaterThanOrEqual(3);
    // Web フロントエンドが好き、低レイヤは興味なし、という回答を想定
    const answers = deck.slice(0, langIndex).map((c) => ({
      cardId: c.id,
      liked: (c.tags["web-frontend"] ?? 0) > 0 || (c.tags["web-backend"] ?? 0) > 0,
    }));
    const optimized = optimizeNextCard(deck, answers, CARDS, TECHNOLOGIES, { level: 5 });
    expect(optimized).toHaveLength(deck.length);
    expect(new Set(optimized.map((c) => c.id)).size).toBe(deck.length);
    expect(optimized[langIndex].axis).toBe("language");
  });

  it("フレームワーク部門に関心がないときは framework 枠を language に振り替える", () => {
    const d01 = CARDS.find((c) => c.id === "d01")!;
    const d09 = CARDS.find((c) => c.id === "d09")!;
    const f06 = CARDS.find((c) => c.id === "f06")!;
    const deck = [d01, d09, f06];
    const answers = [
      { cardId: "d01", liked: false },
      { cardId: "d09", liked: true },
    ];
    const optimized = optimizeNextCard(deck, answers, CARDS, TECHNOLOGIES, { level: 8 });
    expect(optimized[2].axis).toBe("language");
  });
});
