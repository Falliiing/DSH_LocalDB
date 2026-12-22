import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Engine, type DshServerInfo } from './engine.ts';
import { createLocalDbTools } from './tools.ts';
import type { McpConnectionConfig } from './mcp.ts';

export const name = '@dsh-external/localdb';
export const inject = ['tools'];
export const ROUTE_PATH = '/api/localdb';
const VERSION = '1.2.2';
const __dirname = dirname(fileURLToPath(import.meta.url));

export interface Config {
  enabled?: boolean;
  dataDir?: string;
  autoSync?: boolean;
  syncIntervalSeconds?: number;
}

const NO_STORE = { 'cache-control': 'no-store, max-age=0', 'x-content-type-options': 'nosniff' };

export function defaultDataDir(): string {
  if (process.env.DSH_LOCALDB_DATA) return process.env.DSH_LOCALDB_DATA;
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'DSH-LocalDB');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'DSH-LocalDB');
  return join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'dsh-localdb');
}

/* ---------------------------- DSH mcpManager 只读发现 ---------------------------- */

function unwrap(value: any): any {
  let current = value;
  for (let i = 0; i < 4; i++) {
    if (current && typeof current === 'object' && typeof current.get === 'function' && !('transport' in current) && !('command' in current) && !('url' in current)) {
      try { current = current.get(); continue; } catch { break; }
    }
    if (current && typeof current === 'object' && 'value' in current && !('transport' in current) && !('command' in current) && !('url' in current)) { current = current.value; continue; }
    break;
  }
  return current;
}

async function resolveCredentialTemplates(ctx: any, input: any): Promise<{ value: any; unresolved: string[] }> {
  const unresolved: string[] = [];
  const creds = (() => { try { return ctx.get?.('credentials') ?? ctx.get?.('credential') ?? ctx.get?.('secrets'); } catch { return undefined; } })();
  const resolveOne = async (ref: string): Promise<string | undefined> => {
    if (!creds) return undefined;
    for (const method of ['resolve', 'get', 'read', 'getSecret']) {
      if (typeof creds[method] === 'function') {
        try {
          let v = await creds[method](ref);
          if (v && typeof v === 'object') v = v.value ?? v.secret ?? v.token ?? v.password ?? v.text;
          if (typeof v === 'string') return v;
        } catch { /* try next */ }
      }
    }
    return undefined;
  };
  const walk = async (value: any): Promise<any> => {
    if (typeof value === 'string') {
      const matches = [...value.matchAll(/\$\{credential:([^}]+)\}/g)];
      if (!matches.length) return value;
      let out = value;
      for (const m of matches) {
        const resolved = await resolveOne(m[1]);
        if (resolved === undefined) { unresolved.push(m[1]); continue; }
        out = out.replace(m[0], resolved);
      }
      return out;
    }
    if (Array.isArray(value)) return Promise.all(value.map(walk));
    if (value && typeof value === 'object') {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(value)) out[k] = await walk(v);
      return out;
    }
    return value;
  };
  return { value: await walk(input), unresolved };
}

async function discoverDshServers(ctx: any, namesOnly = false): Promise<DshServerInfo[]> {
  const mgr = (() => { try { return ctx.get?.('mcpManager') ?? ctx.get?.('mcp'); } catch { return undefined; } })();
  if (!mgr) return [];
  const connectedNames = new Set<string>();
  if (!namesOnly) try { const l = mgr.list?.(); if (Array.isArray(l)) for (const name of l) connectedNames.add(String(name)); } catch { /* ignore */ }
  const entries: Record<string, any> = {};
  try {
    const snap = mgr.config?.servers;
    const value = typeof snap?.get === 'function' ? snap.get() : (snap?.value ?? snap);
    if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) entries[k] = unwrap(v);
  } catch { /* ignore */ }
  try {
    const regs = mgr.registrations;
    const iterable = regs instanceof Map ? regs.entries() : (regs && typeof regs === 'object' ? Object.entries(regs) : []);
    for (const pair of iterable as any) {
      const [k, v] = pair;
      const unwrapped = unwrap(v);
      if (unwrapped) entries[k] = { ...(entries[k] ?? {}), ...(typeof unwrapped === 'object' ? unwrapped : {}) };
    }
  } catch { /* ignore */ }
  const result: DshServerInfo[] = [];
  for (const [serverName, rawEntry] of Object.entries(entries)) {
    const entry = unwrap(rawEntry);
    if (!entry || typeof entry !== 'object' || entry.deleted === true) continue;
    const enabled = entry.enabled !== false;
    if (namesOnly) { result.push({name:serverName,enabled}); continue; }
    const connected = connectedNames.has(serverName);
    let status = connected ? 'connected' : 'disconnected';
    let error: string | undefined;
    const rawTransport = String(entry.transport ?? entry.type ?? '').toLowerCase();
    let config: McpConnectionConfig | null = null;
    try {
      if (rawTransport === 'stdio' || entry.command) {
        const resolved = await resolveCredentialTemplates(ctx, { command: entry.command, args: entry.args ?? [], env: entry.env ?? {}, cwd: entry.cwd });
        if (resolved.unresolved.length) error = `凭据引用未解析：${resolved.unresolved.join('、')}`;
        else if (typeof resolved.value.command === 'string' && resolved.value.command) {
          config = { name: serverName, transport: 'stdio', command: resolved.value.command, args: Array.isArray(resolved.value.args) ? resolved.value.args.map(String) : [], env: resolved.value.env ?? {}, cwd: resolved.value.cwd, enabled };
        }
      } else if (/http|sse|streamable/.test(rawTransport) || entry.url) {
        const resolved = await resolveCredentialTemplates(ctx, { url: entry.url, headers: entry.headers ?? {} });
        if (resolved.unresolved.length) error = `凭据引用未解析：${resolved.unresolved.join('、')}`;
        else if (typeof resolved.value.url === 'string' && resolved.value.url) {
          config = { name: serverName, transport: 'streamable-http', url: resolved.value.url, headers: resolved.value.headers ?? {}, enabled };
        }
      } else if (connected) {
        status = 'connected';
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    result.push({ name: serverName, enabled, connected, status, error, config });
  }
  return result;
}

/* ---------------------------------- 路由处理 ---------------------------------- */

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...NO_STORE } });
}

function safeDisposition(filename: string, inline: boolean): string {
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback || 'file'}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

async function handleRequest(engine: Engine, request: Request, lifetimeSignal: AbortSignal): Promise<Response> {
  const url = new URL(request.url);
  const qAction = url.searchParams.get('action') || '';
  const signal = AbortSignal.any([request.signal, lifetimeSignal]);
  try {
    if (request.method === 'GET') {
      if (qAction === 'asset.file') {
        const id = url.searchParams.get('id') || '';
        const inlineParam = url.searchParams.get('inline') === '1';
        const file = engine.assetFile({ id, download: !inlineParam });
        const safeInlineTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp']);
        const inline = inlineParam && safeInlineTypes.has(file.mime.toLowerCase());
        const headers: Record<string, string> = {
          'content-type': inline ? file.mime : (file.mime === 'application/pdf' && inlineParam ? 'application/pdf' : 'application/octet-stream'),
          'content-disposition': safeDisposition(file.filename, inline),
          'content-length': String(file.buffer.byteLength),
          'cache-control': 'private, max-age=60',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
        };
        return new Response(new Uint8Array(file.buffer), { status: 200, headers });
      }
      if (qAction === 'health') return json({ ok: true, value: { version: VERSION, route: ROUTE_PATH, dataDir: engine.ldb.dataDir } });
      return json({ ok: false, error: '不支持的 GET 操作' }, 404);
    }
    if (request.method === 'POST' && (qAction === 'asset.upload' || qAction === 'table.upload')) {
      const datasetId = url.searchParams.get('datasetId') || '';
      const filename = url.searchParams.get('filename') || '未命名文件';
      const buffer = Buffer.from(await request.arrayBuffer());
      signal.throwIfAborted();
      if (!buffer.byteLength) return json({ ok: false, error: '上传内容为空' }, 400);
      if (buffer.byteLength > 200 * 1024 * 1024) return json({ ok: false, error: '单个文件超过 200MB 上限' }, 413);
      if (qAction === 'asset.upload') {
        const value = engine.uploadAsset({
          datasetId, filename, buffer, mime: url.searchParams.get('mime') || undefined,
          categoryId: url.searchParams.get('categoryId') || null, kbId: url.searchParams.get('kbId') || undefined,
          description: url.searchParams.get('description') || '',
        });
        return json({ ok: true, value });
      }
      const value = engine.tableUploadBuffer({
        datasetId, filename, buffer, mode: url.searchParams.get('mode') === 'append' ? 'append' : 'replace',
        source: { upload: { filename, at: new Date().toISOString() } },
      });
      return json({ ok: true, value });
    }
    if (request.method !== 'POST') return json({ ok: false, error: 'Method Not Allowed' }, 405);
    let payload: any;
    try { payload = await request.json(); } catch { return json({ ok: false, error: '请求体不是有效 JSON' }, 400); }
    const action = typeof payload?.action === 'string' ? payload.action : '';
    const params = payload?.params && typeof payload.params === 'object' ? payload.params : {};
    if (!action) return json({ ok: false, error: '缺少 action' }, 400);
    signal.throwIfAborted();
    const value = await engine.call(action, params);
    return json({ ok: true, value });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof Error && error.name === 'AbortError') return json({ ok: false, error: '请求已取消' }, 499);
    return json({ ok: false, error: message }, /不存在|不能为空|已存在|请|仅支持|只允许|无法|超过|未找到/.test(message) ? 400 : 400);
  }
}

/* ---------------------------------- 插件入口 ---------------------------------- */

export function apply(ctx: any, input?: Config): void {
  const config: Config = { enabled: true, autoSync: true, syncIntervalSeconds: 900, ...(input ?? {}) };
  if (config.enabled === false) {
    ctx.logger?.(name)?.info?.('DSH 本地数据库插件已在配置中停用');
    return;
  }
  const dataDir = config.dataDir || defaultDataDir();
  let engine: Engine;
  try {
    engine = new Engine({
      dataDir, version: VERSION,
      demoServerPath: join(__dirname, 'demo-server.mjs'),
      dshServers: namesOnly => discoverDshServers(ctx,namesOnly),
      log: (message) => ctx.logger?.(name)?.info?.(message),
    });
  } catch (error) {
    ctx.logger?.(name)?.error?.(`DSH 本地数据库初始化失败：${error instanceof Error ? error.stack || error.message : String(error)}`);
    return;
  }
  ctx.logger?.(name)?.info?.(`DSH 本地数据库已就绪：${dataDir}（Node ${process.versions.node} / SQLite ${process.versions.sqlite}）`);

  // 只读对话工具
  try {
    for (const tool of createLocalDbTools(engine)) ctx.tools.register(tool);
  } catch (error) {
    ctx.logger?.(name)?.error?.(`注册 localdb 工具失败：${error instanceof Error ? error.message : String(error)}`);
  }

  // 可选的系统提示上下文：引导模型优先查本地知识库
  try {
    if (typeof ctx.inject === 'function') {
      ctx.inject(['systemPrompt'], (scope: any) => {
        const prompt = scope.get?.('systemPrompt');
        if (!prompt?.context) return;
        scope.effect(() => prompt.context({
          name: 'dsh-localdb-guidance', order: 215, interpolate: false,
          text: () => '【DSH 本地数据库】已启用本地知识库与数据集工具：回答内部资料问题前先用 localdb_kb_list / localdb_search 检索，需要核对原文或引用时调用 localdb_evidence；统计或明细问题用 localdb_dataset_list / localdb_query_table。引用证据时注明知识库与文件；无依据时明确说明未在本地知识库中找到。',
        }));
      });
    }
  } catch { /* 旧版本没有 systemPrompt 时忽略 */ }

  // HTTP 路由
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (scope: any) => {
      const connection = scope.get?.('connection');
      if (!connection?.fetch?.register) {
        ctx.logger?.(name)?.warn?.('当前 DSH 版本缺少 connection.fetch.register，界面无法连接本地数据库服务；工具仍可使用。');
        return;
      }
      const lifetime = new AbortController();
      scope.effect(() => {
        const dispose = connection.fetch.register({
          path: ROUTE_PATH,
          methods: ['GET', 'POST'],
          requestBody: 'buffered',
          fetch: (request: Request) => handleRequest(engine, request, lifetime.signal),
        });
        return () => { try { lifetime.abort(); } catch { /* ignore */ } try { dispose?.(); } catch { /* ignore */ } };
      });
    });
  }

  // 自动同步定时器
  let timer: NodeJS.Timeout | undefined;
  let first: NodeJS.Timeout | undefined;
  if (config.autoSync !== false) {
    const tick = () => { void engine.runDueSyncs(3).catch(() => {}); };
    first = setTimeout(tick, 8000);
    try { (first as any).unref?.(); } catch { /* ignore */ }
    timer = setInterval(tick, 60_000);
    try { (timer as any).unref?.(); } catch { /* ignore */ }
  }

  try {
    ctx.effect?.(() => () => {
      if (timer) clearInterval(timer);
      if (first) clearTimeout(first);
      try { engine.close(); } catch { /* ignore */ }
    });
  } catch { /* ignore */ }
}

export { Engine } from './engine.ts';
export { createLocalDbTools } from './tools.ts';
