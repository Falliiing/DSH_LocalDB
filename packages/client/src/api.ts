export interface ApiError extends Error { status?: number }

const sharedReads = new Set(['bootstrap','space.list','dataset.list','dataset.get','kb.list','kb.get','kb.documents','kb.chunks',
  'job.list','mcp.counts','mcp.connections','mcp.sync.list','table.preview','chunk.get']);
const pending = new Map<string, Promise<any>>();

// Share only identical, simultaneous reads. Do not retain completed data or
// allow a read made before a mutation to supply a post-mutation refresh.
export async function call<T = any>(action: string, params: Record<string, any> = {}): Promise<T> {
  const body = JSON.stringify({action,params});
  if (!sharedReads.has(action)) {
    pending.clear();
    try { return await send<T>(body); } finally { pending.clear(); }
  }
  const found = pending.get(body);
  if (found) return found;
  const request = send<T>(body);
  pending.set(body,request);
  try { return await request; }
  finally { if (pending.get(body)===request) pending.delete(body); }
}

async function send<T>(body: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api/localdb', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body,
    });
  } catch (error) {
    throw new Error(`无法连接本地数据库服务（请确认插件已启用并重启 DSH）：${error instanceof Error ? error.message : String(error)}`);
  }
  const text = await res.text();
  let json: any;
  try { json = text ? JSON.parse(text) : {}; } catch { throw new Error(`本地数据库服务返回非 JSON 响应（HTTP ${res.status}）`); }
  if (!res.ok || json.ok === false) throw new Error(json.error || `请求失败（HTTP ${res.status}）`);
  return json.value as T;
}

export function uploadFile<T = any>(action: 'asset.upload' | 'table.upload', datasetId: string, file: File, extra: Record<string, string> = {}): Promise<T> {
  pending.clear();
  const qs = new URLSearchParams({ action, datasetId, filename: file.name, ...extra });
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/localdb?${qs.toString()}`);
    xhr.setRequestHeader('content-type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (extra.__onProgress) { /* reserved */ } };
    xhr.onerror = () => reject(new Error('上传失败：无法连接本地数据库服务'));
    xhr.onload = () => {
      pending.clear();
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && json.ok !== false) resolve(json.value as T);
        else reject(new Error(json.error || `上传失败（HTTP ${xhr.status}）`));
      } catch { reject(new Error(`上传失败：响应格式异常（HTTP ${xhr.status}）`)); }
    };
    xhr.send(file);
  });
}

export function fileUrl(assetId: string, inline = false): string {
  return `/api/localdb?action=asset.file&id=${encodeURIComponent(assetId)}${inline ? '&inline=1' : ''}`;
}

export const TYPE_LABEL: Record<string, string> = { document: '文档', data: '数据', image: '图片', av: '音视频', file: '文件', table: '表格' };
export const SCENARIO_LABEL: Record<string, string> = {
  basic: '文档搜索', vision: '视觉理解', fast: '极速检索', data_table: '数据查询', image_qa: '图片问答', av_qa: '音视频问答',
};
export const KB_STATUS_LABEL: Record<string, string> = {
  ready: '已就绪', pending: '待索引', indexing: '索引中', partial: '部分失败', failed: '失败', empty: '暂无数据',
};
export const JOB_STATUS_LABEL: Record<string, string> = {
  queued: '排队中', running: '执行中', succeeded: '已完成', failed: '失败', cancelled: '已取消', paused: '已暂停',
};
export const SYNC_STATUS_LABEL: Record<string, string> = {
  queued: '排队中', running: '同步中', ready: '已同步', failed: '同步失败', cancelled: '已取消', stale: '需重新同步', disconnected: '已断开（本地保留）', paused: '已暂停',
};

export function fmtTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const now = Date.now();
  const diff = now - d.getTime();
  const pad = (n: number) => String(n).padStart(2, '0');
  if (diff >= 0 && diff < 60_000) return '刚刚';
  if (diff >= 0 && diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff >= 0 && diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function fmtNumber(n?: number): string {
  if (n === undefined || n === null || !Number.isFinite(Number(n))) return '—';
  return Number(n).toLocaleString('zh-CN');
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
