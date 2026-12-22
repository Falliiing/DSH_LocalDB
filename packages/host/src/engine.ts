import { McpEngine } from './mcp-ops.ts';
import { clampInt, chunkText } from './text.ts';

export class Engine extends McpEngine {
  constructor(options: ConstructorParameters<typeof McpEngine>[0]) {
    super(options);
  }

  resolveSpaceRef(ref?: string): string {
    if (!ref || ref === 'default') return 'default';
    const row = this.ldb.get<{ id: string }>('SELECT id FROM spaces WHERE id = ? OR name = ?', ref, ref);
    if (!row) throw new Error(`业务空间不存在：${ref}`);
    return row.id;
  }

  globalSearch(params: { space?: string; query: string; kbIds?: string[]; kbNames?: string[]; topK?: number; mode?: string; threshold?: number; alpha?: number; tags?: string[]; rerank?: boolean }) {
    const spaceId = this.resolveSpaceRef(params.space);
    let kbs: any[];
    if (params.kbIds?.length) {
      const placeholders = params.kbIds.map(() => '?').join(',');
      kbs = this.ldb.all<any>(`SELECT id,name,type,scenario,dataset_id FROM knowledge_bases WHERE space_id = ? AND id IN (${placeholders})`, spaceId, ...params.kbIds);
    } else if (params.kbNames?.length) {
      const placeholders = params.kbNames.map(() => '?').join(',');
      kbs = this.ldb.all<any>(`SELECT id,name,type,scenario,dataset_id FROM knowledge_bases WHERE space_id = ? AND name IN (${placeholders})`, spaceId, ...params.kbNames);
    } else {
      kbs = this.ldb.all<any>('SELECT id,name,type,scenario,dataset_id FROM knowledge_bases WHERE space_id = ? ORDER BY created_at', spaceId);
    }
    if (!kbs.length) throw new Error('当前业务空间中没有匹配的知识库，请先在 DSH 左侧“数据库”中创建并索引知识库。');
    const topK = clampInt(params.topK, 8, 1, 20);
    const perKb = Math.max(topK, 12);
    const started = Date.now();
    const hits: any[] = [];
    const searched: any[] = [];
    for (const kb of kbs) {
      if (kb.type === 'data') {
        // 数据知识库同时返回摘要切片；精确统计请使用 localdb_query_table
      }
      const result = this.searchKnowledge(kb.id, {
        query: params.query, topK: perKb, mode: params.mode || 'hybrid', threshold: params.threshold ?? 0.1,
        alpha: params.alpha, tags: params.tags, rerank: params.rerank !== false,
      });
      searched.push({ kbId: kb.id, kbName: kb.name, kbType: kb.type, hits: result.hits.length, total: result.total, debug: result.debug });
      for (const h of result.hits) hits.push({ ...h, kbName: kb.name, kbType: kb.type });
    }
    hits.sort((a, b) => b.score - a.score);
    return {
      query: params.query, spaceId, total: hits.length, elapsedMs: Date.now() - started,
      searched, hits: hits.slice(0, topK).map((h, i) => ({
        rank: i + 1, score: h.score, keywordScore: h.keywordScore, vectorScore: h.vectorScore, chunkId: h.chunkId,
        kbId: h.kbId, kbName: h.kbName, kbType: h.kbType, datasetId: h.datasetId ?? undefined, assetId: h.assetId,
        assetName: h.assetName, title: h.title, excerpt: h.content.length > 420 ? `${h.content.slice(0, 420)}…` : h.content,
        length: h.length, tags: h.tags, meta: h.meta, matchedTerms: h.matchedTerms,
      })),
      guidance: '请基于返回的 excerpt 作答，并调用 localdb_evidence 查看完整切片与相邻上下文；引用时标注 [知识库名 / 文件名#切片号] 或 chunkId。若检索为空或分数偏低，请明确说明知识库中没有足够依据，不要编造。',
    };
  }

  async call(action: string, params: any = {}): Promise<any> {
    const p = params ?? {};
    switch (action) {
      // 空间
      case 'bootstrap': return { ...this.bootstrap(), system: { version: this.options.version, dataDir: this.ldb.dataDir } };
      case 'space.list': return { items: this.spaceList() };
      case 'space.create': return this.spaceCreate(p);
      case 'space.update': return this.spaceUpdate(p);
      case 'space.delete': return this.spaceDelete(p);
      // 知识库
      case 'kb.list': return this.kbList(p);
      case 'kb.get': return this.kbGet(p);
      case 'kb.create': return this.kbCreate(p);
      case 'kb.update': return this.kbUpdate(p);
      case 'kb.delete': return this.kbDelete(p);
      case 'kb.documents': return this.kbDocuments(p);
      case 'kb.bindAssets': return this.kbBindAssets(p);
      case 'kb.reindex': return this.kbReindex(p);
      case 'kb.chunks': return this.kbChunks(p);
      case 'chunk.get': return this.chunkGet(p);
      case 'chunk.add': return this.chunkAdd(p);
      case 'chunk.update': return this.chunkUpdate(p);
      case 'chunk.delete': return this.chunkDelete(p);
      case 'chunk.batch': return this.chunkBatch(p);
      case 'kb.search': return this.kbSearch(p);
      case 'kb.answer': return this.kbAnswer(p);
      case 'chunk.preview': return { items: chunkText(String(p.text ?? ''), p.config ?? {}) };
      // 数据集与文件
      case 'dataset.list': return this.datasetList(p);
      case 'dataset.get': return this.datasetGet(p);
      case 'dataset.create': return this.datasetCreate(p);
      case 'dataset.update': return this.datasetUpdate(p);
      case 'dataset.delete': return this.datasetDelete(p);
      case 'dataset.syncKbs': return this.datasetSyncKbs(p);
      case 'dataset.pull': return this.datasetPull(p);
      case 'dataset.syncAll': return this.syncAllDefault(p);
      case 'category.create': return this.categoryCreate(p);
      case 'category.delete': return this.categoryDelete(p);
      case 'category.rename': return this.categoryRename(p);
      case 'asset.upload': return this.uploadAsset(p);
      case 'asset.update': return this.assetUpdate(p);
      case 'asset.preview': return this.assetPreview(p);
      case 'asset.delete': return this.assetDelete(p);
      case 'asset.retry': return this.assetRetry(p);
      // 表数据
      case 'table.upload': return this.tableUploadBuffer(p);
      case 'table.preview': return this.tablePreview(p);
      case 'table.query': return this.tableQuery(p);
      // 任务
      case 'job.list': return this.jobList(p);
      case 'job.cancel': return this.jobCancel(p);
      case 'job.retry': return this.jobRetry(p);
      // MCP
      case 'mcp.connections': return this.mcpConnections();
      case 'mcp.counts': return this.mcpCounts(p);
      case 'mcp.connection.save': return this.mcpConnectionSave(p);
      case 'mcp.connection.delete': return this.mcpConnectionDelete(p);
      case 'mcp.connection.toggle': return this.mcpConnectionToggle(p);
      case 'mcp.connection.test': return this.mcpTest(p);
      case 'mcp.connection.inspect': return this.mcpInspect(p);
      case 'mcp.plan': return this.mcpPlan(p);
      case 'mcp.takeover': return this.mcpTakeover(p);
      case 'mcp.sync.list': return this.mcpSyncList(p);
      case 'mcp.sync.run': return this.mcpSyncRun(p);
      case 'mcp.sync.pause': return this.mcpSyncPause(p);
      case 'mcp.sync.disconnect': return this.mcpSyncDisconnect(p);
      case 'mcp.sync.delete': return this.mcpSyncDelete(p);
      case 'mcp.events': return this.mcpEvents(p);
      // 系统
      case 'system.info': return this.systemInfo();
      case 'system.backup': return this.backupCreate();
      case 'system.backups': return { items: this.backupList() };
      default: throw new Error(`未知操作：${action}`);
    }
  }
}

export type { DshServerInfo } from './core.ts';
