import { describe, expect, it } from "vitest";
import { DEPARTMENT_IDS } from "../data/departments";
import { TECHNOLOGIES } from "../data/technologies";
import {
  DEPARTMENT_LUCKY_ACTIONS,
  FORTUNES,
  drawOmikuji,
  isNewYearEvent,
  loadTodayOmikuji,
  newYearEventYear,
  omikujiSharePostText,
  omikujiShareUrl,
  parseSharedOmikuji,
  pickFortune,
  saveTodayOmikuji,
} from "./new-year";

describe("isNewYearEvent", () => {
  it("JST 1/1 0:00 〜 1/7 23:59 のあいだだけ true", () => {
    expect(isNewYearEvent(new Date("2026-12-31T23:59:59+09:00"))).toBe(false);
    expect(isNewYearEvent(new Date("2027-01-01T00:00:00+09:00"))).toBe(true);
    expect(isNewYearEvent(new Date("2027-01-04T12:00:00+09:00"))).toBe(true);
    expect(isNewYearEvent(new Date("2027-01-07T23:59:59+09:00"))).toBe(true);
    expect(isNewYearEvent(new Date("2027-01-08T00:00:00+09:00"))).toBe(false);
  });

  it("クエリパラメータで強制オン・オフできる", () => {
    const offSeason = new Date("2026-12-31T12:00:00+09:00");
    const inSeason = new Date("2027-01-02T12:00:00+09:00");
    expect(isNewYearEvent(offSeason, "?event=newyear")).toBe(true);
    expect(isNewYearEvent(offSeason, "?event=new-year")).toBe(true);
    expect(isNewYearEvent(inSeason, "?event=off")).toBe(false);
  });
});

describe("newYearEventYear", () => {
  it("12 月のプレビュー時は翌年、それ以外は当年を返す", () => {
    expect(newYearEventYear(new Date("2026-12-31T23:00:00+09:00"))).toBe(2027);
    expect(newYearEventYear(new Date("2027-01-01T00:00:00+09:00"))).toBe(2027);
  });
});

describe("おみくじの抽選", () => {
  it("すべての部門にラッキーアクションが定義されている", () => {
    for (const id of DEPARTMENT_IDS) {
      expect(DEPARTMENT_LUCKY_ACTIONS[id]).toBeTruthy();
    }
  });

  it("pickFortune は重みに応じてすべての運勢を返しうる", () => {
    expect(pickFortune(() => 0).id).toBe(FORTUNES[0].id);
    expect(pickFortune(() => 0.9999).id).toBe(FORTUNES[FORTUNES.length - 1].id);
  });

  it("drawOmikuji は直前の技術 ID を除外して抽選できる", () => {
    const first = TECHNOLOGIES[0];
    for (let i = 0; i < 20; i++) {
      const res = drawOmikuji(TECHNOLOGIES, { excludeTechId: first.id, random: () => i / 20 });
      expect(res.tech.id).not.toBe(first.id);
      expect(res.luckyAction).toBe(DEPARTMENT_LUCKY_ACTIONS[res.tech.department]);
    }
  });
  it("すべての運勢にエンジニア運勢項目がある", () => {
    for (const f of FORTUNES) {
      expect(f.items.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("department を指定すると、その部門の技術だけから抽選する", () => {
    for (const dept of DEPARTMENT_IDS) {
      for (let i = 0; i < 5; i++) {
        const res = drawOmikuji(TECHNOLOGIES, { department: dept, random: () => i / 5 });
        expect(res.tech.department).toBe(dept);
      }
    }
  });
});

describe("おみくじのシェア", () => {
  it("年・運勢・技術名と #tecupid を含む文章を作る", () => {
    expect(omikujiSharePostText(2027, "大吉", "Rust")).toBe(
      "2027年の技術縁結びみくじは【大吉】！\n今年ご縁のある技術は『Rust』でした！\n#tecupid",
    );
  });

  it("シェア先 URL に運勢と技術 ID を入れられる", () => {
    expect(omikujiShareUrl("https://tecupid.yonu.work/m/go/")).toBe("https://tecupid.yonu.work/");
    expect(omikujiShareUrl("https://tecupid.yonu.work/", "daikichi", "rust")).toBe(
      "https://tecupid.yonu.work/?omikuji=daikichi%2Crust",
    );
  });

  it("parseSharedOmikuji は正しい運勢と技術 ID だけを読み取る", () => {
    const parsed = parseSharedOmikuji("?omikuji=daikichi,rust", TECHNOLOGIES);
    expect(parsed?.fortune.id).toBe("daikichi");
    expect(parsed?.tech.id).toBe("rust");
    expect(parseSharedOmikuji("?omikuji=unknown,rust", TECHNOLOGIES)).toBeNull();
    expect(parseSharedOmikuji("?omikuji=daikichi,unknown", TECHNOLOGIES)).toBeNull();
    expect(parseSharedOmikuji("?omikuji=daikichi", TECHNOLOGIES)).toBeNull();
    expect(parseSharedOmikuji("", TECHNOLOGIES)).toBeNull();
  });
});

describe("今日のおみくじ保存", () => {
  it("同じ JST の日付なら復元でき、別の日付なら null になる", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    const drawn = drawOmikuji(TECHNOLOGIES, { random: () => 0.1 });
    saveTodayOmikuji(drawn, new Date("2027-01-01T10:00:00+09:00"), storage);
    const loaded = loadTodayOmikuji(TECHNOLOGIES, new Date("2027-01-01T23:00:00+09:00"), storage);
    expect(loaded?.fortune.id).toBe(drawn.fortune.id);
    expect(loaded?.tech.id).toBe(drawn.tech.id);
    expect(loadTodayOmikuji(TECHNOLOGIES, new Date("2027-01-02T00:00:00+09:00"), storage)).toBeNull();
  });
});
