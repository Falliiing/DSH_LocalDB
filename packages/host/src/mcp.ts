import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { ColumnDef } from './text.ts';

export interface McpConnectionConfig {
  id?: string;
  name: string;
  transport: 'stdio' | 'streamable-http';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  url?: string;
  headers?: Record<string, string>;
  kind?: string;
  origin?: string;
  enabled?: boolean;
}

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: { type?: string; properties?: Record<string, any>; required?: string[] };
}

export interface McpResource {
  uri: string;
  name?: string;
  description?: string;
  mimeType?: string;
}

export class McpError extends Error {
  constructor(message: string, readonly code?: number) { super(message); this.name = 'McpError'; }
}

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const DEFAULT_TIMEOUT = 20_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise.finally(() => { if (timer) clearTimeout(timer); }),
    new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new McpError(`${label} 超时（${ms}ms）`)), ms); }),
  ]);
}

abstract class BaseTransport {
  abstract request(method: string, params?: unknown, timeoutMs?: number): Promise<any>;
  abstract notify(method: string, params?: unknown): Promise<void>;
  abstract close(): Promise<void>;
  onNotification?: (method: string, params: unknown) => void;
}

class StdioTransport extends BaseTransport {
  private buffer = '';
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer?: NodeJS.Timeout }>();
  private stderr = '';
  private closed = false;

  constructor(private readonly child: ChildProcessWithoutNullStreams, private readonly defaultTimeout = DEFAULT_TIMEOUT) {
    super();
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => this.onData(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => { this.stderr = (this.stderr + chunk).slice(-4000); });
    child.on('error', (error) => this.failAll(new McpError(`MCP 进程启动失败：${error.message}`)));
    child.on('exit', (code, signal) => {
      this.closed = true;
      this.failAll(new McpError(`MCP 进程已退出（code=${code ?? 'null'} signal=${signal ?? 'null'}）${this.stderr ? `：${this.stderr.trim().slice(-500)}` : ''}`));
    });
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    // 优先按换行分隔的 JSON 解析（MCP stdio 规范）；同时兼容 Content-Length 帧。
    while (true) {
      this.buffer = this.buffer.replace(/^\s+/, '');
      if (!this.buffer) return;
      if (/^Content-Length:/i.test(this.buffer)) {
        const headerEnd = this.buffer.indexOf('\r\n\r\n');
        if (headerEnd < 0) return;
        const header = this.buffer.slice(0, headerEnd);
        const match = /content-length:\s*(\d+)/i.exec(header);
        if (!match) { this.buffer = this.buffer.slice(headerEnd + 4); continue; }
        const len = Number(match[1]);
        const bodyStart = headerEnd + 4;
        if (this.buffer.length < bodyStart + len) return;
        const body = this.buffer.slice(bodyStart, bodyStart + len);
        this.buffer = this.buffer.slice(bodyStart + len);
        this.handleMessage(body);
        continue;
      }
      const nl = this.buffer.indexOf('\n');
      if (nl < 0) return;
      const line = this.buffer.slice(0, nl).trim();
      this.buffer = this.buffer.slice(nl + 1);
      if (line) this.handleMessage(line);
    }
  }

  private handleMessage(line: string): void {
    let msg: any;
    try { msg = JSON.parse(line); } catch { return; }
    const handleOne = (item: any) => {
      if (item && typeof item.id === 'number' && ('result' in item || 'error' in item)) {
        const pending = this.pending.get(item.id);
        if (!pending) return;
        this.pending.delete(item.id);
        if (pending.timer) clearTimeout(pending.timer);
        if (item.error) pending.reject(new McpError(String(item.error.message ?? 'MCP 请求失败'), item.error.code));
        else pending.resolve(item.result);
      } else if (item?.method) {
        this.onNotification?.(item.method, item.params);
        if (item.id !== undefined) {
          // 服务端发起的请求：对 ping 回空结果，其余回 method not found。
          const reply = item.method === 'ping'
            ? { jsonrpc: '2.0', id: item.id, result: {} }
            : { jsonrpc: '2.0', id: item.id, error: { code: -32601, message: 'Method not supported by dsh-localdb client' } };
          this.write(reply);
        }
      }
    };
    if (Array.isArray(msg)) msg.forEach(handleOne); else handleOne(msg);
  }

  private write(message: unknown): void {
    if (this.closed || !this.child.stdin.writable) return;
    try { this.child.stdin.write(JSON.stringify(message) + '\n'); } catch { /* ignore */ }
  }

  private failAll(error: Error): void {
    for (const [id, pending] of this.pending) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }

  request(method: string, params?: unknown, timeoutMs = this.defaultTimeout): Promise<any> {
    if (this.closed) return Promise.reject(new McpError(`MCP 连接已关闭${this.stderr ? `：${this.stderr.trim().slice(-300)}` : ''}`));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new McpError(`MCP 请求 ${method} 超时（${timeoutMs}ms）`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.write({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
    });
  }

  async notify(method: string, params?: unknown): Promise<void> {
    this.write({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.failAll(new McpError('MCP 连接已关闭'));
    try { this.child.stdin.end(); } catch { /* ignore */ }
    await new Promise<void>(resolve => {
      const timer = setTimeout(() => { try { this.child.kill(); } catch { /* ignore */ } resolve(); }, 800);
      this.child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
  }

  stderrTail(): string { return this.stderr.trim().slice(-500); }
}

class HttpTransport extends BaseTransport {
  private sessionId?: string;
  private nextId = 1;
  private closed = false;

  constructor(private readonly url: string, private readonly headers: Record<string, string> = {}, private readonly defaultTimeout = DEFAULT_TIMEOUT) {
    super();
  }

  private async post(payload: unknown, timeoutMs: number, expectResponse: boolean): Promise<any> {
    if (this.closed) throw new McpError('MCP HTTP 连接已关闭');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(this.url, {
        method: 'POST', signal: controller.signal, redirect: 'error',
        headers: {
          'content-type': 'application/json', accept: 'application/json, text/event-stream',
          ...this.headers, ...(this.sessionId ? { 'mcp-session-id': this.sessionId } : {}),
        },
        body: JSON.stringify(payload),
      });
      const sid = res.headers.get('mcp-session-id');
      if (sid) this.sessionId = sid;
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new McpError(`MCP HTTP ${res.status}${text ? `：${text.slice(0, 300)}` : ''}`);
      }
      const requestId = (payload as any)?.id;
      if (!expectResponse) { await res.body?.cancel().catch(() => {}); return null; }
      const type = res.headers.get('content-type') || '';
      if (type.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let idx: number;
            while ((idx = buffer.indexOf('\n\n')) >= 0 || (idx = buffer.indexOf('\r\n\r\n')) >= 0) {
              const sep = buffer.includes('\r\n\r\n') && (buffer.indexOf('\r\n\r\n') <= idx || idx < 0) ? 4 : 2;
              const block = buffer.slice(0, idx);
              buffer = buffer.slice(idx + sep);
              const data = block.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('');
              if (!data) continue;
              try {
                const msg = JSON.parse(data);
                const items = Array.isArray(msg) ? msg : [msg];
                const found = items.find(x => x && x.id === requestId);
                if (found) {
                  await reader.cancel().catch(() => {});
                  if (found.error) throw new McpError(String(found.error.message ?? 'MCP 请求失败'), found.error.code);
                  return found.result;
                }
              } catch (e) { if (e instanceof McpError) throw e; }
            }
          }
        } finally { reader.releaseLock(); }
        throw new McpError('MCP SSE 流已结束但没有返回结果');
      }
      const text = await res.text();
      if (!text.trim()) throw new McpError('MCP HTTP 返回空响应');
      const parsed = JSON.parse(text);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      const found = items.find(x => x && x.id === requestId) ?? items.find(x => x && ('result' in x || 'error' in x));
      if (!found) throw new McpError('MCP HTTP 响应缺少结果');
      if (found.error) throw new McpError(String(found.error.message ?? 'MCP 请求失败'), found.error.code);
      return found.result;
    } catch (error) {
      if (controller.signal.aborted) throw new McpError(`MCP HTTP 请求超时（${timeoutMs}ms）`);
      if (error instanceof McpError) throw error;
      throw new McpError(`MCP HTTP 请求失败：${error instanceof Error ? error.message : String(error)}`);
    } finally { clearTimeout(timer); }
  }

  request(method: string, params?: unknown, timeoutMs = this.defaultTimeout): Promise<any> {
    const id = this.nextId++;
    return this.post({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) }, timeoutMs, true);
  }

  async notify(method: string, params?: unknown): Promise<void> {
    await this.post({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) }, this.defaultTimeout, false);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.sessionId) {
      try {
        await fetch(this.url, { method: 'DELETE', headers: { ...this.headers, 'mcp-session-id': this.sessionId } }).catch(() => {});
      } catch { /* ignore */ }
    }
  }
}

export class McpClient {
  private constructor(private readonly transport: BaseTransport, readonly serverInfo: any, readonly protocolVersion: string) {}

  static async connect(config: McpConnectionConfig, options: { timeoutMs?: number } = {}): Promise<McpClient> {
    const timeout = Math.max(1000, options.timeoutMs ?? DEFAULT_TIMEOUT);
    let transport: BaseTransport;
    if (config.transport === 'stdio') {
      if (!config.command) throw new McpError('stdio 连接缺少 command');
      let command = config.command;
      const args = [...(config.args ?? [])];
      const isCmd = /\.(cmd|bat)$/i.test(command) || (process.platform === 'win32' && /^(npx|npm|pnpm|yarn)$/i.test(command));
      if (process.platform === 'win32' && /^(npx|npm|pnpm|yarn)$/i.test(command)) command = `${command}.cmd`;
      const env = { ...process.env, ...(config.env ?? {}) } as Record<string, string>;
      const child = spawn(command, args, {
        cwd: config.cwd || process.cwd(), env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
        shell: isCmd,
      });
      transport = new StdioTransport(child as ChildProcessWithoutNullStreams, timeout);
    } else if (config.transport === 'streamable-http') {
      if (!config.url) throw new McpError('streamable-http 连接缺少 url');
      let parsed: URL;
      try { parsed = new URL(config.url); } catch { throw new McpError('MCP URL 格式无效'); }
      if (!/^https?:$/.test(parsed.protocol)) throw new McpError('MCP URL 仅支持 http/https');
      transport = new HttpTransport(config.url, config.headers ?? {}, timeout);
    } else {
      throw new McpError(`不支持的 MCP 传输：${(config as any).transport}`);
    }
    let lastError: Error | undefined;
    for (const version of PROTOCOL_VERSIONS) {
      try {
        const result = await transport.request('initialize', {
          protocolVersion: version, capabilities: {},
          clientInfo: { name: 'dsh-localdb', version: '1.2.2' },
        }, timeout);
        await transport.notify('notifications/initialized', {});
        return new McpClient(transport, result?.serverInfo ?? {}, String(result?.protocolVersion ?? version));
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        if (error instanceof McpError && error.code === -32602) continue;
        await transport.close().catch(() => {});
        throw lastError;
      }
    }
    await transport.close().catch(() => {});
    throw lastError ?? new McpError('MCP 初始化失败');
  }

  request(method: string, params?: unknown, timeoutMs?: number): Promise<any> { return this.transport.request(method, params, timeoutMs); }
  notify(method: string, params?: unknown): Promise<void> { return this.transport.notify(method, params); }
  close(): Promise<void> { return this.transport.close(); }

  async listTools(): Promise<McpTool[]> {
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const res = await this.request('tools/list', cursor ? { cursor } : {});
      for (const tool of res?.tools ?? []) {
        if (tool && typeof tool.name === 'string') tools.push({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema });
      }
      cursor = typeof res?.nextCursor === 'string' && res.nextCursor ? res.nextCursor : undefined;
      if (!cursor) break;
    }
    return tools;
  }

  async listResources(): Promise<{ resources: McpResource[]; templates: McpResource[] }> {
    const resources: McpResource[] = [];
    const templates: McpResource[] = [];
    try {
      let cursor: string | undefined;
      for (let page = 0; page < 10; page++) {
        const res = await this.request('resources/list', cursor ? { cursor } : {});
        for (const r of res?.resources ?? []) if (r && typeof r.uri === 'string') resources.push({ uri: r.uri, name: r.name, description: r.description, mimeType: r.mimeType });
        cursor = typeof res?.nextCursor === 'string' && res.nextCursor ? res.nextCursor : undefined;
        if (!cursor) break;
      }
    } catch { /* 服务端可能未声明 resources 能力 */ }
    try {
      const res = await this.request('resources/templates/list', {});
      for (const r of res?.resourceTemplates ?? []) if (r && typeof r.uriTemplate === 'string') templates.push({ uri: r.uriTemplate, name: r.name, description: r.description, mimeType: r.mimeType });
    } catch { /* optional */ }
    return { resources, templates };
  }

  callTool(name: string, args: Record<string, unknown> = {}, timeoutMs?: number): Promise<any> {
    return this.request('tools/call', { name, arguments: args }, timeoutMs);
  }

  readResource(uri: string): Promise<any> {
    return this.request('resources/read', { uri });
  }
}

/* ------------------------------ 结果解析与能力识别 ------------------------------ */

export interface NormalizedToolResult {
  isError: boolean;
  text: string;
  data: any;
  raw: any;
}

function parseMaybeJson(text: string): any {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  try { return JSON.parse(trimmed); } catch { /* continue */ }
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced) { try { return JSON.parse(fenced[1].trim()); } catch { /* ignore */ } }
  const firstBrace = Math.min(...[trimmed.indexOf('{'), trimmed.indexOf('[')].filter(i => i >= 0));
  if (Number.isFinite(firstBrace)) {
    const last = Math.max(trimmed.lastIndexOf('}'), trimmed.lastIndexOf(']'));
    if (last > firstBrace) { try { return JSON.parse(trimmed.slice(firstBrace, last + 1)); } catch { /* ignore */ } }
  }
  return undefined;
}

export function normalizeToolResult(raw: any): NormalizedToolResult {
  const isError = raw?.isError === true;
  const texts: string[] = [];
  for (const item of raw?.content ?? []) {
    if (item?.type === 'text' && typeof item.text === 'string') texts.push(item.text);
    else if (item?.type === 'resource' && typeof item.resource?.text === 'string') texts.push(item.resource.text);
  }
  const text = texts.join('\n');
  let data = raw?.structuredContent;
  if (data === undefined) data = parseMaybeJson(text);
  return { isError, text, data, raw };
}

export function pickTool(tools: McpTool[], patterns: RegExp[], exclude: RegExp[] = []): McpTool | undefined {
  const scored: Array<{ tool: McpTool; score: number }> = [];
  tools.forEach((tool, order) => {
    if (exclude.some(re => re.test(tool.name))) return;
    let best = -1;
    patterns.forEach((re, idx) => {
      const m = re.exec(tool.name);
      if (m) best = Math.max(best, 100 - idx * 5 - Math.min(20, m.index));
    });
    if (best >= 0) scored.push({ tool, score: best - order * 0.01 });
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.tool;
}

export interface McpCapabilities {
  listTables?: McpTool;
  describeTable?: McpTool;
  readQuery?: McpTool;
  resourceCount: number;
  resources: McpResource[];
  resourceTemplates: McpResource[];
  tools: McpTool[];
  warnings: string[];
}

const WRITE_TOOL_RE = /(write|insert|update|delete|drop|create|alter|truncate|replace|exec|execute|migrate|grant|revoke|backup|restore|import|load|set_config|admin|prune|vacuum)/i;

export function inferCapabilities(tools: McpTool[], resources: McpResource[], templates: McpResource[]): McpCapabilities {
  const warnings: string[] = [];
  const listTables = pickTool(tools, [/^list[_-]?tables?$/i, /list.*tables?/i, /show.*tables?/i, /get.*tables?/i, /^tables?$/i], [WRITE_TOOL_RE]);
  const describeTable = pickTool(tools, [/^describe[_-]?table$/i, /describe.*table/i, /table.*schema/i, /get.*schema/i, /^describe/i, /columns?/i, /schema/i], [WRITE_TOOL_RE]);
  const readQuery = pickTool(tools, [
    /^read[_-]?query$/i, /^query$/i, /^select$/i, /^run[_-]?query$/i, /^read[_-]?only[_-]?query$/i,
    /^sql[_-]?query$/i, /^execute[_-]?sql$/i, /^sql$/i, /read.*query/i, /query/i, /select/i,
  ], [WRITE_TOOL_RE, /search|top|sample|summary|explain|plan/i]);
  if (!listTables && !readQuery && !resources.length && !templates.length) {
    warnings.push('未发现可用的只读表枚举、只读查询或资源读取能力，只能标记为“仅连接”。');
  }
  if (listTables && !readQuery) warnings.push('只发现表枚举工具，未发现只读查询工具，可能无法读取完整表数据。');
  if (readQuery && !describeTable) warnings.push('未发现表结构工具，将从查询结果推断字段类型。');
  if (resources.length) warnings.push(`发现 ${resources.length} 个可读取资源，可作为文件资料接手。`);
  return { listTables, describeTable, readQuery, resourceCount: resources.length + templates.length, resources, resourceTemplates: templates, tools, warnings };
}

export function buildToolArgs(tool: McpTool | undefined, hints: Record<string, unknown>): Record<string, unknown> {
  const props = tool?.inputSchema?.properties ?? {};
  const required = tool?.inputSchema?.required ?? [];
  const args: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(hints)) {
    if (key in props) args[key] = value;
  }
  const propNames = Object.keys(props);
  // 参数名不同但语义相同时做常见映射
  const pick = (...names: string[]) => propNames.find(p => names.some(n => p.toLowerCase() === n.toLowerCase() || p.toLowerCase().includes(n.toLowerCase())));
  if ('sql' in hints) {
    const k = pick('sql', 'query', 'statement', 'sqlQuery', 'sql_query');
    if (k && !(k in args)) args[k] = hints.sql;
  }
  if ('table' in hints) {
    const k = pick('table', 'tableName', 'table_name', 'name');
    if (k && !(k in args)) args[k] = hints.table;
  }
  if ('limit' in hints) {
    const k = pick('limit', 'pageSize', 'page_size', 'maxRows', 'first');
    if (k && !(k in args)) args[k] = hints.limit;
  }
  if ('offset' in hints) {
    const k = pick('offset', 'skip', 'start');
    if (k && !(k in args)) args[k] = hints.offset;
  }
  for (const name of required) {
    if (args[name] !== undefined) continue;
    const lower = name.toLowerCase();
    if (lower.includes('sql') || lower.includes('query') || lower.includes('statement')) args[name] = hints.sql ?? 'SELECT 1';
    else if (lower.includes('table')) args[name] = hints.table ?? '';
    else if (lower.includes('limit')) args[name] = hints.limit ?? 100;
    else if (lower.includes('offset')) args[name] = hints.offset ?? 0;
  }
  return args;
}

export function normalizeTableList(data: any, text: string): string[] {
  const names: string[] = [];
  const push = (v: any) => {
    if (typeof v === 'string') {
      const s = v.trim();
      if (s && !/^(table|tables|name|名称)[:：]?$/i.test(s)) names.push(s);
    } else if (v && typeof v === 'object') {
      const name = v.name ?? v.table ?? v.tableName ?? v.table_name ?? v.TABLE_NAME ?? v.TABLE ?? v.id;
      if (typeof name === 'string' && name.trim()) names.push(name.trim());
    }
  };
  if (Array.isArray(data)) data.forEach(push);
  else if (data && typeof data === 'object') {
    for (const key of ['tables', 'data', 'rows', 'items', 'result']) {
      const value = (data as any)[key];
      if (Array.isArray(value)) { value.forEach(push); break; }
      if (typeof value === 'string' && value.trim()) {
        const parsed = parseMaybeJson(value);
        if (Array.isArray(parsed)) { parsed.forEach(push); break; }
      }
    }
    if (!names.length) {
      for (const [k, v] of Object.entries(data)) {
        if (Array.isArray(v) && /table/i.test(k)) v.forEach(push);
      }
    }
  }
  if (!names.length && text) {
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*(?:[-*•]|\d+[.)])?\s*([A-Za-z_][\w.$-]*)\s*(?:\(|:|—|-|$)/.exec(line);
      if (m && !/^(table|tables|name|total|count)$/i.test(m[1])) names.push(m[1]);
    }
  }
  return [...new Set(names)].slice(0, 500);
}

export interface TableDatasetResult {
  columns: ColumnDef[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  truncated: boolean;
}

export function normalizeRowsPayload(data: any, text: string): { columns: string[]; rows: Array<Record<string, unknown>>; rowCount?: number; truncated?: boolean } {
  let obj = data;
  if (obj === undefined && text) obj = parseMaybeJson(text);
  let rows: any[] = [];
  let columns: string[] = [];
  let rowCount: number | undefined;
  let truncated = false;
  if (Array.isArray(obj)) rows = obj;
  else if (obj && typeof obj === 'object') {
    for (const key of ['rows', 'data', 'results', 'records', 'items', 'result']) {
      if (Array.isArray((obj as any)[key])) { rows = (obj as any)[key]; break; }
    }
    if (Array.isArray((obj as any).columns)) columns = (obj as any).columns.map((c: any) => typeof c === 'string' ? c : c?.name ?? c?.column ?? String(c)).filter(Boolean);
    if (typeof (obj as any).rowCount === 'number') rowCount = (obj as any).rowCount;
    if (typeof (obj as any).count === 'number') rowCount ??= (obj as any).count;
    if (typeof (obj as any).total === 'number') rowCount ??= (obj as any).total;
    if ((obj as any).truncated === true || (obj as any).isTruncated === true) truncated = true;
  }
  const normalized: Array<Record<string, unknown>> = [];
  for (const r of rows) {
    if (Array.isArray(r)) {
      if (!columns.length) columns = r.map((_, i) => `col_${i + 1}`);
      const rec: Record<string, unknown> = {};
      columns.forEach((c, i) => { rec[c] = r[i] ?? null; });
      normalized.push(rec);
    } else if (r && typeof r === 'object') {
      normalized.push({ ...(r as Record<string, unknown>) });
      if (!columns.length) columns = Object.keys(r);
      else for (const k of Object.keys(r)) if (!columns.includes(k)) columns.push(k);
    }
  }
  if (!columns.length && normalized.length) columns = Object.keys(normalized[0]);
  return { columns, rows: normalized, rowCount, truncated };
}

export function columnsFromRows(columns: string[], rows: Array<Record<string, unknown>>, descriptions: Record<string, string> = {}): ColumnDef[] {
  const out: ColumnDef[] = columns.map(name => {
    let type: ColumnDef['type'] = 'text';
    const vals = rows.map(r => r[name]).filter(v => v !== null && v !== undefined && v !== '');
    if (vals.length) {
      if (vals.every(v => typeof v === 'number' && Number.isInteger(v) || typeof v === 'string' && /^-?(?:0|[1-9]\d{0,14})$/.test(v.trim()))) type = 'integer';
      else if (vals.every(v => (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'string' && /^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,10})?$/.test(v.trim()))) type = 'real';
      else if (vals.every(v => /^(true|false|yes|no|是|否|0|1)$/i.test(String(v).trim()))) type = 'boolean';
      else if (vals.every(v => /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(String(v).trim()))) type = 'datetime';
    }
    return { name, type, ...(descriptions[name] ? { description: descriptions[name] } : {}) };
  });
  return out;
}

export function quoteSqlIdent(name: string): string {
  return `"${String(name).replace(/"/g, '""')}"`;
}

export function isReadOnlySelect(sql: string): boolean {
  const clean = sql.trim().replace(/^--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (!/^(select|with|explain)\b/i.test(clean)) return false;
  if (clean.includes(';') && clean.replace(/;\s*$/, '').includes(';')) return false;
  if (/\b(insert|update|delete|drop|alter|create|truncate|replace|attach|detach|pragma|vacuum|reindex|grant|revoke|merge|call|copy|into\s+outfile|load_extension)\b/i.test(clean)) return false;
  return true;
}