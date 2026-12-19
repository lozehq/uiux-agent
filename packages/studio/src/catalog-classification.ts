import type { DatabaseSync } from "node:sqlite";

interface ReviewedClassification {
  category: string;
  removeTags: readonly string[];
  addTags: readonly string[];
}

/** Reviewed component identities only; source affiliation and descriptions are not category rules. */
const corrections: Readonly<Record<string, ReviewedClassification>> = {
  "tuffui/action-button": {
    category: "buttons-controls",
    removeTags: ["AI 智能体", "对话交互"],
    addTags: ["按钮", "开关控制"],
  },
  "cult-ui/apple-iphone-17-pro": {
    category: "cards-showcase",
    removeTags: ["导航栏", "命令面板"],
    addTags: ["设备外框", "卡片展示"],
  },
  "magicui/iphone": {
    category: "cards-showcase",
    removeTags: ["微交互", "动效组件"],
    addTags: ["设备外框", "卡片展示"],
  },
  "magicui/safari": {
    category: "cards-showcase",
    removeTags: ["微交互", "动效组件"],
    addTags: ["浏览器外框", "卡片展示"],
  },
};

export function correctCatalogClassification(id: string, category: string, tags: string[]): { category: string; tags: string[] } {
  const correction = corrections[id];
  if (!correction) return { category, tags };
  return {
    category: correction.category,
    tags: [...new Set([...tags.filter(tag => !correction.removeTags.includes(tag)), ...correction.addTags])],
  };
}

/** Connection-local read projection; never updates main.components or its permanent codes. */
export function initializeCatalogClassification(db: DatabaseSync): void {
  db.exec(`CREATE TEMP TABLE catalog_classification (
    id TEXT PRIMARY KEY, category TEXT NOT NULL, tags_json TEXT NOT NULL
  ); CREATE TEMP VIEW classified_components AS
    SELECT c.*, COALESCE(review.category, c.category) AS effective_category,
      COALESCE(review.tags_json, c.tags_json) AS effective_tags_json
    FROM main.components c LEFT JOIN temp.catalog_classification review ON review.id = c.id`);
  const ids = Object.keys(corrections);
  const rows = db.prepare(`SELECT id, category, tags_json FROM main.components WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids);
  const insert = db.prepare("INSERT INTO temp.catalog_classification VALUES (?, ?, ?)");
  for (const row of rows) {
    const id = String(row.id);
    const corrected = correctCatalogClassification(id, String(row.category), JSON.parse(String(row.tags_json)) as string[]);
    insert.run(id, corrected.category, JSON.stringify(corrected.tags));
  }
}
