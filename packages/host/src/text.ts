import { inflateRawSync, inflateSync } from 'node:zlib';

export type ChunkStrategy = 'smart' | 'length' | 'page' | 'title' | 'regex' | 'symbol';

export interface ChunkConfig {
  strategy: ChunkStrategy;
  maxTokens: number;
  overlap: number;
  delimiter: string;
  regex: string;
  headerRow: boolean;
  parentMode: boolean;
}

export const DEFAULT_CHUNK_CONFIG: ChunkConfig = {
  strategy: 'smart', maxTokens: 600, overlap: 40, delimiter: '\n\n', regex: '', headerRow: true, parentMode: false,
};

export function normalizeChunkConfig(input: any): ChunkConfig {
  const strategy = ['smart', 'length', 'page', 'title', 'regex', 'symbol'].includes(input?.strategy) ? input.strategy : 'smart';
  return {
    strategy,
    maxTokens: clampInt(input?.maxTokens, 600, 10, 6000),
    overlap: clampInt(input?.overlap, 40, 0, 1200),
    delimiter: typeof input?.delimiter === 'string' && input.delimiter ? input.delimiter : '\n\n',
    regex: typeof input?.regex === 'string' ? input.regex : '',
    headerRow: input?.headerRow !== false,
    parentMode: input?.parentMode === true,
  };
}

export function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export function isCjkCode(code: number): boolean {
  return (code >= 0x3400 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0x3040 && code <= 0x30ff) || (code >= 0xac00 && code <= 0xd7af);
}

export function approxTokens(text: string): number {
  let cjk = 0;
  let other = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (isCjkCode(cp)) cjk++;
    else if (!/\s/.test(ch)) other++;
  }
  return Math.max(1, cjk + Math.ceil(other / 4));
}

function cjkRatio(text: string): number {
  let cjk = 0, total = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (/\s/.test(ch)) continue;
    total++;
    if (isCjkCode(cp)) cjk++;
  }
  return total === 0 ? 0 : cjk / total;
}

function tailByTokens(text: string, maxTokens: number): string {
  if (maxTokens <= 0) return '';
  const chars = Array.from(text);
  const ratio = cjkRatio(text) >= 0.3 ? 1 : 4;
  const budget = Math.max(1, Math.floor(maxTokens * ratio));
  if (chars.length <= budget) return text;
  return chars.slice(chars.length - budget).join('');
}

function hardSplit(text: string, maxTokens: number): string[] {
  const ratio = cjkRatio(text) >= 0.3 ? 1 : 4;
  const budget = Math.max(1, Math.floor(maxTokens * ratio));
  const chars = Array.from(text);
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += budget) out.push(chars.slice(i, i + budget).join(''));
  return out;
}

function splitParagraphs(text: string): string[] {
  return text.split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
}

function splitSentences(paragraph: string): string[] {
  const result: string[] = [];
  let current = '';
  for (const ch of paragraph) {
    current += ch;
    if (/[。！？!?；;\n]/.test(ch)) {
      if (current.trim()) result.push(current.trim());
      current = '';
    }
  }
  if (current.trim()) result.push(current.trim());
  return result.length ? result : [paragraph];
}

function unitsFor(text: string, maxTokens: number): string[] {
  const units: string[] = [];
  for (const para of splitParagraphs(text)) {
    if (approxTokens(para) <= maxTokens) { units.push(para); continue; }
    for (const sentence of splitSentences(para)) {
      if (approxTokens(sentence) <= maxTokens) units.push(sentence);
      else units.push(...hardSplit(sentence, maxTokens));
    }
  }
  return units;
}

function packUnits(units: string[], maxTokens: number, overlap: number, joiner = '\n'): string[] {
  const chunks: string[] = [];
  let current = '';
  let currentTokens = 0;
  for (const unit of units) {
    const tokens = approxTokens(unit);
    if (current && currentTokens + tokens + 1 > maxTokens) {
      chunks.push(current);
      const tail = tailByTokens(current, overlap);
      current = tail ? `${tail}${joiner}${unit}` : unit;
      currentTokens = approxTokens(current);
    } else {
      current = current ? `${current}${joiner}${unit}` : unit;
      currentTokens = approxTokens(current);
    }
  }
  if (current.trim()) chunks.push(current);
  return chunks.map(c => c.trim()).filter(Boolean);
}

interface Section { title: string; body: string; }

export function splitSections(text: string): Section[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const sections: Section[] = [];
  let title = '';
  let body: string[] = [];
  let sawHeading = false;
  const flush = () => {
    if (body.join('\n').trim() || title) sections.push({ title, body: body.join('\n').trim() });
    body = [];
  };
  for (const line of lines) {
    const m = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) {
      flush();
      title = m[2].trim();
      sawHeading = true;
    } else {
      body.push(line);
    }
  }
  flush();
  if (!sawHeading) return [{ title: '', body: text.trim() }];
  return sections.filter(s => s.body || s.title);
}

export function chunkText(raw: string, input?: Partial<ChunkConfig>): Array<{ title: string; content: string; length: number }> {
  const config = normalizeChunkConfig(input);
  const text = raw.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim();
  if (!text) return [];
  const max = config.maxTokens;
  const overlap = Math.min(config.overlap, Math.floor(max / 2));
  const results: Array<{ title: string; content: string; length: number }> = [];
  const push = (title: string, content: string) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    results.push({ title: title.slice(0, 200), content: trimmed, length: approxTokens(trimmed) });
  };

  if (config.strategy === 'title') {
    const sections = splitSections(text);
    if (!sections.some(s => s.title)) {
      for (const content of packUnits(unitsFor(text, max), max, overlap)) push('正文', content);
    } else {
      for (const section of sections) {
        const body = section.body.trim();
        const title = section.title || '正文';
        if (!body) { push(title, title); continue; }
        const pieces = packUnits(unitsFor(body, max), max, overlap);
        pieces.forEach((piece, i) => push(pieces.length > 1 ? `${title}（${i + 1}）` : title, piece));
      }
    }
  } else if (config.strategy === 'page') {
    const pages = text.split(/\f|(?:\n|^)---\s*page\s*\d+\s*---(?:\n|$)/i).map(p => p.trim()).filter(Boolean);
    pages.forEach((page, idx) => {
      for (const content of packUnits(unitsFor(page, max), max, overlap)) push(`第 ${idx + 1} 页`, content);
    });
  } else if (config.strategy === 'length') {
    const ratio = cjkRatio(text) >= 0.3 ? 1 : 4;
    const chars = Array.from(text);
    const size = Math.max(1, Math.floor(max * ratio));
    const step = Math.max(1, size - Math.floor(overlap * ratio));
    let index = 0;
    for (let i = 0; i < chars.length; i += step) {
      push(`片段 ${++index}`, chars.slice(i, i + size).join(''));
      if (i + size >= chars.length) break;
    }
  } else if (config.strategy === 'regex' || config.strategy === 'symbol') {
    let parts: string[] = [text];
    if (config.strategy === 'symbol') {
      parts = text.split(config.delimiter || '\n\n');
    } else {
      try {
        const re = new RegExp(config.regex || '\\n\\s*\\n', 'g');
        parts = text.split(re);
      } catch {
        parts = [text];
      }
    }
    parts = parts.map(p => p.trim()).filter(Boolean);
    let idx = 0;
    for (const part of parts) {
      for (const content of packUnits(unitsFor(part, max), max, overlap)) push(`分段 ${++idx}`, content);
    }
  } else {
    // smart：按标题分节，节内按段/句聚合；无标题时整篇处理。
    const sections = splitSections(text);
    if (sections.length > 1 || sections[0]?.title) {
      for (const section of sections) {
        const body = section.body || section.title;
        const pieces = packUnits(unitsFor(body, max), max, overlap);
        pieces.forEach((piece, i) => push(section.title ? (pieces.length > 1 ? `${section.title}（${i + 1}）` : section.title) : `片段 ${i + 1}`, piece));
      }
    } else {
      const pieces = packUnits(unitsFor(text, max), max, overlap);
      pieces.forEach((piece, i) => push(`片段 ${i + 1}`, piece));
    }
  }
  return results;
}

/* ------------------------------- 中文双字全文索引 ------------------------------- */

export function cjkRuns(text: string): string[] {
  const runs: string[] = [];
  let current = '';
  for (const ch of text) {
    if (isCjkCode(ch.codePointAt(0)!)) current += ch;
    else if (current) { runs.push(current); current = ''; }
  }
  if (current) runs.push(current);
  return runs;
}

export function latinTokens(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(/[a-z0-9_]+(?:[.\-_][a-z0-9_]+)*/g)) {
    const token = m[0];
    if (token.length >= 2 || /\d/.test(token)) out.push(token);
  }
  return out;
}

export function bigramsFor(text: string): string {
  const tokens: string[] = [];
  for (const run of cjkRuns(text)) {
    const chars = Array.from(run);
    if (chars.length === 1) { tokens.push(chars[0]); continue; }
    for (let i = 0; i < chars.length - 1; i++) tokens.push(chars[i] + chars[i + 1]);
  }
  for (const token of latinTokens(text)) tokens.push(token);
  return tokens.join(' ');
}

export function queryTerms(query: string): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  const push = (term: string) => {
    const t = term.trim().toLowerCase();
    if (t && !seen.has(t)) { seen.add(t); terms.push(t); }
  };
  for (const part of query.trim().split(/[\s,，。！？!?;；:：、|/\\()（）\[\]【】"'“”]+/)) {
    if (!part) continue;
    if (cjkRuns(part).length && part.length > 1) {
      // 中文连续串：整体作为一个词，同时保留更短的子串用于召回（如“数据库检索”）。
      push(part);
      const chars = Array.from(part);
      if (chars.length > 2) {
        push(chars.slice(0, 2).join(''));
        push(chars.slice(-2).join(''));
      }
    } else push(part);
  }
  if (!terms.length && query.trim()) push(query.trim());
  return terms.slice(0, 12);
}

export function ftsMatchExpression(terms: string[]): string {
  const phrases: string[] = [];
  for (const term of terms) {
    if (/^[a-z0-9_.\-]+$/i.test(term)) {
      phrases.push(`"${term.replace(/"/g, '')}"`);
      continue;
    }
    const runs = cjkRuns(term);
    const grams: string[] = [];
    for (const run of runs) {
      const chars = Array.from(run);
      if (chars.length === 1) grams.push(chars[0]);
      else for (let i = 0; i < chars.length - 1; i++) grams.push(chars[i] + chars[i + 1]);
    }
    for (const token of latinTokens(term)) grams.push(token);
    if (grams.length) phrases.push(`"${grams.join(' ')}"`);
  }
  return phrases.join(' OR ');
}

/* --------------------------------- 本地向量 --------------------------------- */

export const EMBEDDING_DIM = 384;
export const EMBEDDING_MODEL = 'localdb-hash-ngram-v1';

function hash32(text: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function embedText(text: string, dim = EMBEDDING_DIM): Float32Array {
  const vector = new Float32Array(dim);
  const counts = new Map<string, number>();
  const add = (feature: string, weight = 1) => counts.set(feature, (counts.get(feature) ?? 0) + weight);
  for (const gram of bigramsFor(text).split(' ')) if (gram) add(`g:${gram}`, 1);
  for (const token of latinTokens(text)) {
    add(`w:${token}`, 1.2);
    if (token.length >= 4) for (let i = 0; i <= token.length - 3; i++) add(`c:${token.slice(i, i + 3)}`, 0.35);
  }
  for (const run of cjkRuns(text)) {
    const chars = Array.from(run);
    for (let i = 0; i <= chars.length - 3; i++) add(`t:${chars.slice(i, i + 3).join('')}`, 0.5);
  }
  for (const [feature, tf] of counts) {
    const h = hash32(feature);
    const index = h % dim;
    const sign = (hash32(feature, 0x9e3779b9) & 1) === 1 ? 1 : -1;
    vector[index] += sign * (1 + Math.log(tf));
  }
  let norm = 0;
  for (let i = 0; i < dim; i++) norm += vector[i] * vector[i];
  norm = Math.sqrt(norm);
  if (norm > 0) for (let i = 0; i < dim; i++) vector[i] /= norm;
  return vector;
}

export function embeddingToBuffer(vector: Float32Array): Uint8Array {
  return new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);
}

export function bufferToEmbedding(value: unknown): Float32Array | null {
  if (!value) return null;
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value as ArrayBufferLike);
  if (bytes.byteLength % 4 !== 0 || bytes.byteLength === 0) return null;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Float32Array(copy.buffer, 0, copy.byteLength / 4);
}

export function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

/* ------------------------------- 元数据字段抽取 ------------------------------- */

export interface MetadataField {
  key: string;
  label?: string;
  mode: 'constant' | 'filename' | 'category' | 'regex' | 'keyword' | 'model';
  value?: string;
  pattern?: string;
  keywords?: string[];
  filter?: boolean;
  context?: boolean;
}

export function normalizeMetadataFields(input: unknown): MetadataField[] {
  if (!Array.isArray(input)) return [];
  const fields: MetadataField[] = [];
  for (const raw of input.slice(0, 5)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const key = String(r.key ?? '').trim().slice(0, 40);
    if (!key) continue;
    const mode = ['constant', 'filename', 'category', 'regex', 'keyword', 'model'].includes(String(r.mode)) ? String(r.mode) as MetadataField['mode'] : 'constant';
    fields.push({
      key, label: String(r.label ?? key).slice(0, 40), mode,
      value: typeof r.value === 'string' ? r.value.slice(0, 200) : '',
      pattern: typeof r.pattern === 'string' ? r.pattern.slice(0, 300) : '',
      keywords: Array.isArray(r.keywords) ? r.keywords.map(String).slice(0, 30) : (typeof r.keywords === 'string' ? r.keywords.split(/[,，\n]/).map(s => s.trim()).filter(Boolean) : []),
      filter: r.filter !== false,
      context: r.context === true,
    });
  }
  return fields;
}

export function extractMetadataField(field: MetadataField, ctx: { filename: string; category: string; content: string; title?: string }): string {
  switch (field.mode) {
    case 'constant': return field.value ?? '';
    case 'filename': return ctx.filename;
    case 'category': return ctx.category;
    case 'keyword': {
      for (const kw of field.keywords ?? []) {
        if (kw && ctx.content.toLowerCase().includes(kw.toLowerCase())) return kw;
      }
      return '';
    }
    case 'regex': {
      if (!field.pattern) return '';
      try {
        const match = new RegExp(field.pattern, 'm').exec(ctx.content);
        return match ? (match[1] ?? match[0]).slice(0, 200) : '';
      } catch { return ''; }
    }
    case 'model': return '';
    default: return '';
  }
}

/* --------------------------------- 表格工具 --------------------------------- */

export interface ColumnDef {
  name: string;
  type: 'text' | 'integer' | 'real' | 'boolean' | 'datetime';
  description?: string;
  primaryKey?: boolean;
}

export interface ParsedTable {
  name?: string;
  columns: ColumnDef[];
  rows: Array<Record<string, unknown>>;
  headers: string[];
  sheetNames?: string[];
}

export function parseDelimited(input: string, delimiter?: string): string[][] {
  let text = input.replace(/^\uFEFF/, '');
  let delim = delimiter;
  if (!delim) {
    const firstLine = text.split(/\r?\n/).slice(0, 5).join('\n');
    const counts: Record<string, number> = { ',': 0, '\t': 0, ';': 0 };
    for (const ch of firstLine) if (ch in counts) counts[ch]++;
    delim = counts['\t'] > counts[','] && counts['\t'] >= counts[';'] ? '\t' : counts[';'] > counts[','] ? ';' : ',';
  }
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(v => v !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some(v => v !== '')) rows.push(row); }
  // 补齐列数
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  return rows.map(r => { while (r.length < width) r.push(''); return r; });
}

const INT_RE = /^-?(?:0|[1-9]\d{0,14})$/;
const NUM_RE = /^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,10})?$/;
const BOOL_RE = /^(?:true|false|是|否|yes|no)$/i;
const DATE_RE = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

export function inferType(values: unknown[]): ColumnDef['type'] {
  const present = values.filter(v => v !== null && v !== undefined && String(v).trim() !== '');
  if (!present.length) return 'text';
  const strs = present.map(v => typeof v === 'string' ? v.trim() : String(v));
  if (strs.every(v => BOOL_RE.test(v))) return 'boolean';
  if (strs.every(v => DATE_RE.test(v))) return 'datetime';
  if (strs.every(v => INT_RE.test(v))) return 'integer';
  if (strs.every(v => NUM_RE.test(v))) return 'real';
  return 'text';
}

export function coerceValue(value: unknown, type: ColumnDef['type'] | string): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const text = String(value);
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (type === 'integer') {
    if (INT_RE.test(trimmed)) {
      const n = Number(trimmed);
      return Number.isSafeInteger(n) ? n : trimmed;
    }
    return trimmed;
  }
  if (type === 'real') {
    if (NUM_RE.test(trimmed) || INT_RE.test(trimmed)) return Number(trimmed);
    return trimmed;
  }
  if (type === 'boolean') {
    if (/^(true|是|yes|1)$/i.test(trimmed)) return 1;
    if (/^(false|否|no|0)$/i.test(trimmed)) return 0;
    return trimmed;
  }
  return text;
}

export function uniqueHeaders(headers: string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((header, i) => {
    let name = (header || `列${i + 1}`).trim().replace(/\s+/g, '_') || `列${i + 1}`;
    if (name.length > 80) name = name.slice(0, 80);
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    return count === 0 ? name : `${name}_${count + 1}`;
  });
}

export function tableFromMatrix(matrix: string[][], options: { headerRow?: boolean; name?: string; sheetNames?: string[] } = {}): ParsedTable {
  if (!matrix.length) return { name: options.name, columns: [], rows: [], headers: [], sheetNames: options.sheetNames };
  const headerRow = options.headerRow !== false;
  const rawHeaders = headerRow ? matrix[0].map(h => String(h ?? '')) : matrix[0].map((_, i) => `列${i + 1}`);
  const headers = uniqueHeaders(rawHeaders);
  const body = headerRow ? matrix.slice(1) : matrix;
  const columnValues: unknown[][] = headers.map(() => []);
  const rows: Array<Record<string, unknown>> = [];
  for (const r of body) {
    const record: Record<string, unknown> = {};
    headers.forEach((h, i) => { record[h] = r[i] ?? ''; columnValues[i].push(r[i] ?? ''); });
    rows.push(record);
  }
  const columns: ColumnDef[] = headers.map((name, i) => ({ name, type: inferType(columnValues[i]) }));
  return { name: options.name, columns, rows, headers, sheetNames: options.sheetNames };
}

/* ------------------------------- 文件格式解析 ------------------------------- */

export type ParsedKind = 'text' | 'table' | 'image' | 'audio' | 'video' | 'binary';

export interface ParsedAsset {
  kind: ParsedKind;
  text: string;
  mime: string;
  meta: Record<string, unknown>;
  table?: ParsedTable;
  parser: string;
}

const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'rst', 'log', 'json', 'jsonl', 'yaml', 'yml', 'xml', 'ini', 'cfg', 'conf', 'srt', 'vtt', 'tex', 'py', 'js', 'ts', 'tsx', 'jsx', 'css', 'sql', 'sh', 'bat', 'ps1']);
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp', 'svg']);
const AUDIO_EXT = new Set(['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'wma', 'amr', 'mpeg']);
const VIDEO_EXT = new Set(['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm', 'flv', 'm4v', 'mpeg']);
const MIME: Record<string, string> = {
  txt: 'text/plain', md: 'text/markdown', html: 'text/html', htm: 'text/html', csv: 'text/csv', tsv: 'text/tab-separated-values',
  json: 'application/json', pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska',
};

export function extensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop() || '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx + 1).toLowerCase() : '';
}

export function mimeForExt(ext: string): string {
  return MIME[ext] || (TEXT_EXT.has(ext) ? 'text/plain' : 'application/octet-stream');
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));
}

function stripHtml(html: string): string {
  return decodeEntities(html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
}

interface ZipEntry { name: string; data: Buffer; }

export function readZip(bytes: Buffer): Map<string, Buffer> {
  const map = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP 结构损坏：找不到目录结尾');
  const count = bytes.readUInt16LE(eocd + 10);
  let offset = bytes.readUInt32LE(eocd + 16);
  if (count > 5000) throw new Error('压缩包内文件数量过多');
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50) break;
    const method = bytes.readUInt16LE(offset + 10);
    const compSize = bytes.readUInt32LE(offset + 20);
    const uncompSize = bytes.readUInt32LE(offset + 24);
    const nameLen = bytes.readUInt16LE(offset + 28);
    const extraLen = bytes.readUInt16LE(offset + 30);
    const commentLen = bytes.readUInt16LE(offset + 32);
    const localOffset = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLen).toString('utf8').replace(/\\/g, '/');
    offset += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || uncompSize > 128 * 1024 * 1024) continue;
    total += uncompSize;
    if (total > 256 * 1024 * 1024) throw new Error('压缩包解压后体积过大');
    if (localOffset + 30 > bytes.length || bytes.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const lName = bytes.readUInt16LE(localOffset + 26);
    const lExtra = bytes.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + lName + lExtra;
    const raw = bytes.subarray(start, start + compSize);
    try {
      if (method === 0) map.set(name, raw);
      else if (method === 8) map.set(name, inflateRawSync(raw));
    } catch { /* 跳过损坏条目 */ }
  }
  return map;
}

function xmlText(xml: string, tagRegex = /<[^>]+>/g): string {
  return decodeEntities(xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>|<w:cr\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(tagRegex, ''));
}

function parseDocx(bytes: Buffer): string {
  const zip = readZip(bytes);
  const doc = zip.get('word/document.xml');
  if (!doc) throw new Error('DOCX 缺少 word/document.xml');
  const xml = doc.toString('utf8');
  const withBreaks = xml.replace(/<\/w:tc>/g, '\t').replace(/<\/w:tr>/g, '\n');
  return xmlText(withBreaks).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function parsePptx(bytes: Buffer): string {
  const zip = readZip(bytes);
  const slides = [...zip.keys()].filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  if (!slides.length) throw new Error('PPTX 中没有幻灯片');
  return slides.map((name, i) => {
    const xml = zip.get(name)!.toString('utf8');
    const paragraphs = [...xml.matchAll(/<a:p\b[\s\S]*?<\/a:p>/g)].map(m =>
      [...m[0].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(t => decodeEntities(t[1])).join(''));
    return `## 第 ${i + 1} 页\n${paragraphs.filter(Boolean).join('\n')}`;
  }).join('\n\n').trim();
}

function colLettersToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function parseSheetXml(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  const rowMatches = xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g);
  for (const rm of rowMatches) {
    const cells: string[] = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1] || '';
      const body = cm[2] || '';
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1];
      const index = ref ? colLettersToIndex(ref) : cells.length;
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1] || 'n';
      let value = '';
      if (type === 'inlineStr') {
        value = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m => decodeEntities(m[1])).join('');
      } else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '';
        if (type === 's') value = shared[Number(v)] ?? '';
        else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
        else value = decodeEntities(v);
      }
      while (cells.length < index) cells.push('');
      cells[index] = value;
    }
    if (cells.some(v => v !== '')) rows.push(cells);
  }
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  return rows.map(r => { while (r.length < width) r.push(''); return r; });
}

export function parseXlsx(bytes: Buffer): { sheets: Array<{ name: string; matrix: string[][] }> } {
  const zip = readZip(bytes);
  const sharedXml = zip.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
  const shared = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(t => decodeEntities(t[1])).join(''));
  let sheetPaths: Array<{ name: string; path: string }> = [];
  try {
    const wb = zip.get('xl/workbook.xml')?.toString('utf8') ?? '';
    const rels = zip.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';
    const relMap = new Map<string, string>();
    for (const m of rels.matchAll(/<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) relMap.set(m[1], m[2]);
    for (const m of wb.matchAll(/<sheet\b[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
      const target = relMap.get(m[2]);
      if (target) {
        const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
        if (zip.has(path)) sheetPaths.push({ name: decodeEntities(m[1]), path });
      }
    }
  } catch { /* fallback below */ }
  if (!sheetPaths.length) {
    sheetPaths = [...zip.keys()].filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0])).map((path, i) => ({ name: `Sheet${i + 1}`, path }));
  }
  if (!sheetPaths.length) throw new Error('XLSX 中没有工作表');
  return { sheets: sheetPaths.map(s => ({ name: s.name, matrix: parseSheetXml(zip.get(s.path)!.toString('utf8'), shared) })) };
}

function parsePdf(bytes: Buffer): string {
  const text = bytes.toString('latin1');
  const chunks: string[] = [];
  for (const m of text.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let stream = Buffer.from(m[1], 'latin1');
    // 查看前一个字典决定是否 FlateDecode
    const before = text.slice(Math.max(0, (m.index ?? 0) - 400), m.index ?? 0);
    try {
      if (/\/FlateDecode/.test(before)) stream = inflateSync(stream);
    } catch { continue; }
    const body = stream.toString('latin1');
    if (!/\bBT\b/.test(body)) continue;
    for (const bt of body.matchAll(/BT([\s\S]*?)ET/g)) {
      const block = bt[1];
      let line = '';
      const tokens = block.matchAll(/\((?:\\.|[^\\)])*\)\s*T[jJ]|\[(?:[^\]\\]|\\.)*\]\s*TJ|<[0-9A-Fa-f\s]+>\s*Tj|T\*|Td|TD/g);
      for (const tok of tokens) {
        const raw = tok[0];
        if (raw === 'T*' || raw.endsWith('Td') || raw.endsWith('TD')) { line += '\n'; continue; }
        const strings = [...raw.matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map(s => s[1]);
        const hexes = [...raw.matchAll(/<([0-9A-Fa-f\s]+)>/g)].map(h => h[1]);
        let piece = '';
        for (const s of strings) {
          piece += s.replace(/\\([nrtbf()\\])/g, (_, c) => ({ n: '\n', r: '', t: '\t', b: '', f: '', '(': '(', ')': ')', '\\': '\\' } as any)[c] ?? c)
            .replace(/\\([0-7]{1,3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
        }
        for (const h of hexes) {
          const clean = h.replace(/\s+/g, '');
          const buf = Buffer.from(clean.length % 2 ? clean + '0' : clean, 'hex');
          if (buf[0] === 0xfe && buf[1] === 0xff) {
            let s = '';
            for (let i = 2; i + 1 < buf.length; i += 2) s += String.fromCharCode((buf[i] << 8) | buf[i + 1]);
            piece += s;
          } else piece += buf.toString('latin1');
        }
        line += piece;
      }
      if (line.trim()) chunks.push(line.trim());
    }
  }
  return chunks.join('\n').replace(/[ \t]{2,}/g, ' ').trim();
}

function imageSize(bytes: Buffer, ext: string): { width?: number; height?: number } {
  try {
    if (ext === 'png' && bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    if (ext === 'gif' && bytes.length >= 10) return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
    if (ext === 'bmp' && bytes.length >= 26) return { width: bytes.readInt32LE(18), height: Math.abs(bytes.readInt32LE(22)) };
    if (ext === 'jpg' || ext === 'jpeg') {
      let i = 2;
      while (i + 9 < bytes.length) {
        if (bytes[i] !== 0xff) { i++; continue; }
        const marker = bytes[i + 1];
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
        }
        const len = bytes.readUInt16BE(i + 2);
        if (len < 2) break;
        i += 2 + len;
      }
    }
  } catch { /* ignore */ }
  return {};
}

export function parseAssetBuffer(name: string, bytes: Buffer, description = ''): ParsedAsset {
  const ext = extensionOf(name);
  const mime = mimeForExt(ext);
  const baseMeta = { ext, description };
  if (ext === 'csv' || ext === 'tsv') {
    const matrix = parseDelimited(bytes.toString('utf8'), ext === 'tsv' ? '\t' : undefined);
    const table = tableFromMatrix(matrix, { name });
    const text = matrix.map(r => r.join(ext === 'tsv' ? '\t' : ', ')).join('\n');
    return { kind: 'table', text, mime, meta: { ...baseMeta, rows: table.rows.length, columns: table.columns.length }, table, parser: 'delimited' };
  }
  if (ext === 'xlsx') {
    const parsed = parseXlsx(bytes);
    const first = parsed.sheets[0];
    const table = tableFromMatrix(first.matrix, { name: first.name, sheetNames: parsed.sheets.map(s => s.name) });
    const text = parsed.sheets.map(s => `# ${s.name}\n${s.matrix.map(r => r.join('\t')).join('\n')}`).join('\n\n');
    return { kind: 'table', text, mime, meta: { ...baseMeta, sheetNames: parsed.sheets.map(s => s.name), rows: table.rows.length }, table, parser: 'xlsx' };
  }
  if (ext === 'html' || ext === 'htm') {
    const text = stripHtml(bytes.toString('utf8'));
    return { kind: 'text', text, mime, meta: baseMeta, parser: 'html' };
  }
  if (TEXT_EXT.has(ext)) {
    const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
    return { kind: 'text', text, mime, meta: baseMeta, parser: 'text' };
  }
  if (ext === 'docx') return { kind: 'text', text: parseDocx(bytes), mime, meta: baseMeta, parser: 'docx' };
  if (ext === 'pptx') return { kind: 'text', text: parsePptx(bytes), mime, meta: baseMeta, parser: 'pptx' };
  if (ext === 'pdf') {
    const text = parsePdf(bytes);
    if (!text) throw new Error('未能从 PDF 提取文本：可能是扫描件、加密文件或 CID 字体（当前未启用 OCR/PDFium）。');
    return { kind: 'text', text, mime, meta: baseMeta, parser: 'pdf-basic' };
  }
  if (ext === 'doc' || ext === 'xls' || ext === 'ppt') {
    throw new Error(`旧版 Office 格式 .${ext} 需要转换器，请另存为 .${ext}x 后重新上传。`);
  }
  if (IMAGE_EXT.has(ext)) {
    const size = imageSize(bytes, ext);
    const text = [description, name].filter(Boolean).join('\n');
    return { kind: 'image', text, mime, meta: { ...baseMeta, ...size }, parser: 'image-meta' };
  }
  if (AUDIO_EXT.has(ext)) {
    const text = [description, name, '音频文件（未启用本地语音转写，可在文件描述中填写转写文本）'].filter(Boolean).join('\n');
    return { kind: 'audio', text, mime, meta: baseMeta, parser: 'media-meta' };
  }
  if (VIDEO_EXT.has(ext)) {
    const text = [description, name, '视频文件（未启用本地视频理解，可在文件描述中填写字幕或内容摘要）'].filter(Boolean).join('\n');
    return { kind: 'video', text, mime, meta: baseMeta, parser: 'media-meta' };
  }
  // 未知后缀：尝试 UTF-8 文本
  const decoded = bytes.toString('utf8');
  if (!decoded.includes('\uFFFD') && decoded.length > 0) return { kind: 'text', text: decoded, mime, meta: baseMeta, parser: 'utf8' };
  throw new Error(`暂不支持解析 .${ext || '未知'} 文件`);
}

export function kindForAsset(name: string): ParsedKind {
  const ext = extensionOf(name);
  if (ext === 'csv' || ext === 'tsv' || ext === 'xlsx' || ext === 'xls') return 'table';
  if (IMAGE_EXT.has(ext)) return 'image';
  if (AUDIO_EXT.has(ext)) return 'audio';
  if (VIDEO_EXT.has(ext)) return 'video';
  if (TEXT_EXT.has(ext) || ['html', 'htm', 'pdf', 'docx', 'pptx', 'doc', 'ppt'].includes(ext)) return 'text';
  return 'binary';
}