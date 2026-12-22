import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const SCHEMA_VERSION = 1;
export const nowIso = () => new Date().toISOString();
export const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`;

export interface InitOptions {
  dataDir: string;
}

export class LocalDb {
  readonly db: DatabaseSync;
  readonly dataDir: string;
  readonly dbFile: string;
  private txDepth = 0;

  constructor(options: InitOptions) {
    this.dataDir = options.dataDir;
    mkdirSync(this.dataDir, { recursive: true });
    mkdirSync(join(this.dataDir, 'spaces'), { recursive: true });
    mkdirSync(join(this.dataDir, 'backups'), { recursive: true });
    this.dbFile = join(this.dataDir, 'localdb.sqlite');
    this.db = new DatabaseSync(this.dbFile);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.migrate();
    // Additive only, including existing v1 databases. Do not change the data format.
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_assets_dataset_created ON assets(dataset_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_kb_assets_asset ON kb_assets(asset_id);
      CREATE INDEX IF NOT EXISTS idx_knowledge_bases_dataset ON knowledge_bases(dataset_id);
      CREATE INDEX IF NOT EXISTS idx_jobs_created ON jobs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_jobs_active ON jobs(created_at DESC) WHERE status IN ('queued','running');
      CREATE INDEX IF NOT EXISTS idx_sync_events_created ON sync_events(created_at DESC);
    `);
    this.seed();
  }

  private migrate(): void {
    const version = Number((this.db.prepare('PRAGMA user_version').get() as { user_version?: number })?.user_version ?? 0);
    if (version > SCHEMA_VERSION) throw new Error(`数据格式版本 ${version} 高于插件可读版本 ${SCHEMA_VERSION}，请升级插件后再打开。`);
    if (version === SCHEMA_VERSION) return;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS spaces (
        id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS datasets (
        id TEXT PRIMARY KEY, space_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        type TEXT NOT NULL CHECK(type IN ('file','table')), storage_path TEXT NOT NULL DEFAULT '',
        tags_json TEXT NOT NULL DEFAULT '[]', source_json TEXT NOT NULL DEFAULT '{}',
        auto_sync INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        UNIQUE(space_id, name)
      );
      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, parent_id TEXT, name TEXT NOT NULL,
        created_at TEXT NOT NULL, UNIQUE(dataset_id, parent_id, name)
      );
      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, category_id TEXT, name TEXT NOT NULL,
        ext TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL DEFAULT 0,
        sha256 TEXT NOT NULL DEFAULT '', blob_path TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
        error TEXT NOT NULL DEFAULT '', text_content TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
        meta_json TEXT NOT NULL DEFAULT '{}', tags_json TEXT NOT NULL DEFAULT '[]', version INTEGER NOT NULL DEFAULT 1,
        source_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS asset_versions (
        id TEXT PRIMARY KEY, asset_id TEXT NOT NULL, version INTEGER NOT NULL, sha256 TEXT NOT NULL,
        size INTEGER NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tables (
        id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, name TEXT NOT NULL, sql_name TEXT NOT NULL,
        columns_json TEXT NOT NULL, row_count INTEGER NOT NULL DEFAULT 0, digest TEXT NOT NULL DEFAULT '',
        version INTEGER NOT NULL DEFAULT 1, source_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(dataset_id, name)
      );
      CREATE TABLE IF NOT EXISTS table_versions (
        id TEXT PRIMARY KEY, table_id TEXT NOT NULL, dataset_id TEXT NOT NULL, version INTEGER NOT NULL,
        sql_name TEXT NOT NULL, columns_json TEXT NOT NULL, row_count INTEGER NOT NULL DEFAULT 0,
        digest TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS knowledge_bases (
        id TEXT PRIMARY KEY, space_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        type TEXT NOT NULL CHECK(type IN ('document','data','image','av')),
        scenario TEXT NOT NULL DEFAULT 'basic', dataset_id TEXT, scope_json TEXT NOT NULL DEFAULT '{}',
        chunk_config_json TEXT NOT NULL DEFAULT '{}', vector_config_json TEXT NOT NULL DEFAULT '{}',
        metadata_fields_json TEXT NOT NULL DEFAULT '[]', tags_json TEXT NOT NULL DEFAULT '[]',
        qa_config_json TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'ready', error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(space_id, name)
      );
      CREATE TABLE IF NOT EXISTS kb_assets (
        kb_id TEXT NOT NULL, asset_id TEXT NOT NULL, PRIMARY KEY(kb_id, asset_id)
      );
      CREATE TABLE IF NOT EXISTS chunks (
        rowid INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, kb_id TEXT NOT NULL, dataset_id TEXT NOT NULL,
        asset_id TEXT NOT NULL, chunk_no INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', content TEXT NOT NULL,
        length INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1, manual INTEGER NOT NULL DEFAULT 0,
        source_json TEXT NOT NULL DEFAULT '{}', meta_json TEXT NOT NULL DEFAULT '{}',
        tags_json TEXT NOT NULL DEFAULT '[]', embedding BLOB, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chunks_kb ON chunks(kb_id, enabled);
      CREATE INDEX IF NOT EXISTS idx_chunks_asset ON chunks(asset_id);
      CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(chunk_id UNINDEXED, bigrams, tokenize='unicode61');
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
        progress REAL NOT NULL DEFAULT 0, message TEXT NOT NULL DEFAULT '', payload_json TEXT NOT NULL DEFAULT '{}',
        result_json TEXT NOT NULL DEFAULT '{}', error TEXT NOT NULL DEFAULT '', cancel_requested INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT
      );
      CREATE TABLE IF NOT EXISTS sources (
        id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'custom', transport TEXT NOT NULL,
        config_json TEXT NOT NULL, origin TEXT NOT NULL DEFAULT 'custom', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sync_records (
        id TEXT PRIMARY KEY, source_id TEXT NOT NULL, source_name TEXT NOT NULL, dataset_id TEXT NOT NULL,
        table_name TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'once', policy TEXT NOT NULL DEFAULT 'replace',
        status TEXT NOT NULL DEFAULT 'ready', paused INTEGER NOT NULL DEFAULT 0, disconnected INTEGER NOT NULL DEFAULT 0,
        auto_sync INTEGER NOT NULL DEFAULT 0, interval_seconds INTEGER NOT NULL DEFAULT 900,
        source_rows INTEGER NOT NULL DEFAULT 0, target_rows INTEGER NOT NULL DEFAULT 0, inserted INTEGER NOT NULL DEFAULT 0,
        updated INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0,
        failed INTEGER NOT NULL DEFAULT 0, diff_json TEXT NOT NULL DEFAULT '{}', checkpoint_json TEXT NOT NULL DEFAULT '{}',
        last_success_at TEXT, next_run_at TEXT, error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS import_plans (
        id TEXT PRIMARY KEY, source_id TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sync_events (
        id TEXT PRIMARY KEY, record_id TEXT, source_id TEXT NOT NULL, source_name TEXT NOT NULL, dataset_id TEXT,
        kind TEXT NOT NULL, status TEXT NOT NULL, source_rows INTEGER NOT NULL DEFAULT 0, target_rows INTEGER NOT NULL DEFAULT 0,
        inserted INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0,
        deleted INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, batches INTEGER NOT NULL DEFAULT 0,
        detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
      );
    `);
    this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    this.setMeta('format_version', String(SCHEMA_VERSION));
  }

  private seed(): void {
    const now = nowIso();
    const space = this.db.prepare('SELECT id FROM spaces LIMIT 1').get() as { id?: string } | undefined;
    if (!space?.id) {
      this.db.prepare('INSERT INTO spaces(id,name,description,created_at,updated_at) VALUES (?,?,?,?,?)')
        .run('default', '默认业务空间', '', now, now);
    }
    if (!this.getMeta('created_at')) this.setMeta('created_at', now);
    if (!this.getMeta('install_id')) this.setMeta('install_id', newId('install'));
  }

  getMeta(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value?: string } | undefined;
    return row?.value;
  }

  setMeta(key: string, value: string): void {
    this.db.prepare('INSERT INTO meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  all<T = Record<string, unknown>>(sql: string, ...params: any[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  get<T = Record<string, unknown>>(sql: string, ...params: any[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  run(sql: string, ...params: any[]) {
    return this.db.prepare(sql).run(...params);
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  tx<T>(fn: () => T): T {
    if (this.txDepth > 0) {
      this.db.exec('SAVEPOINT ldb_nested');
      try {
        const result = fn();
        this.db.exec('RELEASE ldb_nested');
        return result;
      } catch (error) {
        this.db.exec('ROLLBACK TO ldb_nested; RELEASE ldb_nested');
        throw error;
      }
    }
    this.db.exec('BEGIN IMMEDIATE');
    this.txDepth++;
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    } finally {
      this.txDepth--;
    }
  }

  blobDir(spaceId: string): string {
    const dir = join(this.dataDir, 'spaces', safeSegment(spaceId), 'blobs');
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    return dir;
  }

  blobFile(spaceId: string, relative: string): string {
    const normalized = relative.replace(/\\/g, '/').replace(/^\/+/, '');
    if (normalized.includes('..')) throw new Error('非法文件路径');
    return join(this.dataDir, 'spaces', safeSegment(spaceId), normalized);
  }

  close(): void {
    try { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* ignore */ }
    this.db.close();
  }
}

export function safeSegment(id: string): string {
  return String(id).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'x';
}

export function quoteIdent(name: string): string {
  return `"${String(name).replace(/"/g, '""')}"`;
}

export function parseJson<T>(text: unknown, fallback: T): T {
  if (typeof text !== 'string' || !text) return fallback;
  try { return JSON.parse(text) as T; } catch { return fallback; }
}

export function clampText(value: unknown, max: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const text = value.trim();
  return text.length > max ? text.slice(0, max) : text;
}

export function uniqueStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of values) {
    if (typeof item !== 'string') continue;
    const value = item.trim();
    if (value && !seen.has(value)) { seen.add(value); result.push(value); }
  }
  return result;
}
