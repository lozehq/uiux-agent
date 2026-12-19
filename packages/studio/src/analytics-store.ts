/**
 * Built-in Privacy-First Traffic & Component Usage Analytics Store for OCULI Studio.
 *
 * Design principles (inspired by Plausible & Umami):
 * - Zero plaintext IP storage & zero tracking cookies: uses a daily rotating
 *   cryptographic salt (`SHA-256(daily_salt | ip | ua | host)`) for accurate daily UV.
 * - Bot/crawler filtering separates real human browsing from search bots & probes.
 * - 30-second pageview deduplication prevents F5 spam inflation.
 * - Bounded in-memory queue with transactional batch flushes keeps main HTTP latency at 0ms.
 * - Separate SQLite file (`data/studio-analytics.sqlite`) isolated from `catalog.sqlite`.
 */

import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type AnalyticsEventType =
  | "pageview"
  | "engagement"
  | "component_inspect"
  | "code_copy"
  | "api_catalog"
  | "api_code_fetch"
  | "preview_view"
  | "search";

export type AnalyticsRange = "today" | "7d" | "30d" | "all";

export type DeviceType = "desktop" | "mobile" | "tablet" | "api" | "bot";

export interface RawAnalyticsInput {
  eventType: AnalyticsEventType;
  path: string;
  clientIp: string;
  userAgent: string;
  host: string;
  targetCode?: string | null;
  referrer?: string | null;
  utmSource?: string | null;
  statusCode?: number;
  durationMs?: number;
  nowMs?: number;
}

interface QueuedEvent {
  tsMs: number;
  dayBucket: string;
  hourBucket: string;
  visitorHash: string;
  eventType: AnalyticsEventType;
  path: string;
  targetCode: string | null;
  referrerHost: string | null;
  utmSource: string | null;
  deviceType: DeviceType;
  browser: string;
  os: string;
  isBot: number;
  statusCode: number;
  durationMs: number;
}

export interface AnalyticsSummary {
  range: AnalyticsRange;
  generatedAt: string;
  onlineNow: number;
  totals: {
    pv: number;
    uv: number;
    botHits: number;
    apiCalls: number;
    componentInspects: number;
    codeCopies: number;
    avgDurationMs: number;
  };
  today: {
    pv: number;
    uv: number;
    apiCalls: number;
  };
  allTime: {
    pv: number;
    uv: number;
    apiCalls: number;
  };
  series: Array<{
    bucket: string;
    label: string;
    pv: number;
    uv: number;
    apiCalls: number;
    botHits: number;
  }>;
  topPages: Array<{ path: string; pv: number; uv: number }>;
  topComponents: Array<{
    code: string;
    inspects: number;
    copies: number;
    apiCalls: number;
    total: number;
  }>;
  topReferrers: Array<{ referrer: string; visits: number; uv: number }>;
  topUtmSources: Array<{ source: string; visits: number }>;
  devices: Array<{ device: string; count: number }>;
  browsers: Array<{ browser: string; count: number }>;
  recentActivity: Array<{
    tsMs: number;
    eventType: string;
    path: string;
    targetCode: string | null;
    referrerHost: string | null;
    deviceType: string;
    browser: string;
    isBot: boolean;
    durationMs: number;
  }>;
}

export interface StudioAnalyticsOptions {
  dbPath: string;
  /** Flush interval in milliseconds (default 2000). Set 0 to flush synchronously in tests. */
  flushIntervalMs?: number;
  /** Deduplication window for repeat pageviews of the same path by the same visitor (default 30_000 ms). */
  dedupeWindowMs?: number;
  /** Raw event retention in days (default 90). */
  retentionDays?: number;
}

const BOT_UA_RE =
  /\b(bot|spider|crawler|slurp|mediapartners|bingpreview|facebookexternalhit|whatsapp|telegrambot|discordbot|twitterbot|linkedinbot|slackbot|applebot|baiduspider|bytespider|sogou|360spider|yandex|duckduckbot|semrush|ahrefs|mj12bot|dotbot|petalbot|gptbot|claudebot|anthropic-ai|oai-searchbot|perplexitybot|headlesschrome|phantomjs|selenium|puppeteer|playwright|lighthouse|pagespeed|uptime|pingdom|statuscake|kube-probe|healthcheck)\b/i;

const API_CLIENT_UA_RE =
  /\b(curl|wget|httpie|python-requests|python-httpx|aiohttp|axios|got|undici|node|deno|bun|go-http-client|okhttp|java\/|ruby|php|postman|insomnia|apifox|apipost)\b/i;

const MCP_AGENT_UA_RE =
  /\b(mcp|claude-code|claude|cursor|windsurf|cline|trae|cherry|antigravity|modelcontextprotocol)\b/i;

export function isBotUserAgent(ua: string): boolean {
  const trimmed = ua.trim();
  if (!trimmed) return true;
  return BOT_UA_RE.test(trimmed);
}

export function isApiClientUserAgent(ua: string): boolean {
  return API_CLIENT_UA_RE.test(ua);
}

export function parseUserAgentInfo(
  ua: string,
  eventType: AnalyticsEventType,
): { deviceType: DeviceType; browser: string; os: string; isBot: boolean } {
  const isApiEvent = eventType === "api_catalog" || eventType === "api_code_fetch";
  const bot = isBotUserAgent(ua);
  const apiClient = isApiClientUserAgent(ua);
  const mcpAgent = MCP_AGENT_UA_RE.test(ua);

  // AI coding agents calling `/mcp` or `/api/v1/*` are legitimate MCP/API usage, never pageview bots.
  if (isApiEvent && mcpAgent) {
    return { deviceType: "api", browser: "MCP / AI Agent", os: "Agent/IDE", isBot: false };
  }
  // Developer API tools calling `/api/v1/*` or `/mcp` are legitimate API usage, not pageview spam bots.
  if (isApiEvent && (apiClient || !ua.trim())) {
    return { deviceType: "api", browser: "API Client", os: "Server/CLI", isBot: false };
  }
  if (bot || (!isApiEvent && apiClient)) {
    return { deviceType: "bot", browser: "Bot", os: "Bot", isBot: true };
  }

  let deviceType: DeviceType = "desktop";
  if (/ipad|tablet|playbook|silk/i.test(ua)) {
    deviceType = "tablet";
  } else if (/mobile|iphone|ipod|android.*mobile|windows phone|blackberry/i.test(ua)) {
    deviceType = "mobile";
  }

  let browser = "Other";
  if (/edg\//i.test(ua)) browser = "Edge";
  else if (/opr\/|opera/i.test(ua)) browser = "Opera";
  else if (/firefox\/|fxios/i.test(ua)) browser = "Firefox";
  else if (/chrome\/|crios/i.test(ua)) browser = "Chrome";
  else if (/safari\//i.test(ua)) browser = "Safari";

  let os = "Other";
  if (/windows nt/i.test(ua)) os = "Windows";
  else if (/iphone|ipad|ipod/i.test(ua)) os = "iOS";
  else if (/android/i.test(ua)) os = "Android";
  else if (/mac os x|macintosh/i.test(ua)) os = "macOS";
  else if (/linux/i.test(ua)) os = "Linux";

  return { deviceType, browser, os, isBot: false };
}

function formatDayBucket(tsMs: number): string {
  const d = new Date(tsMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatHourBucket(tsMs: number): string {
  const d = new Date(tsMs);
  const h = String(d.getHours()).padStart(2, "0");
  return `${formatDayBucket(tsMs)} ${h}`;
}

function normalizePath(raw: string): string {
  const trimmed = (raw || "/").trim();
  const qIdx = trimmed.indexOf("?");
  const clean = (qIdx >= 0 ? trimmed.slice(0, qIdx) : trimmed).slice(0, 180);
  return clean.startsWith("/") ? clean : `/${clean}`;
}

function extractReferrerHost(referrer: string | null | undefined, ownHost: string): string | null {
  if (!referrer) return null;
  const trimmed = referrer.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const refHost = parsed.hostname.toLowerCase();
    const selfHost = ownHost.split(":")[0]?.toLowerCase() ?? "";
    if (!refHost || refHost === selfHost) return null;
    return refHost.slice(0, 120);
  } catch {
    return null;
  }
}

export class StudioAnalyticsStore {
  private readonly db: DatabaseSync;
  private readonly flushIntervalMs: number;
  private readonly dedupeWindowMs: number;
  private readonly retentionDays: number;
  private readonly saltCache = new Map<string, string>();
  private readonly recentPageviews = new Map<string, number>();
  private readonly queue: QueuedEvent[] = [];
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;

  private readonly insertEventStmt;
  private readonly upsertDailyVisitorStmt;
  private readonly getMetaStmt;
  private readonly putMetaStmt;

  constructor(options: StudioAnalyticsOptions) {
    if (options.dbPath !== ":memory:") {
      mkdirSync(path.dirname(options.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(options.dbPath, { timeout: 5000 });
    this.flushIntervalMs = options.flushIntervalMs ?? 2000;
    this.dedupeWindowMs = options.dedupeWindowMs ?? 30_000;
    this.retentionDays = options.retentionDays ?? 90;

    if (options.dbPath !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS analytics_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS analytics_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts_ms INTEGER NOT NULL,
        day_bucket TEXT NOT NULL,
        hour_bucket TEXT NOT NULL,
        visitor_hash TEXT NOT NULL,
        event_type TEXT NOT NULL,
        path TEXT NOT NULL,
        target_code TEXT,
        referrer_host TEXT,
        utm_source TEXT,
        device_type TEXT NOT NULL,
        browser TEXT NOT NULL,
        os TEXT NOT NULL,
        is_bot INTEGER NOT NULL DEFAULT 0,
        status_code INTEGER NOT NULL DEFAULT 200,
        duration_ms INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_ae_ts ON analytics_events(ts_ms);
      CREATE INDEX IF NOT EXISTS idx_ae_day_type ON analytics_events(day_bucket, event_type, is_bot);
      CREATE INDEX IF NOT EXISTS idx_ae_target ON analytics_events(target_code, day_bucket) WHERE target_code IS NOT NULL;

      CREATE TABLE IF NOT EXISTS analytics_daily_visitors (
        day_bucket TEXT NOT NULL,
        visitor_hash TEXT NOT NULL,
        first_ts_ms INTEGER NOT NULL,
        last_ts_ms INTEGER NOT NULL,
        pageviews INTEGER NOT NULL DEFAULT 0,
        api_calls INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day_bucket, visitor_hash)
      );
      CREATE INDEX IF NOT EXISTS idx_adv_last_ts ON analytics_daily_visitors(last_ts_ms);
    `);

    this.insertEventStmt = this.db.prepare(`
      INSERT INTO analytics_events (
        ts_ms, day_bucket, hour_bucket, visitor_hash, event_type, path,
        target_code, referrer_host, utm_source, device_type, browser, os,
        is_bot, status_code, duration_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    this.upsertDailyVisitorStmt = this.db.prepare(`
      INSERT INTO analytics_daily_visitors (
        day_bucket, visitor_hash, first_ts_ms, last_ts_ms, pageviews, api_calls
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(day_bucket, visitor_hash) DO UPDATE SET
        last_ts_ms = MAX(last_ts_ms, excluded.last_ts_ms),
        pageviews = pageviews + excluded.pageviews,
        api_calls = api_calls + excluded.api_calls
    `);

    this.getMetaStmt = this.db.prepare("SELECT value FROM analytics_meta WHERE key = ?");
    this.putMetaStmt = this.db.prepare(
      "INSERT OR IGNORE INTO analytics_meta (key, value) VALUES (?, ?)",
    );

    if (this.flushIntervalMs > 0) {
      this.flushTimer = setInterval(() => {
        try {
          this.flush();
        } catch {
          // Never crash host process on background flush error.
        }
      }, this.flushIntervalMs);
      this.flushTimer.unref?.();
    }
  }

  private getDailySalt(dayBucket: string, nowMs: number): string {
    const cached = this.saltCache.get(dayBucket);
    if (cached) return cached;

    const key = `salt:${dayBucket}`;
    const existing = this.getMetaStmt.get(key) as { value?: string } | undefined;
    if (existing?.value) {
      this.saltCache.set(dayBucket, existing.value);
      return existing.value;
    }

    const fresh = randomBytes(24).toString("hex");
    this.putMetaStmt.run(key, fresh);
    const stored = (this.getMetaStmt.get(key) as { value?: string } | undefined)?.value ?? fresh;
    this.saltCache.set(dayBucket, stored);
    if (this.saltCache.size > 14) {
      const oldestKey = this.saltCache.keys().next().value;
      if (oldestKey) this.saltCache.delete(oldestKey);
    }
    this.pruneOldEvents(nowMs);
    return stored;
  }

  private pruneOldEvents(nowMs: number): void {
    const cutoff = nowMs - this.retentionDays * 86_400_000;
    try {
      this.db.prepare("DELETE FROM analytics_events WHERE ts_ms < ?").run(cutoff);
      const cutoffDay = formatDayBucket(cutoff);
      this.db.prepare("DELETE FROM analytics_daily_visitors WHERE day_bucket < ?").run(cutoffDay);
    } catch {
      // Best-effort retention pruning.
    }
  }

  private hashVisitor(dayBucket: string, clientIp: string, ua: string, host: string, nowMs: number): string {
    const salt = this.getDailySalt(dayBucket, nowMs);
    return createHash("sha256")
      .update(`${salt}|${clientIp}|${ua.slice(0, 240)}|${host.toLowerCase()}`)
      .digest("hex")
      .slice(0, 24);
  }

  /**
   * Queues an analytics event for batched persistence.
   * Returns `false` when dropped by pageview deduplication or queue backpressure.
   */
  public record(input: RawAnalyticsInput): boolean {
    if (this.closed) return false;
    const tsMs = input.nowMs ?? Date.now();
    const dayBucket = formatDayBucket(tsMs);
    const hourBucket = formatHourBucket(tsMs);
    const cleanPath = normalizePath(input.path);
    const ua = (input.userAgent || "").slice(0, 300);
    const parsed = parseUserAgentInfo(ua, input.eventType);
    const visitorHash = this.hashVisitor(dayBucket, input.clientIp || "unknown", ua, input.host || "localhost", tsMs);

    // 30-second anti-F5 deduplication for human pageviews on the same path
    if (input.eventType === "pageview" && !parsed.isBot && this.dedupeWindowMs > 0) {
      const dedupeKey = `${visitorHash}|${cleanPath}`;
      const prevTs = this.recentPageviews.get(dedupeKey);
      if (prevTs !== undefined && tsMs - prevTs < this.dedupeWindowMs) {
        return false;
      }
      this.recentPageviews.set(dedupeKey, tsMs);
      if (this.recentPageviews.size > 10_000) {
        const cutoff = tsMs - this.dedupeWindowMs;
        for (const [k, v] of this.recentPageviews.entries()) {
          if (v < cutoff) this.recentPageviews.delete(k);
        }
        if (this.recentPageviews.size > 10_000) this.recentPageviews.clear();
      }
    }

    // Backpressure cap prevents unbounded memory growth under DDoS spikes
    if (this.queue.length >= 4096) {
      return false;
    }

    const targetCode = input.targetCode?.trim()
      ? input.targetCode.trim().toUpperCase().slice(0, 64)
      : null;
    const utmSource = input.utmSource?.trim()
      ? input.utmSource.trim().slice(0, 64)
      : null;
    const durationMs =
      typeof input.durationMs === "number" && Number.isFinite(input.durationMs)
        ? Math.max(0, Math.min(3_600_000, Math.round(input.durationMs)))
        : 0;

    this.queue.push({
      tsMs,
      dayBucket,
      hourBucket,
      visitorHash,
      eventType: input.eventType,
      path: cleanPath,
      targetCode,
      referrerHost: extractReferrerHost(input.referrer, input.host || ""),
      utmSource,
      deviceType: parsed.deviceType,
      browser: parsed.browser,
      os: parsed.os,
      isBot: parsed.isBot ? 1 : 0,
      statusCode: input.statusCode ?? 200,
      durationMs,
    });

    if (this.flushIntervalMs === 0 || this.queue.length >= 64) {
      this.flush();
    }
    return true;
  }

  public flush(): number {
    if (this.closed || this.queue.length === 0) return 0;
    const batch = this.queue.splice(0, this.queue.length);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const ev of batch) {
        this.insertEventStmt.run(
          ev.tsMs,
          ev.dayBucket,
          ev.hourBucket,
          ev.visitorHash,
          ev.eventType,
          ev.path,
          ev.targetCode,
          ev.referrerHost,
          ev.utmSource,
          ev.deviceType,
          ev.browser,
          ev.os,
          ev.isBot,
          ev.statusCode,
          ev.durationMs,
        );
        if (ev.isBot === 0) {
          const pvInc = ev.eventType === "pageview" ? 1 : 0;
          const apiInc = ev.eventType === "api_catalog" || ev.eventType === "api_code_fetch" ? 1 : 0;
          this.upsertDailyVisitorStmt.run(
            ev.dayBucket,
            ev.visitorHash,
            ev.tsMs,
            ev.tsMs,
            pvInc,
            apiInc,
          );
        }
      }
      this.db.exec("COMMIT");
      return batch.length;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  public getSummary(range: AnalyticsRange = "7d", nowMs = Date.now()): AnalyticsSummary {
    this.flush();

    const todayBucket = formatDayBucket(nowMs);
    const startDay =
      range === "today"
        ? todayBucket
        : range === "7d"
          ? formatDayBucket(nowMs - 6 * 86_400_000)
          : range === "30d"
            ? formatDayBucket(nowMs - 29 * 86_400_000)
            : "0000-00-00";

    const dayFilterSql = range === "all" ? "" : "WHERE day_bucket >= ?";
    const dayFilterParams = range === "all" ? [] : [startDay];

    // Active visitors in last 5 minutes (excluding bots)
    const onlineRow = this.db
      .prepare("SELECT COUNT(DISTINCT visitor_hash) AS n FROM analytics_daily_visitors WHERE last_ts_ms >= ?")
      .get(nowMs - 5 * 60_000) as { n?: number };

    // Range totals
    const totalsRow = this.db
      .prepare(
        `SELECT
           SUM(CASE WHEN event_type = 'pageview' AND is_bot = 0 THEN 1 ELSE 0 END) AS pv,
           COUNT(DISTINCT CASE WHEN is_bot = 0 AND event_type IN ('pageview', 'engagement', 'component_inspect', 'code_copy') THEN visitor_hash END) AS uv,
           SUM(CASE WHEN is_bot = 1 THEN 1 ELSE 0 END) AS bot_hits,
           SUM(CASE WHEN event_type IN ('api_catalog', 'api_code_fetch') AND is_bot = 0 THEN 1 ELSE 0 END) AS api_calls,
           SUM(CASE WHEN event_type = 'component_inspect' AND is_bot = 0 THEN 1 ELSE 0 END) AS inspects,
           SUM(CASE WHEN event_type = 'code_copy' AND is_bot = 0 THEN 1 ELSE 0 END) AS copies,
           AVG(CASE WHEN event_type = 'engagement' AND is_bot = 0 AND duration_ms > 0 THEN duration_ms END) AS avg_dur
         FROM analytics_events ${dayFilterSql}`,
      )
      .get(...dayFilterParams) as Record<string, unknown>;

    const todayRow = this.db
      .prepare(
        `SELECT
           SUM(CASE WHEN event_type = 'pageview' AND is_bot = 0 THEN 1 ELSE 0 END) AS pv,
           COUNT(DISTINCT CASE WHEN is_bot = 0 AND event_type IN ('pageview', 'engagement', 'component_inspect', 'code_copy') THEN visitor_hash END) AS uv,
           SUM(CASE WHEN event_type IN ('api_catalog', 'api_code_fetch') AND is_bot = 0 THEN 1 ELSE 0 END) AS api_calls
         FROM analytics_events WHERE day_bucket = ?`,
      )
      .get(todayBucket) as Record<string, unknown>;

    const allTimeRow = this.db
      .prepare(
        `SELECT
           SUM(CASE WHEN event_type = 'pageview' AND is_bot = 0 THEN 1 ELSE 0 END) AS pv,
           COUNT(DISTINCT CASE WHEN is_bot = 0 AND event_type IN ('pageview', 'engagement', 'component_inspect', 'code_copy') THEN day_bucket || ':' || visitor_hash END) AS uv,
           SUM(CASE WHEN event_type IN ('api_catalog', 'api_code_fetch') AND is_bot = 0 THEN 1 ELSE 0 END) AS api_calls
         FROM analytics_events`,
      )
      .get() as Record<string, unknown>;

    // Trend series
    const series: AnalyticsSummary["series"] = [];
    if (range === "today") {
      const hourRows = this.db
        .prepare(
          `SELECT
             hour_bucket AS bucket,
             SUM(CASE WHEN event_type = 'pageview' AND is_bot = 0 THEN 1 ELSE 0 END) AS pv,
             COUNT(DISTINCT CASE WHEN is_bot = 0 AND event_type IN ('pageview', 'engagement', 'component_inspect', 'code_copy') THEN visitor_hash END) AS uv,
             SUM(CASE WHEN event_type IN ('api_catalog', 'api_code_fetch') AND is_bot = 0 THEN 1 ELSE 0 END) AS api_calls,
             SUM(CASE WHEN is_bot = 1 THEN 1 ELSE 0 END) AS bot_hits
           FROM analytics_events
           WHERE day_bucket = ?
           GROUP BY hour_bucket
           ORDER BY hour_bucket ASC`,
        )
        .all(todayBucket) as Array<Record<string, unknown>>;
      const byHour = new Map(hourRows.map((r) => [String(r.bucket), r]));
      for (let h = 0; h < 24; h++) {
        const hh = String(h).padStart(2, "0");
        const bucket = `${todayBucket} ${hh}`;
        const row = byHour.get(bucket);
        series.push({
          bucket,
          label: `${hh}:00`,
          pv: Number(row?.pv ?? 0),
          uv: Number(row?.uv ?? 0),
          apiCalls: Number(row?.api_calls ?? 0),
          botHits: Number(row?.bot_hits ?? 0),
        });
      }
    } else {
      const dayRows = this.db
        .prepare(
          `SELECT
             day_bucket AS bucket,
             SUM(CASE WHEN event_type = 'pageview' AND is_bot = 0 THEN 1 ELSE 0 END) AS pv,
             COUNT(DISTINCT CASE WHEN is_bot = 0 AND event_type IN ('pageview', 'engagement', 'component_inspect', 'code_copy') THEN visitor_hash END) AS uv,
             SUM(CASE WHEN event_type IN ('api_catalog', 'api_code_fetch') AND is_bot = 0 THEN 1 ELSE 0 END) AS api_calls,
             SUM(CASE WHEN is_bot = 1 THEN 1 ELSE 0 END) AS bot_hits
           FROM analytics_events ${dayFilterSql}
           GROUP BY day_bucket
           ORDER BY day_bucket ASC`,
        )
        .all(...dayFilterParams) as Array<Record<string, unknown>>;
      if (range === "7d" || range === "30d") {
        const days = range === "7d" ? 7 : 30;
        const byDay = new Map(dayRows.map((r) => [String(r.bucket), r]));
        for (let i = days - 1; i >= 0; i--) {
          const bucket = formatDayBucket(nowMs - i * 86_400_000);
          const row = byDay.get(bucket);
          series.push({
            bucket,
            label: bucket.slice(5),
            pv: Number(row?.pv ?? 0),
            uv: Number(row?.uv ?? 0),
            apiCalls: Number(row?.api_calls ?? 0),
            botHits: Number(row?.bot_hits ?? 0),
          });
        }
      } else {
        for (const row of dayRows) {
          const bucket = String(row.bucket);
          series.push({
            bucket,
            label: bucket.slice(5),
            pv: Number(row.pv ?? 0),
            uv: Number(row.uv ?? 0),
            apiCalls: Number(row.api_calls ?? 0),
            botHits: Number(row.bot_hits ?? 0),
          });
        }
      }
    }

    const andWhere = range === "all" ? "WHERE" : "WHERE day_bucket >= ? AND";

    const topPages = (
      this.db
        .prepare(
          `SELECT path, COUNT(*) AS pv, COUNT(DISTINCT visitor_hash) AS uv
           FROM analytics_events
           ${andWhere} event_type = 'pageview' AND is_bot = 0
           GROUP BY path
           ORDER BY pv DESC, path ASC
           LIMIT 12`,
        )
        .all(...dayFilterParams) as Array<Record<string, unknown>>
    ).map((r) => ({
      path: String(r.path),
      pv: Number(r.pv ?? 0),
      uv: Number(r.uv ?? 0),
    }));

    const topComponents = (
      this.db
        .prepare(
          `SELECT
             target_code AS code,
             SUM(CASE WHEN event_type = 'component_inspect' THEN 1 ELSE 0 END) AS inspects,
             SUM(CASE WHEN event_type = 'code_copy' THEN 1 ELSE 0 END) AS copies,
             SUM(CASE WHEN event_type = 'api_code_fetch' THEN 1 ELSE 0 END) AS api_calls,
             COUNT(*) AS total
           FROM analytics_events
           ${andWhere} target_code IS NOT NULL AND is_bot = 0
             AND event_type IN ('component_inspect', 'code_copy', 'api_code_fetch')
           GROUP BY target_code
           ORDER BY total DESC, target_code ASC
           LIMIT 20`,
        )
        .all(...dayFilterParams) as Array<Record<string, unknown>>
    ).map((r) => ({
      code: String(r.code),
      inspects: Number(r.inspects ?? 0),
      copies: Number(r.copies ?? 0),
      apiCalls: Number(r.api_calls ?? 0),
      total: Number(r.total ?? 0),
    }));

    const topReferrers = (
      this.db
        .prepare(
          `SELECT COALESCE(referrer_host, '直接访问') AS referrer, COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS uv
           FROM analytics_events
           ${andWhere} event_type = 'pageview' AND is_bot = 0
           GROUP BY COALESCE(referrer_host, '直接访问')
           ORDER BY visits DESC, referrer ASC
           LIMIT 12`,
        )
        .all(...dayFilterParams) as Array<Record<string, unknown>>
    ).map((r) => ({
      referrer: String(r.referrer),
      visits: Number(r.visits ?? 0),
      uv: Number(r.uv ?? 0),
    }));

    const topUtmSources = (
      this.db
        .prepare(
          `SELECT utm_source AS source, COUNT(*) AS visits
           FROM analytics_events
           ${andWhere} utm_source IS NOT NULL AND is_bot = 0
           GROUP BY utm_source
           ORDER BY visits DESC, source ASC
           LIMIT 10`,
        )
        .all(...dayFilterParams) as Array<Record<string, unknown>>
    ).map((r) => ({
      source: String(r.source),
      visits: Number(r.visits ?? 0),
    }));

    const devices = (
      this.db
        .prepare(
          `SELECT device_type AS device, COUNT(*) AS cnt
           FROM analytics_events
           ${andWhere} is_bot = 0 AND event_type IN ('pageview', 'api_catalog', 'api_code_fetch')
           GROUP BY device_type
           ORDER BY cnt DESC`,
        )
        .all(...dayFilterParams) as Array<Record<string, unknown>>
    ).map((r) => ({
      device: String(r.device),
      count: Number(r.cnt ?? 0),
    }));

    const browsers = (
      this.db
        .prepare(
          `SELECT browser, COUNT(*) AS cnt
           FROM analytics_events
           ${andWhere} is_bot = 0 AND event_type = 'pageview'
           GROUP BY browser
           ORDER BY cnt DESC
           LIMIT 8`,
        )
        .all(...dayFilterParams) as Array<Record<string, unknown>>
    ).map((r) => ({
      browser: String(r.browser),
      count: Number(r.cnt ?? 0),
    }));

    const recentActivity = (
      this.db
        .prepare(
          `SELECT ts_ms, event_type, path, target_code, referrer_host, device_type, browser, is_bot, duration_ms
           FROM analytics_events
           ORDER BY id DESC
           LIMIT 25`,
        )
        .all() as Array<Record<string, unknown>>
    ).map((r) => ({
      tsMs: Number(r.ts_ms ?? 0),
      eventType: String(r.event_type),
      path: String(r.path),
      targetCode: r.target_code ? String(r.target_code) : null,
      referrerHost: r.referrer_host ? String(r.referrer_host) : null,
      deviceType: String(r.device_type),
      browser: String(r.browser),
      isBot: Boolean(r.is_bot),
      durationMs: Number(r.duration_ms ?? 0),
    }));

    return {
      range,
      generatedAt: new Date(nowMs).toISOString(),
      onlineNow: Number(onlineRow.n ?? 0),
      totals: {
        pv: Number(totalsRow.pv ?? 0),
        uv: Number(totalsRow.uv ?? 0),
        botHits: Number(totalsRow.bot_hits ?? 0),
        apiCalls: Number(totalsRow.api_calls ?? 0),
        componentInspects: Number(totalsRow.inspects ?? 0),
        codeCopies: Number(totalsRow.copies ?? 0),
        avgDurationMs: Math.round(Number(totalsRow.avg_dur ?? 0)),
      },
      today: {
        pv: Number(todayRow.pv ?? 0),
        uv: Number(todayRow.uv ?? 0),
        apiCalls: Number(todayRow.api_calls ?? 0),
      },
      allTime: {
        pv: Number(allTimeRow.pv ?? 0),
        uv: Number(allTimeRow.uv ?? 0),
        apiCalls: Number(allTimeRow.api_calls ?? 0),
      },
      series,
      topPages,
      topComponents,
      topReferrers,
      topUtmSources,
      devices,
      browsers,
      recentActivity,
    };
  }

  public close(): void {
    if (this.closed) return;
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    try {
      this.flush();
    } finally {
      this.closed = true;
      this.db.close();
    }
  }
}
