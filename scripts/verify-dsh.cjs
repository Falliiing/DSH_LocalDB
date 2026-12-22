// 在真实 DSH Desktop 环境（Electron Node 模式 + DSH Cordis 服务）中验证发布包。
// 运行方式：设置 ELECTRON_RUN_AS_NODE=1 与 DSH_INSTALL_DIR=C:\User\AI\DSH\resources\app.asar\dsh，
// 然后使用 DeepSeek Harness.exe 执行本脚本。不接触用户 profile 与付费模型。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const install = process.env.DSH_INSTALL_DIR;
if (!install) throw new Error('请设置 DSH_INSTALL_DIR 并用 DSH Desktop自带的 Electron（ELECTRON_RUN_AS_NODE=1）运行');
const dsh = name => require(require.resolve(`@deepseek-ai/${name}`, { paths: [install] }));
const root = path.join(__dirname, '..');

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function verifyClient(bundle, manifest) {
  const rows = new Map(), loaded = new Map();
  globalThis.window = { __ModuleLoader__: { load: row => rows.set(row.chunk ? `./${row.chunk}` : row.id, row) } };
  try {
    const provider = '@deepseek-ai/dsh-client-ui-react';
    const entry = require.resolve(`${provider}/client`, { paths: [install] });
    await import(pathToFileURL(entry).href);
    for (const chunk of ['client.rolldown-runtime.js', 'client.react.js', 'client.react-jsx-runtime.js']) {
      await import(pathToFileURL(path.join(path.dirname(entry), chunk)).href);
    }
    function load(id) {
      if (!loaded.has(id)) {
        const factory = rows.get(id)?.factory ?? rows.get(provider).provides[id];
        assert.equal(typeof factory, 'function', `未知浏览器依赖 ${id}`);
        loaded.set(id, factory(load));
      }
      return loaded.get(id);
    }
    await import(pathToFileURL(path.join(bundle, 'client.js')).href);
    const client = load(manifest.name);
    assert.equal(typeof client.apply, 'function');
    console.log(`PASS 客户端包加载：DSH React ${load('react').version}`);
  } finally { delete globalThis.window; }
}

async function verifyHost(bundle, manifest, dataDir) {
  const plugin = await import(pathToFileURL(path.join(bundle, manifest.main)).href);
  assert.equal(plugin.name, manifest.name);
  assert.deepEqual(plugin.inject, ['tools']);
  assert.equal(typeof plugin.apply, 'function');

  const tools = dsh('dsh-tools');
  const ctx = new (dsh('cordis').Context)();
  const work = path.join(dataDir, '_work');
  fs.mkdirSync(work, { recursive: true });
  const session = { id: 'localdb-verify', header: { cwd: work } };
  const agent = { id: session.id, session };
  const routes = new Map();
  ctx.provide('connection', { fetch: { register(route) { routes.set(route.path, route); return () => { routes.delete(route.path); }; } } });
  ctx.provide('sessionProjections', { register: async () => ({ stateOf: () => undefined }) });
  await ctx.plugin(dsh('dsh-system-prompt').SystemPrompt, { includeHarnessIdentity: false });
  ctx.provide('sessions', { get: id => id === session.id ? session : undefined });
  ctx.provide('workingDirectory', { get: () => work });
  ctx.provide('sandboxPolicy', { resolve: () => ({ mode: 'workspace-write', workspaceRoot: work, additionalWritableRoots: [] }) });
  await ctx.plugin(dsh('dsh-fs-local').LocalFileSystem, { cwd: work });
  await ctx.plugin(dsh('dsh-fs-observation-policy'));
  await ctx.plugin(tools.ToolsService);
  await ctx.plugin(dsh('dsh-tool-registry-native'));

  const mounted = ctx.plugin(plugin, { enabled: true, dataDir, autoSync: false, syncIntervalSeconds: 900 });
  await mounted;
  await sleep(80);
  const route = routes.get('/api/localdb');
  assert.ok(route, '已注册 /api/localdb 路由');

  const call = async (action, params = {}) => {
    const res = await route.fetch(new Request('http://localhost/api/localdb', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, params }) }));
    const json = await res.json();
    assert.equal(res.status, 200, `${action}: ${JSON.stringify(json)}`);
    assert.equal(json.ok, true, `${action}: ${JSON.stringify(json)}`);
    return json.value;
  };
  const upload = async (action, datasetId, filename, text, extra = {}) => {
    const qs = new URLSearchParams({ action, datasetId, filename, ...extra });
    const res = await route.fetch(new Request(`http://localhost/api/localdb?${qs}`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: text }));
    const json = await res.json();
    assert.equal(res.status, 200, `${action}: ${JSON.stringify(json)}`);
    assert.equal(json.ok, true);
    return json.value;
  };
  const waitJob = async (jobId) => {
    const start = Date.now();
    while (Date.now() - start < 30000) {
      const list = await call('job.list', { page: 1, pageSize: 50 });
      const job = list.items.find(j => j.id === jobId);
      if (job && !['queued', 'running'].includes(job.status)) return job;
      await sleep(100);
    }
    throw new Error('job timeout ' + jobId);
  };

  try {
    const health = await (await route.fetch(new Request('http://localhost/api/localdb?action=health'))).json();
    assert.equal(health.ok, true);
    assert.equal(health.value.route, '/api/localdb');
    const boot = await call('bootstrap');
    assert.equal(boot.defaultSpaceId, 'default');

    // 知识库 + 文档上传 + 索引 + 检索 + 文件下载/安全头
    const ds = await call('dataset.create', { name: '验证文件集', description: 'DSH 验证', type: 'file' });
    const kb = await call('kb.create', { name: '验证知识库', description: '验证退换货与保修', type: 'document', datasetId: ds.id, chunkConfig: { strategy: 'smart', maxTokens: 120, overlap: 20 } });
    const md = '# 售后服务\n\n## 保修\n数码商品享受 12 个月保修。\n\n## 退货\n未拆封商品 7 天无理由退货。';
    const up = await upload('asset.upload', ds.id, '验证手册.md', md);
    const rej = await call('kb.reindex', { kbId: kb.id, force: false });
    const done = await waitJob(rej.jobId);
    assert.equal(done.status, 'succeeded');
    assert.ok(done.result.chunks >= 2);
    const search = await call('kb.search', { kbId: kb.id, query: '保修多久', topK: 3, threshold: 0.01 });
    assert.ok(search.hits.length > 0);
    assert.match(search.hits[0].content, /保修/);
    const assetRes = await route.fetch(new Request(`http://localhost/api/localdb?action=asset.file&id=${up.asset.id}`));
    assert.equal(assetRes.status, 200);
    assert.equal(assetRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(assetRes.headers.get('content-disposition'), /^attachment;/);
    assert.equal(Buffer.from(await assetRes.arrayBuffer()).toString('utf8'), md);

    // 表格上传 + 问数 + 越权 SQL 拦截
    const tds = await call('dataset.create', { name: '验证表格集', description: 'DSH 验证', type: 'table' });
    const csv = 'order_id,region,status,amount\n1,华北,completed,100.5\n2,华南,completed,200\n3,华北,pending,50\n';
    const tup = await upload('table.upload', tds.id, 'orders.csv', csv, { mode: 'replace' });
    assert.equal(tup.tables.length, 1);
    const tq = await call('table.query', { datasetId: tds.id, question: '订单总数是多少' });
    assert.equal(Number(tq.rows[0].count), 3);
    const bad = await route.fetch(new Request('http://localhost/api/localdb', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'table.query', params: { datasetId: tds.id, sql: 'DELETE FROM tables' } }) }));
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).ok, false);
    const badEscape = await route.fetch(new Request('http://localhost/api/localdb', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'table.query', params: { datasetId: tds.id, sql: "SELECT name FROM sqlite_master" } }) }));
    assert.equal(badEscape.status, 400, '只读 SQL 不应能访问数据集之外的表');

    // 工具注册、Schema 合法性与执行
    const registered = ctx.tools.getAll();
    const names = registered.map(t => t.name).sort();
    console.log('registered tools:', names.join(', '));
    for (const expected of ['localdb_dataset_list', 'localdb_evidence', 'localdb_kb_list', 'localdb_query_table', 'localdb_search']) assert.ok(names.includes(expected), `缺少工具 ${expected}`);
    for (const tool of registered) {
      tools.assertObjectJsonSchema(tool.parameters);
      tools.assertSupportedJsonSchema(tool.output.schema);
    }
    let serial = 0;
    async function execute(name, args) {
      const calls = [{ id: `ldb-${++serial}`, type: 'tool-call', name, arguments: JSON.stringify(args) }];
      const output = await ctx.tools.execute({ calls, signal: new AbortController().signal, agent });
      const result = output.results[0].result;
      assert.equal(result.isError, false, `${name}: ${JSON.stringify(result.content)}`);
      return result.content[0].text;
    }
    const kbList = JSON.parse(await execute('localdb_kb_list', {}));
    assert.ok(kbList.items.some(k => k.name === '验证知识库'));
    const searchOut = JSON.parse(await execute('localdb_search', { query: '保修多久', topK: 3 }));
    assert.ok(searchOut.hits.length > 0);
    const evOut = JSON.parse(await execute('localdb_evidence', { chunkId: searchOut.hits[0].chunkId }));
    assert.match(evOut.fullContent, /保修/);
    const dsOut = JSON.parse(await execute('localdb_dataset_list', {}));
    assert.ok(dsOut.items.some(d => d.id === tds.id && d.tables.length === 1));
    const qOut = JSON.parse(await execute('localdb_query_table', { datasetId: tds.id, question: '订单总数是多少' }));
    assert.equal(Number(qOut.rows[0].count), 3);
    console.log('PASS 宿主路由、索引、检索、表格问数、只读拦截与 5 个工具');

    // 卸载清理
    await mounted.dispose();
    assert.equal(routes.has('/api/localdb'), false, '卸载后路由应移除');
    assert.equal(ctx.tools.getAll().length, 0, '卸载后工具应移除');
    console.log('PASS 卸载清理');
  } finally {
    try { await ctx.fiber.dispose(); } catch { /* ignore */ }
  }
}

async function main() {
  const parent = fs.realpathSync(os.tmpdir());
  const temp = fs.mkdtempSync(path.join(parent, 'dsh-localdb-verify-'));
  try {
    const bundle = path.join(temp, 'bundle');
    fs.cpSync(process.env.LOCALDB_BUILD_DIR || path.join(root, 'release'), bundle, { recursive: true });
    const manifest = JSON.parse(fs.readFileSync(path.join(bundle, 'package.json'), 'utf8'));
    const local = require('node:module').createRequire(path.join(bundle, 'package.json'));
    assert.ok(fs.readFileSync(path.join(bundle, manifest.dsh.bundle.patch), 'utf8').includes(`name: "${manifest.name}"`));
    for (const lang of ['zh', 'en']) assert.ok(local(`${manifest.name}/locale/${lang}.json`).meta.title);
    assert.ok(fs.statSync(local.resolve(`${manifest.name}/icon`)).size < 256 * 1024);
    assert.ok(!fs.existsSync(path.join(bundle, 'node_modules')));
    assert.ok(fs.existsSync(path.join(bundle, manifest.exports['./client'].replace('./', ''))));
    console.log('PASS 发布包清单、locale、icon 与导出');
    await verifyClient(bundle, manifest);
    await verifyHost(bundle, manifest, path.join(temp, 'data'));
    console.log('PASS 真实 DSH 环境验证全部通过');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
