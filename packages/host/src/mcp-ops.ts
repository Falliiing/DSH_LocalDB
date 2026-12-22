import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TableEngine } from './tables.ts';
import { nowIso, newId, parseJson, clampText, uniqueStrings } from './db.ts';
import {
  McpClient, McpError, type McpCapabilities, type McpConnectionConfig, type McpTool, type McpResource,
  inferCapabilities, buildToolArgs, normalizeToolResult, normalizeTableList, normalizeRowsPayload, columnsFromRows,
  quoteSqlIdent, pickTool, type NormalizedToolResult,
} from './mcp.ts';
import type { DshServerInfo, JobContext, JobRow } from './core.ts';
import type { ColumnDef } from './text.ts';
import { uniqueHeaders, extensionOf, mimeForExt, kindForAsset } from './text.ts';
import type { TableWriteResult } from './tables.ts';

interface StoredSourceRow {
  id: string; name: string; kind: string; transport: string; config_json: string; origin: string;
  created_at: string; updated_at: string;
}

interface ConnectionDto {
  id: string; name: string; origin: string; kind: string; enabled: boolean; transport: string;
  config: McpConnectionConfig | null; description: string; status: string; statusText: string;
  canDelete: boolean; editable: boolean; managedByDsh: boolean; dshStatus?: string; dshError?: string;
  probe: any; syncCount: number;
}

interface PlanItem {
  key: string; kind: 'table' | 'resource'; name: string; uri?: string; tableName?: string;
  columns?: ColumnDef[]; rowCount?: number; sizeBytes?: number; previewColumns?: string[];
  previewRows?: Array<Record<string, unknown>>; previewText?: string; mimeType?: string; warnings?: string[];
}

interface ImportPlan {
  id: string; sourceId: string; sourceName: string; serverInfo: any; protocolVersion?: string;
  createdAt: string; expiresAt: string; capabilities: { tools: string[]; resources: number; listTables?: string; describeTable?: string; readQuery?: string; warnings: string[] };
  items: PlanItem[]; toolList: McpTool[]; resourceList: McpResource[];
}

const BATCH_SIZE = 1000;
const MAX_PREVIEW_PAGES = 600;

function mapSqlType(type: unknown): ColumnDef['type'] {
  const t = String(type ?? '').toLowerCase();
  if (/int|serial|year|tinyint|smallint|bigint/.test(t)) return 'integer';
  if (/real|float|double|decimal|numeric|number|money/.test(t)) return 'real';
  if (/bool/.test(t)) return 'boolean';
  if (/date|time/.test(t)) return 'datetime';
  return 'text';
}

function sha256Hex(text: string): string {
  // 延迟加载避免与 core 的 createHash 重复；同步导入即可
  const { createHash } = requireCrypto();
  return createHash('sha256').update(text).digest('hex');
}
import { createHash } from 'node:crypto';
function requireCrypto() { return { createHash }; }

function statusForProbe(ok: boolean, error?: string): { status: string; text: string } {
  if (ok) return { status: 'connected', text: '可用' };
  const msg = error || '连接失败';
  if (/401|403|unauthor|forbidden|auth|token|credential|login|登录|授权|凭据/i.test(msg)) return { status: 'needs_auth', text: '需要授权' };
  return { status: 'unreachable', text: '不可达' };
}

export class McpEngine extends TableEngine {
  constructor(options: ConstructorParameters<typeof TableEngine>[0]) {
    super(options);
    this.registerJob('takeover', (job, ctx) => this.handleTakeoverJob(job, ctx));
  }

  /* ---------------------------------- 连接列表与发现 ---------------------------------- */

  private async discoveredDsh(): Promise<DshServerInfo[]> {
    try { return (await this.options.dshServers?.()) ?? []; } catch { return []; }
  }

  private storedSources(): StoredSourceRow[] {
    return this.ldb.all<StoredSourceRow>('SELECT * FROM sources ORDER BY CASE WHEN kind = \'demo\' THEN 0 ELSE 1 END, created_at');
  }

  private readProbe(id: string) {
    return parseJson<any>(this.ldb.getMeta(`probe:${id}`), null);
  }

  private writeProbe(id: string, probe: any): void {
    this.ldb.setMeta(`probe:${id}`, JSON.stringify({ ...probe, at: nowIso() }));
  }

  private sourceToConfig(row: StoredSourceRow): McpConnectionConfig {
    const config = parseJson<any>(row.config_json, {});
    return {
      id: row.id, name: row.name, transport: row.transport === 'streamable-http' ? 'streamable-http' : 'stdio',
      command: config.command, args: Array.isArray(config.args) ? config.args : [], env: config.env ?? {}, cwd: config.cwd,
      url: config.url, headers: config.headers ?? {}, kind: row.kind, origin: row.origin, enabled: true,
    };
  }

  private async allConnections(): Promise<ConnectionDto[]> {
    const result: ConnectionDto[] = [];
    const syncCounts = new Map<string, number>();
    for (const r of this.ldb.all<{ source_id: string; c: number }>('SELECT source_id, COUNT(*) AS c FROM sync_records WHERE disconnected = 0 GROUP BY source_id')) syncCounts.set(r.source_id, r.c);
    for (const row of this.storedSources()) {
      const config = parseJson<any>(row.config_json, {});
      const enabled = config.enabled !== false;
      const probe = this.readProbe(row.id);
      const st = probe ? statusForProbe(probe.ok === true, probe.error) : { status: 'untested', text: '未检测' };
      result.push({
        id: row.id, name: row.name, origin: row.origin, kind: row.kind, enabled, transport: row.transport,
        config: { ...this.sourceToConfig(row), enabled }, description: String(config.description ?? ''),
        status: enabled ? st.status : 'disabled', statusText: enabled ? st.text : '已停用',
        canDelete: true, editable: row.kind !== 'demo', managedByDsh: false, probe,
        syncCount: syncCounts.get(row.id) ?? 0,
      });
    }
    for (const d of await this.discoveredDsh()) {
      const id = `dsh:${d.name}`;
      const probe = this.readProbe(id);
      const enabled = d.enabled !== false;
      let status = 'untested', statusText = '未检测';
      if (d.connected) { status = 'connected'; statusText = 'DSH 已连接'; }
      else if (d.status && /auth|credential|login|授权/i.test(d.status)) { status = 'needs_auth'; statusText = '需要授权'; }
      else if (d.error) { status = 'unreachable'; statusText = '连接异常'; }
      else if (!enabled) { status = 'disabled'; statusText = '已在 DSH 停用'; }
      else if (d.config) { status = 'untested'; statusText = '待检测（DSH 未连接）'; }
      else { status = 'needs_auth'; statusText = '缺少连接配置或凭据'; }
      if (probe && status !== 'disabled') {
        if (probe.ok) { status = 'connected'; statusText = '可用'; }
        else if (status === 'untested') { const p = statusForProbe(false, probe.error); status = p.status; statusText = p.text; }
      }
      result.push({
        id, name: d.name, origin: 'dsh', kind: 'dsh-mcp', enabled, transport: d.config?.transport ?? 'unknown',
        config: enabled && d.config ? { ...d.config, id, name: d.name, enabled: true } : null,
        description: '来自 DSH 的 MCP 服务器配置；本插件只读取其连接配置，不修改 DSH 设置。',
        status, statusText, canDelete: false, editable: false, managedByDsh: true, dshStatus: d.status, dshError: d.error, probe,
        syncCount: syncCounts.get(id) ?? 0,
      });
    }
    return result;
  }

  async mcpConnections() {
    const connections = await this.allConnections();
    return {
      connections,
      summary: {
        total: connections.length,
        available: connections.filter(c => c.status === 'connected').length,
        dsh: connections.filter(c => c.origin === 'dsh').length,
        custom: connections.filter(c => c.origin !== 'dsh').length,
      },
    };
  }

  async mcpCounts(params: {spaceId?:string} = {}) {
    // Badges require counts only. Never resolve credential templates, ship
    // connection configs or parse the latest 30 event payloads for a badge.
    const spaceId=params.spaceId;
    const custom=this.ldb.get<{c:number}>('SELECT COUNT(*) AS c FROM sources')?.c ?? 0;
    const records=spaceId
      ? this.ldb.get<{c:number}>('SELECT COUNT(*) AS c FROM sync_records sr JOIN datasets d ON d.id=sr.dataset_id WHERE d.space_id=?',spaceId)?.c
      : this.ldb.get<{c:number}>('SELECT COUNT(*) AS c FROM sync_records')?.c;
    let discovered=0;
    try { discovered=(await this.options.dshServers?.(true))?.length ?? 0; } catch { /* No discovery service on older hosts */ }
    return {connections:custom+discovered,records:records??0};
  }

  async resolveConnection(sourceId: string): Promise<{ config: McpConnectionConfig; name: string; origin: string; source?: StoredSourceRow }> {
    const stored = this.ldb.get<StoredSourceRow>('SELECT * FROM sources WHERE id = ?', sourceId);
    if (stored) {
      const config = this.sourceToConfig(stored);
      const raw = parseJson<any>(stored.config_json, {});
      if (raw.enabled === false) throw new McpError(`连接“${stored.name}”已停用`);
      if (!config.command && !config.url) throw new McpError(`连接“${stored.name}”缺少 command 或 url 配置`);
      return { config, name: stored.name, origin: stored.origin, source: stored };
    }
    if (sourceId.startsWith('dsh:')) {
      const name = sourceId.slice(4);
      const d = (await this.discoveredDsh()).find(s => s.name === name);
      if (!d) throw new McpError(`DSH 中未找到 MCP 服务器“${name}”，它可能已被移除或重命名`);
      if (d.enabled === false) throw new McpError(`DSH 中的 MCP 服务器“${name}”已停用`);
      if (d.error) throw new McpError(`DSH 中“${name}”当前异常：${d.error}`);
      if (!d.config) throw new McpError(`DSH 中“${name}”尚未就绪或缺少本插件可读取的连接参数，请先在 DSH 中完成登录/授权，或在本页添加一条自定义连接。`);
      return { config: { ...d.config, id: sourceId, name, enabled: true }, name, origin: 'dsh' };
    }
    throw new McpError('未找到该 MCP 连接');
  }

  /* ---------------------------------- 自定义连接管理 ---------------------------------- */

  async mcpConnectionSave(params: any) {
    const name = clampText(params.name, 60);
    if (!name) throw new Error('连接名称不能为空');
    const transport = params.transport === 'streamable-http' ? 'streamable-http' : 'stdio';
    let config: any;
    if (transport === 'stdio') {
      const command = clampText(params.command, 500);
      if (!command) throw new Error('请填写启动命令（command）');
      const args = Array.isArray(params.args)
        ? params.args.map(String)
        : String(params.argsText ?? params.args ?? '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const env: Record<string, string> = {};
      if (params.env && typeof params.env === 'object' && !Array.isArray(params.env)) for (const [k, v] of Object.entries(params.env)) if (k) env[k] = String(v);
      config = { command, args, env, ...(params.cwd ? { cwd: String(params.cwd) } : {}), description: clampText(params.description, 300), enabled: params.enabled !== false };
    } else {
      const rawUrl = clampText(params.url, 1000);
      let url: URL;
      try { url = new URL(rawUrl); } catch { throw new Error('URL 格式无效'); }
      if (!/^https?:$/.test(url.protocol)) throw new Error('URL 仅支持 http/https');
      const headers: Record<string, string> = {};
      if (params.headers && typeof params.headers === 'object' && !Array.isArray(params.headers)) for (const [k, v] of Object.entries(params.headers)) if (k) headers[k] = String(v);
      config = { url: url.toString(), headers, description: clampText(params.description, 300), enabled: params.enabled !== false };
    }
    let id = typeof params.id === 'string' && params.id ? params.id : '';
    if (id) {
      const existing = this.ldb.get<StoredSourceRow>('SELECT * FROM sources WHERE id = ?', id);
      if (!existing) throw new Error('要修改的连接不存在；DSH 内置连接请到 DSH 设置中修改');
      if (existing.kind === 'demo') throw new Error('内置演示连接不可修改');
      if (this.ldb.get('SELECT id FROM sources WHERE name = ? AND id <> ?', name, id)) throw new Error('连接名称已存在');
      this.ldb.run('UPDATE sources SET name=?, transport=?, config_json=?, updated_at=? WHERE id=?', name, transport, JSON.stringify(config), nowIso(), id);
      this.ldb.run('DELETE FROM meta WHERE key = ?', `probe:${id}`);
    } else {
      if (this.ldb.get('SELECT id FROM sources WHERE name = ?', name)) throw new Error('连接名称已存在（DSH 中同名服务器请用不同名称）');
      id = newId('src');
      const now = nowIso();
      this.ldb.run('INSERT INTO sources(id,name,kind,transport,config_json,origin,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)', id, name, 'custom', transport, JSON.stringify(config), 'custom', now, now);
    }
    const test = params.test === false ? null : await this.mcpTest({ id }).catch(error => ({ ok: false, error: error instanceof Error ? error.message : String(error) }));
    return { id, test };
  }

  mcpConnectionDelete(params: { id: string }) {
    const row = this.ldb.get<StoredSourceRow>('SELECT * FROM sources WHERE id = ?', params.id);
    if (!row) {
      if (params.id.startsWith('dsh:')) throw new Error('DSH 中的 MCP 服务器请在 DSH 设置中停用或删除');
      throw new Error('连接不存在');
    }
    this.ldb.run('DELETE FROM sources WHERE id = ?', row.id);
    this.ldb.run('DELETE FROM meta WHERE key = ?', `probe:${row.id}`);
    if (row.kind === 'demo') this.ldb.setMeta('demo_source_deleted', '1');
    return { deleted: true, keptDatasets: this.ldb.get<{ c: number }>('SELECT COUNT(*) AS c FROM datasets WHERE json_extract(source_json, \'$.mcp.sourceId\') = ?', row.id)?.c ?? 0 };
  }

  mcpConnectionToggle(params: { id: string; enabled: boolean }) {
    const row = this.ldb.get<StoredSourceRow>('SELECT * FROM sources WHERE id = ?', params.id);
    if (!row) throw new Error('只能停用本插件添加的连接；DSH 连接请到 DSH 设置中管理');
    if (row.kind === 'demo') throw new Error('内置演示连接不可停用，可直接删除');
    const config = parseJson<any>(row.config_json, {});
    config.enabled = params.enabled !== false;
    this.ldb.run('UPDATE sources SET config_json=?, updated_at=? WHERE id=?', JSON.stringify(config), nowIso(), row.id);
    return { ok: true, enabled: config.enabled };
  }

  /* ---------------------------------- 连接检测与能力探测 ---------------------------------- */

  private async callNorm(client: McpClient, tool: McpTool, hints: Record<string, unknown> = {}, timeoutMs?: number): Promise<NormalizedToolResult> {
    const raw = await client.callTool(tool.name, buildToolArgs(tool, hints), timeoutMs);
    const norm = normalizeToolResult(raw);
    if (norm.isError) throw new McpError(norm.text || `工具 ${tool.name} 返回错误`);
    return norm;
  }

  private async probeWithClient(client: McpClient) {
    const tools = await client.listTools();
    const { resources, templates } = await client.listResources();
    const caps = inferCapabilities(tools, resources, templates);
    return { tools, resources, templates, caps };
  }

  async mcpTest(params: { id: string }) {
    const conn = await this.resolveConnection(params.id);
    const client = await McpClient.connect(conn.config, { timeoutMs: 12_000 });
    try {
      const { tools, resources, caps } = await this.probeWithClient(client);
      const probe = {
        ok: true, serverInfo: client.serverInfo, protocolVersion: client.protocolVersion,
        toolCount: tools.length, resourceCount: resources.length,
        capabilities: { listTables: caps.listTables?.name ?? null, describeTable: caps.describeTable?.name ?? null, readQuery: caps.readQuery?.name ?? null, resources: caps.resourceCount, warnings: caps.warnings },
      };
      this.writeProbe(params.id, probe);
      return probe;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const probe = { ok: false, error: message };
      this.writeProbe(params.id, probe);
      throw error;
    } finally { await client.close(); }
  }

  async mcpInspect(params: { id: string }) {
    const conn = await this.resolveConnection(params.id);
    const client = await McpClient.connect(conn.config, { timeoutMs: 15_000 });
    try {
      const { tools, resources, templates, caps } = await this.probeWithClient(client);
      this.writeProbe(params.id, {
        ok: true, serverInfo: client.serverInfo, protocolVersion: client.protocolVersion, toolCount: tools.length, resourceCount: resources.length,
        capabilities: { listTables: caps.listTables?.name ?? null, describeTable: caps.describeTable?.name ?? null, readQuery: caps.readQuery?.name ?? null, resources: caps.resourceCount, warnings: caps.warnings },
      });
      return {
        id: params.id, name: conn.name, serverInfo: client.serverInfo, protocolVersion: client.protocolVersion,
        tools: tools.map(t => ({ name: t.name, description: t.description ?? '', hasSchema: !!t.inputSchema })),
        resources: resources.map(r => ({ uri: r.uri, name: r.name ?? '', description: r.description ?? '', mimeType: r.mimeType ?? '' })),
        resourceTemplates: templates.map(r => ({ uriTemplate: r.uri, name: r.name ?? '', description: r.description ?? '' })),
        capabilities: {
          listTables: caps.listTables?.name ?? null, describeTable: caps.describeTable?.name ?? null, readQuery: caps.readQuery?.name ?? null,
          resourceCount: caps.resourceCount, canTakeoverTables: !!(caps.listTables && caps.readQuery), warnings: caps.warnings,
        },
      };
    } finally { await client.close(); }
  }

  /* ---------------------------------- 接手计划 ---------------------------------- */

  private async describeTable(client: McpClient, caps: McpCapabilities, table: string, previewRows: Array<Record<string, unknown>>, previewCols: string[]): Promise<ColumnDef[]> {
    const described = new Map<string, { type?: string; primaryKey?: boolean; description?: string }>();
    if (caps.describeTable) {
      try {
        const norm = await this.callNorm(client, caps.describeTable, { table });
        let data = norm.data;
        if (data === undefined) data = { };
        const cols = data?.columns ?? data?.fields ?? data?.schema ?? data?.table?.columns ?? (Array.isArray(data) ? data : undefined);
        if (Array.isArray(cols)) {
          for (const raw of cols) {
            if (typeof raw === 'string') described.set(raw, {});
            else if (raw && typeof raw === 'object') {
              const name = raw.name ?? raw.column ?? raw.field ?? raw.column_name ?? raw.Field;
              if (!name) continue;
              const pk = raw.primaryKey === true || raw.pk === true || raw.key === 'PRI' || raw.primary_key === true;
              described.set(String(name), { type: String(raw.type ?? raw.dataType ?? raw.data_type ?? raw.Type ?? ''), primaryKey: pk, description: raw.description ?? raw.comment });
            }
          }
        } else if (data && typeof data === 'object' && !Array.isArray(data)) {
          for (const [k, v] of Object.entries(data)) {
            if (v && typeof v === 'object' && ('type' in (v as any) || 'dataType' in (v as any))) {
              described.set(k, { type: String((v as any).type ?? (v as any).dataType ?? ''), primaryKey: (v as any).primaryKey === true, description: (v as any).description });
            }
          }
        }
      } catch { /* 结构工具失败时退回行样本推断 */ }
    }
    const inferred = columnsFromRows([...new Set([...described.keys(), ...previewCols])], previewRows);
    return inferred.map(c => ({
      name: c.name, type: described.get(c.name)?.type ? mapSqlType(described.get(c.name)!.type) : c.type,
      ...(described.get(c.name)?.primaryKey ? { primaryKey: true } : {}),
      ...(described.get(c.name)?.description ? { description: String(described.get(c.name)!.description).slice(0, 200) } : {}),
    }));
  }

  private extractCount(norm: NormalizedToolResult): number | null {
    const payload = normalizeRowsPayload(norm.data, norm.text);
    const row = payload.rows[0];
    if (!row) return null;
    for (const key of Object.keys(row)) {
      if (/count|cnt|total|rows?|数量|行数/i.test(key) || Object.keys(row).length === 1) {
        const n = Number(row[key]);
        if (Number.isFinite(n)) return n;
      }
    }
    for (const v of Object.values(row)) {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
    return null;
  }

  async mcpPlan(params: { sourceId: string }) {
    const conn = await this.resolveConnection(params.sourceId);
    const client = await McpClient.connect(conn.config, { timeoutMs: 12_000 });
    try {
      const { tools, resources, caps } = await this.probeWithClient(client);
      const items: PlanItem[] = [];
      const warnings: string[] = [...caps.warnings];
      if (caps.listTables) {
        let tableNames: string[] = [];
        try {
          const norm = await this.callNorm(client, caps.listTables, {});
          tableNames = normalizeTableList(norm.data, norm.text);
        } catch (error) {
          warnings.push(`枚举数据表失败：${error instanceof Error ? error.message : String(error)}`);
        }
        for (const table of tableNames.slice(0, 80)) {
          try {
            let previewCols: string[] = [];
            let previewRows: Array<Record<string, unknown>> = [];
            let rowCount: number | null = null;
            if (caps.readQuery) {
              try {
                const countNorm = await this.callNorm(client, caps.readQuery, { sql: `SELECT COUNT(*) AS __count FROM ${quoteSqlIdent(table)}`, limit: 10 });
                rowCount = this.extractCount(countNorm);
              } catch { /* ignore count error, preview may reveal */ }
              try {
                const previewNorm = await this.callNorm(client, caps.readQuery, { sql: `SELECT * FROM ${quoteSqlIdent(table)} LIMIT 5`, limit: 5 });
                const payload = normalizeRowsPayload(previewNorm.data, previewNorm.text);
                previewCols = payload.columns; previewRows = payload.rows.slice(0, 5);
              } catch { /* ignore preview error */ }
            }
            const columns = await this.describeTable(client, caps, table, previewRows, previewCols);
            if (!columns.length) {
              items.push({ key: `table:${table}`, kind: 'table', name: table, tableName: table, columns: [], rowCount: rowCount ?? undefined, warnings: ['无法读取字段信息，可能需要人工确认读取工具参数'] });
              continue;
            }
            items.push({
              key: `table:${table}`, kind: 'table', name: table, tableName: table, columns,
              rowCount: rowCount ?? undefined, sizeBytes: JSON.stringify(previewRows).length * Math.max(1, rowCount ?? 1) > 0 ? Math.round(JSON.stringify(previewRows).length * Math.max(1, (rowCount ?? previewRows.length) / Math.max(1, previewRows.length))) : undefined,
              previewColumns: previewCols.length ? previewCols : columns.map(c => c.name), previewRows: previewRows.slice(0, 5),
            });
          } catch (error) {
            items.push({ key: `table:${table}`, kind: 'table', name: table, tableName: table, columns: [], warnings: [`预览失败：${error instanceof Error ? error.message : String(error)}`] });
          }
        }
      }
      for (const r of resources.slice(0, 100)) {
        let previewText = '';
        let sizeBytes: number | undefined;
        try {
          const res = await client.readResource(r.uri);
          const contents = res?.contents ?? [];
          const first = contents[0];
          if (first?.text) { previewText = String(first.text).slice(0, 600); sizeBytes = Buffer.byteLength(String(first.text), 'utf8'); }
          else if (first?.blob) { sizeBytes = Math.floor(String(first.blob).length * 0.75); previewText = '（二进制资源，将在接手时保存为文件）'; }
        } catch (error) {
          previewText = `预览失败：${error instanceof Error ? error.message : String(error)}`;
        }
        items.push({
          key: `resource:${r.uri}`, kind: 'resource', name: r.name || r.uri, uri: r.uri, mimeType: r.mimeType || 'application/octet-stream',
          sizeBytes, previewText, warnings: [],
        });
      }
      const plan: ImportPlan = {
        id: newId('plan'), sourceId: params.sourceId, sourceName: conn.name, serverInfo: client.serverInfo,
        protocolVersion: client.protocolVersion, createdAt: nowIso(), expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        capabilities: {
          tools: tools.map(t => t.name), resources: resources.length,
          listTables: caps.listTables?.name, describeTable: caps.describeTable?.name, readQuery: caps.readQuery?.name,
          warnings: [...new Set(warnings)],
        },
        items, toolList: tools, resourceList: resources,
      };
      this.ldb.run('INSERT INTO import_plans(id,source_id,payload_json,created_at,expires_at) VALUES (?,?,?,?,?)',
        plan.id, plan.sourceId, JSON.stringify(plan), plan.createdAt, plan.expiresAt);
      this.writeProbe(params.sourceId, { ok: true, serverInfo: client.serverInfo, protocolVersion: client.protocolVersion, toolCount: tools.length, resourceCount: resources.length });
      return plan;
    } finally { await client.close(); }
  }

  /* ---------------------------------- 接手导入任务 ---------------------------------- */

  async mcpTakeover(params: any) {
    const sourceId = String(params.sourceId ?? '');
    if (!sourceId) throw new Error('请选择 MCP 连接');
    const mode = ['once', 'sync', 'connect'].includes(params.mode) ? params.mode : 'once';
    const selectionKeys: string[] = uniqueStrings(params.selectionKeys ?? params.items ?? []);
    const spaceId = this.requireSpace(params.spaceId);
    await this.resolveConnection(sourceId);
    if (mode === 'connect' || selectionKeys.length === 0) {
      await this.mcpTest({ id: sourceId });
      return { mode: 'connect', connected: true, message: '已完成能力检测，未复制任何数据。' };
    }
    const planId = typeof params.planId === 'string' ? params.planId : '';
    const planRow = planId ? this.ldb.get<any>('SELECT * FROM import_plans WHERE id = ?', planId) : undefined;
    if (!planRow) throw new Error('接手计划不存在或已过期，请重新点击“生成接手计划”');
    const plan = parseJson<ImportPlan>(planRow.payload_json, null as any);
    if (!plan || plan.sourceId !== sourceId) throw new Error('接手计划与当前连接不匹配，请重新生成');
    if (new Date(plan.expiresAt).getTime() < Date.now()) throw new Error('接手计划已过期，请重新生成');
    const chosen = plan.items.filter(i => selectionKeys.includes(i.key));
    if (!chosen.length) throw new Error('请至少选择一个数据表或资源');
    const kinds = new Set(chosen.map(i => i.kind));
    if (kinds.size > 1) throw new Error('一次接手请只选择数据表和资源中的一类，避免目标数据集类型冲突。');
    const kind = [...kinds][0];
    const policy = ['replace', 'upsert', 'skip'].includes(params.policy) ? params.policy : 'replace';
    const intervalSeconds = Math.max(60, Math.min(86400 * 7, Number(params.intervalSeconds) || 900));
    let datasetId = typeof params.datasetId === 'string' && params.datasetId ? params.datasetId : '';
    let dataset: any;
    if (datasetId) {
      dataset = this.requireDataset(datasetId);
      if (dataset.space_id !== spaceId) throw new Error('目标数据集不在当前业务空间');
      if (kind === 'table' && dataset.type !== 'table') throw new Error('表数据只能接手到表格类型的数据集');
      if (kind === 'resource' && dataset.type !== 'file') throw new Error('资料资源只能接手到文件类型的数据集');
    } else {
      let baseName = clampText(params.datasetName, 60) || `${plan.sourceName}·${kind === 'table' ? '数据' : '资料'}`;
      const cleanSelected = chosen.length === 1 ? chosen[0].name : baseName;
      let finalName = chosen.length === 1 ? sanitizeDatasetName(cleanSelected) : sanitizeDatasetName(baseName);
      if (!finalName) finalName = kind === 'table' ? 'MCP_数据' : 'MCP_资料';
      const base = finalName; let suffix = 2;
      while (this.ldb.get('SELECT id FROM datasets WHERE space_id = ? AND name = ?', spaceId, finalName)) finalName = `${base}_${suffix++}`;
      dataset = this.datasetCreate({
        spaceId, name: finalName, description: `通过 MCP 从“${plan.sourceName}”接手${mode === 'sync' ? '并持续同步' : '的一次性快照'}；源端断开后仍可本地查询。`,
        type: kind === 'table' ? 'table' : 'file', tags: ['MCP接手'], source: { mcp: { sourceId, sourceName: plan.sourceName, mode } }, autoSync: mode === 'sync',
      });
      datasetId = dataset.id;
    }
    const now = nowIso();
    const recordId = newId('sync');
    const tableLabel = chosen.map(i => i.name).join('、').slice(0, 180);
    const checkpoint = { mode, selectionKeys, items: {}, planId };
    this.ldb.run(`INSERT INTO sync_records(id,source_id,source_name,dataset_id,table_name,mode,policy,status,paused,disconnected,auto_sync,interval_seconds,checkpoint_json,next_run_at,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      recordId, sourceId, plan.sourceName, datasetId, tableLabel, mode, policy, 'queued', 0, 0, mode === 'sync' ? 1 : 0, intervalSeconds,
      JSON.stringify(checkpoint), mode === 'sync' ? new Date(Date.now() + intervalSeconds * 1000).toISOString() : null, now, now);
    const jobId = this.createJob('takeover', `MCP 接手：${plan.sourceName} → ${dataset.name}`, {
      recordId, sourceId, datasetId, selectionKeys, mode, policy, planId, spaceId,
    });
    return { jobId, recordId, datasetId, datasetName: dataset.name, mode, selected: chosen.length, kind };
  }

  private stagingPath(recordId: string, itemKey: string): string {
    const dir = join(this.ldb.dataDir, 'tmp');
    mkdirSync(dir, { recursive: true });
    const safe = itemKey.replace(/[^A-Za-z0-9]\w/g, '_').slice(-30);
    return join(dir, `${recordId}-${safe}.jsonl`);
  }

  private async fetchTableCount(client: McpClient, caps: McpCapabilities, table: string): Promise<number> {
    if (!caps.readQuery) throw new McpError('源端未提供只读查询工具，无法读取表数据');
    const norm = await this.callNorm(client, caps.readQuery, { sql: `SELECT COUNT(*) AS __count FROM ${quoteSqlIdent(table)}`, limit: 10 });
    const count = this.extractCount(norm);
    if (count === null) throw new McpError(`无法读取表 ${table} 的行数`);
    return count;
  }

  private async fetchTablePage(client: McpClient, caps: McpCapabilities, table: string, limit: number, offset: number): Promise<{ rows: Array<Record<string, unknown>>; columns: string[]; truncated: boolean }> {
    const sql = `SELECT * FROM ${quoteSqlIdent(table)} LIMIT ${Math.floor(limit)} OFFSET ${Math.floor(offset)}`;
    const norm = await this.callNorm(client, caps.readQuery!, { sql, limit, offset });
    const payload = normalizeRowsPayload(norm.data, norm.text);
    return { rows: payload.rows, columns: payload.columns, truncated: payload.truncated === true };
  }

  private computeDiff(tableRow: any, columns: ColumnDef[], newRows: Array<Record<string, unknown>>) {
    const empty = { inserted: newRows.length, updated: 0, skipped: 0, deleted: 0 };
    if (!tableRow) return empty;
    const keyCol = columns.find(c => c.primaryKey) ?? columns.find(c => /(^|_)id$/i.test(c.name)) ?? columns[0];
    if (!keyCol || !(newRows[0] && keyCol.name in newRows[0])) return empty;
    try {
      const oldRows = this.ldb.all<any>(`SELECT * FROM ${quoteSqlIdent(tableRow.sql_name)} ORDER BY __rid`);
      const oldMap = new Map<string, string>();
      for (const r of oldRows) oldMap.set(String(r[keyCol.name]), JSON.stringify(columns.map(c => r[c.name] ?? null)));
      let inserted = 0, updated = 0, skipped = 0, deleted = 0;
      const seen = new Set<string>();
      for (const r of newRows) {
        const key = String(r[keyCol.name]);
        seen.add(key);
        const json = JSON.stringify(columns.map(c => {
          const v = r[c.name];
          if (c.type === 'boolean' && typeof v === 'boolean') return v ? 1 : 0;
          if (v === undefined) return null;
          if (typeof v === 'string' && (c.type === 'integer' || c.type === 'real') && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
          return v;
        }));
        if (!oldMap.has(key)) inserted++;
        else if (oldMap.get(key) !== json) updated++;
        else skipped++;
      }
      for (const key of oldMap.keys()) if (!seen.has(key)) deleted++;
      return { inserted, updated, skipped, deleted };
    } catch {
      return empty;
    }
  }

  private updateRecordCheckpoint(recordId: string, checkpoint: any, extra: Record<string, unknown> = {}): void {
    const sets = ['checkpoint_json = ?', 'updated_at = ?']; const args: any[] = [JSON.stringify(checkpoint), nowIso()];
    for (const [k, v] of Object.entries(extra)) { sets.push(`${k} = ?`); args.push(v); }
    args.push(recordId);
    this.ldb.run(`UPDATE sync_records SET ${sets.join(', ')} WHERE id = ?`, ...args);
  }

  private async handleTakeoverJob(job: JobRow, ctx: JobContext) {
    const payload = parseJson<any>(job.payload_json, {});
    const record = this.ldb.get<any>('SELECT * FROM sync_records WHERE id = ?', payload.recordId);
    if (!record) throw new Error('同步记录不存在');
    const dataset = this.requireDataset(record.dataset_id);
    const checkpoint = parseJson<any>(record.checkpoint_json, {});
    checkpoint.items ??= {};
    const selectionKeys: string[] = Array.isArray(checkpoint.selectionKeys) ? checkpoint.selectionKeys : payload.selectionKeys ?? [];
    const policy = record.policy || 'replace';
    const planRow = this.ldb.get<any>('SELECT * FROM import_plans WHERE id = ?', payload.planId);
    const plan = planRow ? parseJson<ImportPlan>(planRow.payload_json, null as any) : null;
    this.ldb.run("UPDATE sync_records SET status='running', error='', updated_at=? WHERE id=?", nowIso(), record.id);
    let totalBatches = 0;
    const totals = { sourceRows: 0, targetRows: 0, inserted: 0, updated: 0, skipped: 0, deleted: 0 };
    const resultTables: TableWriteResult[] = [];
    let resourcesCount = 0;
    const indexJobIds: string[] = [];
    try {
      const conn = await this.resolveConnection(record.source_id);
      const client = await McpClient.connect(conn.config, { timeoutMs: 15_000 });
      try {
        const { caps } = await this.probeWithClient(client);
        const items: PlanItem[] = [];
        for (const key of selectionKeys) {
          const fromPlan = plan?.items.find(i => i.key === key);
          if (fromPlan) { items.push(fromPlan); continue; }
          if (key.startsWith('table:')) items.push({ key, kind: 'table', name: key.slice(6), tableName: key.slice(6), columns: [] });
          else if (key.startsWith('resource:')) items.push({ key, kind: 'resource', name: key.slice(9), uri: key.slice(9) });
        }
        if (!items.length) throw new Error('接手计划里没有可导入的对象');

        for (let itemIdx = 0; itemIdx < items.length; itemIdx++) {
          ctx.throwIfCancelled();
          const item = items[itemIdx];
          const itemState = checkpoint.items[item.key] ?? (checkpoint.items[item.key] = {});
          if (itemState.complete) {
            totals.sourceRows += Number(itemState.sourceRows ?? 0); totals.targetRows += Number(itemState.targetRows ?? 0);
            if (item.kind === 'table' && item.tableName) {
              const t = this.ldb.get<any>('SELECT * FROM tables WHERE dataset_id = ? AND name = ?', dataset.id, item.tableName);
              if (t) resultTables.push({ tableId: t.id, tableName: t.name, sqlName: t.sql_name, version: t.version, rowCount: t.row_count, digest: t.digest, columns: parseJson(t.columns_json, []), inserted: 0, replaced: false });
            }
            continue;
          }
          ctx.progress(0.02 + 0.94 * (itemIdx / items.length), `正在接手：${item.name}`);

          if (item.kind === 'table') {
            const tableName = item.tableName || item.name;
            const existingTable = this.ldb.get<any>('SELECT * FROM tables WHERE dataset_id = ? AND name = ?', dataset.id, tableName);
            if (policy === 'skip' && existingTable && existingTable.row_count > 0) {
              itemState.complete = true; itemState.skipped = true;
              itemState.sourceRows = existingTable.row_count; itemState.targetRows = existingTable.row_count;
              totals.sourceRows += existingTable.row_count; totals.targetRows += existingTable.row_count; totals.skipped += existingTable.row_count;
              this.updateRecordCheckpoint(record.id, checkpoint);
              continue;
            }
            if (itemState.tableName && itemState.tableName !== tableName) {
              // 续传时表名已经被改名，放弃旧暂存
              itemState.offset = 0; itemState.file = undefined; itemState.count = 0;
            }
            const sourceCount = await this.fetchTableCount(client, caps, tableName);
            if (itemState.offset > sourceCount) { itemState.offset = 0; itemState.file = undefined; itemState.count = 0; }
            const staging = itemState.file || this.stagingPath(record.id, item.key);
            if (!itemState.offset) { try { writeFileSync(staging, ''); } catch { /* ignore */ } }
            itemState.file = staging; itemState.tableName = tableName;
            let offset = Number(itemState.offset) || 0;
            let columns: ColumnDef[] = Array.isArray(itemState.columns) && itemState.columns.length ? itemState.columns : (item.columns ?? []);
            let lastDigest = '';
            let batchSize = Number(itemState.batchSize) || BATCH_SIZE;
            let pages = 0;
            if (!existsSync(staging)) writeFileSync(staging, '');
            while (offset < sourceCount) {
              ctx.throwIfCancelled();
              if (pages > MAX_PREVIEW_PAGES) throw new McpError(`表 ${tableName} 超过安全分页上限（${MAX_PREVIEW_PAGES} 批），已中止以保护本机性能`);
              const page = await this.fetchTablePage(client, caps, tableName, batchSize, offset);
              if (!page.rows.length) {
                throw new McpError(`源端在偏移 ${offset} 返回 0 行（预期共 ${sourceCount} 行），读取可能被截断；已保留旧快照，可稍后重试续传。`);
              }
              if (page.truncated && offset + page.rows.length < sourceCount) {
                throw new McpError(`源端只读工具返回 truncated=true（偏移 ${offset}），无法保证全量读取；已保留旧快照，暂不切换。`);
              }
              const batchCols = page.columns.length ? page.columns : (page.rows[0] ? Object.keys(page.rows[0]) : []);
              if (!columns.length && batchCols.length) columns = columnsFromRows(batchCols, page.rows);
              else if (batchCols.length) {
                const known = new Set(columns.map(c => c.name));
                for (const col of batchCols) if (!known.has(col)) { columns.push({ name: col, type: 'text' }); known.add(col); }
              }
              const lines = page.rows.map(r => JSON.stringify(r)).join('\n') + '\n';
              const digest = sha256Hex(lines);
              if (offset > 0 && digest === lastDigest) {
                throw new McpError(`源端读取工具似乎忽略了 OFFSET=${offset}（返回了重复批次），无法分页读取全表；请改用支持分页的数据库 MCP。`);
              }
              lastDigest = digest;
              appendFileSync(staging, lines, 'utf8');
              offset += page.rows.length;
              itemState.offset = offset; itemState.count = offset; itemState.columns = columns;
              if (page.rows.length < batchSize && offset < sourceCount) { batchSize = Math.max(1, page.rows.length); itemState.batchSize = batchSize; }
              totalBatches++; pages++;
              ctx.progress(0.02 + 0.94 * ((itemIdx + Math.min(0.99, offset / Math.max(1, sourceCount))) / items.length), `${item.name}：已读取 ${offset}/${sourceCount} 行`);
              this.updateRecordCheckpoint(record.id, checkpoint, { source_rows: 0 });
            }
            // 校验源端行数未在读取过程中变化；不一致则放弃切换并清理暂存
            const finalCount = await this.fetchTableCount(client, caps, tableName);
            if (finalCount !== offset) {
              try { unlinkSync(staging); } catch { /* ignore */ }
              delete checkpoint.items[item.key];
              this.updateRecordCheckpoint(record.id, checkpoint);
              throw new McpError(`表 ${tableName} 在读取期间发生变化（开始时 ${sourceCount} 行，结束时 ${finalCount} 行，已读取 ${offset} 行），已放弃本次切换，请重试。`);
            }
            const rawLines = existsSync(staging) ? readFileSync(staging, 'utf8').split('\n').filter(Boolean) : [];
            if (rawLines.length !== sourceCount) throw new McpError(`暂存行数 ${rawLines.length} 与源端 ${sourceCount} 不一致，已放弃切换。`);
            // 重建列类型：使用源端结构 + 完整行推断
            const parsedRows = rawLines.map(line => { try { return JSON.parse(line) as Record<string, unknown>; } catch { return {} as Record<string, unknown>; } });
            const finalCols = this.finalizeColumns(tableName, item, parsedRows, columns);
            const diff = this.computeDiff(existingTable, finalCols, parsedRows);
            const written = this.writeTableSnapshot({
              datasetId: dataset.id, tableName, replaceName: existingTable?.name, columns: finalCols, rows: parsedRows,
              source: { mcp: { sourceId: record.source_id, sourceName: record.source_name, table: tableName, type: itemState.incremental ? 'incremental' : 'snapshot' } },
            });
            resultTables.push(written);
            itemState.complete = true; itemState.sourceRows = sourceCount; itemState.targetRows = written.rowCount;
            itemState.columns = finalCols; itemState.offset = sourceCount;
            itemState.diff = diff;
            try { unlinkSync(staging); } catch { /* ignore */ }
            totals.sourceRows += sourceCount; totals.targetRows += written.rowCount;
            totals.inserted += diff.inserted; totals.updated += diff.updated; totals.skipped += diff.skipped; totals.deleted += diff.deleted;
            this.updateRecordCheckpoint(record.id, checkpoint, {
              source_rows: totals.sourceRows, target_rows: totals.targetRows, inserted: totals.inserted, updated: totals.updated,
              skipped: totals.skipped, deleted: totals.deleted, diff_json: JSON.stringify(diff),
            });
          } else {
            // 资源型接手
            if (!item.uri) throw new McpError(`资源 ${item.name} 缺少 URI`);
            const res = await client.readResource(item.uri);
            const contents: any[] = res?.contents ?? [];
            if (!contents.length) throw new McpError(`资源 ${item.uri} 返回空内容`);
            let files = 0;
            for (let ci = 0; ci < contents.length; ci++) {
              const c = contents[ci];
              let buffer: Buffer;
              if (typeof c.text === 'string') buffer = Buffer.from(c.text, 'utf8');
              else if (typeof c.blob === 'string') buffer = Buffer.from(c.blob, 'base64');
              else continue;
              const mime = String(c.mimeType || item.mimeType || 'text/plain');
              const filename = resourceToFilename(item.name, item.uri, mime, ci, contents.length);
              const uploaded = this.uploadAsset({
                datasetId: dataset.id, filename, buffer, description: clampText(item.previewText, 500),
                source: { mcp: { sourceId: record.source_id, sourceName: record.source_name, uri: item.uri } }, mime,
              });
              files++;
              void uploaded;
            }
            resourcesCount += files;
            itemState.complete = true; itemState.sourceRows = files; itemState.targetRows = files;
            totals.sourceRows += files; totals.targetRows += files; totals.inserted += files;
            this.updateRecordCheckpoint(record.id, checkpoint, { source_rows: totals.sourceRows, target_rows: totals.targetRows, inserted: totals.inserted });
          }
        }
      } finally { await client.close(); }

      const finishedAt = nowIso();
      const nextRun = record.mode === 'sync' && record.auto_sync === 1 && !record.paused && !record.disconnected
        ? new Date(Date.now() + Number(record.interval_seconds || 900) * 1000).toISOString() : null;
      this.ldb.run("UPDATE sync_records SET status='ready', source_rows=?, target_rows=?, inserted=?, updated=?, skipped=?, deleted=?, failed=0, last_success_at=?, next_run_at=?, error='', updated_at=? WHERE id=?",
        totals.sourceRows, totals.targetRows, totals.inserted, totals.updated, totals.skipped, totals.deleted, finishedAt, nextRun, finishedAt, record.id);
      this.ldb.run('INSERT INTO sync_events(id,record_id,source_id,source_name,dataset_id,kind,status,source_rows,target_rows,inserted,updated,skipped,deleted,failed,batches,detail,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        newId('evt'), record.id, record.source_id, record.source_name, dataset.id, record.mode === 'sync' ? 'sync' : 'takeover', 'succeeded',
        totals.sourceRows, totals.targetRows, totals.inserted, totals.updated, totals.skipped, totals.deleted, 0, totalBatches,
        JSON.stringify({ tables: resultTables.map(t => `${t.tableName}@v${t.version}`), resources: resourcesCount, policy }), finishedAt);
      if (dataset.type === 'file') {
        for (const kb of this.ldb.all<{ id: string }>('SELECT id FROM knowledge_bases WHERE dataset_id = ?', dataset.id)) {
          indexJobIds.push(this.kbReindex({ kbId: kb.id, force: false }).jobId);
        }
      }
      ctx.progress(0.99, '接手完成');
      return { recordId: record.id, datasetId: dataset.id, tables: resultTables.map(t => ({ tableId: t.tableId, tableName: t.tableName, rowCount: t.rowCount, version: t.version, digest: t.digest })), resources: resourcesCount, totals, batches: totalBatches, indexJobIds };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const cancelled = error instanceof Error && error.name === 'JobCancelled';
      const now = nowIso();
      if (cancelled) {
        this.ldb.run("UPDATE sync_records SET status='cancelled', error='任务已取消，可重试并从已读取位置继续', updated_at=? WHERE id=?", now, record.id);
        this.ldb.run('INSERT INTO sync_events(id,record_id,source_id,source_name,dataset_id,kind,status,detail,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
          newId('evt'), record.id, record.source_id, record.source_name, dataset.id, 'sync', 'cancelled', '任务已取消，保留断点', now);
      } else {
        const nextRetry = record.mode === 'sync' && record.auto_sync === 1 && !record.disconnected
          ? new Date(Date.now() + Math.min(300, Number(record.interval_seconds || 900)) * 1000).toISOString() : null;
        this.ldb.run("UPDATE sync_records SET status='failed', failed=1, error=?, next_run_at=?, updated_at=? WHERE id=?", message.slice(0, 900), nextRetry, now, record.id);
        this.ldb.run('INSERT INTO sync_events(id,record_id,source_id,source_name,dataset_id,kind,status,failed,batches,detail,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          newId('evt'), record.id, record.source_id, record.source_name, dataset.id, 'sync', 'failed', 1, totalBatches, message.slice(0, 500), now);
      }
      throw error;
    }
  }

  private finalizeColumns(tableName: string, item: PlanItem, rows: Array<Record<string, unknown>>, fallbackColumns: ColumnDef[]): ColumnDef[] {
    const names: string[] = [];
    for (const c of (item.columns ?? [])) if (!names.includes(c.name)) names.push(c.name);
    for (const c of fallbackColumns) if (!names.includes(c.name)) names.push(c.name);
    if (rows[0]) for (const k of Object.keys(rows[0])) if (!names.includes(k)) names.push(k);
    const inferred = new Map(columnsFromRows(names, rows.slice(0, 200)).map(c => [c.name, c.type]));
    const headers = uniqueHeaders(names);
    return names.map((name, i) => {
      const declared = (item.columns ?? []).find(c => c.name === name);
      const hasDeclared = declared && declared.type && rows.some(r => r[name] !== null && r[name] !== undefined && r[name] !== '' && !(declared.type === 'text'));
      return {
        name: headers[i], type: hasDeclared ? declared!.type : (inferred.get(name) ?? declared?.type ?? 'text'),
        ...(declared?.primaryKey ? { primaryKey: true } : {}),
        ...(declared?.description ? { description: declared.description } : {}),
      };
    });
  }

  /* ---------------------------------- 同步记录、暂停、断开与调度 ---------------------------------- */

  async mcpSyncList(params: { spaceId?: string } = {}) {
    const spaceId = params.spaceId || null;
    const rows = this.ldb.all<any>(`SELECT sr.*, d.name AS dataset_name, d.space_id, d.type AS dataset_type
      FROM sync_records sr LEFT JOIN datasets d ON d.id = sr.dataset_id
      ${spaceId ? 'WHERE d.space_id = ?' : ''} ORDER BY sr.updated_at DESC`, ...(spaceId ? [spaceId] : []));
    const events = this.ldb.all<any>('SELECT * FROM sync_events ORDER BY created_at DESC LIMIT 30');
    const activeJobs = new Map<string, any>();
    for (const job of this.ldb.all<any>("SELECT * FROM jobs WHERE type='takeover' AND status IN ('queued','running') ORDER BY created_at DESC")) {
      const p = parseJson<any>(job.payload_json, {});
      if (p.recordId) activeJobs.set(p.recordId, { id: job.id, status: job.status, progress: job.progress, message: job.message });
    }
    return {
      records: rows.map(r => ({
        id: r.id, sourceId: r.source_id, sourceName: r.source_name, datasetId: r.dataset_id, datasetName: r.dataset_name || '（数据集已删除）',
        datasetType: r.dataset_type, tableName: r.table_name, mode: r.mode, policy: r.policy, status: r.status,
        paused: r.paused === 1, disconnected: r.disconnected === 1, autoSync: r.auto_sync === 1,
        intervalSeconds: r.interval_seconds, sourceRows: r.source_rows, targetRows: r.target_rows,
        inserted: r.inserted, updated: r.updated, skipped: r.skipped, deleted: r.deleted, failed: r.failed,
        diff: parseJson(r.diff_json, {}), checkpoint: parseJson(r.checkpoint_json, {}), lastSuccessAt: r.last_success_at,
        nextRunAt: r.next_run_at, error: r.error, createdAt: r.created_at, updatedAt: r.updated_at,
        activeJob: activeJobs.get(r.id) ?? null,
        itemKeys: parseJson<any>(r.checkpoint_json, {})?.selectionKeys ?? [],
      })),
      events: events.map(e => ({
        id: e.id, recordId: e.record_id, sourceId: e.source_id, sourceName: e.source_name, datasetId: e.dataset_id,
        kind: e.kind, status: e.status, sourceRows: e.source_rows, targetRows: e.target_rows, inserted: e.inserted,
        updated: e.updated, skipped: e.skipped, deleted: e.deleted, failed: e.failed, batches: e.batches,
        detail: parseJson(e.detail, e.detail), createdAt: e.created_at,
      })),
    };
  }

  private startSyncForRecord(record: any, reset: boolean): string {
    if (record.disconnected === 1) throw new Error('该同步记录已断开，请重新接手或保留数据集离线使用');
    if (record.status === 'queued' || record.status === 'running') throw new Error('该记录已有同步任务在运行');
    const checkpoint = parseJson<any>(record.checkpoint_json, {});
    if (reset) {
      checkpoint.items = {};
      checkpoint.planId = undefined;
    }
    const selectionKeys: string[] = checkpoint.selectionKeys ?? [];
    if (!selectionKeys.length) throw new Error('同步记录缺少接手对象，请重新接手');
    const now = nowIso();
    this.ldb.run("UPDATE sync_records SET status='queued', error='', checkpoint_json=?, updated_at=? WHERE id=?", JSON.stringify(checkpoint), now, record.id);
    return this.createJob('takeover', `MCP ${record.mode === 'sync' ? '同步' : '重新接手'}：${record.source_name}`, {
      recordId: record.id, sourceId: record.source_id, datasetId: record.dataset_id, selectionKeys, mode: record.mode, policy: record.policy, planId: checkpoint.planId ?? '',
    });
  }

  mcpSyncRun(params: { recordId: string; reset?: boolean }) {
    const record = this.ldb.get<any>('SELECT * FROM sync_records WHERE id = ?', params.recordId);
    if (!record) throw new Error('同步记录不存在');
    const failedOrCancelled = record.status === 'failed' || record.status === 'cancelled';
    const jobId = this.startSyncForRecord(record, !failedOrCancelled || params.reset === true);
    return { jobId };
  }

  mcpSyncPause(params: { recordId: string; paused: boolean }) {
    const record = this.ldb.get<any>('SELECT * FROM sync_records WHERE id = ?', params.recordId);
    if (!record) throw new Error('同步记录不存在');
    if (record.disconnected === 1) throw new Error('记录已断开');
    const paused = params.paused !== false;
    const next = !paused && record.mode === 'sync' ? new Date(Date.now() + Number(record.interval_seconds || 900) * 1000).toISOString() : record.next_run_at;
    this.ldb.run('UPDATE sync_records SET paused=?, next_run_at=?, updated_at=? WHERE id=?', paused ? 1 : 0, next, nowIso(), record.id);
    return { ok: true, paused };
  }

  mcpSyncDisconnect(params: { recordId: string }) {
    const record = this.ldb.get<any>('SELECT * FROM sync_records WHERE id = ?', params.recordId);
    if (!record) throw new Error('同步记录不存在');
    this.ldb.run("UPDATE sync_records SET disconnected=1, auto_sync=0, paused=1, status='disconnected', next_run_at=NULL, updated_at=? WHERE id=?", nowIso(), record.id);
    this.ldb.run('INSERT INTO sync_events(id,record_id,source_id,source_name,dataset_id,kind,status,detail,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      newId('evt'), record.id, record.source_id, record.source_name, record.dataset_id, 'disconnect', 'succeeded', '已断开同步，保留本地数据集与全部已导入数据', nowIso());
    return { ok: true, keptDatasetId: record.dataset_id };
  }

  mcpSyncDelete(params: { recordId: string }) {
    const record = this.ldb.get<any>('SELECT * FROM sync_records WHERE id = ?', params.recordId);
    if (!record) throw new Error('同步记录不存在');
    if (record.status === 'running' || record.status === 'queued') throw new Error('任务运行中，请先等待或取消任务');
    this.ldb.run('DELETE FROM sync_records WHERE id = ?', record.id);
    return { deleted: true };
  }

  mcpEvents(params: { recordId?: string; limit?: number } = {}) {
    const limit = Math.max(1, Math.min(100, Number(params.limit) || 30));
    const rows = params.recordId
      ? this.ldb.all<any>('SELECT * FROM sync_events WHERE record_id = ? ORDER BY created_at DESC LIMIT ?', params.recordId, limit)
      : this.ldb.all<any>('SELECT * FROM sync_events ORDER BY created_at DESC LIMIT ?', limit);
    return rows.map(e => ({ ...e, detail: parseJson(e.detail, e.detail) }));
  }

  /** 宿主定时器调用：为到期的持续同步记录排队（单次最多 3 个，避免阻塞）。 */
  async runDueSyncs(max = 3): Promise<number> {
    if (this.disposed) return 0;
    const now = nowIso();
    const due = this.ldb.all<any>(`SELECT sr.* FROM sync_records sr JOIN datasets d ON d.id = sr.dataset_id
      WHERE sr.auto_sync = 1 AND sr.mode = 'sync' AND sr.paused = 0 AND sr.disconnected = 0
        AND sr.status NOT IN ('queued','running') AND (sr.next_run_at IS NULL OR sr.next_run_at <= ?)
      ORDER BY sr.next_run_at IS NULL DESC, sr.next_run_at ASC LIMIT ?`, now, max);
    let started = 0;
    for (const record of due) {
      try { this.startSyncForRecord(record, false); started++; } catch { /* 下个周期重试 */ }
    }
    return started;
  }

  /* ---------------------------------- 从 MCP 拉取数据集（批量） ---------------------------------- */

  async datasetPull(params: { spaceId?: string; lines: string | string[]; mode?: string }) {
    const spaceId = this.requireSpace(params.spaceId);
    const rawLines = Array.isArray(params.lines) ? params.lines : String(params.lines ?? '').split(/\r?\n/);
    const lines = rawLines.map(l => l.trim()).filter(Boolean);
    if (!lines.length) throw new Error('请输入要拉取的数据集名称、连接名或“连接名/表名”');
    const mode = params.mode === 'sync' ? 'sync' : 'once';
    const connections = (await this.allConnections()).filter(c => c.enabled && c.config && c.status !== 'disabled');
    const tableCatalog = new Map<string, Array<{ connectionId: string; connectionName: string; table: string }>>();
    const receipts: any[] = [];
    // 连接名匹配兼容“（MCP）”后缀：内置演示连接名为“内置演示订单库（MCP）”，也接受“内置演示订单库”
    const normConnName = (value: string) => value.trim().toLowerCase().replace(/[（(]\s*mcp\s*[）)]$/, '').trim();
    const findConnByName = (value: string) => {
      const raw = value.trim().toLowerCase();
      const normalized = normConnName(value);
      return connections.find(c => c.id.toLowerCase() === raw || c.name.toLowerCase() === raw || normConnName(c.name) === normalized);
    };

    // 懒加载每个连接的目录
    const loadCatalog = async (connId: string) => {
      if (tableCatalog.has(connId)) return tableCatalog.get(connId)!;
      const list: Array<{ connectionId: string; connectionName: string; table: string }> = [];
      try {
        const info = await this.mcpInspect({ id: connId });
        if (info.capabilities.listTables) {
          const conn = await this.resolveConnection(connId);
          const client = await McpClient.connect(conn.config, { timeoutMs: 10_000 });
          try {
            const { caps } = await this.probeWithClient(client);
            if (caps.listTables) {
              const norm = await this.callNorm(client, caps.listTables, {});
              for (const t of normalizeTableList(norm.data, norm.text)) list.push({ connectionId: connId, connectionName: info.name, table: t });
            }
          } finally { await client.close(); }
        }
      } catch { /* 连接不可用时目录为空 */ }
      tableCatalog.set(connId, list);
      return list;
    };

    for (const line of lines) {
      try {
        let targetConnId = '';
        let targetTable = '';
        let targetResource = '';
        // 1) 精确连接名或 id → 该连接的全部表（兼容带/不带“（MCP）”后缀的名称）
        const exactConn = findConnByName(line);
        if (exactConn) {
          const plan = await this.mcpPlan({ sourceId: exactConn.id });
          const tables = plan.items.filter(i => i.kind === 'table');
          if (!tables.length) throw new Error(`连接“${exactConn.name}”没有可拉取的数据表`);
          const take = await this.mcpTakeover({ spaceId, sourceId: exactConn.id, planId: plan.id, selectionKeys: tables.map(t => t.key), mode, policy: 'replace' });
          receipts.push({ line, ok: true, ...take, tables: tables.map(t => t.name) });
          continue;
        }
        // 2) 连接名/表名 或 连接名::资源URI
        const slashIdx = line.indexOf('/');
        const colonIdx = line.indexOf('::');
        if (slashIdx > 0 || colonIdx > 0) {
          const sep = slashIdx > 0 ? slashIdx : colonIdx;
          const sepLen = sep === colonIdx ? 2 : 1;
          const left = line.slice(0, sep).trim();
          const right = line.slice(sep + sepLen).trim();
          const conn = findConnByName(left);
          if (conn) {
            targetConnId = conn.id;
            if (colonIdx > 0) targetResource = right; else targetTable = right;
          }
        }
        // 3) 通过目录跨连接解析表名（或资源 URI）
        if (!targetConnId) {
          for (const conn of connections) {
            const cat = await loadCatalog(conn.id);
            const lineSlash = line.indexOf('/');
            const catalogWanted = lineSlash > 0 ? `${normConnName(line.slice(0, lineSlash))}/${line.slice(lineSlash + 1).trim().toLowerCase()}` : line.toLowerCase();
            const hit = cat.find(item => item.table.toLowerCase() === line.toLowerCase()
                || `${item.connectionName}/${item.table}`.toLowerCase() === line.toLowerCase()
                || `${normConnName(item.connectionName)}/${item.table.toLowerCase()}` === catalogWanted);
            if (hit) {
              if (targetConnId) throw new Error(`表名“${line}”在多个连接中存在（${targetConnId}、${hit.connectionId}），请写成“连接名/表名”`);
              targetConnId = hit.connectionId; targetTable = hit.table;
            }
          }
        }
        if (!targetConnId) throw new Error(`未找到数据集“${line}”：已连接的 MCP 目录中没有匹配项。示例：“内置演示订单库/products”或“内置演示订单库”。`);
        const plan = await this.mcpPlan({ sourceId: targetConnId });
        let keys: string[] = [];
        if (targetResource) {
          const item = plan.items.find(i => i.kind === 'resource' && (i.uri === targetResource || i.name === targetResource));
          if (!item) throw new Error(`连接中未找到资源：${targetResource}`);
          keys = [item.key];
        } else if (targetTable) {
          const item = plan.items.find(i => i.kind === 'table' && i.name.toLowerCase() === targetTable.toLowerCase());
          if (!item) throw new Error(`连接中未找到表：${targetTable}`);
          keys = [item.key];
        } else {
          const tables = plan.items.filter(i => i.kind === 'table');
          if (!tables.length) throw new Error('该连接没有可拉取的数据表');
          keys = tables.map(t => t.key);
        }
        const take = await this.mcpTakeover({ spaceId, sourceId: targetConnId, planId: plan.id, selectionKeys: keys, mode, policy: 'replace' });
        receipts.push({ line, ok: true, ...take });
      } catch (error) {
        receipts.push({ line, ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return { receipts, success: receipts.filter(r => r.ok).length, failed: receipts.filter(r => !r.ok).length };
  }

  syncAllDefault(params: { spaceId?: string } = {}) {
    const spaceId = this.requireSpace(params.spaceId);
    const records = this.ldb.all<any>(`SELECT sr.* FROM sync_records sr JOIN datasets d ON d.id = sr.dataset_id
      WHERE d.space_id = ? AND sr.auto_sync = 1 AND sr.mode = 'sync' AND sr.paused = 0 AND sr.disconnected = 0 AND sr.status NOT IN ('queued','running')`, spaceId);
    const jobIds: string[] = [];
    for (const r of records) {
      try { jobIds.push(this.startSyncForRecord(r, false)); } catch { /* 跳过冲突 */ }
    }
    return { jobIds, count: jobIds.length, message: jobIds.length ? `已排队同步 ${jobIds.length} 个默认数据集` : '当前空间没有到期的持续同步数据集（可先在 MCP 接手时选择“持续同步”）。' };
  }
}

function sanitizeDatasetName(name: string): string {
  return String(name ?? '').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60);
}

function resourceToFilename(name: string, uri: string, mime: string, ci: number, total: number): string {
  const uriTail = (() => { try { const u = new URL(uri); return u.pathname.split('/').pop() || ''; } catch { return ''; } })();
  let base = (name || uriTail || '资源').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || '资源';
  const extMap: Record<string, string> = {
    'text/markdown': '.md', 'text/plain': '.txt', 'text/html': '.html', 'application/json': '.json', 'text/csv': '.csv',
    'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg', 'application/xml': '.xml', 'text/xml': '.xml',
  };
  if (!extensionOf(base)) base += extMap[mime] || (mime.startsWith('text/') ? '.txt' : '.bin');
  if (total > 1) base = base.replace(/(\.[^.]+)$/, `_${ci + 1}$1`);
  if (total > 1 && ci >= 0 && !/_\d+(\.[^.]+)?$/.test(base)) base += `_${ci + 1}`;
  return base;
}
