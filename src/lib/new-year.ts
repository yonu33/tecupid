// 正月イベント（1/1〜1/7 JST）の判定と、新春・技術おみくじのロジック。
import type { DepartmentId } from "../data/departments";
import type { Technology } from "../data/technologies";
import { SHARE_HASHTAG } from "./share";

/** JST（UTC+9）のオフセット（ミリ秒） */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** クエリパラメータでイベント表示を上書きするためのキー（例: ?event=newyear, ?event=off） */
export const EVENT_QUERY_KEY = "event";

/** おみくじ結果をシェアするためのクエリキー（例: ?omikuji=daikichi,rust） */
export const OMIKUJI_QUERY_KEY = "omikuji";

/** 今日のおみくじ結果を保存する localStorage のキー */
export const OMIKUJI_STORAGE_KEY = "tecupid:omikuji:v1";

/** Date を JST の YYYY-MM-DD に変換する */
export function getJstDateKey(now: Date = new Date()): string {
  const { year, month, day } = getJstDateParts(now);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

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

export type FortuneItem = {
  label: string;
  text: string;
};

export type Fortune = {
  id: FortuneId;
  label: string;
  weight: number;
  message: string;
  items: readonly FortuneItem[];
};

export const FORTUNES: readonly Fortune[] = [
  {
    id: "daikichi",
    label: "大吉",
    weight: 20,
    message: "今年は新しい技術との最高の出会いが待っています。思い切って手を動かそう！",
    items: [
      { label: "ビルド運", text: "一発でグリーン。CI も快調" },
      { label: "デバッグ運", text: "エラー文を 1 回読めば即解決" },
      { label: "学習運", text: "新しい概念がスッと頭に入る" },
    ],
  },
  {
    id: "chukichi",
    label: "中吉",
    weight: 30,
    message: "着実に力がつく一年。まずは小さなサンプルを 1 つ動かしてみよう。",
    items: [
      { label: "ビルド運", text: "警告を 1 つ消すとさらに吉" },
      { label: "デバッグ運", text: "ログを 1 行足せば原因が見える" },
      { label: "学習運", text: "公式チュートリアルを完走できる" },
    ],
  },
  {
    id: "kichi",
    label: "吉",
    weight: 25,
    message: "焦らずコツコツが吉。公式ドキュメントの入門ページから始めると◎",
    items: [
      { label: "ビルド運", text: "依存関係を整えると視界良好" },
      { label: "デバッグ運", text: "少し席を離れると閃きが降る" },
      { label: "学習運", text: "小さく作って動かすと定着◎" },
    ],
  },
  {
    id: "shokichi",
    label: "小吉",
    weight: 15,
    message: "基礎を固めるほど伸びる年。身近な課題で試してみると楽しく続くかも。",
    items: [
      { label: "ビルド運", text: "キャッシュを消して再実行すれば吉" },
      { label: "デバッグ運", text: "最小再現コードを作ると道が開ける" },
      { label: "学習運", text: "基礎の復習がのちの武器になる" },
    ],
  },
  {
    id: "suekichi",
    label: "末吉",
    weight: 10,
    message: "今は助走の時期。あとから効いてくるので、まずは触ってみるだけでも大収穫！",
    items: [
      { label: "ビルド運", text: "焦らず手順書を 1 行ずつ読めば通る" },
      { label: "デバッグ運", text: "人に説明しようとした瞬間に気づく" },
      { label: "学習運", text: "環境構築を乗り越えれば大逆転" },
    ],
  },
];

/** 部門ごとのラッキーアクション（学習のひとこと） */
export const DEPARTMENT_LUCKY_ACTIONS: Record<DepartmentId, string> = {
  language: "まずは Hello World と小さなツールを 1 つ書いてみよう",
  framework: "公式チュートリアルで最小のアプリを 1 つ動かしてみよう",
  infra: "ローカル環境で設定ファイルを 1 つ書いて動かしてみよう",
  cloud: "無料枠で小さなアプリを 1 つ本番公開してみよう",
  "ai-data": "小さなデータセットやモデルで 1 本動かして試してみよう",
  database: "テーブルを作って検索クエリをいくつか叩いてみよう",
  testing: "よく使う関数や画面に自動テストを 1 本書いてみよう",
  "ui-design": "小さな画面コンポーネントを 1 つ丁寧に仕上げてみよう",
  embedded: "まずは LED 点滅（L チカ）やセンサー値の取得から試してみよう",
  game: "まずは画面に 1 つ動かせるキャラを出してみよう",
  algorithm: "定番の問題を 1 問、手書きの図を描きながら解いてみよう",
  math: "身近なプログラムの裏にある数式を 1 つ追ってみよう",
  security: "公式ガイドや自分の演習環境で基本の仕組みを確かめてみよう",
  "cs-basics": "ふだん使っているコマンドや通信の裏側を 1 つ調べてみよう",
};

export type OmikujiScope = "all" | DepartmentId;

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
 * department を指定すると、その部門の技術だけに絞って抽選する（"all" または未指定なら全技術）。
 * excludeTechId を渡すと、直前と同じ技術が続けて出ないように候補から外す（候補が 2 件以上のとき）。
 */
export function drawOmikuji(
  technologies: readonly Technology[],
  options: { department?: OmikujiScope; excludeTechId?: string; random?: () => number } = {},
): OmikujiResult {
  const random = options.random ?? Math.random;
  const scoped =
    options.department && options.department !== "all"
      ? technologies.filter((t) => t.department === options.department)
      : technologies;
  const base = scoped.length > 0 ? scoped : technologies;
  const pool =
    options.excludeTechId && base.length > 1
      ? base.filter((t) => t.id !== options.excludeTechId)
      : base;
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
  return `${year}年の技術縁結びみくじは【${fortuneLabel}】！\n今年ご縁のある技術は『${techName}』でした！\n${SHARE_HASHTAG}`;
}

/** おみくじ結果のシェア先 URL。運勢と技術 ID をクエリに入れて友だちにも結果を見せる */
export function omikujiShareUrl(origin: string, fortuneId?: FortuneId, techId?: string): string {
  const url = new URL("/", origin);
  if (fortuneId && techId) {
    url.searchParams.set(OMIKUJI_QUERY_KEY, `${fortuneId},${techId}`);
  }
  return url.href;
}

/** シェアされたおみくじ URL（?omikuji=daikichi,rust）を読み取る。不正なら null */
export function parseSharedOmikuji(
  search: string,
  technologies: readonly Technology[],
): OmikujiResult | null {
  const raw = new URLSearchParams(search).get(OMIKUJI_QUERY_KEY);
  if (!raw) return null;
  const parts = raw.split(",");
  if (parts.length !== 2) return null;
  const [fortuneId, techId] = parts;
  const fortune = FORTUNES.find((f) => f.id === fortuneId);
  const tech = technologies.find((t) => t.id === techId);
  if (!fortune || !tech) return null;
  return {
    fortune,
    tech,
    luckyAction: DEPARTMENT_LUCKY_ACTIONS[tech.department],
  };
}

/** 今日（JST）のおみくじ結果を localStorage から読み込む。なければ null */
export function loadTodayOmikuji(
  technologies: readonly Technology[],
  now: Date = new Date(),
  storage?: Pick<Storage, "getItem">,
): OmikujiResult | null {
  try {
    const store = storage ?? window.localStorage;
    const raw = store.getItem(OMIKUJI_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { date?: unknown; fortuneId?: unknown; techId?: unknown };
    if (parsed.date !== getJstDateKey(now)) return null;
    const fortune = FORTUNES.find((f) => f.id === parsed.fortuneId);
    const tech = technologies.find((t) => t.id === parsed.techId);
    if (!fortune || !tech) return null;
    return {
      fortune,
      tech,
      luckyAction: DEPARTMENT_LUCKY_ACTIONS[tech.department],
    };
  } catch {
    return null;
  }
}

/** 今日（JST）のおみくじ結果を localStorage に保存する */
export function saveTodayOmikuji(
  result: OmikujiResult,
  now: Date = new Date(),
  storage?: Pick<Storage, "setItem">,
): void {
  try {
    const store = storage ?? window.localStorage;
    store.setItem(
      OMIKUJI_STORAGE_KEY,
      JSON.stringify({
        date: getJstDateKey(now),
        fortuneId: result.fortune.id,
        techId: result.tech.id,
      }),
    );
  } catch {
    // ストレージが使えない環境では無視する
  }
}
