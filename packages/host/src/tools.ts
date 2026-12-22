import type { Engine } from './engine.ts';
import { clampInt } from './text.ts';

export interface DshToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  output: { schema: Record<string, unknown>; render: (args: unknown, value: unknown) => Array<{ type: 'text'; text: string }> };
  isConcurrencySafe?: () => boolean;
  execute: (args: any, exec?: any) => Promise<string>;
}

function jsonText(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function createLocalDbTools(engine: Engine): DshToolDefinition[] {
  const wrap = (name: string, description: string, parameters: Record<string, unknown>, fn: (args: any) => Promise<unknown> | unknown): DshToolDefinition => ({
    name, description, parameters: { ...parameters, additionalProperties: false },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] },
    isConcurrencySafe: () => true,
    async execute(raw: any) {
      const args = raw && typeof raw === 'object' ? raw : {};
      try {
        const result = await fn(args);
        return typeof result === 'string' ? result : jsonText(result);
      } catch (error) {
        return jsonText({ error: error instanceof Error ? error.message : String(error) });
      }
    },
  });

  return [
    wrap('localdb_search',
      '检索 DSH 本地数据库插件中的知识库（文档/表格摘要/图片/音视频元数据），返回带分值的证据切片与 chunkId。回答知识库相关问题前先调用本工具；需要完整原文或相邻上下文时再调用 localdb_evidence。默认检索当前“默认业务空间”的全部知识库，可用 kbNames/kbIds 限定；做精确统计或明细查询时改用 localdb_query_table。',
      {
        type: 'object', required: ['query'],
        properties: {
          query: { type: 'string', description: '检索问题或关键词' },
          kbNames: { type: 'array', items: { type: 'string' }, description: '按知识库名称限定（可选，最多 15 个）' },
          kbIds: { type: 'array', items: { type: 'string' }, description: '按知识库 ID 限定（可选）' },
          space: { type: 'string', description: '业务空间名称或 ID，省略为默认业务空间' },
          topK: { type: 'integer', description: '返回条数，1-20，默认 8' },
          mode: { type: 'string', enum: ['hybrid', 'keyword', 'vector'], description: '检索模式，默认 hybrid（关键词+本地向量融合）' },
          tags: { type: 'array', items: { type: 'string' }, description: '按标签过滤（需同时包含）' },
        },
      },
      (args) => engine.globalSearch({
        space: args.space, query: String(args.query ?? ''), kbNames: Array.isArray(args.kbNames) ? args.kbNames.map(String).slice(0, 15) : undefined,
        kbIds: Array.isArray(args.kbIds) ? args.kbIds.map(String).slice(0, 30) : undefined, topK: clampInt(args.topK, 8, 1, 20),
        mode: args.mode, tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
      }),
    ),
    wrap('localdb_evidence',
      '打开 DSH 本地知识库中的一条证据切片，返回完整内容、来源文件、所属知识库、元数据、标签以及前后相邻切片，用于精确引用和核对。chunkId 来自 localdb_search 的返回。',
      {
        type: 'object', required: ['chunkId'],
        properties: {
          chunkId: { type: 'string', description: '切片 ID（来自 localdb_search）' },
          includeNeighbors: { type: 'boolean', description: '是否返回同文件前后相邻切片，默认 true' },
        },
      },
      (args) => {
        const chunk = engine.chunkGet({ id: String(args.chunkId ?? '') });
        const kb = engine.ldb.get<any>('SELECT id,name,type,dataset_id,description FROM knowledge_bases WHERE id = ?', chunk.kbId);
        let neighbors: any[] = [];
        if (args.includeNeighbors !== false && chunk.assetId && chunk.assetId !== 'manual' && !chunk.assetId.startsWith('table:')) {
          neighbors = engine.ldb.all<any>(`SELECT id,chunk_no,title,content,enabled FROM chunks WHERE kb_id = ? AND asset_id = ? AND chunk_no BETWEEN ? AND ? AND id <> ? ORDER BY chunk_no`,
            chunk.kbId, chunk.assetId, chunk.chunkNo - 1, chunk.chunkNo + 1, chunk.id).map(c => ({
              chunkId: c.id, chunkNo: c.chunk_no, title: c.title, enabled: c.enabled === 1,
              content: c.content.length > 1500 ? `${c.content.slice(0, 1500)}…` : c.content,
            }));
        }
        const asset = chunk.assetId && !chunk.assetId.startsWith('table:') && chunk.assetId !== 'manual'
          ? engine.ldb.get<any>('SELECT id,name,dataset_id,size,mime,version,tags_json FROM assets WHERE id = ?', chunk.assetId) : null;
        return {
          chunkId: chunk.id, kbId: chunk.kbId, kbName: kb?.name ?? '', kbType: kb?.type ?? '', assetId: chunk.assetId, assetName: chunk.assetName,
          file: asset ? { assetId: asset.id, name: asset.name, mime: asset.mime, size: asset.size, version: asset.version } : null,
          chunkNo: chunk.chunkNo, title: chunk.title, fullContent: chunk.content, length: chunk.length,
          enabled: chunk.enabled, tags: chunk.tags, metadata: chunk.meta, source: chunk.source, neighbors,
          citation: `[${kb?.name ?? '知识库'} / ${chunk.assetName}${chunk.manual ? '' : ` #${chunk.chunkNo}`}]`,
        };
      },
    ),
    wrap('localdb_kb_list',
      '列出 DSH 本地数据库插件中的知识库：名称、ID、类型、状态、文件数、切片数、绑定数据集。先调用本工具可以确认可检索的知识库名称。',
      {
        type: 'object',
        properties: { space: { type: 'string', description: '业务空间名称或 ID，省略为默认业务空间' } },
      },
      (args) => {
        const spaceId = engine.resolveSpaceRef(args.space);
        const list = engine.kbList({ spaceId, pageSize: 100 });
        return { spaceId, counts: list.counts, items: list.items.map(k => ({ id: k.id, name: k.name, type: k.type, scenario: k.scenario, status: k.status, description: k.description, datasetId: k.datasetId, dataset: k.dataset, fileCount: k.fileCount, chunkCount: k.chunkCount, pendingFiles: k.pendingFiles, failedFiles: k.failedFiles, updatedAt: k.updatedAt })) };
      },
    ),
    wrap('localdb_dataset_list',
      '列出 DSH 本地数据库插件当前空间的数据集与数据表概览，帮助选择 localdb_query_table 所需的 datasetId。',
      {
        type: 'object',
        properties: { space: { type: 'string', description: '业务空间名称或 ID，省略为默认业务空间' } },
      },
      (args) => {
        const spaceId = engine.resolveSpaceRef(args.space);
        const list = engine.datasetList({ spaceId, pageSize: 100 });
        return {
          spaceId,
          items: list.items.map(d => ({
            id: d.id, name: d.name, type: d.type, status: d.status, rows: d.counts.rows, files: d.counts.files,
            tables: engine.ldb.all<any>('SELECT name, row_count, columns_json FROM tables WHERE dataset_id = ?', d.id).map(t => ({ name: t.name, rowCount: t.row_count, columns: JSON.parse(t.columns_json || '[]').map((c: any) => `${c.name}:${c.type}`) })),
            boundKnowledgeBases: d.kbRefs.map((k: any) => k.name),
          })),
        };
      },
    ),
    wrap('localdb_query_table',
      '对 DSH 本地数据库插件中的表格数据集执行只读查询，返回列、行、执行的 SQL 与规划说明。支持三种输入：question（中文自然语言问数，如“按区域统计已完成订单的成交额，降序”）、plan（结构化查询计划）、sql（单条只读 SELECT，仅能访问该数据集内的表）。总行数超过 500 会被截断。',
      {
        type: 'object', required: ['datasetId'],
        properties: {
          datasetId: { type: 'string', description: '表格数据集的 ID（来自 localdb_dataset_list 或 localdb_kb_list）' },
          question: { type: 'string', description: '中文自然语言问题（可选）' },
          sql: { type: 'string', description: '单条只读 SELECT/WITH SQL（可选）' },
          plan: {
            type: 'object', additionalProperties: false, description: '结构化查询计划（可选）',
            properties: {
              table: { type: 'string' },
              columns: { type: 'array', items: { type: 'string' } },
              filters: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { column: { type: 'string' }, op: { type: 'string' }, value: { oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'null' }] } } } },
              groupBy: { type: 'array', items: { type: 'string' } },
              aggregates: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { fn: { type: 'string' }, column: { type: 'string' }, alias: { type: 'string' } } } },
              orderBy: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { column: { type: 'string' }, dir: { type: 'string' } } } },
              limit: { type: 'integer' },
            },
          },
        },
      },
      (args) => {
        const datasetId = String(args.datasetId ?? '');
        if (!datasetId) throw new Error('datasetId 必填；可先调用 localdb_dataset_list 查看可用数据集');
        if (!args.question && !args.sql && !args.plan) throw new Error('请提供 question、plan 或 sql 之一；也可以直接调用 localdb_search 检索表格摘要');
        return engine.tableQuery({ datasetId, question: args.question, sql: args.sql, plan: args.plan });
      },
    ),
  ];
}