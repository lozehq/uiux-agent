import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getGalleryVariant, type GalleryVersion } from "./gallery-variants.js";
import { correctCatalogClassification, initializeCatalogClassification } from "./catalog-classification.js";
import { isPreviewCandidate, previewCandidateSql, visualEntrySql, WEB_FRAMEWORKS, SUPPORT_REGISTRY_TYPES } from "./catalog-preview.js";
import {
  formatComponentCode,
  getCategoryCodePrefix,
  isComponentCode,
  normalizeComponentCodeInput,
  normalizeSourceCode,
  resolveCompleteComponentBundle,
  type CompleteComponentCodeBundle,
} from "./component-codes.js";
import {
  normalizeRegistryPath,
  registryImportCandidates,
  registryVirtualPath,
} from "./preview-paths.js";

export interface StyleSourceSummary {
  id: string;
  name: string;
  group: string;
  groupLabel: string;
  homepage: string;
  license: string;
  syncedCount: number;
  totalBytes: number;
}

export interface StyleComponentFileRef {
  fileName: string;
  originalPath: string;
  sourcePath?: string;
  type: string;
  bytes: number;
}

export interface StyleComponentFile extends StyleComponentFileRef {
  content: string;
}

export interface StyleComponentRecord {
  id: string;
  code: string;
  sourceId: string;
  sourceName: string;
  sourceGroup: string;
  name: string;
  slug: string;
  title: string;
  description: string;
  registryType: string;
  kind: string;
  category: string;
  framework: string;
  tags: string[];
  dependencies: string[];
  registryDependencies: string[];
  files: StyleComponentFileRef[];
  demoId: string | null;
  homepage: string;
  sourceUrl?: string;
  sourceOnly?: boolean;
  license: string;
  fileCount: number;
  totalBytes: number;
  contentHash: string;
  pulledAt: string;
}

export interface StyleComponentDetail extends StyleComponentRecord {
  sourceFiles: StyleComponentFile[];
  demoComponent: StyleComponentDetail | null;
}

export interface CatalogOverview {
  ready: boolean;
  totalComponents: number;
  activeSources: number;
  pairedDemos: number;
  totalMB: number;
  sources: StyleSourceSummary[];
  categories: Array<{ id: string; label: string; count: number }>;
  kinds: Array<{ id: string; label: string; count: number }>;
  frameworks: Array<{ id: string; count: number }>;
}

export interface CatalogSearchParams {
  q?: string;
  code?: string;
  tag?: string | string[];
  tagMode?: "all" | "any";
  source?: string;
  category?: string;
  kind?: string;
  framework?: string;
  hasDemo?: boolean;
  webOnly?: boolean;
  includeSupport?: boolean;
  galleryView?: boolean;
  all?: boolean;
  limit?: number;
  offset?: number;
}

export interface CatalogSearchResult {
  total: number;
  items: Array<StyleComponentRecord & { variantCount?: number }>;
}

export interface ComponentIndexItem {
  code: string;
  id: string;
  title: string;
  description: string;
  category: string;
  categoryLabel: string;
  sourceId: string;
  sourceName: string;
  kind: string;
  framework: string;
  tags: string[];
  hasDemo: boolean;
  sourceOnly: boolean;
  fileCount: number;
  totalBytes: number;
  license: string;
  codeUrl: string;
  previewUrl: string | null;
}

export interface ComponentIndexResult {
  total: number;
  returned: number;
  limit: number | null;
  offset: number;
  hasMore: boolean;
  nextCursor: string | null;
  items: ComponentIndexItem[];
}

export interface TagCatalogResult {
  totalComponents: number;
  totalTags: number;
  tags: Array<{ tag: string; count: number }>;
  categories: Array<{
    id: string;
    label: string;
    codePrefix: string;
    group: string;
    groupLabel: string;
    count: number;
  }>;
  sources: Array<{
    id: string;
    name: string;
    codePrefix: string;
    count: number;
  }>;
  kinds: Array<{ id: string; label: string; count: number }>;
  frameworks: Array<{ id: string; count: number }>;
}

const webFrameworks = WEB_FRAMEWORKS;
const supportTypes = SUPPORT_REGISTRY_TYPES;

export const CATEGORY_LABELS: Record<string, string> = {
  "ai-agent": "AI 原生与 Agent",
  "backgrounds-fx": "背景与光影特效",
  "text-motion": "文字动效与排版",
  "buttons-controls": "按钮与开关控制",
  "cards-showcase": "卡片与 3D 展示",
  "blocks-layouts": "页面区块与布局",
  "navigation-dock": "导航与命令面板",
  "forms-inputs": "表单与输入选择",
  "overlays-feedback": "弹窗反馈与加载",
  "data-charts": "图表与数据面板",
  "motion-micro": "微交互与动效",
  "ui-primitives": "基础 UI 原语",
  "icons-graphics": "图标与创意图形",
  "hero-landing": "原生精选 · 首屏舞台",
  "feature-showcase": "原生精选 · 特性展台",
  "navigation-command": "原生精选 · 命令面板",
  "commerce-pricing": "原生精选 · 商业定价",
  "workspace-workflow": "原生精选 · 工作流看板",
};

export interface CategoryDetailMeta {
  id: string;
  label: string;
  group: string;
  groupLabel: string;
  description: string;
  topSources: Array<{ id: string; name: string; count: number }>;
  sampleTitles: string[];
}

export const CATEGORY_DETAILS: Record<
  string,
  { group: string; groupLabel: string; description: string }
> = {
  "buttons-controls": {
    group: "core",
    groupLabel: "核心交互与原语",
    description: "悬停流光按钮、磁吸控件、切换开关、滑动条与微反馈触发器。",
  },
  "ui-primitives": {
    group: "core",
    groupLabel: "核心交互与原语",
    description: "原子化面板、徽章、分隔符、手风琴与可组合无样式底层原语。",
  },
  "forms-inputs": {
    group: "core",
    groupLabel: "核心交互与原语",
    description: "智能自动补全、日历选择器、OTP 验证、光束输入框与表单校验。",
  },
  "overlays-feedback": {
    group: "core",
    groupLabel: "核心交互与原语",
    description: "模态弹窗、抽屉、气泡提示、骨架加载态与异步状态通知。",
  },
  "navigation-dock": {
    group: "core",
    groupLabel: "核心交互与原语",
    description: "浮动程序坞、Cmd+K 命令面板、侧边导航栏与面包屑切换器。",
  },
  "cards-showcase": {
    group: "showcase",
    groupLabel: "视觉动效与 3D 展示",
    description: "3D 视差卡片、聚光灯边框、Bento 展台与堆叠轮播容器。",
  },
  "motion-micro": {
    group: "showcase",
    groupLabel: "视觉动效与 3D 展示",
    description: "物理弹簧过渡、滚动驱动显隐、指针跟随与状态变形微动效。",
  },
  "backgrounds-fx": {
    group: "showcase",
    groupLabel: "视觉动效与 3D 展示",
    description: "极光网格、WebGL 粒子着色器、噪点纹理与空间光影画布。",
  },
  "text-motion": {
    group: "showcase",
    groupLabel: "视觉动效与 3D 展示",
    description: "逐字解码动画、流体渐变标题、动态数字翻牌与弹性排版。",
  },
  "icons-graphics": {
    group: "showcase",
    groupLabel: "视觉动效与 3D 展示",
    description: "路径描边动效图标、矢量纹理、几何图章与品牌装饰视觉件。",
  },
  "blocks-layouts": {
    group: "modules",
    groupLabel: "页面区块与业务模块",
    description: "整段 Hero 首屏、特性 Bento、定价区块与响应式多栏页面骨架。",
  },
  "ai-agent": {
    group: "modules",
    groupLabel: "页面区块与业务模块",
    description: "流式对话线程、推理轨迹、Prompt 输入栏、工具调用与 Agent 工作台。",
  },
  "data-charts": {
    group: "modules",
    groupLabel: "页面区块与业务模块",
    description: "KPI 指标卡、面积/柱状统计图、实时时间线与高密度数据表格。",
  },
  "hero-landing": {
    group: "curated",
    groupLabel: "OCULI 原生精选",
    description: "原生精选高视觉冲击力首屏舞台，含极光网格与磁吸 CTA 编排。",
  },
  "feature-showcase": {
    group: "curated",
    groupLabel: "OCULI 原生精选",
    description: "专为产品能力对比与交互式 Bento 展示调校的原生特性区块。",
  },
  "navigation-command": {
    group: "curated",
    groupLabel: "OCULI 原生精选",
    description: "即插即用的快捷键全局搜索与指令路由命令面板模板。",
  },
  "commerce-pricing": {
    group: "curated",
    groupLabel: "OCULI 原生精选",
    description: "支持计费周期切换、高亮推荐方案与弹性数字过渡的商业定价矩阵。",
  },
  "workspace-workflow": {
    group: "curated",
    groupLabel: "OCULI 原生精选",
    description: "多列弹性拖拽看板与轻量 AI 协作工作流原型模块。",
  },
};

export const KIND_LABELS: Record<string, string> = {
  component: "组件",
  block: "页面区块",
  example: "官方 Demo",
  icon: "动效图标",
  lib: "工具 / Hook",
};

function buildFtsQuery(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/["'()*:^~\\]/g, " ");
  if (!cleaned) return "";

  const tokens: string[] = [];
  // English / alphanumeric terms
  const latin = cleaned.match(/[a-z0-9_-]+/g) ?? [];
  for (const w of latin) {
    if (w.length >= 1) tokens.push(`"${w}"*`);
  }
  // CJK terms + bigrams
  const cjk = cleaned.match(/[\p{Script=Han}]+/gu) ?? [];
  for (const run of cjk) {
    if (run.length <= 2) {
      tokens.push(`"${run}"`);
    } else {
      for (let i = 0; i < run.length - 1; i++) {
        tokens.push(`"${run.slice(i, i + 2)}"`);
      }
    }
  }
  if (tokens.length === 0) return "";
  return tokens.slice(0, 12).join(" AND ");
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function galleryEligibility(hasSourceOnlyColumn: boolean, includeSounds: boolean) {
  return `(${visualEntrySql()}${hasSourceOnlyColumn ? ' OR c.source_only = 1' : ''}${includeSounds ? ' OR v.sound = 1' : ''})`;
}

export class StyleCatalogStore {
  private readonly styleLibDir: string;
  private readonly dbPath: string;
  private db: DatabaseSync | null = null;
  private hasSourceOnlyColumn = false;
  private hasCodeColumn = false;
  private fallbackCodeById: Map<string, string> | null = null;
  private fallbackIdByCode: Map<string, string> | null = null;
  private readonly registryThemeVariables = new Map<string, unknown>();
  private readonly registryFileIndexes = new Map<string, Map<string, Array<{
    id: string;
    fileName: string;
  }>>>();

  constructor(styleLibDir: string) {
    this.styleLibDir = styleLibDir;
    this.dbPath = path.join(styleLibDir, "catalog.sqlite");
  }

  private getDb(): DatabaseSync | null {
    if (!existsSync(this.dbPath)) {
      return null;
    }
    if (!this.db) {
      const db = new DatabaseSync(this.dbPath, { readOnly: true, timeout: 5000 });
      try {
        const cols = db.prepare("PRAGMA table_info(components)").all();
        this.hasSourceOnlyColumn = cols.some(({ name }) => name === "source_only");
        this.hasCodeColumn = cols.some(({ name }) => name === "component_code");
        initializeCatalogClassification(db);
        this.db = db;
      } catch (error) {
        db.close();
        throw error;
      }
    }
    return this.db;
  }

  private galleryVariantsReady = false;

  // A connection-local index: the Vault database and every original ID remain untouched.
  private ensureGalleryVariants(db: DatabaseSync) {
    if (this.galleryVariantsReady) return;
    db.exec(`CREATE TEMP TABLE gallery_variants(
      id TEXT PRIMARY KEY, family TEXT NOT NULL, priority INTEGER, label TEXT, group_label TEXT, sound INTEGER
    ); CREATE INDEX temp.gallery_variant_family ON gallery_variants(family, priority);`);
    const insert = db.prepare("INSERT INTO temp.gallery_variants VALUES (?, ?, ?, ?, ?, ?)");
    const candidates = db.prepare(`SELECT id, source_id, name, slug, source_url, kind, registry_type, framework,
        CASE WHEN source_id IN ('goopui-react', 'goopui-vue') THEN files_json END AS edition_files
      FROM components c WHERE source_id = 'reactbits'
      OR ((source_id = 'shadcn' OR source_id GLOB 'shadcn-*' OR source_id IN ('goopui-react', 'goopui-vue'))
        AND kind IN ('component', 'block', 'example')
        AND registry_type NOT IN (${supportTypes.map((type) => `'${type}'`).join(", ")})
        AND ${galleryEligibility(this.hasSourceOnlyColumn, false)})`).all();
    for (const row of candidates) {
      const variant = getGalleryVariant({
        sourceId: String(row.source_id), name: String(row.name), slug: String(row.slug),
        sourceUrl: String(row.source_url), kind: String(row.kind), registryType: String(row.registry_type),
        framework: String(row.framework), files: safeJsonParse<StyleComponentFileRef[]>(row.edition_files, []),
      });
      if (variant) {
        insert.run(String(row.id), variant.family, variant.priority, variant.label, variant.group ?? null, Number(variant.sound));
      }
    }
    this.galleryVariantsReady = true;
  }

  public getGalleryVersions(id: string): GalleryVersion[] {
    const db = this.getDb();
    if (!db) return [];
    this.ensureGalleryVariants(db);
    return db.prepare(`SELECT v.id, v.label, v.group_label, v.sound FROM temp.gallery_variants current
      JOIN temp.gallery_variants v ON v.family=current.family WHERE current.id=? ORDER BY v.priority, v.id`)
      .all(id).map((row) => ({
        id: String(row.id), label: String(row.label), sound: Boolean(row.sound),
        ...(typeof row.group_label === "string" ? { group: row.group_label } : {}),
      }));
  }

  public reload(): void {
    this.galleryVariantsReady = false;
    this.hasCodeColumn = false;
    this.fallbackCodeById = null;
    this.fallbackIdByCode = null;
    this.registryFileIndexes.clear();
    this.registryThemeVariables.clear();
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // ignore
      }
      this.db = null;
    }
  }

  private ensureFallbackCodes(db: DatabaseSync): void {
    if (this.fallbackCodeById && this.fallbackIdByCode) return;
    const byId = new Map<string, string>();
    const byCode = new Map<string, string>();
    const seqByPrefix = new Map<string, number>();
    const rows = db
      .prepare("SELECT id, category, source_id FROM components ORDER BY category ASC, source_id ASC, id ASC")
      .all() as Array<Record<string, unknown>>;
    for (const row of rows) {
      const id = String(row.id);
      const cat = String(row.category ?? "");
      const src = String(row.source_id ?? "");
      const prefix = `${getCategoryCodePrefix(cat)}-${normalizeSourceCode(src)}`;
      const seq = (seqByPrefix.get(prefix) ?? 0) + 1;
      seqByPrefix.set(prefix, seq);
      const code = formatComponentCode(cat, src, seq);
      byId.set(id, code);
      byCode.set(code, id);
    }
    this.fallbackCodeById = byId;
    this.fallbackIdByCode = byCode;
  }

  private resolveRowCode(row: Record<string, unknown>): string {
    if (typeof row.component_code === "string" && row.component_code.trim()) {
      return row.component_code.trim().toUpperCase();
    }
    const db = this.getDb();
    if (db) {
      this.ensureFallbackCodes(db);
      const fallback = this.fallbackCodeById?.get(String(row.id));
      if (fallback) return fallback;
    }
    return formatComponentCode(String(row.category ?? ""), String(row.source_id ?? ""), 1);
  }

  public isReady(): boolean {
    return this.getDb() !== null;
  }

  private mapRow(row: Record<string, unknown>): StyleComponentRecord {
    const record: StyleComponentRecord = {
      id: String(row.id),
      code: this.resolveRowCode(row),
      sourceId: String(row.source_id),
      sourceName: String(row.source_name),
      sourceGroup: String(row.source_group),
      name: String(row.name),
      slug: String(row.slug),
      title: String(row.title),
      description: String(row.description),
      registryType: String(row.registry_type),
      kind: String(row.kind),
      category: String(row.category),
      framework: String(row.framework),
      tags: safeJsonParse<string[]>(row.tags_json, []),
      dependencies: safeJsonParse<string[]>(row.dependencies_json, []),
      registryDependencies: safeJsonParse<string[]>(row.registry_deps_json, []),
      files: safeJsonParse<StyleComponentFileRef[]>(row.files_json, []),
      demoId: row.demo_id ? String(row.demo_id) : null,
      homepage: String(row.homepage ?? ""),
      sourceUrl: /^https?:\/\//i.test(String(row.source_url)) ? String(row.source_url) : undefined,
      sourceOnly: Boolean(row.source_only),
      license: String(row.license ?? ""),
      fileCount: Number(row.file_count ?? 0),
      totalBytes: Number(row.total_bytes ?? 0),
      contentHash: String(row.content_hash ?? ""),
      pulledAt: String(row.pulled_at ?? ""),
    };
    Object.assign(record, correctCatalogClassification(record.id, record.category, record.tags));
    record.sourceOnly = !isPreviewCandidate(record);
    return record;
  }

  public getOverview(): CatalogOverview {
    const db = this.getDb();
    if (!db) {
      return {
        ready: false,
        totalComponents: 0,
        activeSources: 0,
        pairedDemos: 0,
        totalMB: 0,
        sources: [],
        categories: [],
        kinds: [],
        frameworks: [],
      };
    }

    const sourcesRows = db
      .prepare(
        `SELECT id, name, source_group, group_label, homepage, license, synced_count, total_bytes
         FROM sources ORDER BY synced_count DESC, name ASC`,
      )
      .all() as Array<Record<string, unknown>>;

    const sources: StyleSourceSummary[] = sourcesRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      group: String(r.source_group),
      groupLabel: String(r.group_label),
      homepage: String(r.homepage),
      license: String(r.license),
      syncedCount: Number(r.synced_count),
      totalBytes: Number(r.total_bytes),
    }));

    const totalsRow = db
      .prepare(
        `SELECT
           COUNT(*) as total,
           SUM(CASE WHEN demo_id IS NOT NULL THEN 1 ELSE 0 END) as paired,
           COALESCE(SUM(total_bytes), 0) as bytes
         FROM components`,
      )
      .get() as Record<string, unknown>;

    const catRows = db
      .prepare(
        `SELECT effective_category as id, COUNT(*) as cnt
         FROM temp.classified_components
         WHERE kind != 'lib'
         GROUP BY effective_category ORDER BY cnt DESC`,
      )
      .all() as Array<Record<string, unknown>>;

    const kindRows = db
      .prepare(
        `SELECT kind as id, COUNT(*) as cnt
         FROM components GROUP BY kind ORDER BY cnt DESC`,
      )
      .all() as Array<Record<string, unknown>>;

    const fwRows = db
      .prepare(
        `SELECT framework as id, COUNT(*) as cnt
         FROM components GROUP BY framework ORDER BY cnt DESC`,
      )
      .all() as Array<Record<string, unknown>>;

    return {
      ready: true,
      totalComponents: Number(totalsRow.total ?? 0),
      activeSources: sources.length,
      pairedDemos: Number(totalsRow.paired ?? 0),
      totalMB: Number((Number(totalsRow.bytes ?? 0) / (1024 * 1024)).toFixed(2)),
      sources,
      categories: catRows.map((r) => ({
        id: String(r.id),
        label: CATEGORY_LABELS[String(r.id)] ?? String(r.id),
        count: Number(r.cnt),
      })),
      kinds: kindRows.map((r) => ({
        id: String(r.id),
        label: KIND_LABELS[String(r.id)] ?? String(r.id),
        count: Number(r.cnt),
      })),
      frameworks: fwRows.map((r) => ({
        id: String(r.id),
        count: Number(r.cnt),
      })),
    };
  }

  /** Browse facets count eligible families; overview totals still count original assets. */
  public getGalleryFacets() {
    const db = this.getDb();
    if (!db) {
      return {
        total: 0,
        sources: {} as Record<string, number>,
        categories: {} as Record<string, number>,
        categoryDetails: {} as Record<string, CategoryDetailMeta>,
      };
    }
    this.ensureGalleryVariants(db);
    const visibleCte = `WITH visible AS MATERIALIZED (
      SELECT COALESCE(v.family,c.id) AS family, c.source_id AS source, c.source_name AS source_name, c.effective_category AS category, c.title, c.demo_id FROM temp.classified_components c
      LEFT JOIN temp.gallery_variants v ON v.id=c.id WHERE c.kind!='lib'
      AND c.registry_type NOT IN (${supportTypes.map(t => `'${t}'`).join(',')}) AND ${galleryEligibility(this.hasSourceOnlyColumn,true)}
    )`;
    const rows = db.prepare(`${visibleCte}
      SELECT 'total' AS facet, '' AS id, COUNT(DISTINCT family) AS n FROM visible
      UNION ALL SELECT 'source', source, COUNT(DISTINCT family) FROM visible GROUP BY source
      UNION ALL SELECT 'category', category, COUNT(DISTINCT family) FROM visible GROUP BY category`).all();
    const facets = {
      total: 0,
      sources: {} as Record<string, number>,
      categories: {} as Record<string, number>,
      categoryDetails: {} as Record<string, CategoryDetailMeta>,
    };
    for (const row of rows) {
      if (row.facet === 'total') facets.total = Number(row.n);
      else if (row.facet === 'source') facets.sources[String(row.id)] = Number(row.n);
      else facets.categories[String(row.id)] = Number(row.n);
    }

    const catSourceRows = db.prepare(`${visibleCte}
      SELECT category, source, MAX(source_name) AS source_name, COUNT(DISTINCT family) AS n
      FROM visible GROUP BY category, source ORDER BY category, n DESC`).all();
    const catSampleRows = db.prepare(`${visibleCte}
      SELECT category, title, MAX(demo_id IS NOT NULL) AS has_demo
      FROM visible GROUP BY category, title ORDER BY category, has_demo DESC, length(title) ASC`).all();

    const sourcesByCategory = new Map<string, Array<{ id: string; name: string; count: number }>>();
    for (const row of catSourceRows) {
      const cat = String(row.category);
      const bucket = sourcesByCategory.get(cat) ?? [];
      if (bucket.length < 4) {
        bucket.push({ id: String(row.source), name: String(row.source_name), count: Number(row.n) });
        sourcesByCategory.set(cat, bucket);
      }
    }

    const samplesByCategory = new Map<string, string[]>();
    for (const row of catSampleRows) {
      const cat = String(row.category);
      const bucket = samplesByCategory.get(cat) ?? [];
      const title = String(row.title ?? "").trim();
      if (title && bucket.length < 4 && !bucket.includes(title)) {
        bucket.push(title);
        samplesByCategory.set(cat, bucket);
      }
    }

    for (const catId of Object.keys(facets.categories)) {
      const staticMeta = CATEGORY_DETAILS[catId];
      facets.categoryDetails[catId] = {
        id: catId,
        label: CATEGORY_LABELS[catId] ?? catId,
        group: staticMeta?.group ?? "core",
        groupLabel: staticMeta?.groupLabel ?? "组件分类",
        description: staticMeta?.description ?? "涵盖该语义领域下经过清洗验证的可复用开源 UI 组件。",
        topSources: sourcesByCategory.get(catId) ?? [],
        sampleTitles: samplesByCategory.get(catId) ?? [],
      };
    }

    return facets;
  }

  public searchComponents(params: CatalogSearchParams): CatalogSearchResult {
    const db = this.getDb();
    if (!db) return { total: 0, items: [] };

    const limit = params.all ? 0 : Math.max(1, Math.min(1000, params.limit ?? 48));
    const offset = params.all ? 0 : Math.max(0, params.offset ?? 0);

    const where: string[] = [];
    const values: Array<string | number> = [];

    const applyCodeFilter = (codeFilter: string): boolean => {
      if (this.hasCodeColumn) {
        if (isComponentCode(codeFilter)) {
          where.push("c.component_code = ?");
          values.push(codeFilter);
        } else {
          where.push("c.component_code LIKE ?");
          values.push(`${codeFilter}%`);
        }
        return true;
      }
      this.ensureFallbackCodes(db);
      const matchingIds: string[] = [];
      for (const [code, id] of this.fallbackIdByCode?.entries() ?? []) {
        if (isComponentCode(codeFilter) ? code === codeFilter : code.startsWith(codeFilter)) {
          matchingIds.push(id);
        }
      }
      if (matchingIds.length === 0) return false;
      where.push(`c.id IN (${matchingIds.map(() => "?").join(", ")})`);
      values.push(...matchingIds);
      return true;
    };

    const rawQ = params.q?.trim() ?? "";
    const normalizedQCode = normalizeComponentCodeInput(rawQ);
    const qLooksLikeCode =
      /^(?:AI|BG|TXT|BTN|CRD|BLK|NAV|FRM|OVL|DAT|MOT|UI|ICO|HRO|FEA|CMD|PRC|WRK)-[A-Z0-9]{2,}(?:-\d*)?$/.test(
        normalizedQCode,
      );
    const qLooksLikeId = rawQ.includes("/") && /^[\w.-]+\/[\w.-]+$/.test(rawQ);

    const ftsQuery = rawQ && !qLooksLikeCode && !qLooksLikeId ? buildFtsQuery(rawQ) : "";
    let joinSql = "";
    if (ftsQuery) {
      joinSql = "JOIN components_fts fts ON fts.id = c.id";
      where.push("components_fts MATCH ?");
      values.push(ftsQuery);
    } else if (qLooksLikeCode) {
      if (!applyCodeFilter(normalizedQCode)) return { total: 0, items: [] };
    } else if (qLooksLikeId) {
      where.push("c.id = ?");
      values.push(rawQ.toLowerCase());
    }

    if (params.code && params.code.trim()) {
      const codeFilter = normalizeComponentCodeInput(params.code);
      if (!applyCodeFilter(codeFilter)) return { total: 0, items: [] };
    }

    const normalizedTags = (
      Array.isArray(params.tag)
        ? params.tag
        : typeof params.tag === "string"
          ? params.tag.split(",")
          : []
    )
      .map((t) => t.trim())
      .filter(Boolean);
    if (normalizedTags.length > 0) {
      if (params.tagMode === "any") {
        where.push(
          `EXISTS (SELECT 1 FROM json_each(c.effective_tags_json) je WHERE je.value IN (${normalizedTags.map(() => "?").join(", ")}))`,
        );
        values.push(...normalizedTags);
      } else {
        for (const t of normalizedTags) {
          where.push("EXISTS (SELECT 1 FROM json_each(c.effective_tags_json) je WHERE je.value = ?)");
          values.push(t);
        }
      }
    }

    if (params.galleryView) {
      this.ensureGalleryVariants(db);
      joinSql += ' LEFT JOIN temp.gallery_variants v ON v.id=c.id';
    }
    if (params.source && params.source !== "all") {
      where.push("c.source_id = ?");
      values.push(params.source);
    }
    if (params.category && params.category !== "all") {
      where.push("c.effective_category = ?");
      values.push(params.category);
    }
    if (params.kind && params.kind !== "all") {
      where.push("c.kind = ?");
      values.push(params.kind);
    }
    // Kind filters narrow the gallery; they must not reintroduce helpers or documentation
    // unless `includeSupport` is explicitly requested (e.g., full `/api/v1/components` catalog API).
    if (!params.includeSupport && params.kind !== "lib") {
      where.push("c.kind != 'lib'");
      where.push(
        `c.registry_type NOT IN (${supportTypes.map((type) => `'${type}'`).join(", ")})`,
      );
      where.push(galleryEligibility(this.hasSourceOnlyColumn, Boolean(params.galleryView && !params.webOnly)));
    }
    if (params.webOnly) where.push(previewCandidateSql(this.hasSourceOnlyColumn));
    if (params.framework && params.framework !== "all") {
      where.push("c.framework = ?");
      values.push(params.framework);
    }
    if (params.hasDemo) {
      where.push("(c.demo_id IS NOT NULL OR c.kind = 'example' OR c.kind = 'block')");
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

    if (params.galleryView) {
      const from = `FROM temp.classified_components c ${joinSql} ${whereSql}`;
      const key = 'COALESCE(v.family, c.id)';
      const total = Number(db.prepare(`SELECT COUNT(DISTINCT ${key}) AS n ${from}`).get(...values)?.n ?? 0);
      if (total <= offset) return {total, items:[]};
      // Choose among filtered matches, preserving an exact publication ID over the default edition.
      // Materialize narrow IDs, never source/file JSON, before sorting and paging families.
      const exactId = params.q?.trim().toLowerCase() ?? "";
      const sorted = ftsQuery ? 'exact_version DESC, best, demo DESC, source, title, id' : 'native DESC, demo DESC, kind_rank, title, id';
      const rows = db.prepare(`WITH matched AS MATERIALIZED (
        SELECT c.id, c.title, c.source_id AS source, c.source_id='uiux-native' AS native,
          c.id = ? AS exact_version,
          ${previewCandidateSql(this.hasSourceOnlyColumn)} AS previewable,
          c.demo_id IS NOT NULL AS demo, CASE c.kind WHEN 'component' THEN 0 WHEN 'block' THEN 1
          WHEN 'example' THEN 2 WHEN 'icon' THEN 3 ELSE 4 END AS kind_rank,
          ${key} AS family, COALESCE(v.priority,0) AS priority, v.sound, ${ftsQuery ? 'fts.rank' : '0'} AS relevance ${from}
      ), ranked AS (
        SELECT *, ROW_NUMBER() OVER(PARTITION BY family ORDER BY exact_version DESC, previewable DESC, priority, id) AS choice,
          MIN(relevance) OVER(PARTITION BY family) AS best FROM matched
      ), page AS MATERIALIZED (
        SELECT *, ROW_NUMBER() OVER(ORDER BY ${sorted}) AS position FROM ranked WHERE choice=1
        ORDER BY ${sorted} LIMIT ? OFFSET ?
      ) SELECT c.*, page.sound AS gallery_sound,
        (SELECT COUNT(*) FROM temp.gallery_variants v WHERE v.family=page.family) AS versions
        FROM page JOIN components c ON c.id=page.id ORDER BY page.position`)
        .all(exactId, ...values, limit, offset);
      return {total, items:rows.map(row => ({...this.mapRow(row), ...(row.gallery_sound ? {sourceOnly:true} : {}),
        ...(Number(row.versions)>1 ? {variantCount:Number(row.versions)} : {})}))};
    }

    const countRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM temp.classified_components c ${joinSql} ${whereSql}`)
      .get(...values) as Record<string, unknown>;
    const total = Number(countRow.cnt ?? 0);

    const orderSql = ftsQuery
      ? `ORDER BY bm25(components_fts), (c.demo_id IS NOT NULL) DESC, c.source_id ASC`
      : `ORDER BY
           CASE WHEN c.source_id = 'uiux-native' THEN 0 ELSE 1 END,
           CASE WHEN c.demo_id IS NOT NULL THEN 0 ELSE 1 END,
           CASE c.kind WHEN 'component' THEN 0 WHEN 'block' THEN 1 WHEN 'example' THEN 2 WHEN 'icon' THEN 3 ELSE 4 END,
           c.title ASC`;

    const rows = params.all
      ? (db
          .prepare(`SELECT c.* FROM temp.classified_components c ${joinSql} ${whereSql} ${orderSql}`)
          .all(...values) as Array<Record<string, unknown>>)
      : (db
          .prepare(
            `SELECT c.* FROM temp.classified_components c ${joinSql} ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
          )
          .all(...values, limit, offset) as Array<Record<string, unknown>>);

    return {
      total,
      items: rows.map((r) => this.mapRow(r)),
    };
  }

  public getTagCatalog(): TagCatalogResult {
    const db = this.getDb();
    if (!db) {
      return {
        totalComponents: 0,
        totalTags: 0,
        tags: [],
        categories: [],
        sources: [],
        kinds: [],
        frameworks: [],
      };
    }

    const totalRow = db.prepare("SELECT COUNT(*) AS cnt FROM components").get() as Record<string, unknown>;
    const tagRows = db
      .prepare(
        `SELECT je.value AS tag, COUNT(*) AS cnt
         FROM temp.classified_components c, json_each(c.effective_tags_json) je
         WHERE typeof(je.value) = 'text' AND length(trim(je.value)) > 0
         GROUP BY je.value
         ORDER BY cnt DESC, je.value ASC`,
      )
      .all() as Array<Record<string, unknown>>;

    const catRows = db
      .prepare("SELECT effective_category AS id, COUNT(*) AS cnt FROM temp.classified_components GROUP BY effective_category ORDER BY cnt DESC, id ASC")
      .all() as Array<Record<string, unknown>>;

    const sourceRows = db
      .prepare(
        `SELECT source_id AS id, MAX(source_name) AS name, COUNT(*) AS cnt
         FROM components GROUP BY source_id ORDER BY cnt DESC, id ASC`,
      )
      .all() as Array<Record<string, unknown>>;

    const kindRows = db
      .prepare("SELECT kind AS id, COUNT(*) AS cnt FROM components GROUP BY kind ORDER BY cnt DESC, id ASC")
      .all() as Array<Record<string, unknown>>;

    const fwRows = db
      .prepare("SELECT framework AS id, COUNT(*) AS cnt FROM components GROUP BY framework ORDER BY cnt DESC, id ASC")
      .all() as Array<Record<string, unknown>>;

    return {
      totalComponents: Number(totalRow.cnt ?? 0),
      totalTags: tagRows.length,
      tags: tagRows.map((r) => ({ tag: String(r.tag), count: Number(r.cnt ?? 0) })),
      categories: catRows.map((r) => {
        const id = String(r.id);
        const detail = CATEGORY_DETAILS[id];
        return {
          id,
          label: CATEGORY_LABELS[id] ?? id,
          codePrefix: getCategoryCodePrefix(id),
          group: detail?.group ?? "core",
          groupLabel: detail?.groupLabel ?? "组件分类",
          count: Number(r.cnt ?? 0),
        };
      }),
      sources: sourceRows.map((r) => {
        const id = String(r.id);
        return {
          id,
          name: String(r.name ?? id),
          codePrefix: normalizeSourceCode(id),
          count: Number(r.cnt ?? 0),
        };
      }),
      kinds: kindRows.map((r) => ({
        id: String(r.id),
        label: KIND_LABELS[String(r.id)] ?? String(r.id),
        count: Number(r.cnt ?? 0),
      })),
      frameworks: fwRows.map((r) => ({
        id: String(r.id),
        count: Number(r.cnt ?? 0),
      })),
    };
  }

  public listComponentIndex(params: CatalogSearchParams): ComponentIndexResult {
    const allMode = Boolean(params.all);
    const limit = allMode ? null : Math.max(1, Math.min(1000, params.limit ?? 50));
    const offset = allMode ? 0 : Math.max(0, params.offset ?? 0);
    const res = this.searchComponents({
      ...params,
      includeSupport: params.includeSupport ?? true,
      galleryView: false,
      all: allMode,
      limit: limit ?? undefined,
      offset,
    });
    const items: ComponentIndexItem[] = res.items.map((item) => ({
      code: item.code,
      id: item.id,
      title: item.title,
      description: item.description,
      category: item.category,
      categoryLabel: CATEGORY_LABELS[item.category] ?? item.category,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      kind: item.kind,
      framework: item.framework,
      tags: item.tags,
      hasDemo: Boolean(item.demoId || item.kind === "example" || item.kind === "block"),
      sourceOnly: Boolean(item.sourceOnly),
      fileCount: item.fileCount,
      totalBytes: item.totalBytes,
      license: item.license,
      codeUrl: `/api/v1/components/${encodeURIComponent(item.code)}/code`,
      previewUrl: item.sourceOnly ? null : `/preview/${item.sourceId}/${item.slug}`,
    }));
    const hasMore = !allMode && offset + items.length < res.total;
    return {
      total: res.total,
      returned: items.length,
      limit,
      offset,
      hasMore,
      nextCursor: hasMore ? String(offset + items.length) : null,
      items,
    };
  }

  public getComponentByCode(code: string): StyleComponentRecord | null {
    const db = this.getDb();
    if (!db) return null;
    const normalized = normalizeComponentCodeInput(code);
    if (!normalized) return null;
    if (this.hasCodeColumn) {
      const row = db
        .prepare("SELECT * FROM components WHERE component_code = ?")
        .get(normalized) as Record<string, unknown> | undefined;
      return row ? this.mapRow(row) : null;
    }
    this.ensureFallbackCodes(db);
    const id = this.fallbackIdByCode?.get(normalized);
    return id ? this.getComponentRecord(id) : null;
  }

  public resolveComponentRecord(codeOrId: string): StyleComponentRecord | null {
    const trimmed = codeOrId.trim();
    if (!trimmed) return null;
    if (isComponentCode(trimmed)) {
      const byCode = this.getComponentByCode(trimmed);
      if (byCode) return byCode;
    }
    return this.getComponentRecord(trimmed) ?? this.getComponentByCode(trimmed);
  }

  public getComponentDetailByCodeOrId(
    codeOrId: string,
    includeDemo = true,
  ): StyleComponentDetail | null {
    const rec = this.resolveComponentRecord(codeOrId);
    if (!rec) return null;
    return this.getComponentDetail(rec.id, includeDemo);
  }

  public getCompleteComponentCode(
    codeOrId: string,
    options: { includeDemo?: boolean; includeDeps?: boolean } = {},
  ): CompleteComponentCodeBundle | null {
    const detail = this.getComponentDetailByCodeOrId(codeOrId, options.includeDemo !== false);
    if (!detail) return null;
    const categoryLabel = CATEGORY_LABELS[detail.category] ?? detail.category;
    return resolveCompleteComponentBundle(this, detail, categoryLabel, options);
  }

  public getComponentRecord(id: string): StyleComponentRecord | null {
    const db = this.getDb();
    if (!db) return null;
    const row = db
      .prepare("SELECT * FROM components WHERE id = ?")
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapRow(row);
  }

  /** Registry theme metadata is consumed by the local renderer, not returned with source details. */
  public readComponentThemeVariables(record: StyleComponentRecord): unknown {
    if (this.registryThemeVariables.has(record.id)) return this.registryThemeVariables.get(record.id);
    const file = path.join(this.styleLibDir, "sources", record.sourceId, record.slug, "meta.json");
    let vars: unknown;
    try {
      vars = safeJsonParse<{ cssVars?: unknown } | null>(readFileSync(file, "utf8"), null)?.cssVars;
    } catch {
      // Older or locally authored entries may not have registry metadata.
    }
    this.registryThemeVariables.set(record.id, vars);
    return vars;
  }

  public readSingleComponentFile(
    record: StyleComponentRecord,
    fileName: string,
  ): StyleComponentFile | null {
    const meta = record.files.find((f) => f.fileName === fileName);
    if (!meta) return null;
    const fp = path.join(this.styleLibDir, "sources", record.sourceId, record.slug, meta.fileName);
    if (!existsSync(fp)) return null;
    return {
      ...meta,
      content: readFileSync(fp, "utf8"),
    };
  }

  public readComponentFiles(record: StyleComponentRecord): StyleComponentFile[] {
    const dir = path.join(this.styleLibDir, "sources", record.sourceId, record.slug);
    const out: StyleComponentFile[] = [];
    for (const f of record.files) {
      const fp = path.join(dir, f.fileName);
      if (existsSync(fp)) {
        out.push({
          ...f,
          content: readFileSync(fp, "utf8"),
        });
      }
    }
    return out;
  }

  public getComponentDetail(
    id: string,
    includeDemo = true,
  ): StyleComponentDetail | null {
    const rec = this.getComponentRecord(id);
    if (!rec) return null;
    const sourceFiles = this.readComponentFiles(rec);
    let demoComponent: StyleComponentDetail | null = null;
    if (includeDemo && rec.demoId && rec.demoId !== rec.id) {
      demoComponent = this.getComponentDetail(rec.demoId, false);
    }
    return {
      ...rec,
      sourceFiles,
      demoComponent,
    };
  }

  private getRegistryFileIndex(sourceId: string) {
    const cached = this.registryFileIndexes.get(sourceId);
    if (cached) return cached;
    const rows = this.getDb()?.prepare(
      `SELECT id, files_json FROM components WHERE source_id = ?
       ORDER BY CASE WHEN kind IN ('component', 'lib') THEN 0 ELSE 1 END, file_count, id`,
    ).all(sourceId) ?? [];
    const index = new Map<string, Array<{ id: string; fileName: string }>>();
    for (const row of rows) {
      for (const file of safeJsonParse<StyleComponentFileRef[]>(row.files_json, [])) {
        const paths = new Set([file.originalPath || file.fileName, file.sourcePath]);
        for (const filePath of paths) {
          if (!filePath) continue;
          const key = normalizeRegistryPath(filePath).toLowerCase();
          const matches = index.get(key) ?? [];
          matches.push({ id: String(row.id), fileName: file.fileName });
          index.set(key, matches);
        }
      }
    }
    this.registryFileIndexes.set(sourceId, index);
    return index;
  }

  /** Resolve the registry path before trying compatible shared UI primitives. */
  public findLocalComponentFile(
    sourceId: string,
    importSpecifier: string,
    options: { importerPath?: string; sourcePath?: string; originalOnly?: boolean; includeSiblings?: boolean } = {},
  ) {
    const db = this.getDb();
    if (!db) return null;
    const candidates = registryImportCandidates(importSpecifier, options.importerPath);
    if (options.sourcePath && options.sourcePath !== options.importerPath) {
      candidates.push(...registryImportCandidates(importSpecifier, options.sourcePath));
    }
    const importPath = normalizeRegistryPath(importSpecifier);
    const importerPath = normalizeRegistryPath(options.importerPath ?? "");
    const shadcnStyle = /^shadcn-((base|radix|aria)-[a-z]+)$/.exec(sourceId);
    const stylePrefix = shadcnStyle ? `registry/${shadcnStyle[1]}/` : "";
    const basePrefix = shadcnStyle ? `registry/bases/${shadcnStyle[2]}/` : "";
    if (shadcnStyle && importPath.startsWith(basePrefix)) {
      candidates.unshift(...registryImportCandidates(stylePrefix + importPath.slice(basePrefix.length)));
    }
    if (sourceId === "spectrumui") {
      const name = /^(?:components\/ui|app\/registry\/spectrumui)\/([^/]+)$/.exec(importPath)?.[1];
      const actualFiles: Record<string, string> = {
        "autosize-textarea": "autosize-textarea.tsx",
        "loading-button": "loading-button-dependencies.tsx",
        "dual-range-slider": "dual-range-slider-dependecies.tsx",
        "infinite-scroll": "infinite-scroll-dependecies.tsx",
        "image-preview-dependecies": "image-preview-dependecies.tsx",
      };
      const file = name ? actualFiles[name] : undefined;
      if (file) candidates.push(`components/spectrumui/${file}`);
      if (importPath === "app/registry/imagepreview/image-preview-dependecies") {
        candidates.push("components/spectrumui/image-preview-dependecies.tsx");
      }
    } else if (sourceId === "cossui" && importPath.startsWith("registry/default/chat-demo/")) {
      candidates.push(...registryImportCandidates(importPath.replace("registry/default/", "components/")));
    } else if (sourceId === "goopui-vue" || sourceId === "goopui-react") {
      if (/^(?:lib\/goop\/|components\/ui\/goop-)/.test(importPath)) {
        candidates.push(...registryImportCandidates(`registry/goopui/${importPath.replace(/^components\//, "")}`));
      }
    } else if (sourceId === "cult-ui" && /^(?:components\/ui\/popover|lib\/utils|config\/site)$/.test(importPath)) {
      candidates.unshift(...registryImportCandidates(`apps/www/${importPath}`));
    } else if (sourceId === "kibo-ui" && /^(?:components\/ui\/(?:table|button|dropdown-menu)|lib\/utils)$/.test(importPath)) {
      candidates.unshift(...registryImportCandidates(`packages/shadcn-ui/${importPath}`));
    } else if (sourceId === "intentui") {
      if (importPath === "components/examples/colors/controlled-values") {
        candidates.push("app/controlled-values/page.tsx");
      }
      const sidebar = /^app\/(sidebar-0[234])\/page\.tsx$/.exec(importerPath)?.[1];
      const sibling = /^app\/pre-blocks\/sidebar\/(app-sidebar(?:-nav)?)$/.exec(importPath)?.[1];
      if (sidebar && sibling) candidates.push(`registry/blocks/${sidebar}/${sibling}.tsx`);
    }

    const makeFile = (rec: StyleComponentRecord, f: StyleComponentFile) => ({
      virtualPath: registryVirtualPath(rec.sourceId, rec.slug, f.fileName),
      content: f.content,
      originalPath: f.originalPath || f.fileName,
      sourcePath: f.sourcePath,
      sourceId: rec.sourceId,
      dependencies: rec.dependencies,
    });
    const makeMatch = (rec: StyleComponentRecord, files: StyleComponentFile[], file: StyleComponentFile) => ({
      ...makeFile(rec, file),
      siblingFiles: files.filter((f) => f !== file).map((f) => makeFile(rec, f)),
    });

    const findOriginal = (origin: string, paths: string[]) => {
      const index = this.getRegistryFileIndex(origin);
      for (const candidate of paths) {
        for (const ref of index.get(candidate.toLowerCase()) ?? []) {
          const rec = this.getComponentRecord(ref.id);
          if (!rec) continue;
          // Mega asset libraries (e.g. sakaniui/icons with 6,242 files) must never
          // synchronously load thousands of unrelated sibling files on a single import.
          const skipSiblings = options.includeSiblings === false || (rec.kind === "lib" && rec.files.length > 24);
          if (skipSiblings) {
            const single = this.readSingleComponentFile(rec, ref.fileName);
            if (single) return makeMatch(rec, [single], single);
            continue;
          }
          const files = this.readComponentFiles(rec);
          const file = files.find((f) => f.fileName === ref.fileName);
          if (file) return makeMatch(rec, files, file);
        }
      }
      return null;
    };

    if ((sourceId === "goopui-vue" || sourceId === "goopui-react") && importSpecifier === "@goopui/core") {
      return findOriginal("goopui-vue", ["packages/core/src/index.ts"]);
    }
    // These examples use shadcn's additional Radix Popover exports.
    if (sourceId === "watermelon" && importPath === "components/ui/popover" &&
        /^(?:components\/ui\/navigation-[67]\.tsx$|components\/watermelon\/workflow-management-dashboard\/)/.test(importerPath)) {
      const compatible = findOriginal("shadcn", ["registry/new-york-v4/ui/popover.tsx"]);
      if (compatible) return compatible;
    }
    const original = findOriginal(sourceId, candidates);
    if (original) return original;
    if ((sourceId === "shadcn-default" || sourceId === "shadcn-new-york") && importPath === "components/icons") {
      return findOriginal("shadcn", ["components/icons.tsx"]);
    }
    if (shadcnStyle) {
      if (importPath === "styles/base-rhea/ui/code-block") {
        return findOriginal("shadcn-base-rhea", ["registry/base-rhea/ui/code-block.tsx"]);
      }
      const stylePath = importPath.startsWith(stylePrefix) ? importPath.slice(stylePrefix.length)
        : importPath.startsWith(basePrefix) ? importPath.slice(basePrefix.length) : "";
      const hostPath = importPath.replace(/^app\/(?:\(app\)\/)?\(?create\)?\//, "app/(app)/(create)/");
      const sharedPath = /^blocks\/preview(?:-0[23])?\//.test(stylePath) ? basePrefix + stylePath
        : importPath === "shadcn/helpers/ai-sdk" ? "packages/helpers/src/ai-sdk/index.ts"
        : /^(?:app\/\(app\)\/\(create\)\/lib\/fonts|registry\/styles|lib\/(?:ai|font-definitions)|components\/markdown|registry\/bases\/base\/(?:hooks\/use-highlighted-code|lib\/highlighter|components\/example))$/.test(hostPath)
          ? hostPath : undefined;
      const shared = sharedPath && findOriginal("shadcn", registryImportCandidates(sharedPath));
      if (shared) {
        const inStyle = <T extends { sourceId: string; virtualPath: string }>(file: T) => ({
          ...file,
          sourceId,
          virtualPath: file.virtualPath.replace("/vault/shadcn/", `/vault/${sourceId}/`),
        });
        return { ...inStyle(shared), siblingFiles: shared.siblingFiles.map(inStyle) };
      }
    }
    if (options.originalOnly) return null;

    if (sourceId === "blocks-so" && importPath.startsWith("components/ai-elements/")) {
      const element = importPath.slice("components/ai-elements/".length);
      const match = findOriginal("ai-elements", registryImportCandidates(`@repo/elements/${element}`));
      if (match) return match;
    }
    if (sourceId === "uselayouts" && importPath === "hooks/use-outside-click") {
      const hook = findOriginal("aceternity", candidates);
      if (hook) return hook;
    }

    const cleanSpec = normalizeRegistryPath(importSpecifier).replace(/\.(tsx?|jsx?|mjs|cjs)$/i, "");
    const stem = path.posix.basename(cleanSpec);
    if (!stem || stem === "index") return null;
    const slugs = [...new Set([
      stem.toLowerCase(),
      stem.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().replaceAll("_", "-"),
    ])];
    const isDevlPrimitive = sourceId === "devl" && cleanSpec.startsWith("components/ui/");
    const isWatermelonBase = sourceId === "watermelon" && cleanSpec.startsWith("components/base-ui/");
    // Only prefer foreign primitives when they use the expected Base UI exports.
    const preferred = isDevlPrimitive || (isWatermelonBase && stem === "pagination") ? "cossui"
      : isWatermelonBase && (stem === "avatar" || stem === "dropdown-menu") ? "hextaui" : sourceId;
    if (isDevlPrimitive && stem === "radio") slugs.push("radio-group");
    const sources = [...new Set([preferred, sourceId, "shadcn", "cossui", "hextaui", "magicui"])];

    const matchBySlug = (rec: StyleComponentRecord, slug: string) => {
      // Check metadata paths first before touching disk so non-matching rows incur zero I/O.
      const matchedMeta = rec.files.find((f) => {
        const original = normalizeRegistryPath(f.originalPath || f.fileName);
        if (!/\.(tsx?|jsx?)$/i.test(original) || /\/(?:example|examples|demo|demos)\//i.test(`/${original}`)) {
          return false;
        }
        const name = path.posix.basename(original, path.posix.extname(original)).toLowerCase();
        return name === slug || (name === "index" && path.posix.basename(path.posix.dirname(original)) === slug);
      });
      if (!matchedMeta) return null;
      const skipSiblings = options.includeSiblings === false || (rec.kind === "lib" && rec.files.length > 24);
      if (skipSiblings) {
        const single = this.readSingleComponentFile(rec, matchedMeta.fileName);
        return single ? makeMatch(rec, [single], single) : null;
      }
      const files = this.readComponentFiles(rec);
      const file = files.find((f) => f.fileName === matchedMeta.fileName);
      return file ? makeMatch(rec, files, file) : null;
    };

    for (const source of sources) {
      for (const slug of slugs) {
        const rec = this.getComponentRecord(`${source}/${slug}`);
        const match = rec && matchBySlug(rec, slug);
        if (match) return match;
      }
    }

    // Some registries ship the same standalone primitive under a different source ID.
    for (const slug of slugs) {
      const rows = db.prepare(
        `SELECT * FROM components WHERE slug = ? AND kind IN ('component', 'lib') ORDER BY id`,
      ).all(slug);
      for (const row of rows) {
        const rec = this.mapRow(row);
        if (sources.includes(rec.sourceId) || row.source_only || !webFrameworks.includes(rec.framework)) continue;
        const match = matchBySlug(rec, slug);
        if (match) return match;
      }
    }
    return null;
  }
}
