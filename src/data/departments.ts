// 結果画面の部門。docs/requirements.md の 6.6 を参照。
import type { Tag } from "./tags";

export const DEPARTMENT_IDS = [
  "language",
  "framework",
  "infra",
  "cloud",
  "ai-data",
  "database",
  "testing",
  "ui-design",
  "embedded",
  "game",
  "algorithm",
  "math",
  "security",
  "cs-basics",
] as const;

export type DepartmentId = (typeof DEPARTMENT_IDS)[number];

export type Department = {
  id: DepartmentId;
  name: string;
  /**
   * 関心度を判定する分野のタグ。ユーザーの選好ベクトルで、このタグの値が最も大きいものを関心度とする。
   * null の部門（言語）は常にいちばん上に表示する。
   */
  interestTags: Tag[] | null;
  /** 結果画面で、部門の見出しの下に出す注意書き */
  note?: string;
};

export const DEPARTMENTS: Department[] = [
  { id: "language", name: "言語", interestTags: null },
  { id: "framework", name: "フレームワーク", interestTags: ["web-frontend", "web-backend", "mobile", "full-stack"] },
  { id: "infra", name: "インフラ・DevOps", interestTags: ["infra"] },
  { id: "cloud", name: "クラウド", interestTags: ["cloud"] },
  { id: "ai-data", name: "AI・データ", interestTags: ["data-ai"] },
  { id: "database", name: "データベース", interestTags: ["database"] },
  { id: "testing", name: "テスト・品質", interestTags: ["testing"] },
  { id: "ui-design", name: "UI・スタイリング", interestTags: ["ui-design"] },
  { id: "embedded", name: "組み込み・IoT", interestTags: ["embedded-iot"] },
  { id: "game", name: "ゲーム開発", interestTags: ["game"] },
  { id: "algorithm", name: "アルゴリズム", interestTags: ["algorithm"] },
  { id: "math", name: "数学", interestTags: ["math"] },
  {
    id: "security",
    name: "セキュリティ・暗号",
    interestTags: ["security"],
    note: "攻撃の技術は、自分の環境か、許可された演習環境でだけ試しましょう。許可なく他人のシステムを攻撃することは、不正アクセス禁止法などで禁止されています。",
  },
  { id: "cs-basics", name: "CS 基礎", interestTags: ["cs-basics"] },
];
