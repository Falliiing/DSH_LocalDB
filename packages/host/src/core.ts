import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, cpSync, rmSync, statSync, unlinkSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { LocalDb, nowIso, newId, parseJson, clampText, uniqueStrings, safeSegment, quoteIdent } from './db.ts';
import { extensionOf, mimeForExt, kindForAsset, parseAssetBuffer, type ColumnDef } from './text.ts';
import type { McpConnectionConfig } from './mcp.ts';

export interface DshServerInfo {
  name: string;
  enabled: boolean;
  connected?: boolean;
  status?: string;
  config?: McpConnectionConfig | null;
  error?: string;
}

export interface EngineOptions {
  dataDir: string;
  version: string;
  demoServerPath: string;
  dshServers?: (namesOnly?: boolean) => Promise<DshServerInfo[]>;
  log?: (message: string) => void;
}

export type JobHandler = (job: JobRow, ctx: JobContext) => Promise<Record<string, unknown> | void>;

export interface JobRow {
  id: string; type: string; title: string; status: string; progress: number; message: string;
  payload_json: string; result_json: string; error: string; cancel_requested: number;
  created_at: string; started_at?: string | null; finished_at?: string | null;
}

export class JobCancelled extends Error { constructor() { super('任务已取消'); this.name = 'JobCancelled'; } }

export class JobContext {
  constructor(private readonly engine: EngineBase, readonly job: JobRow) {}
  progress(value: number, message = ''): void { this.engine.updateJobProgress(this.job.id, value, message); }
  throwIfCancelled(): void {
    const row = this.engine.ldb.get<{ cancel_requested?: number }>('SELECT cancel_requested FROM jobs WHERE id = ?', this.job.id);
    if (row?.cancel_requested) throw new JobCancelled();
  }
  log(message: string): void { this.engine.updateJobMessage(this.job.id, message); }
}

export class EngineBase {
  readonly ldb: LocalDb;
  readonly options: EngineOptions;
  protected readonly jobHandlers = new Map<string, JobHandler>();
  private readonly runningJobs = new Set<string>();
  protected disposed = false;

  constructor(options: EngineOptions) {
    this.options = options;
    this.ldb = new LocalDb({ dataDir: options.dataDir });
    // 上次宿主退出时未完成的任务全部标记失败，避免虚假“运行中”。
    const interrupted = this.ldb.run("UPDATE jobs SET status='failed', error='宿主重启导致任务中断，可点击重试', finished_at=? WHERE status IN ('queued','running')", nowIso());
    this.ldb.run('DELETE FROM import_plans WHERE expires_at < ?', nowIso());
    this.ensureBuiltinSource();
    void interrupted;
  }

  protected ensureBuiltinSource(): void {
    if (this.ldb.getMeta('demo_source_deleted') === '1') return;
    const exists = this.ldb.get<{ id: string }>('SELECT id FROM sources WHERE kind = ? LIMIT 1', 'demo');
    if (exists) return;
    const now = nowIso();
    const config = {
      command: process.execPath,
      args: [this.options.demoServerPath],
      env: { ELECTRON_RUN_AS_NODE: '1' },
      description: '内置演示数据库：orders 10,003 行、products 12 行，以及 2 份可读取资料；真实 stdio MCP 服务，仅只读。',
    };
    this.ldb.run('INSERT OR IGNORE INTO sources(id,name,kind,transport,config_json,origin,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
      'conn_demo_orders', '内置演示订单库（MCP）', 'demo', 'stdio', JSON.stringify(config), 'builtin', now, now);
  }

  registerJob(type: string, handler: JobHandler): void { this.jobHandlers.set(type, handler); }

  close(): void {
    this.disposed = true;
    for (const id of this.runningJobs) this.ldb.run('UPDATE jobs SET cancel_requested = 1 WHERE id = ?', id);
    this.ldb.close();
  }

  /* ---------------------------------- 日志与校验 ---------------------------------- */

  requireSpace(spaceId?: string): string {
    const id = spaceId || 'default';
    const row = this.ldb.get<{ id: string }>('SELECT id FROM spaces WHERE id = ?', id);
    if (!row) throw new Error('业务空间不存在');
    return id;
  }

  requireDataset(id: string): any {
    const row = this.ldb.get<any>('SELECT * FROM datasets WHERE id = ?', id);
    if (!row) throw new Error('数据集不存在或已删除');
    return row;
  }

  requireKb(id: string): any {
    const row = this.ldb.get<any>('SELECT * FROM knowledge_bases WHERE id = ?', id);
    if (!row) throw new Error('知识库不存在或已删除');
    return row;
  }

  requireAsset(id: string): any {
    const row = this.ldb.get<any>('SELECT * FROM assets WHERE id = ?', id);
    if (!row) throw new Error('文件不存在或已删除');
    return row;
  }

  /* ---------------------------------- 空间管理 ---------------------------------- */

  spaceList() {
    return this.ldb.all<any>(`SELECT s.*,
      (SELECT COUNT(*) FROM knowledge_bases WHERE space_id=s.id) AS kbCount,
      (SELECT COUNT(*) FROM datasets WHERE space_id=s.id) AS datasetCount
      FROM spaces s ORDER BY CASE WHEN s.id='default' THEN 0 ELSE 1 END, s.created_at`);
  }

  spaceCreate(params: { name: string; description?: string }) {
    const name = clampText(params.name, 40);
    if (!name) throw new Error('空间名称不能为空');
    if (this.ldb.get('SELECT id FROM spaces WHERE name = ?', name)) throw new Error('空间名称已存在');
    const id = newId('space');
    const now = nowIso();
    this.ldb.run('INSERT INTO spaces(id,name,description,created_at,updated_at) VALUES (?,?,?,?,?)', id, name, clampText(params.description, 200), now, now);
    return this.ldb.get('SELECT * FROM spaces WHERE id = ?', id);
  }

  spaceUpdate(params: { id: string; name?: string; description?: string }) {
    const space = this.ldb.get<any>('SELECT * FROM spaces WHERE id = ?', params.id);
    if (!space) throw new Error('业务空间不存在');
    const name = params.name !== undefined ? clampText(params.name, 40) : space.name;
    if (!name) throw new Error('空间名称不能为空');
    if (name !== space.name && this.ldb.get('SELECT id FROM spaces WHERE name = ? AND id <> ?', name, params.id)) throw new Error('空间名称已存在');
    const now = nowIso();
    this.ldb.run('UPDATE spaces SET name = ?, description = ?, updated_at = ? WHERE id = ?', name, params.description !== undefined ? clampText(params.description, 200) : space.description, now, params.id);
    return this.ldb.get('SELECT * FROM spaces WHERE id = ?', params.id);
  }

  spaceDelete(params: { id: string }) {
    if (params.id === 'default') throw new Error('默认业务空间不可删除');
    const space = this.ldb.get<any>('SELECT * FROM spaces WHERE id = ?', params.id);
    if (!space) throw new Error('业务空间不存在');
    const kbs = this.ldb.all<{ id: string }>('SELECT id FROM knowledge_bases WHERE space_id = ?', params.id);
    for (const kb of kbs) (this as any).deleteKbInternal?.(kb.id);
    const datasets = this.ldb.all<{ id: string }>('SELECT id FROM datasets WHERE space_id = ?', params.id);
    for (const ds of datasets) this.deleteDatasetInternal(ds.id);
    this.ldb.tx(() => {
      this.ldb.run('DELETE FROM spaces WHERE id = ?', params.id);
    });
    try { rmSync(join(this.ldb.dataDir, 'spaces', safeSegment(params.id)), { recursive: true, force: true }); } catch { /* ignore */ }
    return { deleted: true };
  }

  /* ---------------------------------- 任务队列 ---------------------------------- */

  createJob(type: string, title: string, payload: Record<string, unknown> = {}): string {
    const id = newId('job');
    const now = nowIso();
    this.ldb.run('INSERT INTO jobs(id,type,title,status,progress,message,payload_json,result_json,error,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      id, type, title.slice(0, 200), 'queued', 0, '等待执行', JSON.stringify(payload), '{}', '', now);
    setImmediate(() => void this.executeJob(id));
    return id;
  }

  private async executeJob(id: string): Promise<void> {
    if (this.disposed) return;
    const job = this.ldb.get<JobRow>('SELECT * FROM jobs WHERE id = ?', id);
    if (!job || job.status !== 'queued') return;
    const handler = this.jobHandlers.get(job.type);
    if (!handler) {
      this.ldb.run("UPDATE jobs SET status='failed', error=?, finished_at=? WHERE id=?", `没有任务处理器：${job.type}`, nowIso(), id);
      return;
    }
    this.runningJobs.add(id);
    this.ldb.run("UPDATE jobs SET status='running', started_at=?, message='执行中' WHERE id=?", nowIso(), id);
    job.status = 'running';
    const ctx = new JobContext(this, job);
    try {
      const result = await handler(job, ctx);
      this.ldb.run("UPDATE jobs SET status='succeeded', progress=1, message=?, result_json=?, finished_at=? WHERE id=?",
        '已完成', JSON.stringify(result ?? {}), nowIso(), id);
    } catch (error) {
      if (error instanceof JobCancelled) {
        this.ldb.run("UPDATE jobs SET status='cancelled', message='已取消', error='', finished_at=? WHERE id=?", nowIso(), id);
      } else {
        const message = error instanceof Error ? error.message : String(error);
        this.ldb.run("UPDATE jobs SET status='failed', error=?, message='执行失败', finished_at=? WHERE id=?", message.slice(0, 1000), nowIso(), id);
      }
    } finally {
      this.runningJobs.delete(id);
    }
  }

  updateJobProgress(id: string, value: number, message = ''): void {
    const p = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
    this.ldb.run('UPDATE jobs SET progress = ?, message = CASE WHEN ? <> \'\' THEN ? ELSE message END WHERE id = ?', p, message, message, id);
  }

  updateJobMessage(id: string, message: string): void {
    this.ldb.run('UPDATE jobs SET message = ? WHERE id = ?', message.slice(0, 500), id);
  }

  jobToDto(row: JobRow) {
    return {
      id: row.id, type: row.type, title: row.title, status: row.status, progress: row.progress, message: row.message,
      payload: parseJson(row.payload_json, {}), result: parseJson(row.result_json, {}), error: row.error,
      cancelRequested: row.cancel_requested === 1, createdAt: row.created_at, startedAt: row.started_at, finishedAt: row.finished_at,
    };
  }

  jobList(params: { page?: number; pageSize?: number; activeOnly?: boolean; countOnly?: boolean; id?: string } = {}) {
    const pageSize = Math.max(1, Math.min(100, Number(params.pageSize) || 20));
    const page = Math.max(1, Number(params.page) || 1);
    const active = this.ldb.get<{ c: number }>("SELECT COUNT(*) AS c FROM jobs WHERE status IN ('queued','running')")?.c ?? 0;
    const activeClause = "status IN ('queued','running')";
    const filters = [...(params.activeOnly ? [activeClause] : []), ...(params.id ? ['id = ?'] : [])];
    const args = params.id ? [params.id] : [];
    const where = filters.length ? 'WHERE '+filters.join(' AND ') : '';
    const total = params.activeOnly && !params.id ? active
      : this.ldb.get<{ c:number }>(`SELECT COUNT(*) AS c FROM jobs ${where}`, ...args)?.c ?? 0;
    const rows = params.countOnly || !total ? [] : this.ldb.all<JobRow>(`SELECT * FROM jobs ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`, ...args,pageSize,(page-1)*pageSize);
    return { items: rows.map(r => this.jobToDto(r)), total, page, pageSize, active };
  }

  jobCancel(params: { id: string }) {
    const job = this.ldb.get<JobRow>('SELECT * FROM jobs WHERE id = ?', params.id);
    if (!job) throw new Error('任务不存在');
    if (job.status === 'queued') this.ldb.run("UPDATE jobs SET status='cancelled', cancel_requested=1, finished_at=?, message='已取消' WHERE id=?", nowIso(), job.id);
    else if (job.status === 'running') {
      this.ldb.run('UPDATE jobs SET cancel_requested = 1, message = ? WHERE id = ?', '正在取消…', job.id);
      if (!this.jobHandlers.has(job.type) || !this.runningJobs.has(job.id)) this.ldb.run("UPDATE jobs SET status='cancelled', finished_at=?, message='已取消' WHERE id=?", nowIso(), job.id);
    }
    return { ok: true };
  }

  jobRetry(params: { id: string }) {
    const job = this.ldb.get<JobRow>('SELECT * FROM jobs WHERE id = ?', params.id);
    if (!job) throw new Error('任务不存在');
    if (job.status === 'running' || job.status === 'queued') throw new Error('任务仍在执行，无需重试');
    const payload = parseJson<Record<string, unknown>>(job.payload_json, {});
    const newJobId = this.createJob(job.type, job.title, payload);
    return { jobId: newJobId };
  }

  /* ---------------------------------- 数据集管理 ---------------------------------- */

  // Fetch aggregates for just the requested page. Each group stays in its own
  // query so joining files, table rows and KB bindings cannot multiply counts.
  private datasetSummaries(rows: any[]) {
    if (!rows.length) return [];
    const ids = rows.map(r=>r.id);
    const keys = ids.map(()=>'?').join(',');
    const files = new Map(this.ldb.all<any>(`SELECT dataset_id, COUNT(*) AS c, SUM(size) AS bytes,
      SUM(status='pending') AS pending, SUM(status='failed') AS failed, SUM(status='ready') AS ready
      FROM assets WHERE dataset_id IN (${keys}) GROUP BY dataset_id`, ...ids).map(r=>[r.dataset_id,r]));
    const tables = new Map(this.ldb.all<any>(`SELECT dataset_id, COUNT(*) AS c, SUM(row_count) AS rows
      FROM tables WHERE dataset_id IN (${keys}) GROUP BY dataset_id`, ...ids).map(r=>[r.dataset_id,r]));
    const refs = this.ldb.all<any>(`SELECT a.dataset_id, kb.id, kb.name, kb.type FROM assets a
      JOIN kb_assets ka ON ka.asset_id=a.id JOIN knowledge_bases kb ON kb.id=ka.kb_id WHERE a.dataset_id IN (${keys})
      UNION SELECT dataset_id,id,name,type FROM knowledge_bases WHERE dataset_id IN (${keys}) ORDER BY 1,2`,...ids,...ids);
    const byDataset = new Map<string,any[]>();
    for (const {dataset_id,...ref} of refs) {
      let list = byDataset.get(dataset_id);
      if (!list) byDataset.set(dataset_id, list=[]);
      list.push(ref);
    }
    return rows.map(r=>this.datasetView(r,files.get(r.id),tables.get(r.id),byDataset.get(r.id) ?? []));
  }

  datasetSummary(row: any) {
    return this.datasetSummaries([row])[0];
  }

  private datasetView(row: any, fileStats: any, tableStats: any, kbRefs: any[]) {
    const source = parseJson<any>(row.source_json, {});
    const pending = Number(fileStats?.pending ?? 0);
    const failed = Number(fileStats?.failed ?? 0);
    const status = row.type === 'file' ? (pending > 0 ? 'pending' : failed > 0 ? 'partial' : 'ready') : 'ready';
    return {
      id: row.id, spaceId: row.space_id, name: row.name, description: row.description, type: row.type,
      tags: parseJson<string[]>(row.tags_json, []), createdAt: row.created_at, updatedAt: row.updated_at,
      storagePath: row.storage_path, source, autoSync: row.auto_sync === 1,
      counts: {
        files: Number(fileStats?.c ?? 0), rows: Number(tableStats?.rows ?? 0), tables: Number(tableStats?.c ?? 0),
        bytes: Number(fileStats?.bytes ?? 0), ready: Number(fileStats?.ready ?? 0), pending, failed,
      },
      status, kbRefs,
    };
  }

  datasetList(params: { spaceId?: string; type?: string; q?: string; page?: number; pageSize?: number } = {}) {
    const spaceId = this.requireSpace(params.spaceId);
    const pageSize = Math.max(1, Math.min(100, Number(params.pageSize) || 20));
    const page = Math.max(1, Number(params.page) || 1);
    const clauses = ['space_id = ?']; const args: any[] = [spaceId];
    if (params.q?.trim()) { clauses.push('(name LIKE ? ESCAPE \'\\\' OR description LIKE ? ESCAPE \'\\\')'); const like = `%${params.q.trim().replace(/[\\%_]/g, '\\$&')}%`; args.push(like, like); }
    const counts = {all:0,file:0,table:0};
    for (const row of this.ldb.all<{type:'file'|'table';c:number}>(`SELECT type,COUNT(*) AS c FROM datasets WHERE ${clauses.join(' AND ')} GROUP BY type`,...args)) {
      counts[row.type] = row.c;
      counts.all += row.c;
    }
    const type = params.type === 'file' || params.type === 'table' ? params.type : 'all';
    if (type !== 'all') { clauses.push('type = ?'); args.push(type); }
    const where = `WHERE ${clauses.join(' AND ')}`;
    const total = counts[type];
    const rows = this.ldb.all<any>(`SELECT * FROM datasets ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`, ...args, pageSize, (page - 1) * pageSize);
    return { items: this.datasetSummaries(rows), total, page, pageSize, counts };
  }

  datasetGet(params: { id: string }) {
    const row = this.requireDataset(params.id);
    const summary = this.datasetSummary(row);
    const categories = this.ldb.all<any>('SELECT * FROM categories WHERE dataset_id = ? ORDER BY created_at', row.id);
    const assets = this.assetSummaries(row.id, false);
    const tables = this.ldb.all<any>('SELECT * FROM tables WHERE dataset_id = ? ORDER BY created_at', row.id).map(t => ({
      id: t.id, name: t.name, sqlName: t.sql_name, columns: parseJson<ColumnDef[]>(t.columns_json, []), rowCount: t.row_count,
      digest: t.digest, version: t.version, source: parseJson(t.source_json, {}), updatedAt: t.updated_at,
    }));
    return { ...summary, categories, assets, tables };
  }

  datasetCreate(params: { spaceId?: string; name: string; description?: string; type?: string; tags?: string[]; source?: any; autoSync?: boolean }) {
    const spaceId = this.requireSpace(params.spaceId);
    const name = clampText(params.name, 60);
    if (!name) throw new Error('数据集名称不能为空');
    const type = params.type === 'table' ? 'table' : 'file';
    if (this.ldb.get('SELECT id FROM datasets WHERE space_id = ? AND name = ?', spaceId, name)) throw new Error('当前空间已存在同名数据集');
    const id = newId('ds');
    const now = nowIso();
    const storage = `localdb://spaces/${spaceId}/datasets/${id}`;
    this.ldb.run('INSERT INTO datasets(id,space_id,name,description,type,storage_path,tags_json,source_json,auto_sync,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      id, spaceId, name, clampText(params.description, 300), type, storage, JSON.stringify(uniqueStrings(params.tags)), JSON.stringify(params.source ?? {}), params.autoSync ? 1 : 0, now, now);
    if (type === 'file') this.ldb.blobDir(spaceId);
    return this.datasetGet({ id });
  }

  datasetUpdate(params: { id: string; name?: string; description?: string; tags?: string[] }) {
    const row = this.requireDataset(params.id);
    const name = params.name !== undefined ? clampText(params.name, 60) : row.name;
    if (!name) throw new Error('数据集名称不能为空');
    if (name !== row.name && this.ldb.get('SELECT id FROM datasets WHERE space_id = ? AND name = ? AND id <> ?', row.space_id, name, row.id)) throw new Error('当前空间已存在同名数据集');
    this.ldb.run('UPDATE datasets SET name = ?, description = ?, tags_json = ?, updated_at = ? WHERE id = ?',
      name, params.description !== undefined ? clampText(params.description, 300) : row.description,
      params.tags !== undefined ? JSON.stringify(uniqueStrings(params.tags)) : row.tags_json, nowIso(), row.id);
    return this.datasetGet({ id: row.id });
  }

  deleteDatasetInternal(id: string) {
    const dataset = this.requireDataset(id);
    const tables = this.ldb.all<any>('SELECT sql_name FROM tables WHERE dataset_id = ?', id);
    const versions = this.ldb.all<any>('SELECT sql_name FROM table_versions WHERE dataset_id = ?', id);
    for (const name of new Set([...tables, ...versions].map(t => t.sql_name))) {
      try { this.ldb.exec(`DROP TABLE IF EXISTS ${quoteIdent(name)}`); } catch { /* ignore */ }
    }
    const kbIds = this.ldb.all<{ kb_id: string }>('SELECT DISTINCT kb_id FROM kb_assets WHERE asset_id IN (SELECT id FROM assets WHERE dataset_id = ?)', id);
    this.ldb.tx(() => {
      this.deleteChunksWhere('dataset_id = ?', [id]);
      this.ldb.run('DELETE FROM kb_assets WHERE asset_id IN (SELECT id FROM assets WHERE dataset_id = ?)', id);
      this.ldb.run('DELETE FROM asset_versions WHERE asset_id IN (SELECT id FROM assets WHERE dataset_id = ?)', id);
      this.ldb.run('DELETE FROM assets WHERE dataset_id = ?', id);
      this.ldb.run('DELETE FROM categories WHERE dataset_id = ?', id);
      this.ldb.run('DELETE FROM tables WHERE dataset_id = ?', id);
      this.ldb.run('DELETE FROM table_versions WHERE dataset_id = ?', id);
      this.ldb.run('DELETE FROM sync_records WHERE dataset_id = ?', id);
      this.ldb.run('DELETE FROM sync_events WHERE dataset_id = ?', id);
      this.ldb.run('DELETE FROM datasets WHERE id = ?', id);
      for (const kb of kbIds) this.refreshKbStatus(kb.kb_id);
    });
    void dataset;
  }

  datasetDelete(params: { id: string }) {
    const row = this.requireDataset(params.id);
    const summary = this.datasetSummary(row);
    if (summary.kbRefs.length) {
      throw new Error(`数据集正被 ${summary.kbRefs.length} 个知识库引用（${summary.kbRefs.map((k: any) => k.name).join('、')}），请先解除引用或删除对应知识库。`);
    }
    this.deleteDatasetInternal(params.id);
    return { deleted: true };
  }

  categoryCreate(params: { datasetId: string; name: string; parentId?: string | null }) {
    this.requireDataset(params.datasetId);
    const name = clampText(params.name, 40);
    if (!name) throw new Error('类目名称不能为空');
    if (this.ldb.get('SELECT id FROM categories WHERE dataset_id = ? AND name = ? AND IFNULL(parent_id,\'\') = ?', params.datasetId, name, params.parentId ?? '')) throw new Error('同类目下已存在同名类目');
    const id = newId('cat');
    this.ldb.run('INSERT INTO categories(id,dataset_id,parent_id,name,created_at) VALUES (?,?,?,?,?)', id, params.datasetId, null, name, nowIso());
    return this.ldb.get('SELECT * FROM categories WHERE id = ?', id);
  }

  categoryDelete(params: { id: string }) {
    const cat = this.ldb.get<any>('SELECT * FROM categories WHERE id = ?', params.id);
    if (!cat) throw new Error('类目不存在');
    this.ldb.tx(() => {
      this.ldb.run('UPDATE assets SET category_id = NULL WHERE category_id = ?', cat.id);
      this.ldb.run('DELETE FROM categories WHERE id = ?', cat.id);
    });
    return { deleted: true };
  }

  categoryRename(params: { id: string; name: string }) {
    const cat = this.ldb.get<any>('SELECT * FROM categories WHERE id = ?', params.id);
    if (!cat) throw new Error('类目不存在');
    const name = clampText(params.name, 40);
    if (!name) throw new Error('类目名称不能为空');
    this.ldb.run('UPDATE categories SET name = ? WHERE id = ?', name, cat.id);
    return this.ldb.get('SELECT * FROM categories WHERE id = ?', cat.id);
  }

  /* ---------------------------------- 文件资产 ---------------------------------- */

  // Stream asset rows one at a time so large extracted texts do not all have
  // to coexist in JS. SQL COUNT is scoped to this KB when viewing its documents.
  protected assetSummaries(id: string, inKb: boolean) {
    const filter = inKb ? 'JOIN kb_assets ka ON ka.asset_id=a.id WHERE ka.kb_id=?' : 'WHERE a.dataset_id=?';
    const stmt = this.ldb.db.prepare(`SELECT a.*,
      (SELECT COUNT(*) FROM chunks c WHERE c.asset_id=a.id ${inKb?'AND c.kb_id=?':''}) AS chunk_count,
      (SELECT json_group_array(json_object('id',k.id,'name',k.name,'type',k.type)) FROM kb_assets b
       JOIN knowledge_bases k ON k.id=b.kb_id WHERE b.asset_id=a.id) AS kb_refs
      FROM assets a ${filter} ORDER BY a.created_at DESC`);
    const args = inKb ? [id,id] : [id];
    const rows = typeof stmt.iterate==='function' ? stmt.iterate(...args) : stmt.all(...args);
    return Array.from(rows, a=>this.assetSummary(a));
  }

  assetSummary(a: any) {
    const size = Number(a.size ?? 0);
    return {
      id: a.id, datasetId: a.dataset_id, categoryId: a.category_id, name: a.name, ext: a.ext, mime: a.mime, size,
      status: a.status, error: a.error, kind: kindForAsset(a.name), version: a.version,
      description: a.description, meta: parseJson(a.meta_json, {}), tags: parseJson<string[]>(a.tags_json, []),
      source: parseJson(a.source_json, {}), hasText: !!a.text_content, textLength: String(a.text_content ?? '').length,
      createdAt: a.created_at, updatedAt: a.updated_at,
      chunkCount: a.chunk_count ?? this.ldb.get<{ c: number }>('SELECT COUNT(*) AS c FROM chunks WHERE asset_id = ?', a.id)?.c ?? 0,
      kbRefs: a.kb_refs !== undefined ? parseJson<any[]>(a.kb_refs,[]) : this.ldb.all<any>('SELECT kb.id, kb.name, kb.type FROM kb_assets ka JOIN knowledge_bases kb ON kb.id = ka.kb_id WHERE ka.asset_id = ?', a.id),
    };
  }

  uploadAsset(params: { datasetId: string; filename: string; buffer: Buffer; categoryId?: string | null; kbId?: string; description?: string; mime?: string; source?: any }): any {
    const dataset = this.requireDataset(params.datasetId);
    if (dataset.type !== 'file') throw new Error('该数据集是表格数据集，请在“表数据”中导入 CSV/XLSX。');
    const filename = String(params.filename || '未命名文件').split(/[\\/]/).pop()!.slice(0, 200) || '未命名文件';
    const ext = extensionOf(filename);
    const sha = createHash('sha256').update(params.buffer).digest('hex');
    const relative = `blobs/${sha}`;
    const target = this.ldb.blobFile(dataset.space_id, relative);
    mkdirSync(dirname(target), { recursive: true });
    if (!existsSync(target)) writeFileSync(target, params.buffer);
    const now = nowIso();
    const mime = params.mime || mimeForExt(ext);
    const size = params.buffer.byteLength;
    const existing = this.ldb.get<any>('SELECT * FROM assets WHERE dataset_id = ? AND name = ?', dataset.id, filename);
    let assetId: string;
    if (existing) {
      assetId = existing.id;
      const version = existing.sha256 === sha ? existing.version : existing.version + 1;
      this.ldb.run("UPDATE assets SET ext=?,mime=?,size=?,sha256=?,blob_path=?,status='pending',error='',version=?,description=?,category_id=COALESCE(?,category_id),updated_at=? WHERE id=?",
        ext, mime, size, sha, relative, version, params.description ?? existing.description, params.categoryId ?? null, now, assetId);
      if (existing.sha256 !== sha) this.ldb.run('INSERT INTO asset_versions(id,asset_id,version,sha256,size,created_at) VALUES (?,?,?,?,?,?)', newId('ver'), assetId, version, sha, size, now);
    } else {
      assetId = newId('asset');
      this.ldb.run('INSERT INTO assets(id,dataset_id,category_id,name,ext,mime,size,sha256,blob_path,status,error,text_content,description,meta_json,tags_json,version,source_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        assetId, dataset.id, params.categoryId ?? null, filename, ext, mime, size, sha, relative, 'pending', '', '', params.description ?? '', '{}', '[]', 1, JSON.stringify(params.source ?? {}), now, now);
      this.ldb.run('INSERT INTO asset_versions(id,asset_id,version,sha256,size,created_at) VALUES (?,?,?,?,?,?)', newId('ver'), assetId, 1, sha, size, now);
    }
    // 绑定到数据集上的所有知识库，以及显式指定新建的知识库
    const kbs = this.ldb.all<{ kb_id: string }>('SELECT id AS kb_id FROM knowledge_bases WHERE dataset_id = ?', dataset.id);
    if (params.kbId) kbs.push({ kb_id: params.kbId });
    for (const kbId of new Set(kbs.map(k => k.kb_id))) {
      if (!this.ldb.get('SELECT id FROM knowledge_bases WHERE id = ?', kbId)) continue;
      this.ldb.run('INSERT OR IGNORE INTO kb_assets(kb_id,asset_id) VALUES (?,?)', kbId, assetId);
      this.ldb.run("UPDATE knowledge_bases SET status='pending', updated_at=? WHERE id=?", now, kbId);
    }
    this.ldb.run('UPDATE datasets SET updated_at = ? WHERE id = ?', now, dataset.id);
    const asset = this.requireAsset(assetId);
    return { asset: this.assetSummary(asset), autoIndexKbIds: [...new Set(kbs.map(k => k.kb_id))] };
  }

  assetUpdate(params: { id: string; name?: string; description?: string; tags?: string[]; categoryId?: string | null }) {
    const a = this.requireAsset(params.id);
    const name = params.name !== undefined ? clampText(params.name, 200) : a.name;
    if (!name) throw new Error('文件名不能为空');
    let categoryId = a.category_id;
    if (params.categoryId !== undefined) {
      if (params.categoryId) {
        const cat = this.ldb.get<any>('SELECT * FROM categories WHERE id = ? AND dataset_id = ?', params.categoryId, a.dataset_id);
        if (!cat) throw new Error('类目不存在');
      }
      categoryId = params.categoryId || null;
    }
    const description = params.description !== undefined ? clampText(params.description, 4000) : a.description;
    this.ldb.run('UPDATE assets SET name=?, description=?, tags_json=?, category_id=?, updated_at=? WHERE id=?',
      name, description, params.tags !== undefined ? JSON.stringify(uniqueStrings(params.tags)) : a.tags_json, categoryId, nowIso(), a.id);
    return this.assetSummary(this.requireAsset(a.id));
  }

  assetPreview(params: { id: string }) {
    const a = this.requireAsset(params.id);
    let text = String(a.text_content ?? '');
    // 上传后尚未索引的文件也支持即时预览：按需解析文本并缓存（不阻塞、失败时保持为空）
    if (!text) {
      try {
        const dataset = this.requireDataset(a.dataset_id);
        const file = this.ldb.blobFile(dataset.space_id, a.blob_path);
        if (existsSync(file)) {
          const parsed = parseAssetBuffer(a.name, readFileSync(file), a.description || '');
          text = parsed.text || '';
          if (text) this.ldb.run('UPDATE assets SET text_content = ? WHERE id = ?', text, a.id);
        }
      } catch { /* 解析失败留给索引任务报告 */ }
    }
    const chunks = this.ldb.all<any>('SELECT id,kb_id,chunk_no,title,content,length,enabled,meta_json,tags_json,created_at FROM chunks WHERE asset_id = ? ORDER BY kb_id, chunk_no', a.id);
    return {
      asset: this.assetSummary(a),
      text: text.slice(0, 200_000),
      chunks: chunks.map(c => ({ id: c.id, kbId: c.kb_id, chunkNo: c.chunk_no, title: c.title, content: c.content, length: c.length, enabled: c.enabled === 1, meta: parseJson(c.meta_json, {}), tags: parseJson(c.tags_json, []) })),
    };
  }

  assetFile(params: { id: string; download?: boolean }) {
    const a = this.requireAsset(params.id);
    const dataset = this.requireDataset(a.dataset_id);
    const file = this.ldb.blobFile(dataset.space_id, a.blob_path);
    if (!existsSync(file)) throw new Error('文件实体已丢失（blob 不存在）');
    return { buffer: readFileSync(file), mime: a.mime || 'application/octet-stream', filename: a.name, download: !!params.download };
  }

  assetDelete(params: { id: string }) {
    const a = this.requireAsset(params.id);
    const dataset = this.requireDataset(a.dataset_id);
    const kbs = this.ldb.all<{ kb_id: string }>('SELECT kb_id FROM kb_assets WHERE asset_id = ?', a.id);
    this.ldb.tx(() => {
      this.deleteChunksWhere('asset_id = ?', [a.id]);
      this.ldb.run('DELETE FROM kb_assets WHERE asset_id = ?', a.id);
      this.ldb.run('DELETE FROM asset_versions WHERE asset_id = ?', a.id);
      this.ldb.run('DELETE FROM assets WHERE id = ?', a.id);
      for (const k of kbs) this.refreshKbStatus(k.kb_id);
      this.ldb.run('UPDATE datasets SET updated_at = ? WHERE id = ?', nowIso(), a.dataset_id);
    });
    // 清理孤立 blob
    if (a.blob_path && !this.ldb.get('SELECT id FROM assets WHERE blob_path = ? LIMIT 1', a.blob_path)) {
      try { unlinkSync(this.ldb.blobFile(dataset.space_id, a.blob_path)); } catch { /* ignore */ }
    }
    return { deleted: true };
  }

  assetRetry(params: { id: string }) {
    const a = this.requireAsset(params.id);
    this.ldb.run("UPDATE assets SET status='pending', error='', updated_at=? WHERE id=?", nowIso(), a.id);
    const kbs = this.ldb.all<{ kb_id: string }>('SELECT kb_id FROM kb_assets WHERE asset_id = ?', a.id);
    for (const k of kbs) this.ldb.run("UPDATE knowledge_bases SET status='pending' WHERE id=?", k.kb_id);
    return { ok: true, kbIds: kbs.map(k => k.kb_id) };
  }

  /* ---------------------------------- 切片与 FTS 清理 ---------------------------------- */

  deleteChunksWhere(where: string, params: any[]): void {
    const rows = this.ldb.all<{ rowid: number; id: string }>(`SELECT rowid, id FROM chunks WHERE ${where}`, ...params);
    for (const r of rows) {
      try { this.ldb.run('DELETE FROM chunks_fts WHERE chunk_id = ?', r.id); } catch { /* ignore */ }
      this.ldb.run('DELETE FROM chunks WHERE id = ?', r.id);
    }
  }

  refreshKbStatus(kbId: string): void {
    const kb = this.ldb.get<any>('SELECT * FROM knowledge_bases WHERE id = ?', kbId);
    if (!kb) return;
    const stats = this.ldb.get<any>("SELECT COUNT(*) AS total, SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending, SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed FROM assets WHERE id IN (SELECT asset_id FROM kb_assets WHERE kb_id = ?)", kbId);
    const pending = Number(stats?.pending ?? 0);
    const failed = Number(stats?.failed ?? 0);
    const total = Number(stats?.total ?? 0);
    const status = total === 0 ? 'empty' : pending > 0 ? 'pending' : failed > 0 ? (failed === total ? 'failed' : 'partial') : 'ready';
    this.ldb.run('UPDATE knowledge_bases SET status = ?, updated_at = ? WHERE id = ?', status, nowIso(), kbId);
  }

  /* ---------------------------------- 系统信息与备份 ---------------------------------- */

  systemInfo() {
    const file = this.ldb.dbFile;
    const dbSize = existsSync(file) ? statSync(file).size : 0;
    let blobBytes = 0, blobFiles = 0;
    const walk = (dir: string) => {
      if (!existsSync(dir)) return;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name);
        if (entry.isDirectory()) walk(p);
        else { blobFiles++; try { blobBytes += statSync(p).size; } catch { /* ignore */ } }
      }
    };
    walk(join(this.ldb.dataDir, 'spaces'));
    return {
      version: this.options.version,
      formatVersion: this.ldb.getMeta('format_version'),
      installId: this.ldb.getMeta('install_id'),
      dataDir: this.ldb.dataDir,
      dbFile: file, dbBytes: dbSize, blobBytes, blobFiles,
      node: process.versions.node, sqlite: process.versions.sqlite,
      platform: process.platform, arch: process.arch,
      counts: {
        spaces: this.ldb.get<{ c: number }>('SELECT COUNT(*) AS c FROM spaces')?.c ?? 0,
        datasets: this.ldb.get<{ c: number }>('SELECT COUNT(*) AS c FROM datasets')?.c ?? 0,
        assets: this.ldb.get<{ c: number }>('SELECT COUNT(*) AS c FROM assets')?.c ?? 0,
        knowledgeBases: this.ldb.get<{ c: number }>('SELECT COUNT(*) AS c FROM knowledge_bases')?.c ?? 0,
        chunks: this.ldb.get<{ c: number }>('SELECT COUNT(*) AS c FROM chunks')?.c ?? 0,
        tables: this.ldb.get<{ c: number }>('SELECT COUNT(*) AS c FROM tables')?.c ?? 0,
        importJobs: this.ldb.get<{ c: number }>('SELECT COUNT(*) AS c FROM sync_events')?.c ?? 0,
      },
      embeddingModel: 'localdb-hash-ngram-v1（384 维，本地确定性向量）',
      createdAt: this.ldb.getMeta('created_at'),
    };
  }

  backupCreate() {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = join(this.ldb.dataDir, 'backups', `backup-${stamp}`);
    mkdirSync(dir, { recursive: true });
    const dbCopy = join(dir, 'localdb.sqlite');
    this.ldb.exec(`VACUUM INTO '${dbCopy.replace(/'/g, "''")}'`);
    const spacesDir = join(this.ldb.dataDir, 'spaces');
    if (existsSync(spacesDir)) cpSync(spacesDir, join(dir, 'spaces'), { recursive: true });
    const manifest = {
      id: `backup-${stamp}`, createdAt: nowIso(), version: this.options.version,
      formatVersion: this.ldb.getMeta('format_version'), includes: ['localdb.sqlite', 'spaces/'],
      restoreHint: '退出 DSH 后，将备份目录中的 localdb.sqlite 与 spaces/ 覆盖到数据目录即可完整恢复。',
    };
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    return manifest;
  }

  backupList() {
    const root = join(this.ldb.dataDir, 'backups');
    if (!existsSync(root)) return [];
    const items: any[] = [];
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifestFile = join(root, entry.name, 'manifest.json');
      if (!existsSync(manifestFile)) continue;
      try { items.push(parseJson<any>(readFileSync(manifestFile, 'utf8'), { id: entry.name })); } catch { /* ignore */ }
    }
    return items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  bootstrap() {
    const spaceId = 'default';
    const spaces = this.spaceList();
    const space = spaces.find(s=>s.id===spaceId);
    return {
      version: this.options.version,
      spaces,
      defaultSpaceId: space ? spaceId : (spaces[0]?.id ?? 'default'),
      kbCount: space?.kbCount ?? 0,
      datasetCount: space?.datasetCount ?? 0,
      activeJobs: this.ldb.get<{ c: number }>("SELECT COUNT(*) AS c FROM jobs WHERE status IN ('queued','running')")?.c ?? 0,
      dataDir: this.ldb.dataDir,
    };
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
