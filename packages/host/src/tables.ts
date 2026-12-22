import { createHash } from 'node:crypto';
import { KnowledgeEngine } from './kb.ts';
import { nowIso, newId, parseJson, uniqueStrings, quoteIdent } from './db.ts';
import {
  parseDelimited, parseXlsx, tableFromMatrix, coerceValue, uniqueHeaders, bigramsFor, embedText, embeddingToBuffer,
  approxTokens, extensionOf, type ColumnDef, type ParsedTable,
} from './text.ts';
import { isReadOnlySelect, columnsFromRows } from './mcp.ts';

export interface TableWriteResult {
  tableId: string;
  tableName: string;
  sqlName: string;
  version: number;
  rowCount: number;
  digest: string;
  columns: ColumnDef[];
  inserted: number;
  replaced: boolean;
}

const SQL_TYPE: Record<string, string> = { integer: 'INTEGER', real: 'REAL', boolean: 'INTEGER', datetime: 'TEXT', text: 'TEXT' };

function sanitizeTableName(name: string, fallback = 'data'): string {
  const clean = String(name || '').replace(/\.[^.]+$/, '').replace(/[^\w\u4e00-\u9fff]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50);
  return clean || fallback;
}

export function rowsDigest(columns: ColumnDef[], rows: Array<Record<string, unknown>>): string {
  const hash = createHash('sha256');
  const keys = columns.map(c => c.name);
  for (const row of rows) {
    hash.update(JSON.stringify(keys.map(k => row[k] === undefined ? null : row[k])));
    hash.update('\n');
  }
  return hash.digest('hex');
}

export class TableEngine extends KnowledgeEngine {
  constructor(options: ConstructorParameters<typeof KnowledgeEngine>[0]) {
    super(options);
  }

  /** 将一组行物化为新版本动态表，成功后原子切换 tables 指针。 */
  writeTableSnapshot(input: {
    datasetId: string; tableName: string; columns: ColumnDef[]; rows: Array<Record<string, unknown>>;
    source?: any; replaceName?: string;
  }): TableWriteResult {
    const dataset = this.requireDataset(input.datasetId);
    if (dataset.type !== 'table') throw new Error('目标数据集不是表格数据集');
    const rawName = sanitizeTableName(input.tableName || input.replaceName || 'data');
    let existing = input.replaceName
      ? this.ldb.get<any>('SELECT * FROM tables WHERE dataset_id = ? AND name = ?', dataset.id, input.replaceName)
      : this.ldb.get<any>('SELECT * FROM tables WHERE dataset_id = ? AND name = ?', dataset.id, rawName);
    let tableName = existing?.name ?? rawName;
    if (!existing) {
      let suffix = 2;
      const base = tableName;
      while (this.ldb.get('SELECT id FROM tables WHERE dataset_id = ? AND name = ?', dataset.id, tableName)) tableName = `${base}_${suffix++}`;
    }
    const headers = uniqueHeaders(input.columns.map(c => c.name || 'col'));
    if (!headers.length) throw new Error('表格没有可用列');
    const typeMap = new Map<string, ColumnDef['type']>();
    input.columns.forEach((c, i) => typeMap.set(headers[i], c.type || 'text'));
    const columns: ColumnDef[] = headers.map((name, i) => ({
      name, type: typeMap.get(name) ?? 'text', ...(input.columns[i]?.description ? { description: input.columns[i].description } : {}),
      ...(input.columns[i]?.primaryKey ? { primaryKey: true } : {}),
    }));
    const version = existing ? existing.version + 1 : 1;
    const sqlName = `t_${dataset.id.replace(/[^a-z0-9]/gi, '').slice(-8)}_v${version}_${Date.now().toString(36)}`;
    const defs = ['__rid INTEGER PRIMARY KEY AUTOINCREMENT', ...columns.map(c => `${quoteIdent(c.name)} ${SQL_TYPE[c.type] ?? 'TEXT'}`)].join(', ');
    const insertSql = `INSERT INTO ${quoteIdent(sqlName)} (${columns.map(c => quoteIdent(c.name)).join(',')}) VALUES (${columns.map(() => '?').join(',')})`;
    const now = nowIso();
    let inserted = 0;
    try {
      this.ldb.exec(`CREATE TABLE ${quoteIdent(sqlName)} (${defs})`);
      this.ldb.tx(() => {
        const stmt = this.ldb.db.prepare(insertSql);
        for (const row of input.rows) {
          const values = columns.map(c => {
            const v = row[c.name] === undefined ? row[c.name.toLowerCase()] : row[c.name];
            return v === undefined ? null : v;
          });
          stmt.run(...values as any[]);
          inserted++;
        }
        const count = this.ldb.get<{ c: number }>(`SELECT COUNT(*) AS c FROM ${quoteIdent(sqlName)}`)?.c ?? inserted;
        const digest = rowsDigest(columns, input.rows);
        if (existing) {
          this.ldb.run('UPDATE tables SET name=?, sql_name=?, columns_json=?, row_count=?, digest=?, version=?, source_json=?, updated_at=? WHERE id=?',
            tableName, sqlName, JSON.stringify(columns), count, digest, version, JSON.stringify(input.source ?? parseJson(existing.source_json, {})), now, existing.id);
          this.ldb.run('INSERT INTO table_versions(id,table_id,dataset_id,version,sql_name,columns_json,row_count,digest,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
            newId('tver'), existing.id, dataset.id, version, sqlName, JSON.stringify(columns), count, digest, now);
        } else {
          const tableId = newId('tbl');
          this.ldb.run('INSERT INTO tables(id,dataset_id,name,sql_name,columns_json,row_count,digest,version,source_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            tableId, dataset.id, tableName, sqlName, JSON.stringify(columns), count, digest, version, JSON.stringify(input.source ?? {}), now, now);
          this.ldb.run('INSERT INTO table_versions(id,table_id,dataset_id,version,sql_name,columns_json,row_count,digest,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
            newId('tver'), tableId, dataset.id, version, sqlName, JSON.stringify(columns), count, digest, now);
        }
        this.ldb.run('UPDATE datasets SET updated_at = ? WHERE id = ?', now, dataset.id);
      });
    } catch (error) {
      try { this.ldb.exec(`DROP TABLE IF EXISTS ${quoteIdent(sqlName)}`); } catch { /* ignore */ }
      throw error;
    }
    const row = this.ldb.get<any>('SELECT * FROM tables WHERE dataset_id = ? AND name = ?', dataset.id, tableName);
    return { tableId: row.id, tableName, sqlName, version, rowCount: row.row_count, digest: row.digest, columns, inserted, replaced: !!existing };
  }

  tableUploadBuffer(params: { datasetId: string; filename: string; buffer: Buffer; mode?: 'replace' | 'append'; source?: any }) {
    const dataset = this.requireDataset(params.datasetId);
    if (dataset.type !== 'table') throw new Error('该数据集不是表格数据集，请先创建“表格”类型的数据集。');
    const ext = extensionOf(params.filename);
    if (!['csv', 'tsv', 'xlsx'].includes(ext)) throw new Error('表格数据仅支持 CSV、TSV 与 XLSX；旧版 .xls 请另存为 .xlsx。');
    const parsedTables: ParsedTable[] = [];
    if (ext === 'xlsx') {
      const parsed = parseXlsx(params.buffer);
      for (const sheet of parsed.sheets) {
        if (!sheet.matrix.length) continue;
        const t = tableFromMatrix(sheet.matrix, { name: sanitizeTableName(sheet.name, 'Sheet'), sheetNames: parsed.sheets.map(s => s.name) });
        if (t.columns.length) parsedTables.push(t);
      }
    } else {
      const matrix = parseDelimited(params.buffer.toString('utf8'), ext === 'tsv' ? '\t' : undefined);
      if (matrix.length) parsedTables.push(tableFromMatrix(matrix, { name: sanitizeTableName(params.filename, 'data') }));
    }
    if (!parsedTables.length) throw new Error('文件中没有可导入的数据行');
    const mode = params.mode === 'append' ? 'append' : 'replace';
    const existingTables = this.ldb.all<any>('SELECT * FROM tables WHERE dataset_id = ? ORDER BY created_at', dataset.id);
    const results: TableWriteResult[] = [];
    if (mode === 'append') {
      if (!existingTables.length) throw new Error('当前数据集还没有表，首次导入请使用“替换导入”');
      const existing = existingTables[0];
      const oldCols = parseJson<ColumnDef[]>(existing.columns_json, []);
      const incoming = parsedTables[0];
      const missing = oldCols.filter(c => !incoming.columns.some(nc => nc.name === c.name));
      if (missing.length) throw new Error(`追加导入缺少列：${missing.map(c => c.name).join('、')}。请使用替换导入或补齐列。`);
      const oldRows = this.ldb.all<Record<string, unknown>>(`SELECT ${oldCols.map(c => quoteIdent(c.name)).join(',')} FROM ${quoteIdent(existing.sql_name)} ORDER BY __rid`);
      const newRows = incoming.rows.map(r => {
        const rec: Record<string, unknown> = {};
        for (const c of oldCols) rec[c.name] = coerceValue(r[c.name], c.type);
        return rec;
      });
      const allRows = [...oldRows, ...newRows];
      results.push(this.writeTableSnapshot({ datasetId: dataset.id, tableName: existing.name, replaceName: existing.name, columns: oldCols, rows: allRows, source: params.source }));
      for (const extra of parsedTables.slice(1)) {
        results.push(this.writeTableSnapshot({ datasetId: dataset.id, tableName: extra.name || 'data', columns: extra.columns, rows: extra.rows, source: params.source }));
      }
    } else {
      parsedTables.forEach((t, idx) => {
        const replaceFirst = idx === 0 && existingTables.length === 1;
        const replaceName = idx === 0 && existingTables.length >= 1 ? (existingTables.find(e => e.name === sanitizeTableName(t.name || '', 'data'))?.name ?? (existingTables.length === 1 ? existingTables[0].name : undefined)) : undefined;
        void replaceFirst;
        const rows = t.rows.map(r => {
          const rec: Record<string, unknown> = {};
          for (const c of t.columns) rec[c.name] = coerceValue((r as any)[c.name], c.type);
          return rec;
        });
        results.push(this.writeTableSnapshot({ datasetId: dataset.id, tableName: t.name || sanitizeTableName(params.filename), replaceName, columns: t.columns, rows, source: params.source }));
      });
      // 替换导入时清理本次未覆盖的旧表元数据（旧动态表仍在磁盘上，便于审计）
      const keepNames = new Set(results.map(r => r.tableName));
      for (const old of existingTables) {
        if (!keepNames.has(old.name)) this.ldb.run('DELETE FROM tables WHERE id = ?', old.id);
      }
    }
    const kbIds = this.rebuildDataKbForDataset(dataset.id);
    // 标记关联的自动同步记录需要重新同步
    this.ldb.run("UPDATE sync_records SET status = CASE WHEN status = 'disconnected' THEN status ELSE 'stale' END, updated_at = ? WHERE dataset_id = ?", nowIso(), dataset.id);
    return { tables: results, mode, kbIds, source: params.filename };
  }

  tableListForDataset(datasetId: string) {
    return this.ldb.all<any>('SELECT * FROM tables WHERE dataset_id = ? ORDER BY created_at', datasetId).map(t => ({
      id: t.id, name: t.name, sqlName: t.sql_name, columns: parseJson<ColumnDef[]>(t.columns_json, []),
      rowCount: t.row_count, digest: t.digest, version: t.version, source: parseJson(t.source_json, {}), updatedAt: t.updated_at,
    }));
  }

  tablePreview(params: { datasetId: string; tableId?: string; page?: number; pageSize?: number }) {
    const dataset = this.requireDataset(params.datasetId);
    if (dataset.type !== 'table') throw new Error('不是表格数据集');
    const table = params.tableId
      ? this.ldb.get<any>('SELECT * FROM tables WHERE id = ? AND dataset_id = ?', params.tableId, dataset.id)
      : this.ldb.get<any>('SELECT * FROM tables WHERE dataset_id = ? ORDER BY created_at LIMIT 1', dataset.id);
    if (!table) return { tables: [], table: null, columns: [], rows: [], total: 0, page: 1, pageSize: 50 };
    const pageSize = Math.max(1, Math.min(200, Number(params.pageSize) || 50));
    const page = Math.max(1, Number(params.page) || 1);
    const columns = parseJson<ColumnDef[]>(table.columns_json, []);
    const rows = this.ldb.all<any>(`SELECT ${columns.map(c => quoteIdent(c.name)).join(',')} FROM ${quoteIdent(table.sql_name)} ORDER BY __rid LIMIT ? OFFSET ?`, pageSize, (page - 1) * pageSize);
    return {
      tables: this.tableListForDataset(dataset.id).map(t => ({ id: t.id, name: t.name, rowCount: t.rowCount, version: t.version, updatedAt: t.updatedAt })),
      table: { id: table.id, name: table.name, sqlName: table.sql_name, columns, rowCount: table.row_count, version: table.version, digest: table.digest, source: parseJson(table.source_json, {}), updatedAt: table.updated_at },
      columns, rows, total: table.row_count, page, pageSize,
    };
  }

  /** 用数据表摘要重建数据知识库切片，使自然语言检索与精确查询互补。 */
  rebuildDataKbForDataset(datasetId: string, onlyKbId?: string): string[] {
    const kbs = this.ldb.all<any>("SELECT * FROM knowledge_bases WHERE dataset_id = ? AND type = 'data'", datasetId);
    const tables = this.ldb.all<any>('SELECT * FROM tables WHERE dataset_id = ? ORDER BY created_at', datasetId);
    const datasetInfo = this.ldb.get<any>('SELECT name, description FROM datasets WHERE id = ?', datasetId);
    const affected: string[] = [];
    const now = nowIso();
    for (const kb of kbs) {
      if (onlyKbId && kb.id !== onlyKbId) continue;
      this.ldb.tx(() => {
        this.deleteChunksWhere("kb_id = ? AND asset_id LIKE 'table:%'", [kb.id]);
        let no = 1;
        for (const t of tables) {
          const cols = parseJson<ColumnDef[]>(t.columns_json, []);
          const colNames = cols.map(c => quoteIdent(c.name)).join(',');
          const sample = cols.length ? this.ldb.all<any>(`SELECT ${colNames} FROM ${quoteIdent(t.sql_name)} ORDER BY __rid LIMIT 12`) : [];
          const numericCols = cols.filter(c => c.type === 'integer' || c.type === 'real');
          const textCols = cols.filter(c => c.type === 'text' || c.type === 'datetime');
          const lines: string[] = [];
          if (datasetInfo?.name) lines.push(`数据集：${datasetInfo.name}`);
          if (datasetInfo?.description) lines.push(`数据集说明：${datasetInfo.description}`);
          lines.push(`数据表：${t.name}`, `行数：${t.row_count}`, `字段：${cols.map(c => `${c.name}(${c.type})`).join('、')}`);
          if (numericCols.length) {
            const aggs = numericCols.map(c => `COALESCE(SUM(${quoteIdent(c.name)}),0) AS sum_${c.name}, MIN(${quoteIdent(c.name)}) AS min_${c.name}, MAX(${quoteIdent(c.name)}) AS max_${c.name}, AVG(${quoteIdent(c.name)}) AS avg_${c.name}`);
            try {
              const stat = this.ldb.get<any>(`SELECT ${aggs.join(',')} FROM ${quoteIdent(t.sql_name)}`);
              if (stat) {
                lines.push('数值概览：' + numericCols.map(c => `${c.name} 合计=${Number(stat[`sum_${c.name}`] ?? 0).toFixed(2)} 最小=${stat[`min_${c.name}`] ?? '-'} 最大=${stat[`max_${c.name}`] ?? '-'} 平均=${Number(stat[`avg_${c.name}`] ?? 0).toFixed(2)}`).join('；'));
              }
            } catch { /* ignore */ }
          }
          for (const c of textCols.slice(0, 8)) {
            try {
              const vals = this.ldb.all<any>(`SELECT ${quoteIdent(c.name)} AS v, COUNT(*) AS c FROM ${quoteIdent(t.sql_name)} WHERE ${quoteIdent(c.name)} IS NOT NULL GROUP BY ${quoteIdent(c.name)} ORDER BY c DESC LIMIT 8`);
              if (vals.length && vals.length <= 8) lines.push(`${c.name} 常见取值：${vals.map(v => `${v.v}=${v.c}`).join('、')}`);
            } catch { /* ignore */ }
          }
          if (sample.length) lines.push('示例数据：', ...sample.map(r => JSON.stringify(r)));
          const content = lines.join('\n');
          const title = `数据表摘要：${t.name}`;
          const chunkId = newId('chk');
          const embedding = embedText(`${title}\n${content}`);
          const source = { tableId: t.id, tableName: t.name, kind: 'table-summary' };
          this.ldb.run('INSERT INTO chunks(id,kb_id,dataset_id,asset_id,chunk_no,title,content,length,enabled,manual,source_json,meta_json,tags_json,embedding,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            chunkId, kb.id, datasetId, `table:${t.id}`, no++, title, content, approxTokens(content), 1, 1, JSON.stringify(source),
            JSON.stringify({ table: t.name, rowCount: t.row_count }), JSON.stringify(['数据表']), embeddingToBuffer(embedding), now, now);
          this.ldb.run('INSERT INTO chunks_fts(chunk_id,bigrams) VALUES (?,?)', chunkId, bigramsFor(`${title}\n${content}`));
        }
        const status = tables.length ? 'ready' : 'empty';
        this.ldb.run('UPDATE knowledge_bases SET status = ?, updated_at = ? WHERE id = ?', status, now, kb.id);
      });
      affected.push(kb.id);
    }
    return affected;
  }

  /* ---------------------------------- 表格查询 ---------------------------------- */

  private columnsForTable(table: any): ColumnDef[] {
    return parseJson<ColumnDef[]>(table.columns_json, []);
  }

  private resolveTable(datasetId: string, name?: string): any {
    const tables = this.ldb.all<any>('SELECT * FROM tables WHERE dataset_id = ? ORDER BY created_at', datasetId);
    if (!tables.length) throw new Error('该数据集还没有表，请先导入 CSV/XLSX 或从 MCP 接手。');
    if (!name) return tables[0];
    const found = tables.find(t => t.name.toLowerCase() === name.toLowerCase() || t.sql_name.toLowerCase() === name.toLowerCase() || t.id === name);
    if (!found) throw new Error(`表不存在：${name}。可用表：${tables.map(t => t.name).join('、')}`);
    return found;
  }

  private validateSqlScope(sql: string, tables: any[]): void {
    const clean = sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
    if (/\bsqlite_[a-z_]+|pragma_|\battach\b|\bdetach\b|\bpragma\b|\bload_extension\b/i.test(clean)) throw new Error('查询仅允许访问当前数据集内的表');
    const allowed = new Set<string>();
    for (const t of tables) { allowed.add(t.sql_name.toLowerCase()); allowed.add(t.name.toLowerCase()); }
    const ctes = new Set<string>();
    for (const m of clean.matchAll(/\b([A-Za-z_][\w]*)\s+AS\s*\(/gi)) ctes.add(m[1].toLowerCase());
    const identifier = '(?:"([^"]+)"|`([^`]+)`|\\[([^\\]]+)\\]|([A-Za-z_][\\w]*))';
    for (const m of clean.matchAll(new RegExp(`\\b(?:from|join)\\s+${identifier}`, 'gi'))) {
      const name = (m[1] || m[2] || m[3] || m[4] || '').toLowerCase();
      if (!name) continue;
      if (allowed.has(name) || ctes.has(name) || name === 'select') continue;
      throw new Error(`查询引用了未授权表：${m[1] || m[2] || m[3] || m[4]}。仅允许当前数据集内的表。`);
    }
  }

  tableQuery(params: { datasetId: string; sql?: string; plan?: any; question?: string }) {
    const dataset = this.requireDataset(params.datasetId);
    if (dataset.type !== 'table') throw new Error('不是表格数据集');
    const tables = this.ldb.all<any>('SELECT * FROM tables WHERE dataset_id = ? ORDER BY created_at', dataset.id);
    if (!tables.length) throw new Error('该数据集还没有表，请先导入数据。');
    const started = Date.now();
    let sql = '';
    let explanation = '';
    let planOut: any = null;
    let limit = 200;
    let queryParams: any[] = [];
    if (params.sql?.trim()) {
      sql = params.sql.trim();
      if (!isReadOnlySelect(sql)) throw new Error('只允许单条只读 SELECT / WITH 查询');
      this.validateSqlScope(sql, tables);
      explanation = '手动只读 SQL';
      limit = 500;
    } else if (params.plan && typeof params.plan === 'object') {
      const built = this.buildSqlFromPlan(dataset.id, tables, params.plan);
      sql = built.sql; explanation = built.explanation; planOut = built.plan; limit = built.plan.limit ?? 100; queryParams = built.params;
    } else if (params.question?.trim()) {
      const built = this.planFromQuestion(dataset.id, tables, params.question.trim());
      sql = built.sql; explanation = built.explanation; planOut = built.plan; limit = built.plan.limit ?? 100; queryParams = built.params;
    } else {
      throw new Error('请提供 question、plan 或 sql 之一');
    }
    const wrapped = `SELECT * FROM (${sql.replace(/;\s*$/, '')}) AS _q LIMIT ${Math.max(1, Math.min(500, limit))}`;
    let rawRows: any[] = [];
    try {
      rawRows = this.ldb.all<any>(wrapped, ...queryParams);
    } catch (error) {
      throw new Error(`查询执行失败：${error instanceof Error ? error.message : String(error)}\nSQL：${sql}`);
    }
    const rows = rawRows.map(r => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) out[k] = typeof v === 'bigint' ? Number(v) : v;
      return out;
    });
    const columns = rows.length ? Object.keys(rows[0]).map(name => ({ name, type: 'text' as const })) : [];
    return {
      datasetId: dataset.id, sql, explanation, plan: planOut, columns: rows.length ? columns.map(c => c.name) : [],
      rows, rowCount: rows.length, elapsedMs: Date.now() - started, truncated: rows.length >= limit,
      generated: !params.sql?.trim(),
    };
  }

  private columnCandidates(table: any): ColumnDef[] { return this.columnsForTable(table); }

  private findColumnByHints(cols: ColumnDef[], hints: RegExp[]): ColumnDef | undefined {
    return cols.find(c => hints.some(h => h.test(c.name)));
  }

  private buildSqlFromPlan(datasetId: string, tables: any[], rawPlan: any): { sql: string; explanation: string; plan: any; params: any[] } {
    const table = this.resolveTable(datasetId, rawPlan.table);
    const cols = this.columnCandidates(table);
    const colMap = new Map(cols.map(c => [c.name.toLowerCase(), c]));
    const resolveCol = (name: string): ColumnDef => {
      const c = colMap.get(String(name).toLowerCase());
      if (!c) throw new Error(`列不存在：${name}`);
      return c;
    };
    const filters: any[] = Array.isArray(rawPlan.filters) ? rawPlan.filters : [];
    const where: string[] = []; const params: any[] = [];
    const ops: Record<string, string> = { eq: '=', '=': '=', neq: '<>', '!=': '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', contains: 'LIKE', starts_with: 'LIKE', ends_with: 'LIKE' };
    for (const f of filters) {
      if (!f || !f.column) continue;
      const c = resolveCol(f.column);
      const op = String(f.op ?? 'eq').toLowerCase();
      if (op === 'is_null') { where.push(`${quoteIdent(c.name)} IS NULL`); continue; }
      if (op === 'not_null') { where.push(`${quoteIdent(c.name)} IS NOT NULL`); continue; }
      if (op === 'between') {
        where.push(`${quoteIdent(c.name)} BETWEEN ? AND ?`); params.push(coerceValue(f.value, c.type), coerceValue(f.value2, c.type)); continue;
      }
      if (op === 'in') {
        const vals: unknown[] = Array.isArray(f.value) ? f.value : String(f.value ?? '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
        if (!vals.length) continue;
        where.push(`${quoteIdent(c.name)} IN (${vals.map(() => '?').join(',')})`); params.push(...vals.map((v: unknown) => coerceValue(v, c.type))); continue;
      }
      if (op === 'not_contains') { where.push(`${quoteIdent(c.name)} NOT LIKE ? ESCAPE '\\'`); params.push(`%${String(f.value ?? '').replace(/[\\%_]/g, '\\$&')}%`); continue; }
      const sqlOp = ops[op] ?? '=';
      if (op === 'contains' || op === 'starts_with' || op === 'ends_with') {
        const raw = String(f.value ?? '').replace(/[\\%_]/g, '\\$&');
        where.push(`${quoteIdent(c.name)} LIKE ? ESCAPE '\\'`);
        params.push(op === 'contains' ? `%${raw}%` : op === 'starts_with' ? `${raw}%` : `%${raw}`);
      } else {
        where.push(`${quoteIdent(c.name)} ${sqlOp} ?`); params.push(coerceValue(f.value, c.type));
      }
    }
    const groupBy: string[] = (Array.isArray(rawPlan.groupBy) ? rawPlan.groupBy : []).map((g: any) => {
      if (typeof g === 'string') {
        if (g.toLowerCase() === 'month' || g.toLowerCase() === '月份') {
          const dc = cols.find(c => c.type === 'datetime') ?? cols.find(c => /date|time|created|日期|时间/i.test(c.name));
          if (!dc) throw new Error('没有可用于按月分组的时间列');
          return `substr(${quoteIdent(dc.name)}, 1, 7)`;
        }
        return quoteIdent(resolveCol(g).name);
      }
      if (g?.expr === 'month') {
        const c = g.column ? resolveCol(g.column) : (cols.find(x => x.type === 'datetime') ?? cols.find(x => /date|time|created/i.test(x.name)));
        if (!c) throw new Error('没有可用于按月分组的时间列');
        return `substr(${quoteIdent(c.name)}, 1, 7)`;
      }
      return quoteIdent(resolveCol(g.column).name);
    });
    const aggregates: any[] = Array.isArray(rawPlan.aggregates) ? rawPlan.aggregates : [];
    const selectParts: string[] = [];
    const groups: string[] = [];
    for (const g of groupBy) {
      selectParts.push(`${g} AS ${quoteIdent(String(g).includes('substr') ? 'month' : String(g).replace(/^"|"$/g, ''))}`);
      groups.push(g);
    }
    const orderBy: any[] = Array.isArray(rawPlan.orderBy) ? rawPlan.orderBy : [];
    const aggAliases: string[] = [];
    for (const a of aggregates) {
      const fn = String(a.fn ?? 'count').toLowerCase();
      if (!['sum', 'avg', 'count', 'min', 'max'].includes(fn)) throw new Error(`不支持的聚合函数：${fn}`);
      let expr = fn === 'count' && (!a.column || a.column === '*') ? 'COUNT(*)' : `${fn.toUpperCase()}(${quoteIdent(resolveCol(a.column).name)})`;
      if (fn === 'count' && a.column && a.column !== '*') expr = `COUNT(${quoteIdent(resolveCol(a.column).name)})`;
      const alias = String(a.alias || `${fn}_${a.column || 'all'}`).replace(/[^\w\u4e00-\u9fff]/g, '_');
      selectParts.push(`${expr} AS ${quoteIdent(alias)}`);
      aggAliases.push(alias);
    }
    if (!selectParts.length) {
      const selectCols: string[] = Array.isArray(rawPlan.columns) && rawPlan.columns.length ? rawPlan.columns.map((c: string) => quoteIdent(resolveCol(c).name)) : cols.map(c => quoteIdent(c.name));
      selectParts.push(...selectCols);
    }
    let sql = `SELECT ${selectParts.join(', ')} FROM ${quoteIdent(table.sql_name)}`;
    if (where.length) sql += ` WHERE ${where.join(' AND ')}`;
    if (groups.length) sql += ` GROUP BY ${groups.join(', ')}`;
    const orderParts: string[] = [];
    for (const o of orderBy) {
      const dir = String(o.dir ?? 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
      const key = String(o.column ?? o.expr ?? '');
      if (key.toLowerCase().startsWith('substr')) { orderParts.push(`month ${dir}`); continue; }
      if (aggAliases.includes(key)) { orderParts.push(`${quoteIdent(key)} ${dir}`); continue; }
      try { orderParts.push(`${quoteIdent(resolveCol(key).name)} ${dir}`); } catch { /* ignore unknown order */ }
    }
    if (orderParts.length) sql += ` ORDER BY ${orderParts.join(', ')}`;
    const limit = Math.max(1, Math.min(500, Number(rawPlan.limit) || (groups.length || aggregates.length ? 20 : 100)));
    sql += ` LIMIT ${limit}`;
    const plan = { table: table.name, columns: rawPlan.columns ?? null, filters, groupBy, aggregates, orderBy, limit };
    const explainParts: string[] = [`表 ${table.name}`];
    if (filters.length) explainParts.push(`筛选 ${filters.map(f => `${f.column} ${f.op ?? 'eq'} ${Array.isArray(f.value) ? f.value.join('/') : f.value ?? ''}`).join('，')}`);
    if (groups.length) explainParts.push(`分组 ${groups.map(g => String(g).includes('substr') ? '月份' : String(g).replace(/"/g, '')).join('、')}`);
    if (aggregates.length) explainParts.push(`聚合 ${aggregates.map(a => `${a.fn}(${a.column ?? '*'})`).join('、')}`);
    if (orderParts.length) explainParts.push(`排序 ${orderParts.join('，')}`);
    explainParts.push(`最多 ${limit} 行`);
    return { sql, explanation: explainParts.join('；'), plan, params };
  }

  /** 轻量本地问数规划器：把常见中文统计问题转成只读 SQL；复杂问题会明确降级为预览/筛选。 */
  private planFromQuestion(datasetId: string, tables: any[], question: string): { sql: string; explanation: string; plan: any; params: any[] } {
    const q = question.trim();
    const qLower = q.toLowerCase();
    // 选表：显式表名/常见业务词优先，否则选行数最大的表
    let table = tables.find(t => qLower.includes(t.name.toLowerCase()));
    if (!table) {
      if (/产品|商品|库存|product|catalog/i.test(q)) table = tables.find(t => /product|商品|产品/i.test(t.name));
      if (!table && /订单|order/i.test(q)) table = tables.find(t => /order|订单/i.test(t.name));
    }
    if (!table) table = [...tables].sort((a, b) => b.row_count - a.row_count)[0];
    const cols = this.columnCandidates(table);
    const numCol = (hints: RegExp[]) => cols.find(c => (c.type === 'real' || c.type === 'integer') && hints.some(h => h.test(c.name)));
    const txtCol = (hints: RegExp[]) => cols.find(c => (c.type === 'text' || c.type === 'datetime') && hints.some(h => h.test(c.name)));
    const amountCol = numCol([/amount|price|total|sales|revenue|金额|销售额|成交额|价格|总额/i]);
    const qtyCol = numCol([/quantity|qty|count|stock|数量|库存|件数/i]);
    const regionCol = txtCol([/region|area|city|province|地区|区域|城市/i]);
    const statusCol = txtCol([/status|state|状态/i]);
    const categoryCol = txtCol([/category|type|分类|类目/i]);
    const dateCol = cols.find(c => c.type === 'datetime') ?? txtCol([/date|time|created|日期|时间/i]);
    const customerCol = txtCol([/customer|user|buyer|客户|用户|买家/i]);
    const nameCol = txtCol([/product_name|name|title|名称|商品|产品/i]);

    const filters: any[] = [];
    const addFilter = (column: ColumnDef, op: string, value: any) => {
      if (!filters.some(f => f.column === column.name && f.value === value)) filters.push({ column: column.name, op, value });
    };
    // 常见文本列取值命中（状态、区域、分类）；状态值支持中英文常见同义映射
    const VALUE_ALIASES: Record<string, string[]> = {
      completed: ['已完成', '完成', '已成交'], done: ['已完成', '完成'], finished: ['已完成', '完成'],
      pending: ['待付款', '待支付', '待处理', '未付款', '待发货'], cancelled: ['已取消', '取消'], canceled: ['已取消', '取消'],
      paid: ['已付款', '已支付'], shipped: ['已发货'], refunded: ['已退款'], processing: ['处理中'], failed: ['失败', '已失败'],
    };
    const valueMatchesQuestion = (v: string): boolean => {
      const lower = v.toLowerCase();
      if (q.includes(v) || qLower.includes(lower)) return true;
      const aliases = VALUE_ALIASES[lower];
      if (aliases?.some(a => q.includes(a))) return true;
      for (const [key, list] of Object.entries(VALUE_ALIASES)) {
        if ((qLower.includes(key) || list.some(a => q.includes(a))) && (lower === key || list.includes(v))) return true;
      }
      return false;
    };
    for (const col of [statusCol, regionCol, categoryCol].filter(Boolean) as ColumnDef[]) {
      try {
        const vals = this.ldb.all<{ v: any }>(`SELECT DISTINCT ${quoteIdent(col.name)} AS v FROM ${quoteIdent(table.sql_name)} WHERE ${quoteIdent(col.name)} IS NOT NULL LIMIT 60`).map(r => String(r.v)).filter(v => v.length >= 2);
        for (const v of vals) if (valueMatchesQuestion(v)) addFilter(col, 'eq', v);
        // 未命中具体取值时，按状态语义补充中英文同义过滤（如问“已完成订单”而数据值为 completed）
        if (col === statusCol) {
          for (const [key, list] of Object.entries(VALUE_ALIASES)) {
            if (!qLower.includes(key) && !list.some(a => q.includes(a))) continue;
            const exact = vals.find(v => v.toLowerCase() === key || list.includes(v));
            if (exact) addFilter(col, 'eq', exact);
          }
        }
      } catch { /* ignore */ }
    }
    // 数值比较：金额/数量 大于/超过/小于/低于/不低于/至少 + 数字
    const compRe = /(金额|amount|数量|quantity|价格|price|总额)\s*(大于等于|不小于|至少|>=|大于|超过|高于|>|小于等于|不大于|至多|<=|小于|低于|<)\s*(\d+(?:\.\d+)?)/i;
    const mNum = compRe.exec(q);
    if (mNum) {
      const targetCol = /数量|quantity/i.test(mNum[1]) ? qtyCol : amountCol;
      if (targetCol) {
        const opText = mNum[2];
        const op = /大于等于|不小于|至少|>=/.test(opText) ? 'gte' : /小于等于|不大于|至多|<=/.test(opText) ? 'lte' : /大于|超过|高于|>/.test(opText) ? 'gt' : 'lt';
        addFilter(targetCol, op, Number(mNum[3]));
      }
    }
    // 年月筛选
    if (dateCol) {
      const mYM = /(\d{4})\s*年\s*(\d{1,2})\s*月/.exec(q);
      const mIso = /(\d{4})[-/](\d{1,2})/.exec(q);
      const ym = mYM ? `${mYM[1]}-${String(mYM[2]).padStart(2, '0')}` : mIso ? `${mIso[1]}-${String(mIso[2]).padStart(2, '0')}` : null;
      if (ym) addFilter(dateCol, 'contains', ym);
    }
    // 名称/客户搜索
    for (const m of q.matchAll(/[“"「]([^”"」]{1,30})[”"」]/g)) {
      const target = nameCol ?? customerCol ?? cols.find(c => c.type === 'text');
      if (target) addFilter(target, 'contains', m[1]);
    }
    // 聚合意图
    const aggWords = /总额|合计|总计|求和|总金额|总成交额|总销售额|成交额|销售额|营收|流水|多少元|多少钱|总和/.test(q);
    const avgWords = /平均|均价|客单价|均值/.test(q) && !/每月|按月|各月/.test(q);
    const countWords = /多少个|多少条|多少笔|多少单|几条|几笔|订单量|单量|总数|数量是多少|统计.*数|计数|排行|排名|前\s*\d+|最高|最低|最多|最少|降序|升序/.test(q);
    const groupHints: Array<{ re: RegExp; col?: ColumnDef; expr?: string; alias?: string }> = [
      { re: /按区域|各区域|每个区域|分区域|各地区|各区域/, col: regionCol },
      { re: /按状态|各状态|不同状态|按订单状态|各订单状态/, col: statusCol },
      { re: /按品类|按分类|各类目|各品类|各分类|分类统计|按类目/, col: categoryCol ?? txtCol([/category|type/i]) },
      { re: /按商品|各商品|按产品|各产品|热销商品|商品排行|产品排行/, col: nameCol },
      { re: /按月|每月|各月|月度|按月份/, expr: 'month' },
      { re: /按客户|各客户|客户排行|按用户/, col: customerCol },
    ];
    const groupBy: any[] = [];
    for (const g of groupHints) {
      if (!g.re.test(q)) continue;
      if (g.expr) { if (dateCol) groupBy.push({ expr: 'month' }); }
      else if (g.col) groupBy.push({ column: g.col.name });
      break;
    }
    const aggregates: any[] = [];
    if (aggWords && amountCol) aggregates.push({ fn: 'sum', column: amountCol.name, alias: 'total_amount' });
    if (avgWords && amountCol) aggregates.push({ fn: 'avg', column: amountCol.name, alias: 'avg_amount' });
    if (countWords || (groupBy.length && !aggregates.length)) aggregates.push({ fn: 'count', column: '*', alias: 'count' });
    if ([...groupBy, ...aggregates].some(a => (a as any).alias === 'count') && !countWords && aggWords && amountCol) aggregates.push({ fn: 'count', column: '*', alias: 'count' });
    const orderBy: any[] = [];
    const mLimit = /(?:前|top|最高的|最多的|排名前)\s*(\d+)/i.exec(q);
    if (mLimit) orderBy.push({ column: aggregates[0]?.alias ?? amountCol?.name ?? cols[0]?.name, dir: /最低|最少|升序/.test(q) ? 'asc' : 'desc' });
    else if (/降序|最高|最多|排行|排名|top/i.test(q) && (groupBy.length || aggregates.length)) orderBy.push({ column: aggregates[0]?.alias ?? 'count', dir: 'desc' });
    else if (/升序|最低|最少/.test(q) && (groupBy.length || aggregates.length)) orderBy.push({ column: aggregates[0]?.alias ?? 'count', dir: 'asc' });
    else if (groupBy.length && aggregates.length) orderBy.push({ column: aggregates[0].alias, dir: 'desc' });
    const limit = mLimit ? Math.min(100, Math.max(1, Number(mLimit[1]))) : (groupBy.length ? 20 : 50);
    const plan: any = { table: table.name, columns: null, filters, groupBy, aggregates, orderBy, limit };
    const built = this.buildSqlFromPlan(datasetId, tables, plan);
    return { ...built, explanation: `本地问数规划：${built.explanation}` };
  }
}