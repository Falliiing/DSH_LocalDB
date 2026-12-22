#!/usr/bin/env node
// DSH LocalDB 内置演示 MCP 服务（真实 stdio JSON-RPC，只读）。
// 提供 10,003 行订单表与 12 行产品表，以及 2 个可读取资源，用于验证接手导入、同步与断源查询。
import { DatabaseSync } from 'node:sqlite';
import { createInterface } from 'node:readline';

const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE products (product_id TEXT PRIMARY KEY, name TEXT, category TEXT, price REAL, stock INTEGER);
  CREATE TABLE orders (order_id TEXT PRIMARY KEY, customer TEXT, product_id TEXT, product_name TEXT, region TEXT, quantity INTEGER, amount REAL, status TEXT, created_at TEXT);
`);

const productNames = [
  ['P001', '晨雾保温杯 500ml', '家居', 129.0, 320],
  ['P002', '折叠便携台灯', '家居', 89.5, 185],
  ['P003', '机械键盘 87 键', '数码', 399.0, 64],
  ['P004', '静音无线鼠标', '数码', 79.0, 240],
  ['P005', '氮化镓充电器 65W', '数码', 149.0, 150],
  ['P006', '轻量通勤双肩包', '箱包', 219.0, 98],
  ['P007', '纯棉四件套', '家居', 459.0, 42],
  ['P008', '运动跑步鞋', '鞋服', 529.0, 77],
  ['P009', '降噪蓝牙耳机', '数码', 699.0, 51],
  ['P010', '不锈钢保温饭盒', '家居', 99.0, 210],
  ['P011', '旅行收纳六件套', '箱包', 69.0, 300],
  ['P012', 'USB-C 七合一扩展坞', '数码', 189.0, 88],
];
const insertProduct = db.prepare('INSERT INTO products VALUES (?,?,?,?,?)');
for (const p of productNames) insertProduct.run(...p);

const regions = ['华东', '华南', '华北', '西南', '华中'];
const statuses = ['已完成', '已完成', '已完成', '已发货', '待付款', '已取消'];
const customers = ['陈晨', '林夏', '周远', '许宁', '赵一', '钱多多', '孙悦', '李清', '王航', '吴桐', '郑楠', '何川'];
const insertOrder = db.prepare('INSERT INTO orders VALUES (?,?,?,?,?,?,?,?,?)');
db.exec('BEGIN');
for (let i = 1; i <= 10003; i++) {
  const p = productNames[(i * 7) % productNames.length];
  const quantity = (i % 4) + 1;
  const region = regions[(i * 3 + Math.floor(i / 7)) % regions.length];
  const status = statuses[(i * 5 + Math.floor(i / 11)) % statuses.length];
  const day = (i % 28) + 1;
  const month = ((Math.floor((i - 1) / 28)) % 6) + 7;
  const hour = (i * 3) % 24;
  const minute = (i * 11) % 60;
  const amount = Math.round(p[3] * quantity * ((i % 9 === 0) ? 0.9 : 1) * 100) / 100;
  insertOrder.run(
    `ORD-2026-${String(i).padStart(6, '0')}`,
    customers[i % customers.length],
    p[0], p[1], region, quantity, amount, status,
    `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+08:00`,
  );
}
db.exec('COMMIT');

const resources = {
  'demo://handbook/order-guide': {
    uri: 'demo://handbook/order-guide',
    name: '订单数据使用说明',
    description: '说明订单表口径、字段含义与常见统计方式',
    mimeType: 'text/markdown',
    text: `# 订单数据使用说明\n\n## 数据范围\n本数据集覆盖 2026 年 7 月至 12 月的演示订单，共 10,003 行。每行代表一个订单行，主键为 order_id。\n\n## 字段口径\n- amount：订单实付金额（人民币元），已包含数量与折扣。\n- status：订单状态，其中“已完成”才计入净成交额；分析时应先按状态过滤。\n- created_at：下单时间，ISO-8601 格式，时区 +08:00。\n\n## 常见查询\n1. 按区域统计已完成订单成交额，并按成交额降序排列。\n2. 按月统计订单量与客单价。\n3. 筛选金额大于 500 元且状态为已完成的订单。\n`,
  },
  'demo://handbook/product-catalog': {
    uri: 'demo://handbook/product-catalog',
    name: '商品目录与售后政策',
    description: '演示商品分类、保修与退换货说明',
    mimeType: 'text/markdown',
    text: `# 商品目录与售后政策\n\n## 商品分类\n演示商品覆盖数码、家居、箱包与鞋服四个类目，产品表 products 记录单价与库存。\n\n## 保修政策\n数码类商品自签收之日起享受 12 个月保修；家居与箱包类享受 6 个月质保。\n\n## 退换货政策\n未拆封商品支持 7 天无理由退货；质量问题支持 15 天内换货。退款按原支付渠道退回。\n`,
  },
};

const tools = [
  {
    name: 'list_tables',
    description: '列出当前数据库中的所有表（只读）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'describe_table',
    description: '读取指定表的字段、类型、主键与行数。',
    inputSchema: { type: 'object', properties: { table: { type: 'string', description: '表名' } }, required: ['table'], additionalProperties: false },
  },
  {
    name: 'read_query',
    description: '执行只读 SELECT 查询并返回列与行（最多返回 5000 行，超出会标记 truncated）。',
    inputSchema: {
      type: 'object',
      properties: { sql: { type: 'string', description: '只读 SELECT SQL' }, limit: { type: 'integer', description: '可选最大返回行数' } },
      required: ['sql'], additionalProperties: false,
    },
  },
  {
    name: 'search_orders',
    description: '仅用于按客户或商品关键词预览前 N 条订单，不支持全量读取。',
    inputSchema: { type: 'object', properties: { keyword: { type: 'string' }, limit: { type: 'integer' } }, required: ['keyword'], additionalProperties: false },
  },
];

const schemaMap = {
  orders: [
    { name: 'order_id', type: 'TEXT', primaryKey: true },
    { name: 'customer', type: 'TEXT' },
    { name: 'product_id', type: 'TEXT' },
    { name: 'product_name', type: 'TEXT' },
    { name: 'region', type: 'TEXT' },
    { name: 'quantity', type: 'INTEGER' },
    { name: 'amount', type: 'REAL' },
    { name: 'status', type: 'TEXT' },
    { name: 'created_at', type: 'DATETIME' },
  ],
  products: [
    { name: 'product_id', type: 'TEXT', primaryKey: true },
    { name: 'name', type: 'TEXT' },
    { name: 'category', type: 'TEXT' },
    { name: 'price', type: 'REAL' },
    { name: 'stock', type: 'INTEGER' },
  ],
};

function isReadOnly(sql) {
  const clean = String(sql || '').trim().replace(/^--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').trim().replace(/;\s*$/, '');
  if (!/^(select|with)\b/i.test(clean)) return false;
  if (/\b(insert|update|delete|drop|alter|create|truncate|replace|attach|detach|pragma|vacuum)\b/i.test(clean)) return false;
  return true;
}

function runReadQuery(sql, limit = 5000) {
  if (!isReadOnly(sql)) throw new Error('仅允许只读 SELECT 查询');
  const maxRows = Math.max(1, Math.min(5000, Number(limit) || 5000));
  const stmt = db.prepare(sql);
  const rawRows = stmt.all();
  const rows = rawRows.slice(0, maxRows).map(row => {
    const out = {};
    for (const [k, v] of Object.entries(row)) out[k] = typeof v === 'bigint' ? Number(v) : v;
    return out;
  });
  const columns = rawRows.length ? Object.keys(rawRows[0]) : [];
  return { columns, rows, rowCount: rows.length, truncated: rawRows.length > maxRows };
}

function callTool(name, args) {
  if (name === 'list_tables') return { content: [{ type: 'text', text: JSON.stringify({ tables: ['orders', 'products'] }) }], structuredContent: { tables: ['orders', 'products'] } };
  if (name === 'describe_table') {
    const table = String(args?.table ?? '');
    if (!schemaMap[table]) throw new Error(`表不存在：${table}`);
    const count = db.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get().c;
    return { content: [{ type: 'text', text: JSON.stringify({ table, columns: schemaMap[table], rowCount: count }) }], structuredContent: { table, columns: schemaMap[table], rowCount: count } };
  }
  if (name === 'read_query') {
    const result = runReadQuery(args?.sql, args?.limit);
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
  }
  if (name === 'search_orders') {
    const kw = `%${String(args?.keyword ?? '')}%`;
    const limit = Math.max(1, Math.min(50, Number(args?.limit) || 20));
    const rows = db.prepare('SELECT * FROM orders WHERE customer LIKE ? OR product_name LIKE ? LIMIT ?').all(kw, kw, limit).map(r => ({ ...r }));
    return { content: [{ type: 'text', text: JSON.stringify({ rows, rowCount: rows.length, truncated: true, note: '仅预览，不支持全量' }) }], structuredContent: { rows, rowCount: rows.length, truncated: true } };
  }
  throw new Error(`未知工具：${name}`);
}

function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return null;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  try {
    if (method === 'initialize') {
      const version = ['2025-06-18', '2025-03-26', '2024-11-05'].includes(params?.protocolVersion) ? params.protocolVersion : '2024-11-05';
      return ok({
        protocolVersion: version,
        capabilities: { tools: { listChanged: false }, resources: { subscribe: false, listChanged: false } },
        serverInfo: { name: 'dsh-localdb-demo', version: '1.0.0' },
        instructions: '演示订单数据库：包含 orders(10,003 行) 与 products(12 行)，仅提供只读工具与资料资源。',
      });
    }
    if (method === 'ping') return ok({});
    if (method === 'tools/list') return ok({ tools });
    if (method === 'resources/list') return ok({ resources: Object.values(resources).map(({ uri, name, description, mimeType }) => ({ uri, name, description, mimeType })) });
    if (method === 'resources/templates/list') return ok({ resourceTemplates: [] });
    if (method === 'prompts/list') return ok({ prompts: [] });
    if (method === 'tools/call') {
      try {
        const result = callTool(params?.name, params?.arguments ?? {});
        return ok(result);
      } catch (error) {
        return ok({ isError: true, content: [{ type: 'text', text: String(error?.message ?? error) }] });
      }
    }
    if (method === 'resources/read') {
      const res = resources[params?.uri];
      if (!res) return fail(-32002, `资源不存在：${params?.uri}`);
      return ok({ contents: [{ uri: res.uri, mimeType: res.mimeType, text: res.text }] });
    }
    return fail(-32601, `Method not found: ${method}`);
  } catch (error) {
    return fail(-32603, String(error?.message ?? error));
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const responses = (Array.isArray(msg) ? msg : [msg]).map(handle).filter(Boolean);
  for (const res of responses) process.stdout.write(JSON.stringify(res) + '\n');
});
rl.on('close', () => { try { db.close(); } catch {} process.exit(0); });