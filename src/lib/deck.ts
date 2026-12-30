// 1 回のセッションで出すカードを選ぶ。案は docs/feature-cards.md の 5 章。
import type { FeatureCard } from "../data/cards";
import { DEPARTMENTS } from "../data/departments";
import type { Axis, Tag, TagWeights } from "../data/tags";
import type { Technology } from "../data/technologies";
import { buildPreference, departmentInterest, recommend, type Answer } from "./scoring";

export type Quota = Record<Axis, number>;

/**
 * 最初の山札で必ず 1 枚ずつカバーする主要な分野のタグ。
 * framework 部門は複数分野（Webフロント/バックエンド/モバイル）にまたがり、
 * 低レイヤ（systems）は独立部門を持たないため、部門単位ではなく主要分野単位で漏れを防ぐ。
 */
export const CORE_DOMAIN_TAGS: readonly Tag[] = [
  "web-frontend",
  "web-backend",
  "mobile",
  "systems",
  "infra",
  "cloud",
  "data-ai",
  "database",
  "testing",
  "ui-design",
  "embedded-iot",
  "game",
  "algorithm",
  "math",
  "security",
  "cs-basics",
];

/** 部門の専用カード（department）は最初の山札に入れず、followUpCards で追加する */
// 主要 16 分野をすべてカバーしつつ、同じ軸が連続しすぎない配分にする
export const DEFAULT_QUOTA: Quota = { domain: 16, language: 6, framework: 2, department: 0, ecosystem: 2 };

/** 追加で出す部門の専用カードの最大枚数 */
export const MAX_FOLLOW_UPS = 4;

/** 経験レベルがこれ以下の人には、専門用語の多いカード（advanced）を出さない */
export const BEGINNER_MAX_LEVEL = 3;

/** 経験レベルに合わせて、出してよいカードだけを返す */
export function cardsForLevel(cards: FeatureCard[], level: number): FeatureCard[] {
  return level <= BEGINNER_MAX_LEVEL ? cards.filter((c) => !c.advanced) : cards;
}

/** 同じ軸のカードを続けてよい最大枚数 */
export const MAX_SAME_AXIS_RUN = 2;

export type Random = () => number;

/** 軸ごとの枚数どおりにカードをランダムに選び、同じ軸が続きすぎないように並べる */
export function buildDeck(
  cards: FeatureCard[],
  quota: Quota = DEFAULT_QUOTA,
  random: Random = Math.random,
): FeatureCard[] {
  const picked: FeatureCard[] = [];
  for (const axis of Object.keys(quota) as Axis[]) {
    const pool = shuffle(cards.filter((c) => c.axis === axis), random);
    if (axis === "domain") {
      const must = interestCards(pool);
      const rest = pool.filter((c) => !must.includes(c));
      picked.push(...must, ...rest.slice(0, Math.max(0, quota.domain - must.length)));
    } else {
      picked.push(...pool.slice(0, quota[axis]));
    }
  }
  return arrange(shuffle(picked, random));
}

/**
 * 主要な分野（CORE_DOMAIN_TAGS）と各部門の関心タグを、少なくとも 1 枚ずつカバーするカードを選ぶ。
 * モバイルや低レイヤなど、主要な分野が 1 枚も出ないセッションを防ぐため。
 */
function interestCards(domainPool: FeatureCard[]): FeatureCard[] {
  const must: FeatureCard[] = [];
  for (const tag of CORE_DOMAIN_TAGS) {
    if (must.some((c) => (c.tags[tag] ?? 0) > 0)) continue;
    const card = domainPool.find((c) => !must.includes(c) && (c.tags[tag] ?? 0) > 0);
    if (card) must.push(card);
  }
  for (const d of DEPARTMENTS) {
    if (d.interestTags === null) continue;
    const tags = d.interestTags;
    if (must.some((c) => tags.some((t) => (c.tags[t] ?? 0) > 0))) continue;
    const card = domainPool.find((c) => !must.includes(c) && tags.some((t) => (c.tags[t] ?? 0) > 0));
    if (card) must.push(card);
  }
  return must;
}

/**
 * 同じ軸が MAX_SAME_AXIS_RUN 枚を超えて続かないように並べ替える。
 * 毎回「続けて出しても上限を超えない軸」のうち、残りが最も多い軸のカードを出す。
 * こうすると、多い軸のカードが最後に固まって残ることを防げる。
 * 軸が偏っていてどうしても避けられない場合は、上限を超えて並べる。
 * 同じ軸の中では、入力の順番を保つ。
 */
export function arrange(cards: FeatureCard[]): FeatureCard[] {
  const rest = [...cards];
  const out: FeatureCard[] = [];
  while (rest.length > 0) {
    const remaining = new Map<Axis, number>();
    for (const c of rest) remaining.set(c.axis, (remaining.get(c.axis) ?? 0) + 1);
    let pick = -1;
    for (let i = 0; i < rest.length; i++) {
      const axis = rest[i].axis;
      if (wouldExceedRun(out, axis)) continue;
      if (pick === -1 || remaining.get(axis)! > remaining.get(rest[pick].axis)!) pick = i;
    }
    out.push(rest.splice(pick === -1 ? 0 : pick, 1)[0]);
  }
  return out;
}

/**
 * 回答から関心があると判定した部門（関心度 > 0）の専用カードを、関心度の高い部門から順に選ぶ。
 * 複数の部門に関心がある場合は、部門を順番に回って 1 枚ずつ選ぶ。
 * まだ答えていないカードだけを返す。
 */
export function followUpCards(
  answers: Answer[],
  cards: FeatureCard[],
  max = MAX_FOLLOW_UPS,
  random: Random = Math.random,
): FeatureCard[] {
  const pref = buildPreference(answers, cards);
  const answered = new Set(answers.map((a) => a.cardId));
  const pools = DEPARTMENTS
    .map((d) => ({
      interest: departmentInterest(d, pref),
      pool: shuffle(
        cards.filter(
          (c) =>
            c.axis === "department" &&
            c.department === d.id &&
            !answered.has(c.id) &&
            (c.requires === undefined || (pref[c.requires] ?? 0) > 0),
        ),
        random,
      ),
    }))
    .filter((d) => d.interest > 0 && Number.isFinite(d.interest) && d.pool.length > 0)
    .sort((a, b) => b.interest - a.interest)
    .map((d) => d.pool);

  const out: FeatureCard[] = [];
  while (out.length < max && pools.some((p) => p.length > 0)) {
    for (const pool of pools) {
      const card = pool.shift();
      if (card && out.length < max) out.push(card);
    }
  }
  return out;
}

/**
 * 回答の進み具合に応じて、次に出すカード（deck[answers.length]）を適応的に選び直す。
 * - domain のカードは主要分野の網羅を保つため入れ替えない
 * - language / framework / ecosystem / department のカードは、現在の上位候補の差が
 *   最も大きくつく（重みの分散・1位2位の差が大きい）未回答カードを選ぶ
 * - フレームワーク部門に関心がないときは、framework 枠を language の絞り込みに振り替える
 */
export function optimizeNextCard(
  deck: FeatureCard[],
  answers: Answer[],
  availableCards: FeatureCard[],
  technologies: Technology[],
  options: { level?: number } = {},
): FeatureCard[] {
  const nextIndex = answers.length;
  if (nextIndex >= deck.length) return deck;
  const planned = deck[nextIndex];
  if (planned.axis === "domain") return deck;

  const effectiveAnswers = answers.filter((a) => !a.skipped);
  if (effectiveAnswers.length < 2) return deck;

  const pref = buildPreference(answers, availableCards);
  const rec = recommend(answers, availableCards, technologies, { level: options.level });

  // フレームワーク部門の関心タグがマイナスかつ関心度 <= 0 なら、言語の絞り込み枠に振り替える
  const fwDept = DEPARTMENTS.find((d) => d.id === "framework");
  const fwInterest = fwDept ? departmentInterest(fwDept, pref) : 0;
  const hasNegativeFwDomain = (fwDept?.interestTags ?? []).some((t) => (pref[t] ?? 0) < 0);
  const targetAxis: Axis =
    planned.axis === "framework" && fwInterest <= 0 && hasNegativeFwDomain ? "language" : planned.axis;

  const askedIds = new Set(deck.slice(0, nextIndex).map((c) => c.id));
  for (const a of answers) askedIds.add(a.cardId);

  const candidates = availableCards.filter((c) => {
    if (askedIds.has(c.id)) return false;
    if (c.axis !== targetAxis) return false;
    if (targetAxis === "department") {
      if (c.department !== planned.department) return false;
      if (c.requires !== undefined && (pref[c.requires] ?? 0) <= 0) return false;
    }
    return true;
  });
  if (candidates.length === 0) return deck;

  // 比較対象の上位候補技術を決める
  const topTechs: Technology[] =
    targetAxis === "framework"
      ? rec.frameworks.slice(0, 4).map((r) => r.tech)
      : targetAxis === "department"
        ? (rec.departments.find((d) => d.department.id === planned.department)?.ranked.slice(0, 4).map((r) => r.tech) ?? [])
        : rec.languages.slice(0, 4).map((r) => r.tech);
  if (topTechs.length < 2) return deck;

  // すでに回答したカードに各タグが何回出てきたか（重複質問を抑えるため）
  const tagCounts = countAnsweredTags(answers, availableCards);

  let best = planned;
  let bestScore = -1;
  for (const card of candidates) {
    const score = discriminationScore(card, topTechs, tagCounts);
    if (score > bestScore) {
      bestScore = score;
      best = card;
    }
  }
  if (best.id === planned.id || bestScore <= 0) return deck;

  const nextDeck = [...deck];
  const existingPos = nextDeck.findIndex((c, i) => i > nextIndex && c.id === best.id);
  if (existingPos !== -1) {
    nextDeck[existingPos] = planned;
  }
  nextDeck[nextIndex] = best;
  return nextDeck;
}

/** 上位候補の技術どうしをどれだけ綺麗に分けられるかを測るスコア */
function discriminationScore(
  card: FeatureCard,
  topTechs: Technology[],
  tagCounts: Map<Tag, number>,
): number {
  const values = topTechs.map((t) => dotTags(card.tags, t.tagWeights));
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / values.length;
  const topPairGap = Math.abs(values[0] - values[1]);
  const raw = variance + topPairGap * 0.5;
  if (raw <= 0) return 0;

  // まだ聞いていないタグを優先する
  const tags = Object.keys(card.tags) as Tag[];
  const avgSeen = tags.length > 0 ? tags.reduce((s, t) => s + (tagCounts.get(t) ?? 0), 0) / tags.length : 0;
  return raw / (1 + avgSeen);
}

function countAnsweredTags(answers: Answer[], cards: FeatureCard[]): Map<Tag, number> {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const counts = new Map<Tag, number>();
  for (const a of answers) {
    const card = byId.get(a.cardId);
    if (!card) continue;
    for (const tag of Object.keys(card.tags) as Tag[]) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return counts;
}

function dotTags(a: TagWeights, b: TagWeights): number {
  let sum = 0;
  for (const [tag, wa] of Object.entries(a) as [Tag, number][]) {
    sum += wa * (b[tag] ?? 0);
  }
  return sum;
}

function wouldExceedRun(out: FeatureCard[], axis: Axis): boolean {
  if (out.length < MAX_SAME_AXIS_RUN) return false;
  return out.slice(-MAX_SAME_AXIS_RUN).every((c) => c.axis === axis);
}

function shuffle<T>(items: T[], random: Random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
