// 試作の画面。スタート → カードのスワイプ → 結果（requirements.md の F-1〜F-3）。
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { CARDS, type FeatureCard } from "../data/cards";
import { DEPARTMENTS } from "../data/departments";
import { BETA } from "../config";
import { TECHNOLOGIES, type Technology } from "../data/technologies";
import { buildDeck, cardsForLevel, followUpCards } from "../lib/deck";
import { recommend, type Answer, type Ranked } from "../lib/scoring";
import {
  drawOmikuji,
  isNewYearEvent,
  loadTodayOmikuji,
  newYearEventYear,
  omikujiSharePostText,
  omikujiShareUrl,
  parseSharedOmikuji,
  saveTodayOmikuji,
  type OmikujiResult,
  type OmikujiScope,
} from "../lib/new-year";
import { buildShareUrl, parseSharedIds, parseSharedMatch, sharePostText, xShareUrl } from "../lib/share";
import PixelSprite from "./PixelSprite";
import TermWindow from "./TermWindow";
import {
  CARET,
  CROSS,
  CUPID,
  HEART,
  KADOMATSU,
  KAGAMIMOCHI,
  OMIKUJI_BOX,
  SMALL_HEART,
  SMALL_HEART_EMPTY,
  SPARKLE,
} from "./sprites";

/**
 * 「結果を見る」を押せるまでに答える割合。最初の山札の 4 分の 3（20 枚なら 15 枚）。
 * scripts/simulate-min-answers.ts のシミュレーションで、8 枚では 1 位が最終結果と一致する割合が
 * 言語で 43%、フレームワークで 20% にとどまったため（requirements.md の F-2）。
 */
const MIN_ANSWER_RATIO = 0.75;
/** これ以上ドラッグしたら回答とみなす距離（px） */
const SWIPE_THRESHOLD = 80;
/** 素早くはじいたときは、この距離（px）と速さ（px/ms）を超えれば回答とみなす。スマホの短いスワイプ用 */
const FLICK_MIN_DISTANCE = 30;
const FLICK_MIN_VELOCITY = 0.35;
/** 答えたカードが画面の外へ飛んでいく演出の長さ（ミリ秒）。CSS の .card.leaving とそろえる */
const EXIT_MS = 260;
/** 経験レベルの初期値 */
const DEFAULT_LEVEL = 5;
/** マッチ度のメーターのハートの数 */
const METER_HEARTS = 5;
/** 結果画面で上に展開する部門の最大数（言語を含む）。残りは折りたたむ */
const MAX_FEATURED = 3;
/** おみくじ筒を振る演出の長さ（ミリ秒） */
const OMIKUJI_SHAKE_MS = 850;

type Phase = "start" | "swipe" | "result" | "omikuji";

/**
 * sharedIds: シェア用のページ（/m/...）で開いたときの、友だちの結果の技術の ID
 * dataUpdated: 技術の情報の最終更新日（YYYY-MM-DD）。ビルド時に git の履歴から求めて渡す
 */
export default function TecupidApp({ sharedIds, dataUpdated }: { sharedIds?: string[]; dataUpdated: string }) {
  const [phase, setPhase] = useState<Phase>("start");
  const [level, setLevel] = useState(DEFAULT_LEVEL);
  const [deck, setDeck] = useState<FeatureCard[]>([]);
  /** 最初の山札の枚数。これより後ろは、関心のある部門の追加カード */
  const [baseCount, setBaseCount] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  /** 正月イベント（1/1〜1/7 JST、または ?event=newyear） */
  const newYear = useMemo(() => isNewYearEvent(new Date(), window.location.search), []);
  const eventYear = useMemo(() => newYearEventYear(new Date()), []);
  /** 今日（JST）に引いたおみくじ結果（localStorage に保存） */
  const [todayOmikuji, setTodayOmikuji] = useState<OmikujiResult | null>(() =>
    newYear ? loadTodayOmikuji(TECHNOLOGIES) : null,
  );
  /** おみくじ画面を開いたとき、保存済み結果をすぐ見せるか（false なら新しく引く） */
  const [showSavedOmikuji, setShowSavedOmikuji] = useState(false);
  /** おみくじの対象分野（"all" なら全技術、部門 ID ならその部門だけ） */
  const [omikujiScope, setOmikujiScope] = useState<OmikujiScope>("all");
  /** シェアされた URL（/m/... か、古い形式の ?match=...）で開いたときの、友だちの結果 */
  const [shared, setShared] = useState(() =>
    sharedIds ? parseSharedIds(sharedIds, TECHNOLOGIES) : parseSharedMatch(window.location.search, TECHNOLOGIES),
  );
  /** シェアされたおみくじ URL（?omikuji=...）で開いたときの、友だちの結果 */
  const [sharedOmikuji, setSharedOmikuji] = useState(() =>
    parseSharedOmikuji(window.location.search, TECHNOLOGIES),
  );

  const clearShared = () => {
    if (!shared && !sharedOmikuji) return;
    // 自分の結果と混ざらないよう、シェアの表示を消して、URL のシェア用部分も戻す
    setShared(null);
    setSharedOmikuji(null);
    const params = new URLSearchParams(window.location.search);
    params.delete("match");
    params.delete("omikuji");
    const nextSearch = params.toString();
    window.history.replaceState(null, "", nextSearch ? `/?${nextSearch}` : "/");
  };

  const start = () => {
    clearShared();
    const initial = buildDeck(cardsForLevel(CARDS, level));
    setDeck(initial);
    setBaseCount(initial.length);
    setAnswers([]);
    setPhase("swipe");
  };

  const openOmikuji = (options: { showSaved?: boolean; scope?: OmikujiScope } = {}) => {
    clearShared();
    setShowSavedOmikuji(options.showSaved ?? false);
    setOmikujiScope(options.scope ?? "all");
    setPhase("omikuji");
  };

  /** 答えたカードが画面の外へ飛んでいく演出のあいだは、その向き */
  const [exiting, setExiting] = useState<"like" | "nope" | null>(null);

  /** 回答を記録して、次のカードへ進む */
  const commit = useCallback(
    (liked: boolean) => {
      const card = deck[answers.length];
      if (!card) return;
      const next = [...answers, { cardId: card.id, liked }];
      setAnswers(next);
      if (next.length < deck.length) return;
      // 最初の山札を答え終えたら、関心のある部門の専用カードを 1 回だけ追加する
      const extra = deck.length === baseCount ? followUpCards(next, cardsForLevel(CARDS, level)) : [];
      if (extra.length > 0) setDeck([...deck, ...extra]);
      else setPhase("result");
    },
    [deck, answers, baseCount, level],
  );

  /** 答える。スワイプ、ボタン、キーのどれでも、カードが飛んでいく演出のあとで記録する */
  const answer = useCallback(
    (liked: boolean) => {
      if (exiting || !deck[answers.length]) return;
      try {
        navigator.vibrate?.(12);
      } catch {
        // 振動に対応していない端末では何もしない
      }
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        commit(liked);
        return;
      }
      setExiting(liked ? "like" : "nope");
      window.setTimeout(() => {
        setExiting(null);
        commit(liked);
      }, EXIT_MS);
    },
    [exiting, deck, answers, commit],
  );

  // カードに答えているあいだは、画面の高さに収めるためにフッターを隠す（CSS の body[data-phase]）
  useEffect(() => {
    document.body.dataset.phase = phase;
  }, [phase]);

  const undo = () => setAnswers((a) => a.slice(0, -1));

  useEffect(() => {
    if (phase !== "swipe") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (e.key === "ArrowRight" || key === "y") answer(true);
      if (e.key === "ArrowLeft" || key === "n") answer(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, answer]);

  if (phase === "start") {
    return (
      <StartScreen
        level={level}
        shared={shared}
        sharedOmikuji={sharedOmikuji}
        todayOmikuji={todayOmikuji}
        newYear={newYear}
        eventYear={eventYear}
        onLevelChange={setLevel}
        onStart={start}
        onOmikuji={() => openOmikuji({ showSaved: false, scope: "all" })}
        onOpenSavedOmikuji={() => openOmikuji({ showSaved: true, scope: "all" })}
      />
    );
  }
  if (phase === "omikuji") {
    return (
      <OmikujiScreen
        year={eventYear}
        initialScope={omikujiScope}
        initialResult={showSavedOmikuji ? todayOmikuji : null}
        onResult={(r) => {
          saveTodayOmikuji(r);
          setTodayOmikuji(r);
        }}
        onStartMatch={start}
        onBack={() => setPhase("start")}
      />
    );
  }
  if (phase === "result") {
    return (
      <ResultScreen
        answers={answers}
        level={level}
        dataUpdated={dataUpdated}
        newYear={newYear}
        eventYear={eventYear}
        onOmikuji={(scope) => openOmikuji({ showSaved: false, scope })}
        onRetry={() => setPhase("start")}
      />
    );
  }

  const card = deck[answers.length];
  const department = card?.department ? DEPARTMENTS.find((d) => d.id === card.department) : undefined;
  const minAnswers = Math.ceil(baseCount * MIN_ANSWER_RATIO);
  return (
    <main className="screen swipe">
      <div
        className="progress"
        role="progressbar"
        aria-label="回答の進み具合"
        aria-valuemin={0}
        aria-valuemax={deck.length}
        aria-valuenow={answers.length}
      >
        <span aria-hidden="true">[</span>
        <span className="progress-track">
          <span className="progress-bar" style={{ width: `${(answers.length / deck.length) * 100}%` }} />
        </span>
        <span aria-hidden="true">]</span>
        <span className="progress-count" aria-hidden="true">
          {answers.length + 1}/{deck.length}
        </span>
      </div>
      {department && <p className="follow-up">! {department.name} に関心がありそうなので、追加の質問です</p>}

      {/* カードが変わったら、スクリーンリーダーで新しいカードの文を読み上げる */}
      <p className="visually-hidden" aria-live="polite">
        {card ? `${answers.length + 1} 枚目。${card.text}` : ""}
      </p>
      {card && (
        <SwipeCard key={card.id} card={card} exiting={exiting} hint={answers.length === 0} onSwipe={answer} />
      )}

      <div className="actions">
        <button className="btn-key nope" onClick={() => answer(false)} aria-keyshortcuts="n ArrowLeft">
          <kbd className="keycap" aria-hidden="true">n</kbd>
          <PixelSprite sprite={CROSS} scale={2} />
          <span>興味なし</span>
        </button>
        <button className="btn-key like" onClick={() => answer(true)} aria-keyshortcuts="y ArrowRight">
          <kbd className="keycap" aria-hidden="true">y</kbd>
          <PixelSprite sprite={HEART} scale={2} />
          <span>すき</span>
        </button>
      </div>
      <p className="hint">カードを左右にスワイプしても答えられます</p>

      <div className="sub-actions">
        <button className="btn-text" onClick={undo} disabled={answers.length === 0 || exiting !== null}>
          1 枚戻す
        </button>
        <button className="btn-text" onClick={() => setPhase("result")} disabled={answers.length < minAnswers}>
          {answers.length < minAnswers ? `あと ${minAnswers - answers.length} 枚で結果を見られます` : "ここで結果を見る"}
        </button>
      </div>
    </main>
  );
}

/** 技術名のあいだにハートをはさんで並べる */
function MatchNames({ names }: { names: string[] }) {
  return (
    <p className="combo-name">
      {names.map((name, i) => (
        <span key={name} className="combo-part">
          {i > 0 && <PixelSprite sprite={HEART} scale={2} label="と" />}
          <span>{name}</span>
        </span>
      ))}
    </p>
  );
}

function StartScreen({
  level,
  shared,
  sharedOmikuji,
  todayOmikuji,
  newYear,
  eventYear,
  onLevelChange,
  onStart,
  onOmikuji,
  onOpenSavedOmikuji,
}: {
  level: number;
  shared: Technology[] | null;
  sharedOmikuji: OmikujiResult | null;
  todayOmikuji: OmikujiResult | null;
  newYear: boolean;
  eventYear: number;
  onLevelChange: (level: number) => void;
  onStart: () => void;
  onOmikuji: () => void;
  onOpenSavedOmikuji: () => void;
}) {
  return (
    <main className="screen start">
      {shared && (
        <TermWindow title="~/tecupid/shared" className="shared" role="region" aria-label="シェアされた結果">
          <p className="window-label">友だちのマッチング結果</p>
          <MatchNames names={shared.map((t) => t.name)} />
          <p className="shared-cta">あなたにぴったりの技術も見つけよう</p>
        </TermWindow>
      )}
      {sharedOmikuji && (
        <TermWindow
          title="~/tecupid/omikuji/shared"
          className="shared shared-omikuji"
          role="region"
          aria-label="シェアされたおみくじ結果"
        >
          <p className="window-label">友だちの{eventYear}年 技術縁結びみくじ</p>
          <p className="shared-omikuji-result">
            <span className={`fortune-${sharedOmikuji.fortune.id}`}>【{sharedOmikuji.fortune.label}】</span>
            <span>{sharedOmikuji.tech.name}</span>
          </p>
          <p className="shared-cta">
            {newYear ? "あなたも今年の技術縁結びみくじを引いてみよう" : "あなたにぴったりの技術も見つけよう"}
          </p>
        </TermWindow>
      )}
      {newYear && (
        <p className="newyear-banner">
          <PixelSprite sprite={SPARKLE} scale={2} />
          <span>HAPPY NEW YEAR {eventYear}</span>
          <PixelSprite sprite={SPARKLE} scale={2} />
        </p>
      )}
      <div className={newYear ? "mascot mascot-newyear" : "mascot"} aria-hidden="true">
        <PixelSprite sprite={SPARKLE} scale={3} className="sparkle sparkle-1" />
        {newYear && <PixelSprite sprite={KADOMATSU} scale={3} className="kadomatsu" />}
        <PixelSprite sprite={CUPID} scale={6} className="cupid" />
        {newYear && <PixelSprite sprite={KAGAMIMOCHI} scale={3} className="kagamimochi" />}
        <PixelSprite sprite={HEART} scale={3} className="float-heart" />
        <PixelSprite sprite={SPARKLE} scale={2} className="sparkle sparkle-2" />
      </div>
      <p className="eyebrow">
        {newYear ? `// ${eventYear}年、最初に出会う技術は？` : "// エンジニアのための技術マッチングアプリ"}
      </p>
      <h1 className="logo">
        tecupid
        <span className="cursor" aria-hidden="true" />
        {BETA && <span className="beta-badge">BETA</span>}
      </h1>
      <div className="term-lines">
        <p>技術の特徴が書かれたカードが届きます。</p>
        <p>気になったら「すき」、違えば「興味なし」。</p>
        <p>あなたにぴったりの技術を見つけます。</p>
      </div>

      <LevelPicker level={level} onChange={onLevelChange} />

      <button className="btn-primary" onClick={onStart}>
        <PixelSprite sprite={CARET} scale={3} className="caret" />
        はじめる
      </button>

      {newYear && (
        <div className="omikuji-cta">
          <button className="btn-omikuji" onClick={onOmikuji}>
            <PixelSprite sprite={OMIKUJI_BOX} scale={2} />
            <span>{eventYear}年 技術縁結びみくじを引く</span>
          </button>
          {todayOmikuji ? (
            <button className="btn-text omikuji-saved" onClick={onOpenSavedOmikuji}>
              今日のおみくじ：【{todayOmikuji.fortune.label}】{todayOmikuji.tech.name}（結果を見る）
            </button>
          ) : (
            <p className="omikuji-cta-note">正月限定：ワンタップで今年の運勢と 1 技術が出ます</p>
          )}
        </div>
      )}

      <p className="note">
        推薦は学習の参考情報です。回答はこの端末の外に送信されません。
        <br />
        各技術の提供元とは関係のない非公式サービスです。
        <br />
        <a href="/disclaimer/">免責事項</a>・<a href="/privacy/">プライバシーポリシー</a>
      </p>
    </main>
  );
}

function levelLabel(level: number): string {
  if (level <= 2) return "プログラミングはほとんど初めて";
  if (level <= 5) return "入門書やチュートリアルを少し進めた";
  if (level <= 8) return "自分で何か作ったことがある";
  return "チーム開発や大きな開発の経験がある";
}

function LevelPicker({ level, onChange }: { level: number; onChange: (level: number) => void }) {
  return (
    <div className="level panel">
      <div className="level-head">
        <label htmlFor="level">あなたの経験レベル</label>
        <output htmlFor="level" className="level-value">
          LV.{level}
        </output>
      </div>
      <input
        id="level"
        className="level-range"
        type="range"
        min={0}
        max={10}
        step={1}
        value={level}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={`LV.${level}：${levelLabel(level)}`}
        style={{ "--fill": `${level * 10}%` } as CSSProperties}
      />
      <div className="level-scale" aria-hidden="true">
        <span>0 まったくの初心者</span>
        <span>10 自信あり</span>
      </div>
      <p className="level-desc">{levelLabel(level)}</p>
    </div>
  );
}

function SwipeCard({
  card,
  exiting,
  hint,
  onSwipe,
}: {
  card: FeatureCard;
  /** 答えた直後、カードが飛んでいく向き */
  exiting: "like" | "nope" | null;
  /** 最初のカード。左右に揺らして、スワイプできることを見せる */
  hint: boolean;
  onSwipe: (liked: boolean) => void;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  /** ドラッグ中の状態。タッチイベントのリスナーからも最新の値を読めるよう ref に持つ */
  const drag = useRef<{ startX: number; dx: number; samples: { x: number; t: number }[] } | null>(null);

  // 指の操作（タッチイベント）と、マウスやペンの操作（ポインターイベント）の両方から呼ぶ共通の処理
  const begin = (x: number, t: number) => {
    if (exiting) return false;
    drag.current = { startX: x, dx: 0, samples: [{ x, t }] };
    setDragging(true);
    return true;
  };
  const track = (x: number, t: number) => {
    const d = drag.current;
    if (!d) return;
    d.dx = x - d.startX;
    d.samples = [...d.samples.slice(-4), { x, t }];
    setDx(d.dx);
  };
  const finish = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragging(false);
    const a = d.samples[0];
    const b = d.samples[d.samples.length - 1];
    const velocity = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
    const flicked =
      Math.abs(d.dx) > FLICK_MIN_DISTANCE &&
      Math.abs(velocity) > FLICK_MIN_VELOCITY &&
      Math.sign(velocity) === Math.sign(d.dx);
    // しきい値を超えたか素早くはじいたら、ドラッグした位置からそのまま飛んでいく
    if (Math.abs(d.dx) > SWIPE_THRESHOLD || flicked) onSwipe(d.dx > 0);
    else setDx(0);
  };
  const gesture = useRef({ begin, track, finish });
  gesture.current = { begin, track, finish };

  // 指の操作はタッチイベントで受け取る。iPhone の Safari では、ポインターイベントだと
  // ブラウザのスクロールや「戻る」の操作として扱われ、スワイプが打ち切られることがあるため。
  // touchmove でブラウザの動作を止めるには、passive: false で登録する必要がある。
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) gesture.current.begin(e.touches[0].clientX, e.timeStamp);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!drag.current) return;
      e.preventDefault();
      gesture.current.track(e.touches[0].clientX, e.timeStamp);
    };
    const onTouchEnd = () => gesture.current.finish();
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, []);

  // マウスとペンはポインターイベントで受け取る（指はタッチイベントで受け取るので、ここでは無視する）
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    if (begin(e.clientX, e.timeStamp)) e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") track(e.clientX, e.timeStamp);
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") finish();
  };

  const stamp = exiting ?? (dx > 40 ? "like" : dx < -40 ? "nope" : null);
  const transform = exiting
    ? `translateX(${exiting === "like" ? 120 : -120}vw) rotate(${exiting === "like" ? 24 : -24}deg)`
    : `translateX(${dx}px) rotate(${dx / 20}deg)`;
  const className = [
    "card",
    dragging && "dragging",
    exiting && "leaving",
    hint && !dragging && dx === 0 && !exiting && "wiggle",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <TermWindow
      title="~/tecupid"
      ref={cardRef}
      className={className}
      style={{ transform }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {stamp === "like" && !exiting && (
        <span className="stamp like">
          <PixelSprite sprite={SMALL_HEART} scale={3} />
          すき！
        </span>
      )}
      {stamp === "nope" && !exiting && (
        <span className="stamp nope">
          <PixelSprite sprite={CROSS} scale={2} />
          興味なし
        </span>
      )}
      {exiting && (
        <div className={`big-stamp ${exiting}`} aria-hidden="true">
          <PixelSprite sprite={exiting === "like" ? HEART : CROSS} scale={6} />
          <span>{exiting === "like" ? "すき！" : "興味なし"}</span>
        </div>
      )}
      <p className="term-prompt" aria-hidden="true">
        $ tecupid next
      </p>
      <p className="card-text">{card.text}</p>
      {card.example && <p className="card-example">{card.example}</p>}
      <p className="term-ask" aria-hidden="true">
        ← 興味なし ／ すき →
        <span className="cursor" />
      </p>
    </TermWindow>
  );
}

function OmikujiScreen({
  year,
  initialScope,
  initialResult,
  onResult,
  onStartMatch,
  onBack,
}: {
  year: number;
  initialScope: OmikujiScope;
  initialResult: OmikujiResult | null;
  onResult: (result: OmikujiResult) => void;
  onStartMatch: () => void;
  onBack: () => void;
}) {
  const [scope, setScope] = useState<OmikujiScope>(initialScope);
  const [shaking, setShaking] = useState(initialResult === null);
  const [result, setResult] = useState<OmikujiResult | null>(initialResult);
  const [drawCount, setDrawCount] = useState(initialResult ? 1 : 0);
  const timerRef = useRef<number | null>(null);
  const lastTechIdRef = useRef<string | undefined>(initialResult?.tech.id);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  const draw = useCallback((targetScope: OmikujiScope) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const next = drawOmikuji(TECHNOLOGIES, {
      department: targetScope,
      excludeTechId: lastTechIdRef.current,
    });
    lastTechIdRef.current = next.tech.id;

    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setResult(next);
      setDrawCount((c) => c + 1);
      setShaking(false);
      onResultRef.current(next);
      return;
    }

    setShaking(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setResult(next);
      setDrawCount((c) => c + 1);
      setShaking(false);
      onResultRef.current(next);
    }, OMIKUJI_SHAKE_MS);
  }, []);

  useEffect(() => {
    if (!initialResult) draw(initialScope);
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [draw, initialResult, initialScope]);

  const changeScope = (nextScope: OmikujiScope) => {
    setScope(nextScope);
    draw(nextScope);
  };

  const department = result ? DEPARTMENTS.find((d) => d.id === result.tech.department) : undefined;
  const shareUrl = result
    ? omikujiShareUrl(window.location.origin, result.fortune.id, result.tech.id)
    : omikujiShareUrl(window.location.origin);
  const shareText = result ? omikujiSharePostText(year, result.fortune.label, result.tech.name) : "";

  return (
    <main className="screen omikuji">
      <p className="eyebrow result-eyebrow">
        {scope === "all" ? `$ tecupid omikuji --year ${year}` : `$ tecupid omikuji --year ${year} --dept ${scope}`}
      </p>
      <div className="result-head">
        <PixelSprite sprite={KADOMATSU} scale={2} />
        <h1 className="result-title">{year}年 技術縁結びみくじ</h1>
        <PixelSprite sprite={KAGAMIMOCHI} scale={2} />
      </div>

      <div className="omikuji-scopes" role="group" aria-label="おみくじの対象分野">
        <button
          className="scope-chip"
          aria-pressed={scope === "all"}
          onClick={() => changeScope("all")}
        >
          ぜんぶ
        </button>
        {DEPARTMENTS.map((d) => (
          <button
            key={d.id}
            className="scope-chip"
            aria-pressed={scope === d.id}
            onClick={() => changeScope(d.id)}
          >
            {d.name}
          </button>
        ))}
      </div>

      {shaking || !result ? (
        <TermWindow title="~/tecupid/omikuji" className="omikuji-window omikuji-shaking" role="status" aria-live="polite">
          <div className="omikuji-box-stage" aria-hidden="true">
            <PixelSprite sprite={SPARKLE} scale={2} className="omikuji-sparkle-1" />
            <PixelSprite sprite={OMIKUJI_BOX} scale={5} className="omikuji-box" />
            <PixelSprite sprite={SPARKLE} scale={2} className="omikuji-sparkle-2" />
          </div>
          <p className="omikuji-loading">
            シャカシャカ… 今年の技術を占っています
            <span className="cursor" aria-hidden="true" />
          </p>
        </TermWindow>
      ) : (
        <>
          <TermWindow title="~/tecupid/omikuji" className="omikuji-window omikuji-revealed" role="region" aria-label="おみくじの結果">
            <div className={`omikuji-fortune fortune-${result.fortune.id}`}>
              <PixelSprite sprite={SPARKLE} scale={2} />
              <span>【 {result.fortune.label} 】</span>
              <PixelSprite sprite={SPARKLE} scale={2} />
            </div>
            {department && <p className="omikuji-dept">{department.name}部門</p>}
            <p className="omikuji-tech-name">{result.tech.name}</p>
            <p className="omikuji-tech-summary">{result.tech.summary}</p>
            <p className="omikuji-message">{result.fortune.message}</p>
            <dl className="omikuji-items" aria-label="エンジニア運勢">
              {result.fortune.items.map((item) => (
                <div key={item.label} className="omikuji-item">
                  <dt>{item.label}</dt>
                  <dd>{item.text}</dd>
                </div>
              ))}
            </dl>
            <p className="omikuji-lucky">
              <span className="omikuji-lucky-label">ラッキーアクション：</span>
              {result.luckyAction}
            </p>
            {department?.note && <p className="dept-note">! {department.note}</p>}
            <div className="omikuji-resources">
              {result.tech.resources.map((res) => (
                <a key={res.url} className="resource" href={res.url} target="_blank" rel="noopener noreferrer">
                  {res.title} →
                </a>
              ))}
            </div>
          </TermWindow>

          <ShareBox key={drawCount} text={shareText} url={shareUrl} />

          <div className="omikuji-actions">
            <button className="btn-omikuji" onClick={() => draw(scope)}>
              <PixelSprite sprite={OMIKUJI_BOX} scale={2} />
              <span>もう一回引く</span>
            </button>
            <button className="btn-primary" onClick={onStartMatch}>
              <PixelSprite sprite={CARET} scale={3} className="caret" />
              通常マッチングもやる
            </button>
          </div>
          <div className="sub-actions">
            <button className="btn-text" onClick={onBack}>
              トップに戻る
            </button>
          </div>
        </>
      )}
    </main>
  );
}

function ResultScreen({
  answers,
  level,
  dataUpdated,
  newYear,
  eventYear,
  onOmikuji,
  onRetry,
}: {
  answers: Answer[];
  level: number;
  dataUpdated: string;
  newYear: boolean;
  eventYear: number;
  onOmikuji: (scope: OmikujiScope) => void;
  onRetry: () => void;
}) {
  const result = useMemo(() => recommend(answers, CARDS, TECHNOLOGIES, { level }), [answers, level]);
  // 関心のある部門のうち、関心度の高い順に最大 MAX_FEATURED 部門（言語を含む）を上に出す
  const featured = result.departments.filter((d) => d.featured).slice(0, MAX_FEATURED);
  const others = result.departments.filter((d) => !featured.includes(d));
  /** 結果画面からおみくじを引くときの初期対象。関心のある部門（言語以外があれば最上位、なければ言語） */
  const omikujiDept = featured.find((d) => d.department.id !== "language")?.department ?? DEPARTMENTS[0];
  /** マッチ度の基準。すべての部門で最もスコアの高い技術を 100 とする */
  const best = Math.max(0, ...result.departments.map((d) => d.ranked[0]?.score ?? 0));
  /** シェアするのは、おすすめの組み合わせ（なければ言語の 1 位） */
  const shareTechs: Technology[] = result.combination
    ? [result.combination.language.tech, result.combination.framework.tech]
    : [result.languages[0].tech];
  const shareUrl = buildShareUrl(window.location.origin, shareTechs.map((t) => t.id));
  const text = sharePostText(shareTechs.map((t) => t.name));

  return (
    <main className="screen result">
      <p className="eyebrow result-eyebrow">
        {newYear ? `$ tecupid match --level ${level} --new-year ${eventYear}` : `$ tecupid match --level ${level}`}
      </p>
      <div className="result-head">
        <PixelSprite sprite={newYear ? KADOMATSU : SPARKLE} scale={newYear ? 2 : 3} />
        <h1 className="result-title">{newYear ? `${eventYear}年、あなたにぴったりの技術` : "あなたにぴったりの技術"}</h1>
        <PixelSprite sprite={newYear ? KAGAMIMOCHI : SPARKLE} scale={newYear ? 2 : 3} />
      </div>
      {level < 10 && (
        <p className="level-note">
          LV.{level} に合わせて、文法が小さい、すぐ試せるなど、学び始めやすい技術を少し優先しています
        </p>
      )}

      {result.combination && (
        <TermWindow title="~/tecupid/match" className="combo" role="region" aria-label="おすすめの組み合わせ">
          <p className="window-label">おすすめの組み合わせ</p>
          <MatchNames names={[result.combination.language.tech.name, result.combination.framework.tech.name]} />
        </TermWindow>
      )}

      {/* シェアは結果のすぐ下に、目立つように置く */}
      <ShareBox text={text} url={shareUrl} />

      <p className="meter-note">
        <PixelSprite sprite={SMALL_HEART} scale={2} />
        マッチ度は、いちばん合う技術を 100 としたときの値です
      </p>

      {featured.map((d) => (
        <RankSection
          key={d.department.id}
          title={`${d.department.name}部門`}
          note={d.department.note}
          ranked={d.ranked}
          best={best}
        />
      ))}

      {others.length > 0 && (
        <details className="other-departments">
          <summary>そのほかの部門（{others.map((d) => d.department.name).join("、")}）</summary>
          {others.map((d) => (
            <RankSection
              key={d.department.id}
              title={`${d.department.name}部門`}
              note={d.department.note}
              ranked={d.ranked}
              best={best}
            />
          ))}
        </details>
      )}

      {newYear && (
        <div className="result-omikuji-cta">
          <button className="btn-omikuji" onClick={() => onOmikuji(omikujiDept.id)}>
            <PixelSprite sprite={OMIKUJI_BOX} scale={2} />
            <span>{eventYear}年 技術縁結びみくじも引く</span>
          </button>
          <p className="omikuji-cta-note">
            関心のある「{omikujiDept.name}」部門から引きます（あとから全分野にも変更できます）
          </p>
        </div>
      )}

      <div className="sub-actions result-actions">
        <button className="btn-primary" onClick={onRetry}>
          もう一度やる
        </button>
      </div>

      <p className="note">
        推薦は学習の参考情報です。キャリアや就職での成果を保証するものではありません。
        <br />
        技術の情報は {dataUpdated} 時点のものです。最新の情報は公式ドキュメントで確認してください。
        <br />
        載ってほしい技術は、<a href="https://github.com/yonu33/tecupid/issues/new?template=tech-request.yml" target="_blank" rel="noopener noreferrer">GitHub でリクエスト</a>できます。
      </p>
    </main>
  );
}

/**
 * 結果のシェア。投稿する文章と URL をテキストボックスで見せて、手でコピーもできるようにする。
 * SNS の共有はひとまず X だけ。ロゴ（商標）は使わず、文字だけにする。
 */
function ShareBox({ text, url }: { text: string; url: string }) {
  const full = `${text}\n${url}`;
  const [copied, setCopied] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  const selectAll = () => {
    const box = boxRef.current;
    if (!box) return;
    box.focus();
    box.setSelectionRange(0, box.value.length);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(full);
      setCopied(true);
    } catch {
      // クリップボードが使えないときは、全体を選択して手でコピーしてもらう
      selectAll();
    }
  };

  return (
    <TermWindow title="~/tecupid/share" className="share-box" role="region" aria-label="結果をシェア">
      <p className="window-label">結果をシェアしよう</p>
      <label htmlFor="share-text" className="visually-hidden">
        シェアする文章
      </label>
      <textarea
        id="share-text"
        ref={boxRef}
        className="share-text"
        readOnly
        rows={6}
        value={full}
        onFocus={(e) => e.currentTarget.setSelectionRange(0, e.currentTarget.value.length)}
      />
      <div className="share-actions">
        <a className="btn-primary share-x" href={xShareUrl(text, url)} target="_blank" rel="noopener noreferrer">
          X でポスト
        </a>
        <button className="btn-key share-copy" onClick={copy}>
          {copied ? "コピーしました" : "コピー"}
        </button>
      </div>
    </TermWindow>
  );
}

function RankSection<T extends Technology>({
  title,
  note,
  ranked,
  best,
}: {
  title: string;
  note?: string;
  ranked: Ranked<T>[];
  best: number;
}) {
  return (
    <section className="rank">
      <h2>{title}</h2>
      {note && <p className="dept-note">! {note}</p>}
      <ol className="rank-list">
        {ranked.slice(0, 3).map((r, i) => (
          <TechItem key={r.tech.id} ranked={r} place={i + 1} percent={matchPercent(r.score, best)} />
        ))}
      </ol>
      {ranked.length > 3 && (
        <details className="rest">
          <summary>4 位以下を見る</summary>
          <ol start={4}>
            {ranked.slice(3).map((r) => (
              <li key={r.tech.id}>
                {r.tech.name} <span className="score">{matchPercent(r.score, best)}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

/** マッチ度。いちばん合う技術（best）を 100 とした値。マイナスは 0 にする */
function matchPercent(score: number, best: number): number {
  return best > 0 ? Math.max(0, Math.round((score / best) * 100)) : 0;
}

function HeartMeter({ percent }: { percent: number }) {
  const filled = Math.round((percent / 100) * METER_HEARTS);
  return (
    <span className="meter" role="img" aria-label={`マッチ度 ${percent}`}>
      {Array.from({ length: METER_HEARTS }, (_, i) => (
        <PixelSprite key={i} sprite={i < filled ? SMALL_HEART : SMALL_HEART_EMPTY} scale={2} />
      ))}
      <span className="meter-value">{percent}</span>
    </span>
  );
}

/** 各部門の 1 位には推薦理由まで出し、2 位以下は概要とリンクだけにして画面を短くする */
function TechItem({ ranked, place, percent }: { ranked: Ranked<Technology>; place: number; percent: number }) {
  const { tech, reasons } = ranked;
  return (
    <li className="tech panel">
      <div className="tech-head">
        <span className={`place place-${place}`}>{place}</span>
        <span className="tech-name">{tech.name}</span>
        <HeartMeter percent={percent} />
      </div>
      <p className="tech-summary">{tech.summary}</p>
      {place === 1 && reasons.length > 0 && (
        <ul className="reasons" aria-label="推薦理由">
          {reasons.map((r) => (
            <li key={r.card.id}>
              <PixelSprite sprite={SMALL_HEART} scale={2} className="reason-icon" />
              <span>{r.card.text}</span>
            </li>
          ))}
        </ul>
      )}
      {tech.resources.map((res) => (
        <a key={res.url} className="resource" href={res.url} target="_blank" rel="noopener noreferrer">
          {res.title} →
        </a>
      ))}
    </li>
  );
}
