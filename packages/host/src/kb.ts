import { existsSync, readFileSync } from 'node:fs';
import { EngineBase, JobCancelled, type JobContext, type JobRow } from './core.ts';
import { nowIso, newId, parseJson, clampText, uniqueStrings } from './db.ts';
import {
  DEFAULT_CHUNK_CONFIG, normalizeChunkConfig, normalizeMetadataFields, type ChunkConfig, type MetadataField,
  parseAssetBuffer, chunkText, bigramsFor, embedText, embeddingToBuffer, bufferToEmbedding, cosine,
  queryTerms, ftsMatchExpression, extractMetadataField, approxTokens, EMBEDDING_MODEL, EMBEDDING_DIM, clampInt,
  type ParsedAsset,
} from './text.ts';

const TYPE_ALIASES: Record<string, string> = { document: 'document', doc: 'document', data: 'data', table: 'data', image: 'image', av: 'av', audio: 'av', video: 'av' };
const SCENARIOS = new Set(['basic', 'vision', 'fast', 'data_table', 'image_qa', 'av_qa']);

export interface KbRow {
  id: string; space_id: string; name: string; description: string; type: string; scenario: string;
  dataset_id: string | null; scope_json: string; chunk_config_json: string; vector_config_json: string;
  metadata_fields_json: string; tags_json: string; qa_config_json: string; status: string; error: string;
  created_at: string; updated_at: string;
}

const DEFAULT_QA = {
  noAnswerText: '根据当前知识库内容无法回答该问题。', topK: 8, threshold: 0.15, alpha: 0.62, rerank: true,
  showSource: true, systemPrompt: '',
};

function defaultVectorConfig() {
  return { alpha: 0.62, topK: 8, threshold: 0.15, rerank: true, embeddingModel: EMBEDDING_MODEL };
}

export function normalizeKbType(value: unknown): string {
  return TYPE_ALIASES[String(value ?? '').toLowerCase()] ?? 'document';
}

export class KnowledgeEngine extends EngineBase {
  constructor(options: ConstructorParameters<typeof EngineBase>[0]) {
    super(options);
    this.registerJob('index', (job, ctx) => this.handleIndexJob(job, ctx));
  }

  /* ---------------------------------- 知识库 CRUD ---------------------------------- */

  private kbSummaries(rows: KbRow[]) {
    if (!rows.length) return [];
    const ids=rows.map(r=>r.id);
    const keys=ids.map(()=>'?').join(',');
    const datasets = new Map(this.ldb.all<any>(`SELECT id,name,type FROM datasets WHERE id IN (${keys})`,
      ...rows.map(r=>r.dataset_id??null)).map(d=>[d.id,d]));
    const files = new Map(this.ldb.all<any>(`SELECT b.kb_id, COUNT(*) AS c, SUM(a.status='pending') AS pending,
      SUM(a.status='failed') AS failed FROM kb_assets b LEFT JOIN assets a ON a.id=b.asset_id
      WHERE b.kb_id IN (${keys}) GROUP BY b.kb_id`,...ids).map(r=>[r.kb_id,r]));
    const chunks = new Map(this.ldb.all<any>(`SELECT kb_id, COUNT(*) AS c, SUM(enabled=1) AS enabled
      FROM chunks WHERE kb_id IN (${keys}) GROUP BY kb_id`,...ids).map(r=>[r.kb_id,r]));
    return rows.map(row=>this.kbView(row,datasets.get(row.dataset_id),files.get(row.id),chunks.get(row.id)));
  }

  kbSummary(row: KbRow) {
    return this.kbSummaries([row])[0];
  }

  private kbView(row: KbRow, dataset: any, fileStats: any, chunkStats: any) {
    return {
      id: row.id, spaceId: row.space_id, name: row.name, description: row.description, type: row.type, scenario: row.scenario,
      datasetId: row.dataset_id, dataset: dataset ? { id: dataset.id, name: dataset.name, type: dataset.type } : null,
      status: row.status, error: row.error, tags: parseJson<string[]>(row.tags_json, []),
      fileCount: Number(fileStats?.c ?? 0), chunkCount: Number(chunkStats?.c ?? 0), enabledChunkCount: Number(chunkStats?.enabled ?? 0) || 0,
      pendingFiles: Number(fileStats?.pending ?? 0), failedFiles: Number(fileStats?.failed ?? 0),
      createdAt: row.created_at, updatedAt: row.updated_at,
    };
  }

  kbGet(params: { id: string }) {
    const row = this.requireKb(params.id) as KbRow;
    const summary = this.kbSummary(row);
    const dataset = summary.dataset;
    const scope = parseJson<any>(row.scope_json, {});
    return {
      ...summary,
      chunkConfig: normalizeChunkConfig(parseJson(row.chunk_config_json, {})),
      vectorConfig: { ...defaultVectorConfig(), ...parseJson(row.vector_config_json, {}) },
      metadataFields: normalizeMetadataFields(parseJson(row.metadata_fields_json, [])),
      qaConfig: { ...DEFAULT_QA, ...parseJson(row.qa_config_json, {}) },
      scope,
      categories: dataset ? this.ldb.all<any>('SELECT id,name FROM categories WHERE dataset_id = ? ORDER BY created_at', dataset.id) : [],
      datasetExists: !!dataset,
    };
  }

  kbList(params: { spaceId?: string; type?: string; q?: string; page?: number; pageSize?: number; version?: string } = {}) {
    const spaceId = this.requireSpace(params.spaceId);
    const pageSize = Math.max(1, Math.min(100, Number(params.pageSize) || 20));
    const page = Math.max(1, Number(params.page) || 1);
    const baseWhere = ['space_id = ?']; const baseArgs: any[] = [spaceId];
    const q = params.q?.trim();
    if (q) { baseWhere.push('(name LIKE ? ESCAPE \'\\\' OR description LIKE ? ESCAPE \'\\\')'); const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`; baseArgs.push(like, like); }
    const type = params.type && params.type !== 'all' ? normalizeKbType(params.type) : null;
    // 各类型计数（不受当前类型筛选影响，但受搜索影响）
    const countRows = this.ldb.all<{ type: string; c: number }>(`SELECT type, COUNT(*) AS c FROM knowledge_bases WHERE ${baseWhere.join(' AND ')} GROUP BY type`, ...baseArgs);
    const counts: Record<string, number> = { all: 0, document: 0, data: 0, image: 0, av: 0 };
    for (const r of countRows) { counts[r.type] = r.c; counts.all += r.c; }
    const where = [...baseWhere]; const args = [...baseArgs];
    if (type) { where.push('type = ?'); args.push(type); }
    const total = counts[type ?? 'all'] ?? 0;
    const rows = this.ldb.all<KbRow>(`SELECT * FROM knowledge_bases WHERE ${where.join(' AND ')} ORDER BY updated_at DESC LIMIT ? OFFSET ?`, ...args, pageSize, (page - 1) * pageSize);
    return { items: this.kbSummaries(rows), total, page, pageSize, counts, versionFilter: params.version || 'all' };
  }

  kbCreate(params: any) {
    const spaceId = this.requireSpace(params.spaceId);
    const name = clampText(params.name, 50);
    if (!name) throw new Error('知识库名称不能为空（1–50 个字符）');
    if (this.ldb.get('SELECT id FROM knowledge_bases WHERE space_id = ? AND name = ?', spaceId, name)) throw new Error('当前空间已存在同名知识库');
    const type = normalizeKbType(params.type);
    const description = clampText(params.description, 500);
    if (!description) throw new Error('请填写知识库描述（不能为空）');
    let datasetId = typeof params.datasetId === 'string' && params.datasetId ? params.datasetId : null;
    if (!datasetId) throw new Error('请选择绑定的数据集');
    const dataset = this.requireDataset(datasetId);
    if (dataset.space_id !== spaceId) throw new Error('数据集与知识库不在同一业务空间');
    if (type === 'data' && dataset.type !== 'table') throw new Error('数据知识库需要绑定表格数据集（表格类型）；请先将数据集类型设为表格并导入 CSV/XLSX。');
    const scenario = SCENARIOS.has(String(params.scenario)) ? String(params.scenario) : (type === 'data' ? 'data_table' : type === 'image' ? 'image_qa' : type === 'av' ? 'av_qa' : 'basic');
    const chunkConfig = normalizeChunkConfig({ ...DEFAULT_CHUNK_CONFIG, ...(params.chunkConfig ?? {}) });
    const vectorConfig = { ...defaultVectorConfig(), ...(params.vectorConfig ?? {}) };
    vectorConfig.topK = clampInt(vectorConfig.topK, 8, 1, 50);
    vectorConfig.threshold = Math.max(0, Math.min(1, Number(vectorConfig.threshold) || 0.15));
    vectorConfig.alpha = Math.max(0.01, Math.min(0.99, Number(vectorConfig.alpha) || 0.62));
    const metadataFields = normalizeMetadataFields(params.metadataFields);
    const tags = uniqueStrings(params.tags);
    const qaConfig = { ...DEFAULT_QA, ...(params.qaConfig ?? {}) };
    const id = newId('kb');
    const now = nowIso();
    this.ldb.tx(() => {
      this.ldb.run('INSERT INTO knowledge_bases(id,space_id,name,description,type,scenario,dataset_id,scope_json,chunk_config_json,vector_config_json,metadata_fields_json,tags_json,qa_config_json,status,error,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id, spaceId, name, description, type, scenario, datasetId, JSON.stringify({}), JSON.stringify(chunkConfig), JSON.stringify(vectorConfig), JSON.stringify(metadataFields), JSON.stringify(tags), JSON.stringify(qaConfig), 'pending', '', now, now);
      const assets = this.ldb.all<{ id: string }>('SELECT id FROM assets WHERE dataset_id = ?', datasetId);
      for (const a of assets) this.ldb.run('INSERT OR IGNORE INTO kb_assets(kb_id,asset_id) VALUES (?,?)', id, a.id);
      this.refreshKbStatus(id);
    });
    if (type === 'data') (this as any).rebuildDataKbForDataset?.(datasetId, id);
    return this.kbGet({ id });
  }

  kbUpdate(params: any) {
    const row = this.requireKb(params.id) as KbRow;
    let name = row.name, description = row.description;
    if (params.name !== undefined) {
      name = clampText(params.name, 50);
      if (!name) throw new Error('知识库名称不能为空');
      if (name !== row.name && this.ldb.get('SELECT id FROM knowledge_bases WHERE space_id = ? AND name = ? AND id <> ?', row.space_id, name, row.id)) throw new Error('当前空间已存在同名知识库');
    }
    if (params.description !== undefined) {
      description = clampText(params.description, 500);
      if (!description) throw new Error('知识库描述不能为空');
    }
    const chunkConfig = params.chunkConfig ? normalizeChunkConfig({ ...parseJson(row.chunk_config_json, {}), ...params.chunkConfig }) : parseJson(row.chunk_config_json, {});
    const vectorConfig = params.vectorConfig ? { ...defaultVectorConfig(), ...parseJson(row.vector_config_json, {}), ...params.vectorConfig } : parseJson(row.vector_config_json, {});
    const metadataFields = params.metadataFields !== undefined ? normalizeMetadataFields(params.metadataFields) : parseJson(row.metadata_fields_json, []);
    const tags = params.tags !== undefined ? uniqueStrings(params.tags) : parseJson(row.tags_json, []);
    const qaConfig = params.qaConfig ? { ...DEFAULT_QA, ...parseJson(row.qa_config_json, {}), ...params.qaConfig } : parseJson(row.qa_config_json, {});
    let datasetId = row.dataset_id;
    let rebind = false;
    if (params.datasetId !== undefined && params.datasetId !== row.dataset_id) {
      if (!params.datasetId) throw new Error('知识库必须绑定数据集');
      const ds = this.requireDataset(params.datasetId);
      if (ds.space_id !== row.space_id) throw new Error('数据集与知识库不在同一业务空间');
      if (row.type === 'data' && ds.type !== 'table') throw new Error('数据知识库需要绑定表格数据集');
      datasetId = ds.id; rebind = true;
    }
    const configChanged = JSON.stringify(chunkConfig) !== JSON.stringify(normalizeChunkConfig(parseJson(row.chunk_config_json, {})))
      || JSON.stringify(metadataFields) !== JSON.stringify(normalizeMetadataFields(parseJson(row.metadata_fields_json, [])));
    this.ldb.tx(() => {
      this.ldb.run('UPDATE knowledge_bases SET name=?,description=?,dataset_id=?,chunk_config_json=?,vector_config_json=?,metadata_fields_json=?,tags_json=?,qa_config_json=?,updated_at=? WHERE id=?',
        name, description, datasetId, JSON.stringify(chunkConfig), JSON.stringify(vectorConfig), JSON.stringify(metadataFields), JSON.stringify(tags), JSON.stringify(qaConfig), nowIso(), row.id);
      if (rebind) {
        this.deleteChunksWhere('kb_id = ?', [row.id]);
        this.ldb.run('DELETE FROM kb_assets WHERE kb_id = ?', row.id);
        for (const a of this.ldb.all<{ id: string }>('SELECT id FROM assets WHERE dataset_id = ?', datasetId)) {
          this.ldb.run('INSERT OR IGNORE INTO kb_assets(kb_id,asset_id) VALUES (?,?)', row.id, a.id);
        }
        this.ldb.run("UPDATE assets SET status='pending', error='' WHERE dataset_id = ?", datasetId);
        this.refreshKbStatus(row.id);
      } else if (params.forceReset) {
        this.ldb.run("UPDATE assets SET status='pending', error='' WHERE id IN (SELECT asset_id FROM kb_assets WHERE kb_id = ?)", row.id);
        this.refreshKbStatus(row.id);
      }
    });
    if (row.type === 'data' && rebind) (this as any).rebuildDataKbForDataset?.(datasetId, row.id);
    return { ...this.kbGet({ id: row.id }), needsReindex: rebind || configChanged || params.reindex === true };
  }

  deleteKbInternal(id: string) {
    const row = this.ldb.get<KbRow>('SELECT * FROM knowledge_bases WHERE id = ?', id);
    if (!row) return;
    this.ldb.tx(() => {
      this.deleteChunksWhere('kb_id = ?', [id]);
      this.ldb.run('DELETE FROM kb_assets WHERE kb_id = ?', id);
      this.ldb.run('DELETE FROM knowledge_bases WHERE id = ?', id);
    });
  }

  kbDelete(params: { id: string }) {
    this.requireKb(params.id);
    this.deleteKbInternal(params.id);
    return { deleted: true };
  }

  kbDocuments(params: { kbId: string }) {
    this.requireKb(params.kbId);
    const dataset = this.ldb.get<any>('SELECT space_id FROM datasets WHERE id = (SELECT dataset_id FROM knowledge_bases WHERE id = ?)', params.kbId);
    return {
      items: this.assetSummaries(params.kbId, true),
      spaceId: dataset?.space_id ?? 'default',
    };
  }

  kbBindAssets(params: { kbId: string; assetIds: string[] }) {
    const kb = this.requireKb(params.kbId) as KbRow;
    for (const assetId of uniqueStrings(params.assetIds)) {
      const asset = this.requireAsset(assetId);
      if (asset.dataset_id !== kb.dataset_id) throw new Error('只能绑定同一数据集下的文件');
      this.ldb.run('INSERT OR IGNORE INTO kb_assets(kb_id,asset_id) VALUES (?,?)', kb.id, assetId);
    }
    this.refreshKbStatus(kb.id);
    return { ok: true };
  }

  /* ---------------------------------- 索引任务 ---------------------------------- */

  kbReindex(params: { kbId: string; assetIds?: string[]; force?: boolean }) {
    const kb = this.requireKb(params.kbId) as KbRow;
    const jobId = this.createJob('index', `索引知识库：${kb.name}`, { kbId: kb.id, assetIds: params.assetIds ?? null, force: params.force === true });
    return { jobId };
  }

  datasetSyncKbs(params: { datasetId: string; force?: boolean }) {
    const ds = this.requireDataset(params.datasetId);
    const kbs = this.ldb.all<{ id: string; name: string }>('SELECT id,name FROM knowledge_bases WHERE dataset_id = ?', ds.id);
    const jobIds: string[] = [];
    for (const kb of kbs) jobIds.push(this.kbReindex({ kbId: kb.id, force: params.force === true }).jobId);
    return { jobIds, kbCount: kbs.length };
  }

  private async handleIndexJob(job: JobRow, ctx: JobContext) {
    const payload = parseJson<any>(job.payload_json, {});
    const kb = this.requireKb(payload.kbId) as KbRow;
    if (kb.type === 'data') {
      const rebuilt = (this as any).rebuildDataKbForDataset?.(kb.dataset_id, kb.id) ?? [];
      return { kbId: kb.id, indexed: 0, failed: 0, chunks: 0, rebuiltKbs: rebuilt, note: '数据知识库由数据表摘要重建' };
    }
    const config = normalizeChunkConfig(parseJson(kb.chunk_config_json, {}));
    const fields = normalizeMetadataFields(parseJson(kb.metadata_fields_json, []));
    let assets: any[];
    if (payload.assetIds?.length) {
      const placeholders = payload.assetIds.map(() => '?').join(',');
      assets = this.ldb.all<any>(`SELECT * FROM assets WHERE dataset_id = ? AND id IN (${placeholders}) ORDER BY created_at`, kb.dataset_id, ...payload.assetIds);
      for (const a of assets) this.ldb.run('INSERT OR IGNORE INTO kb_assets(kb_id,asset_id) VALUES (?,?)', kb.id, a.id);
    } else {
      assets = this.ldb.all<any>('SELECT a.* FROM kb_assets ka JOIN assets a ON a.id = ka.asset_id WHERE ka.kb_id = ? ORDER BY a.created_at', kb.id);
    }
    if (!payload.force) assets = assets.filter(a => a.status === 'pending' || a.status === 'failed');
    this.ldb.run("UPDATE knowledge_bases SET status='indexing', error='', updated_at=? WHERE id=?", nowIso(), kb.id);
    const total = assets.length;
    let indexed = 0, failed = 0, totalChunks = 0;
    const errors: string[] = [];
    ctx.progress(total === 0 ? 0.95 : 0, total === 0 ? '没有待索引文件' : `准备处理 ${total} 个文件`);
    for (let i = 0; i < assets.length; i++) {
      ctx.throwIfCancelled();
      const asset = assets[i];
      ctx.progress(total ? i / total : 0.5, `正在索引 ${asset.name}（${i + 1}/${total}）`);
      try {
        const dataset = this.requireDataset(asset.dataset_id);
        const file = this.ldb.blobFile(dataset.space_id, asset.blob_path);
        if (!existsSync(file) || !asset.blob_path) throw new Error('文件实体丢失，无法解析');
        const buffer = readFileSync(file);
        const parsed: ParsedAsset = parseAssetBuffer(asset.name, buffer, asset.description);
        const category = asset.category_id ? this.ldb.get<any>('SELECT name FROM categories WHERE id = ?', asset.category_id)?.name ?? '' : '';
        const pieces = chunkText(parsed.text, config);
        if (!pieces.length) throw new Error('未解析到可索引文本');
        const now = nowIso();
        this.ldb.tx(() => {
          this.deleteChunksWhere('kb_id = ? AND asset_id = ?', [kb.id, asset.id]);
          pieces.forEach((piece, idx) => {
            const meta: Record<string, string> = {};
            for (const field of fields) {
              const val = extractMetadataField(field, { filename: asset.name, category, content: piece.content, title: piece.title });
              if (val) meta[field.key] = val;
            }
            const contextFields = fields.filter(f => f.context && meta[f.key]);
            const vectorSource = [
              ...contextFields.map(f => `${f.label || f.key}: ${meta[f.key]}`),
              piece.title, piece.content,
            ].join('\n');
            const embedding = embedText(vectorSource);
            const chunkId = newId('chk');
            this.ldb.run('INSERT INTO chunks(id,kb_id,dataset_id,asset_id,chunk_no,title,content,length,enabled,manual,source_json,meta_json,tags_json,embedding,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
              chunkId, kb.id, asset.dataset_id, asset.id, idx + 1, piece.title, piece.content, piece.length, 1, 0,
              JSON.stringify({ assetName: asset.name, category, parser: parsed.parser }), JSON.stringify(meta),
              JSON.stringify(uniqueStrings([...parseJson<string[]>(asset.tags_json, []), ...(category ? [category] : [])])), embeddingToBuffer(embedding), now, now);
            this.ldb.run('INSERT INTO chunks_fts(chunk_id,bigrams) VALUES (?,?)', chunkId, bigramsFor(`${piece.title}\n${piece.content}`));
          });
          const meta = { ...parseJson<any>(asset.meta_json, {}), ...parsed.meta, parser: parsed.parser, parsedAt: now, kind: parsed.kind };
          this.ldb.run("UPDATE assets SET status='ready', error='', text_content=?, meta_json=?, mime=?, updated_at=? WHERE id=?", parsed.text, JSON.stringify(meta), parsed.mime || asset.mime, now, asset.id);
        });
        indexed++; totalChunks += pieces.length;
      } catch (error) {
        if (error instanceof JobCancelled) throw error;
        failed++;
        const message = error instanceof Error ? error.message : String(error);
        errors.push(`${asset.name}：${message}`);
        this.ldb.run("UPDATE assets SET status='failed', error=?, updated_at=? WHERE id=?", message.slice(0, 500), nowIso(), asset.id);
      }
    }
    this.refreshKbStatus(kb.id);
    const kbNow = this.ldb.get<KbRow>('SELECT * FROM knowledge_bases WHERE id = ?', kb.id);
    if (kbNow && kbNow.status === 'ready') this.ldb.run('UPDATE knowledge_bases SET error = ? WHERE id = ?', errors.slice(0, 5).join('；').slice(0, 900), kb.id);
    ctx.progress(0.99, '索引完成');
    return { kbId: kb.id, indexed, failed, chunks: totalChunks, errors: errors.slice(0, 10) };
  }

  /* ---------------------------------- 切片管理 ---------------------------------- */

  kbChunks(params: { kbId: string; q?: string; enabled?: string | boolean; assetId?: string; page?: number; pageSize?: number }) {
    this.requireKb(params.kbId);
    const pageSize = Math.max(1, Math.min(100, Number(params.pageSize) || 20));
    const page = Math.max(1, Number(params.page) || 1);
    const where = ['c.kb_id = ?']; const args: any[] = [params.kbId];
    if (params.q?.trim()) { where.push("c.content LIKE ? ESCAPE '\\'"); args.push(`%${params.q.trim().replace(/[\\%_]/g, '\\$&')}%`); }
    if (params.assetId) { where.push('c.asset_id = ?'); args.push(params.assetId); }
    if (params.enabled === true || params.enabled === 'true' || params.enabled === 'enabled') where.push('c.enabled = 1');
    if (params.enabled === false || params.enabled === 'false' || params.enabled === 'disabled') where.push('c.enabled = 0');
    const total = this.ldb.get<{ c: number }>(`SELECT COUNT(*) AS c FROM chunks c WHERE ${where.join(' AND ')}`, ...args)?.c ?? 0;
    const stats = this.ldb.get<any>('SELECT COUNT(*) AS total, SUM(CASE WHEN enabled=1 THEN 1 ELSE 0 END) AS enabled FROM chunks WHERE kb_id = ?', params.kbId);
    const rows = this.ldb.all<any>(`SELECT c.id,c.kb_id,c.asset_id,c.chunk_no,c.title,c.content,c.length,c.enabled,c.manual,c.meta_json,c.tags_json,c.source_json,c.created_at,c.updated_at,a.name AS asset_name
      FROM chunks c LEFT JOIN assets a ON a.id = c.asset_id WHERE ${where.join(' AND ')} ORDER BY c.asset_id, c.chunk_no LIMIT ? OFFSET ?`, ...args, pageSize, (page - 1) * pageSize);
    return {
      items: rows.map(c => ({
        id: c.id, kbId: c.kb_id, assetId: c.asset_id, assetName: c.asset_name || '手动添加', chunkNo: c.chunk_no,
        title: c.title, content: c.content, length: c.length, enabled: c.enabled === 1, manual: c.manual === 1,
        meta: parseJson(c.meta_json, {}), tags: parseJson<string[]>(c.tags_json, []), source: parseJson(c.source_json, {}),
        createdAt: c.created_at, updatedAt: c.updated_at,
      })),
      total, page, pageSize,
      counts: { total: Number(stats?.total ?? 0), enabled: Number(stats?.enabled ?? 0) || 0, disabled: Number(stats?.total ?? 0) - (Number(stats?.enabled ?? 0) || 0) },
    };
  }

  chunkGet(params: { id: string }) {
    const c = this.ldb.get<any>('SELECT c.*, a.name AS asset_name FROM chunks c LEFT JOIN assets a ON a.id = c.asset_id WHERE c.id = ?', params.id);
    if (!c) throw new Error('切片不存在或已删除');
    return {
      id: c.id, kbId: c.kb_id, assetId: c.asset_id, assetName: c.asset_name || '手动添加', chunkNo: c.chunk_no, title: c.title,
      content: c.content, length: c.length, enabled: c.enabled === 1, manual: c.manual === 1,
      meta: parseJson(c.meta_json, {}), tags: parseJson<string[]>(c.tags_json, []), source: parseJson(c.source_json, {}),
      createdAt: c.created_at, updatedAt: c.updated_at,
    };
  }

  chunkAdd(params: { kbId: string; title?: string; content: string; assetId?: string; tags?: string[] }) {
    const kb = this.requireKb(params.kbId) as KbRow;
    const content = String(params.content ?? '').trim();
    if (!content) throw new Error('切片内容不能为空');
    const maxNo = this.ldb.get<{ m: number }>('SELECT COALESCE(MAX(chunk_no),0) AS m FROM chunks WHERE kb_id = ? AND asset_id = ?', kb.id, params.assetId || 'manual')?.m ?? 0;
    const id = newId('chk');
    const now = nowIso();
    const title = clampText(params.title, 200) || '手动切片';
    const embedding = embedText(`${title}\n${content}`);
    this.ldb.tx(() => {
      this.ldb.run('INSERT INTO chunks(id,kb_id,dataset_id,asset_id,chunk_no,title,content,length,enabled,manual,source_json,meta_json,tags_json,embedding,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id, kb.id, kb.dataset_id || '', params.assetId || 'manual', maxNo + 1, title, content, approxTokens(content), 1, 1,
        JSON.stringify({ manual: true }), '{}', JSON.stringify(uniqueStrings(params.tags)), embeddingToBuffer(embedding), now, now);
      this.ldb.run('INSERT INTO chunks_fts(chunk_id,bigrams) VALUES (?,?)', id, bigramsFor(`${title}\n${content}`));
      this.ldb.run('UPDATE knowledge_bases SET updated_at=? WHERE id=?', now, kb.id);
    });
    return this.chunkGet({ id });
  }

  chunkUpdate(params: { id: string; title?: string; content?: string; enabled?: boolean; tags?: string[] }) {
    const existing = this.ldb.get<any>('SELECT * FROM chunks WHERE id = ?', params.id);
    if (!existing) throw new Error('切片不存在或已删除');
    const title = params.title !== undefined ? clampText(params.title, 200) : existing.title;
    const content = params.content !== undefined ? String(params.content).trim() : existing.content;
    if (!content) throw new Error('切片内容不能为空');
    const enabled = params.enabled !== undefined ? (params.enabled ? 1 : 0) : existing.enabled;
    const tagsJson = params.tags !== undefined ? JSON.stringify(uniqueStrings(params.tags)) : existing.tags_json;
    const contentChanged = content !== existing.content || title !== existing.title;
    const now = nowIso();
    this.ldb.tx(() => {
      if (contentChanged) {
        const embedding = embedText(`${title}\n${content}`);
        this.ldb.run('UPDATE chunks SET title=?,content=?,length=?,enabled=?,tags_json=?,embedding=?,updated_at=? WHERE id=?',
          title, content, approxTokens(content), enabled, tagsJson, embeddingToBuffer(embedding), now, params.id);
        this.ldb.run('DELETE FROM chunks_fts WHERE chunk_id = ?', params.id);
        this.ldb.run('INSERT INTO chunks_fts(chunk_id,bigrams) VALUES (?,?)', params.id, bigramsFor(`${title}\n${content}`));
      } else {
        this.ldb.run('UPDATE chunks SET enabled=?,tags_json=?,updated_at=? WHERE id=?', enabled, tagsJson, now, params.id);
      }
      this.ldb.run('UPDATE knowledge_bases SET updated_at=? WHERE id=?', now, existing.kb_id);
    });
    return this.chunkGet({ id: params.id });
  }

  chunkDelete(params: { id: string }) {
    const existing = this.ldb.get<any>('SELECT * FROM chunks WHERE id = ?', params.id);
    if (!existing) throw new Error('切片不存在或已删除');
    this.deleteChunksWhere('id = ?', [params.id]);
    return { deleted: true };
  }

  chunkBatch(params: { ids: string[]; op: 'enable' | 'disable' | 'delete' }) {
    const ids = uniqueStrings(params.ids);
    if (!ids.length) return { affected: 0 };
    const placeholders = ids.map(() => '?').join(',');
    let affected = 0;
    this.ldb.tx(() => {
      if (params.op === 'delete') {
        const rows = this.ldb.all<{ id: string }>(`SELECT id FROM chunks WHERE id IN (${placeholders})`, ...ids);
        for (const r of rows) { this.ldb.run('DELETE FROM chunks_fts WHERE chunk_id = ?', r.id); this.ldb.run('DELETE FROM chunks WHERE id = ?', r.id); affected++; }
      } else {
        const enabled = params.op === 'enable' ? 1 : 0;
        const result = this.ldb.run(`UPDATE chunks SET enabled = ?, updated_at = ? WHERE id IN (${placeholders})`, enabled, nowIso(), ...ids);
        affected = Number(result.changes ?? 0);
      }
    });
    return { affected };
  }

  /* ---------------------------------- 混合检索 ---------------------------------- */

  searchKnowledge(kbId: string, params: any = {}) {
    const started = Date.now();
    this.requireKb(kbId);
    const query = String(params.query ?? params.q ?? '').trim();
    const mode = ['hybrid', 'keyword', 'vector'].includes(params.mode) ? params.mode : 'hybrid';
    const topK = clampInt(params.topK, 8, 1, 50);
    const alpha = Math.max(0.01, Math.min(0.99, Number.isFinite(Number(params.alpha)) ? Number(params.alpha) : 0.62));
    const threshold = Math.max(0, Math.min(1, Number.isFinite(Number(params.threshold)) ? Number(params.threshold) : 0.15));
    const rerank = params.rerank !== false && params.rerank !== 'false';
    if (!query) return { query, mode, hits: [], total: 0, elapsedMs: 0, debug: { terms: [], candidates: 0, keywordCandidates: 0, vectorCandidates: 0, alpha, threshold, embeddingModel: EMBEDDING_MODEL } };
    const terms = queryTerms(query);
    const queryLower = query.toLowerCase();

    // 过滤条件
    const clauses = ['c.kb_id = ?', 'c.enabled = 1']; const args: any[] = [kbId];
    if (params.assetId) { clauses.push('c.asset_id = ?'); args.push(params.assetId); }
    if (params.categoryId) { clauses.push("json_extract(c.source_json, '$.category') = ?"); args.push(String(params.categoryId)); }
    const rows = this.ldb.all<any>(`SELECT c.rowid AS rid,c.id,c.asset_id,c.chunk_no,c.title,c.content,c.length,c.meta_json,c.tags_json,c.source_json,c.embedding,a.name AS asset_name,a.tags_json AS asset_tags_json
      FROM chunks c LEFT JOIN assets a ON a.id = c.asset_id WHERE ${clauses.join(' AND ')}`, ...args);
    const requiredTags = uniqueStrings(params.tags).map(t => t.toLowerCase());
    const metadataFilter: Record<string, string> = params.metadata && typeof params.metadata === 'object' ? params.metadata : {};
    const filterValue = (c: any): boolean => {
      const tags = [...parseJson<string[]>(c.tags_json, []), ...parseJson<string[]>(c.asset_tags_json, [])].map(t => t.toLowerCase());
      if (requiredTags.length && !requiredTags.every(t => tags.includes(t))) return false;
      if (params.categoryName && parseJson<any>(c.source_json, {}).category !== params.categoryName) return false;
      const meta = parseJson<Record<string, unknown>>(c.meta_json, {});
      for (const [k, v] of Object.entries(metadataFilter)) {
        if (v === undefined || v === null || v === '') continue;
        if (String(meta[k] ?? '') !== String(v)) return false;
      }
      return true;
    };
    const chunks = rows.filter(filterValue);
    const byId = new Map<string, any>();
    for (const c of chunks) {
      c._lower = `${c.title}\n${c.content}`.toLowerCase();
      c._tags = [...parseJson<string[]>(c.tags_json, []), ...parseJson<string[]>(c.asset_tags_json, [])];
      byId.set(c.id, c);
    }

    // 关键词通道
    const ftsRanks = new Map<string, number>();
    const expr = ftsMatchExpression(terms);
    if (expr && chunks.length) {
      try {
        const placeholders = chunks.map(() => '?').join(',');
        const fts = this.ldb.all<any>(`SELECT chunk_id, bm25(chunks_fts) AS score FROM chunks_fts WHERE chunks_fts MATCH ? AND chunk_id IN (${placeholders}) ORDER BY score LIMIT 800`, expr, ...chunks.map(c => c.id));
        for (const r of fts) ftsRanks.set(r.chunk_id, Number(r.score) || 0);
      } catch { /* 查询语法异常时退回子串匹配 */ }
    }
    // 单字或 FTS 未覆盖：LIKE 兜底
    const shortTerms = terms.filter(t => t.length === 1);
    if (shortTerms.length && chunks.length) {
      for (const c of chunks) {
        if (shortTerms.every(t => c._lower.includes(t))) ftsRanks.set(c.id, ftsRanks.get(c.id) ?? -0.5);
      }
    }
    const keywordScores = new Map<string, number>();
    for (const c of chunks) {
      const hitTerms = terms.filter(t => c._lower.includes(t));
      if (!hitTerms.length) continue;
      const coverage = hitTerms.length / terms.length;
      const fts = ftsRanks.get(c.id);
      const ftsNorm = fts !== undefined ? 1 - Math.exp(fts) : 0;
      const titleHit = terms.some(t => String(c.title).toLowerCase().includes(t)) ? 1 : 0;
      const phraseHit = c._lower.includes(queryLower) ? 1 : 0;
      let score = 0.58 * coverage + 0.22 * ftsNorm + 0.08 * titleHit + 0.12 * phraseHit;
      score = Math.max(0, Math.min(1, score));
      keywordScores.set(c.id, score);
    }

    // 向量通道
    const qvec = embedText(query);
    const vectorScores = new Map<string, number>();
    for (const c of chunks) {
      const v = bufferToEmbedding(c.embedding);
      if (!v || v.length !== EMBEDDING_DIM) continue;
      const cos = cosine(qvec, v);
      const score = Math.max(0, Math.min(1, cos));
      vectorScores.set(c.id, score);
    }

    // 融合
    const candidateIds = new Set<string>();
    for (const id of keywordScores.keys()) candidateIds.add(id);
    for (const id of vectorScores.keys()) candidateIds.add(id);
    const scored: any[] = [];
    for (const id of candidateIds) {
      const c = byId.get(id)!;
      const ks = keywordScores.get(id) ?? 0;
      const vs = vectorScores.get(id) ?? 0;
      let fused = mode === 'keyword' ? ks : mode === 'vector' ? vs : alpha * ks + (1 - alpha) * vs;
      if (rerank) {
        if (c._lower.includes(queryLower)) fused = Math.min(1, fused + 0.08);
        if (terms.length > 1 && terms.every(t => c._lower.includes(t))) fused = Math.min(1, fused + 0.04);
      }
      let passes = fused >= threshold;
      if (mode === 'keyword' && ks <= 0) passes = false;
      if (mode === 'vector' && vs <= 0) passes = false;
      if (!passes) continue;
      const source = parseJson<any>(c.source_json, {});
      const assetLabel = c.asset_name || (source?.tableName ? `数据表：${source.tableName}` : '手动添加');
      scored.push({
        chunkId: c.id, kbId, assetId: c.asset_id, assetName: assetLabel, chunkNo: c.chunk_no,
        title: c.title, content: c.content, length: c.length,
        score: Number(fused.toFixed(4)), keywordScore: Number(ks.toFixed(4)), vectorScore: Number(vs.toFixed(4)),
        fusedScore: Number(fused.toFixed(4)), tags: c._tags, meta: parseJson(c.meta_json, {}), source,
        matchedTerms: terms.filter(t => c._lower.includes(t)),
      });
    }
    scored.sort((a, b) => b.fusedScore - a.fusedScore || a.chunkNo - b.chunkNo);
    const hits = scored.slice(0, topK);
    return {
      query, mode, hits, total: scored.length, elapsedMs: Date.now() - started,
      debug: { terms, candidates: chunks.length, keywordCandidates: keywordScores.size, vectorCandidates: vectorScores.size, alpha, threshold, topK, rerank, embeddingModel: EMBEDDING_MODEL },
    };
  }

  kbSearch(params: any) {
    return this.searchKnowledge(params.kbId, params);
  }

  kbAnswer(params: any) {
    const kb = this.requireKb(params.kbId) as KbRow;
    const qa = { ...DEFAULT_QA, ...parseJson<any>(kb.qa_config_json, {}), ...(params.qaConfig ?? {}) };
    const result = this.searchKnowledge(params.kbId, { ...params, topK: params.topK ?? qa.topK, threshold: params.threshold ?? qa.threshold, alpha: params.alpha ?? qa.alpha, rerank: params.rerank ?? qa.rerank });
    const noAnswer = String(qa.noAnswerText || DEFAULT_QA.noAnswerText);
    if (!result.hits.length) {
      return { query: result.query, answered: false, answer: noAnswer, citations: [], hits: [], elapsedMs: result.elapsedMs, debug: result.debug, note: '本地抽取式回答（未调用云端大模型）' };
    }
    const terms = result.debug.terms as string[];
    const picked: Array<{ text: string; citation: number; score: number }> = [];
    const seen = new Set<string>();
    result.hits.slice(0, 4).forEach((hit: any, hitIdx: number) => {
      const sentences = hit.content.split(/(?<=[。！？!?；;\n])/).map((s: string) => s.trim()).filter((s: string) => s.length >= 8);
      const ranked = sentences.map((s: string) => {
        const lower = s.toLowerCase();
        const overlap = terms.filter(t => lower.includes(t)).length;
        return { s, score: overlap + hit.fusedScore * 0.5 };
      }).sort((a: any, b: any) => b.score - a.score);
      let taken = 0;
      for (const r of ranked) {
        if (picked.length >= 5 || taken >= 2) break;
        const key = r.s.slice(0, 40);
        if (seen.has(key)) continue;
        seen.add(key);
        picked.push({ text: r.s, citation: hitIdx + 1, score: r.score });
        taken++;
      }
    });
    if (!picked.length) {
      return { query: result.query, answered: false, answer: noAnswer, citations: [], hits: result.hits, elapsedMs: result.elapsedMs, debug: result.debug, note: '本地抽取式回答（未调用云端大模型）' };
    }
    picked.sort((a, b) => b.score - a.score);
    const top = picked.slice(0, 4);
    const answer = `根据知识库检索结果：\n${top.map(p => `${p.text} [${p.citation}]`).join(' ')}`;
    const citations = result.hits.map((hit: any, idx: number) => ({
      index: idx + 1, chunkId: hit.chunkId, assetId: hit.assetId, assetName: hit.assetName, title: hit.title,
      excerpt: hit.content.slice(0, 160), score: hit.score,
    }));
    return { query: result.query, answered: true, answer, citations, hits: result.hits, elapsedMs: result.elapsedMs, debug: result.debug, note: '本地抽取式回答（未调用云端大模型）；如需生成式回答，可在 DSH 对话中调用 localdb_search 工具。' };
  }
}
