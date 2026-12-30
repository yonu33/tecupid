// 正月イベント（1/1〜1/7 JST）の判定と、新春・技術おみくじのロジック。
import type { DepartmentId } from "../data/departments";
import type { Technology } from "../data/technologies";
import { SHARE_HASHTAG } from "./share";

/** JST（UTC+9）のオフセット（ミリ秒） */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** クエリパラメータでイベント表示を上書きするためのキー（例: ?event=newyear, ?event=off） */
export const EVENT_QUERY_KEY = "event";

/** Date を JST の年・月（1〜12）・日（1〜31）に変換する */
export function getJstDateParts(now: Date): { year: number; month: number; day: number } {
  const jst = new Date(now.getTime() + JST_OFFSET_MS);
  return {
    year: jst.getUTCFullYear(),
    month: jst.getUTCMonth() + 1,
    day: jst.getUTCDate(),
  };
}

/**
 * 正月イベント期間中かどうかを判定する。
 * - 通常は JST 1/1 0:00 〜 1/7 23:59 のあいだ true
 * - ?event=newyear（または ?event=new-year）があれば期間外でも true（プレビュー用）
 * - ?event=off があれば期間中でも false
 */
export function isNewYearEvent(now: Date = new Date(), search = ""): boolean {
  const param = new URLSearchParams(search).get(EVENT_QUERY_KEY)?.toLowerCase();
  if (param === "newyear" || param === "new-year") return true;
  if (param === "off") return false;
  const { month, day } = getJstDateParts(now);
  return month === 1 && day >= 1 && day <= 7;
}

/**
 * 正月イベントで表示する年（西暦）。
 * 12 月にプレビューしたときは翌年を返す。
 */
export function newYearEventYear(now: Date = new Date()): number {
  const { year, month } = getJstDateParts(now);
  return month === 12 ? year + 1 : year;
}

export type FortuneId = "daikichi" | "chukichi" | "kichi" | "shokichi" | "suekichi";

export type Fortune = {
  id: FortuneId;
  label: string;
  weight: number;
  message: string;
};

export const FORTUNES: readonly Fortune[] = [
  {
    id: "daikichi",
    label: "大吉",
    weight: 20,
    message: "今年は新しい技術との最高の出会いが待っています。思い切って手を動かそう！",
  },
  {
    id: "chukichi",
    label: "中吉",
    weight: 30,
    message: "着実に力がつく一年。まずは小さなサンプルを 1 つ動かしてみよう。",
  },
  {
    id: "kichi",
    label: "吉",
    weight: 25,
    message: "焦らずコツコツが吉。公式ドキュメントの入門ページから始めると◎",
  },
  {
    id: "shokichi",
    label: "小吉",
    weight: 15,
    message: "基礎を固めるほど伸びる年。身近な課題で試してみると楽しく続くかも。",
  },
  {
    id: "suekichi",
    label: "末吉",
    weight: 10,
    message: "今は助走の時期。あとから効いてくるので、まずは触ってみるだけでも大収穫！",
  },
];

/** 部門ごとのラッキーアクション（学習のひとこと） */
export const DEPARTMENT_LUCKY_ACTIONS: Record<DepartmentId, string> = {
  language: "まずは Hello World と小さなツールを 1 つ書いてみよう",
  framework: "公式チュートリアルで最小のアプリを 1 つ動かしてみよう",
  infra: "ローカル環境で設定ファイルを 1 つ書いて動かしてみよう",
  "ai-data": "小さなデータセットで 1 本グラフや推論を試してみよう",
  database: "テーブルを作って検索クエリをいくつか叩いてみよう",
  game: "まずは画面に 1 つ動かせるキャラを出してみよう",
  algorithm: "定番の問題を 1 問、手書きの図を描きながら解いてみよう",
  math: "身近なプログラムの裏にある数式を 1 つ追ってみよう",
  security: "公式ガイドや自分の演習環境で基本の仕組みを確かめてみよう",
};

export type OmikujiResult = {
  fortune: Fortune;
  tech: Technology;
  luckyAction: string;
};

/** 重み付きランダムで運勢を 1 つ選ぶ */
export function pickFortune(random: () => number = Math.random): Fortune {
  const total = FORTUNES.reduce((sum, f) => sum + f.weight, 0);
  let r = random() * total;
  for (const fortune of FORTUNES) {
    r -= fortune.weight;
    if (r < 0) return fortune;
  }
  return FORTUNES[FORTUNES.length - 1];
}

/**
 * 新春・技術おみくじを 1 回引く。
 * excludeTechId を渡すと、直前と同じ技術が続けて出ないように候補から外す（候補が 2 件以上のとき）。
 */
export function drawOmikuji(
  technologies: readonly Technology[],
  options: { excludeTechId?: string; random?: () => number } = {},
): OmikujiResult {
  const random = options.random ?? Math.random;
  const pool =
    options.excludeTechId && technologies.length > 1
      ? technologies.filter((t) => t.id !== options.excludeTechId)
      : technologies;
  const techIndex = Math.min(pool.length - 1, Math.floor(random() * pool.length));
  const tech = pool[techIndex];
  const fortune = pickFortune(random);
  return {
    fortune,
    tech,
    luckyAction: DEPARTMENT_LUCKY_ACTIONS[tech.department],
  };
}

/** おみくじ結果を SNS にシェアする文章 */
export function omikujiSharePostText(year: number, fortuneLabel: string, techName: string): string {
  return `${year}年の技術おみくじは【${fortuneLabel}】！\n今年の推し技術は『${techName}』でした！\n${SHARE_HASHTAG}`;
}

/** おみくじ結果のシェア先 URL（トップページへ誘導する） */
export function omikujiShareUrl(origin: string): string {
  return new URL("/", origin).href;
}
