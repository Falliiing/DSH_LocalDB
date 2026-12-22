import * as React from 'react';
import { PanelVisible, useReader, useVisibleRefresh, visibleSchedule } from './refresh';
import { call, errorText, fmtTime, fmtBytes, fmtNumber, JOB_STATUS_LABEL, SYNC_STATUS_LABEL } from './api';
import { Select, Button, Icon, IconButton, Modal, Field, Empty, StatusBadge, Segmented, Spinner, ProgressBar, CopyButton, JsonView, useToasts, useConfirm, type Notify, type ConfirmOptions } from './ui';
import { navigateDatabase } from './routes';

type Ask = (opts: ConfirmOptions) => Promise<boolean>;

/* ================================== 新增 / 编辑连接弹窗 ================================== */

function parseLines(text: string): string[] {
  return text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}
function parseKv(text: string, sep: '=' | ':'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const idx = line.indexOf(sep);
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim(); const v = line.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}
function stringifyKv(obj: any, sep: '=' | ':'): string {
  if (!obj || typeof obj !== 'object') return '';
  return Object.entries(obj).map(([k, v]) => `${k}${sep === '=' ? '=' : ': '}${String(v)}`).join('\n');
}

function ConnectionModal({ conn, notify, onClose, onDone }: { conn?: any; notify: Notify; onClose: () => void; onDone: () => void }) {
  const cfg = conn?.config || {};
  const [name, setName] = React.useState<string>(conn?.name || '');
  const [description, setDescription] = React.useState<string>(conn?.description || '');
  const [transport, setTransport] = React.useState<'stdio' | 'streamable-http'>(conn?.transport === 'streamable-http' ? 'streamable-http' : 'stdio');
  const [command, setCommand] = React.useState<string>(cfg.command || '');
  const [argsText, setArgsText] = React.useState<string>(Array.isArray(cfg.args) ? cfg.args.join('\n') : '');
  const [envText, setEnvText] = React.useState<string>(stringifyKv(cfg.env, '='));
  const [cwd, setCwd] = React.useState<string>(cfg.cwd || '');
  const [url, setUrl] = React.useState<string>(cfg.url || '');
  const [headersText, setHeadersText] = React.useState<string>(stringifyKv(cfg.headers, ':'));
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const submit = async () => {
    setErr('');
    if (!name.trim()) { setErr('请填写连接名称'); return; }
    setBusy(true);
    try {
      const params: any = { id: conn?.id, name: name.trim(), description: description.trim(), transport, test: true };
      if (transport === 'stdio') { params.command = command.trim(); params.argsText = argsText; params.env = parseKv(envText, '='); if (cwd.trim()) params.cwd = cwd.trim(); }
      else { params.url = url.trim(); params.headers = parseKv(headersText, ':'); }
      const res = await call('mcp.connection.save', params);
      if (res.test?.ok) notify(`连接“${name.trim()}”已保存，检测通过：${res.test.toolCount} 个工具 / ${res.test.resourceCount} 个资源`);
      else notify(`连接已保存，但检测未通过：${res.test?.error || '请查看连接卡片上的错误信息'}`, 'info');
      onDone(); onClose();
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={conn ? `编辑连接：${conn.name}` : '新增 MCP 连接'} onClose={onClose} width={680}
      footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" icon="link" loading={busy} onClick={submit}>保存并检测连接</Button></>}>
      <div className="ldb-stack">
        {err ? <div className="ldb-alert error"><Icon name="alert" size={15} /><span>{err}</span></div> : null}
        <div className="ldb-form-grid">
          <Field label="连接名称" required><input className="ldb-input" maxLength={60} value={name} onChange={e => setName(e.target.value)} /></Field>
          <Field label="传输方式"><Segmented value={transport} onChange={v => setTransport(v as any)} options={[{ value: 'stdio', label: 'stdio（本地命令）' }, { value: 'streamable-http', label: 'Streamable HTTP' }]} /></Field>
          <Field label="描述（可选）" className="full"><input className="ldb-input" value={description} onChange={e => setDescription(e.target.value)} /></Field>
        </div>
        {transport === 'stdio' ? (
          <div className="ldb-stack">
            <Field label="启动命令 command" required hint="node / npx / uvx / python 或可执行文件路径"><input className="ldb-input ldb-mono" value={command} onChange={e => setCommand(e.target.value)} placeholder="node" /></Field>
            <Field label="参数 args（每行一个）" hint="Windows 下 npx/npm 自动通过 cmd 启动"><textarea className="ldb-textarea ldb-mono" rows={4} value={argsText} onChange={e => setArgsText(e.target.value)} placeholder={'C:\\mcp\\mysql-server\\index.js\n--readonly'} /></Field>
            <div className="ldb-form-grid">
              <Field label="环境变量 env（每行 KEY=VALUE）"><textarea className="ldb-textarea ldb-mono" rows={3} value={envText} onChange={e => setEnvText(e.target.value)} placeholder="MYSQL_HOST=127.0.0.1&#10;MYSQL_USER=readonly" /></Field>
              <Field label="工作目录 cwd（可选）"><input className="ldb-input ldb-mono" value={cwd} onChange={e => setCwd(e.target.value)} placeholder="留空使用 DSH 工作目录" /></Field>
            </div>
            </div>
        ) : (
          <div className="ldb-stack">
            <Field label="服务 URL" required hint="http://127.0.0.1:3001/mcp"><input className="ldb-input ldb-mono" value={url} onChange={e => setUrl(e.target.value)} placeholder="http://127.0.0.1:3001/mcp" /></Field>
            <Field label="请求头 headers（每行 Key: Value）"><textarea className="ldb-textarea ldb-mono" rows={3} value={headersText} onChange={e => setHeadersText(e.target.value)} placeholder="Authorization: Bearer your-token" /></Field>
            </div>
        )}
      </div>
    </Modal>
  );
}

/* ================================== 已有连接 Tab ================================== */

function ConnectionsTab({ spaceId, notify, ask, reloadKey, onRefreshParent, onTakeover, onAdd, onOpenSync }: { spaceId: string; notify: Notify; ask: Ask; reloadKey: number; onRefreshParent: () => void; onTakeover: (connId: string) => void; onAdd: () => void; onOpenSync: () => void }) {
  const [data, setData] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(false);
  const [err, setErr] = React.useState('');
  const [testingId, setTestingId] = React.useState('');
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [inspect, setInspect] = React.useState<Record<string, { loading?: boolean; data?: any; error?: string }>>({});
  const [editConn, setEditConn] = React.useState<any>(null);
  const [tick, setTick] = React.useState(0);
  const load = useReader(()=>call('mcp.connections'),res=>{setData(res);setErr('');},
    e=>setErr(errorText(e)),setLoading,[]);
  React.useEffect(() => { void load(); }, [load, reloadKey, tick]);
  useVisibleRefresh(true,6000,()=>load(true));

  const test = async (conn: any) => {
    setTestingId(conn.id);
    try {
      const r = await call('mcp.connection.test', { id: conn.id });
      notify(`“${conn.name}”检测通过：${r.toolCount} 个工具、${r.resourceCount} 个资源，协议 ${r.protocolVersion || '未知'}`);
      await load(true); onRefreshParent();
      if (expandedId === conn.id) void doInspect(conn.id);
    } catch (e) { notify(`“${conn.name}”检测失败：${errorText(e)}`, 'error'); await load(true); }
    finally { setTestingId(''); }
  };
  const doInspect = async (id: string) => {
    if (expandedId === id) { setExpandedId(null); return; }
    setExpandedId(id);
    setInspect(s => ({ ...s, [id]: { ...(s[id] || {}), loading: true, error: '' } }));
    try { const d = await call('mcp.connection.inspect', { id }); setInspect(s => ({ ...s, [id]: { data: d } })); }
    catch (e) { setInspect(s => ({ ...s, [id]: { error: errorText(e) } })); }
  };
  const toggle = async (conn: any) => {
    try { await call('mcp.connection.toggle', { id: conn.id, enabled: !conn.enabled }); notify(conn.enabled ? `已停用连接“${conn.name}”` : `已启用连接“${conn.name}”`); await load(true); onRefreshParent(); }
    catch (e) { notify(errorText(e), 'error'); }
  };
  const remove = async (conn: any) => {
    const ok = await ask({
      title: '删除 MCP 连接', danger: true, confirmText: '删除连接',
      message: conn.kind === 'demo'
        ? <>删除内置演示连接“<b>{conn.name}</b>”后不会自动恢复，已接手到本地的数据集不受影响。确定删除吗？</>
        : <>确定删除连接“<b>{conn.name}</b>”吗？已接手的数据集与同步记录会保留；使用该连接的持续同步将无法继续。</>,
    });
    if (!ok) return;
    try { const r = await call('mcp.connection.delete', { id: conn.id }); setExpandedId(null); notify(`连接已删除，保留 ${r.keptDatasets || 0} 个已接手数据集`); await load(true); onRefreshParent(); }
    catch (e) { notify(errorText(e), 'error'); }
  };

  const originLabel = (c: any) => c.origin === 'dsh' ? 'DSH 配置 · 只读发现' : c.kind === 'demo' ? '内置演示' : '自定义连接';
  const originTone = (c: any) => c.origin === 'dsh' ? 'accent' : c.kind === 'demo' ? 'green' : 'outline';
  const connSummary = (c: any) => {
    if (c.origin === 'dsh' && !c.config) return `DSH 状态：${c.dshStatus || '未连接'}${c.dshError ? ` · ${c.dshError}` : ''}`;
    if (!c.config) return c.description || '无连接配置';
    if (c.transport === 'streamable-http') return `HTTP · ${c.config.url}`;
    return `stdio · ${c.config.command}${(c.config.args || []).length ? ` ${c.config.args.join(' ')}` : ''}`;
  };

  if (loading && !data) return <div className="ldb-row" style={{ padding: 40, justifyContent: 'center' }}><Spinner /><span className="ldb-secondary">正在发现 MCP 连接…</span></div>;
  return (
    <div>
      <div className="ldb-toolbar">
        <div className="ldb-row wrap" style={{ gap: 7 }}>
          <span className="ldb-badge accent">共 {data?.summary?.total ?? 0} 个连接</span>
          <span className="ldb-badge green">可用 {data?.summary?.available ?? 0}</span>
          <span className="ldb-badge outline">自定义 / 内置 {data?.summary?.custom ?? 0}</span>
          <span className="ldb-badge outline">DSH 发现 {data?.summary?.dsh ?? 0}</span>
        </div>
        <span className="ldb-spacer" />
        <Button icon="refresh" onClick={() => { void load(); onRefreshParent(); }}>刷新连接</Button>
        <Button variant="primary" icon="plus" onClick={onAdd}>新增连接</Button>
      </div>
      {err ? <div className="ldb-alert error"><Icon name="alert" size={15} /><span>{err}</span></div> : null}
      {!data?.connections?.length ? <Empty icon="mcp" title="还没有可用的 MCP 连接" action={<Button variant="primary" icon="plus" onClick={onAdd}>新增连接</Button>} /> : (
        <div className="ldb-stack">
          {data.connections.map((c: any) => {
            const ins = inspect[c.id];
            const isOpen = expandedId === c.id;
            const canTakeover = c.enabled && c.status !== 'disabled' && !!c.config;
            return (
              <div key={c.id} className="ldb-conn-card">
                <div className="ldb-conn-head">
                  <span className={`ldb-avatar ${c.kind === 'demo' ? 'green' : c.origin === 'dsh' ? 'purple' : 'blue'}`} style={{ width: 40, height: 40, borderRadius: 11 }}><Icon name="mcp" size={19} /></span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="ldb-row wrap" style={{ gap: 6 }}>
                      <b style={{ fontSize: 15 }}>{c.name}</b>
                      <span className={`ldb-badge ${originTone(c)}`}>{originLabel(c)}</span>
                      <span className="ldb-badge outline">{c.transport === 'streamable-http' ? 'Streamable HTTP' : c.transport === 'stdio' ? 'stdio' : c.transport}</span>
                      <StatusBadge status={c.status} label={c.statusText} />
                      {c.syncCount ? <span className="ldb-badge">{c.syncCount} 条同步记录</span> : null}
                    </div>
                    <div className="ldb-conn-cmd ldb-mono" title={connSummary(c)}>{connSummary(c)}</div>
                    {c.description ? <div className="ldb-small ldb-secondary" style={{ marginTop: 4 }}>{c.description}</div> : null}
                    {c.dshError ? <div className="ldb-small" style={{ color: 'var(--danger)', marginTop: 3 }}>DSH：{c.dshError}</div> : null}
                    {c.probe ? <div className="ldb-hint" style={{ marginTop: 4 }}>最近探测 {fmtTime(c.probe.at)}：{c.probe.ok ? `${c.probe.toolCount} 个工具 · ${c.probe.resourceCount} 个资源${c.probe.serverInfo?.name ? ` · 服务 ${c.probe.serverInfo.name} ${c.probe.serverInfo.version || ''}` : ''}` : `失败：${c.probe.error || '未知错误'}`}</div> : null}
                  </div>
                  <div className="ldb-row wrap" style={{ justifySelf: 'end' }}>
                    <Button size="sm" icon="zap" loading={testingId === c.id} onClick={() => void test(c)}>检测连接</Button>
                    <Button size="sm" icon="eye" onClick={() => void doInspect(c.id)}>{isOpen ? '收起能力' : '能力详情'}</Button>
                    <Button size="sm" variant="primary" icon="download" disabled={!canTakeover} title={canTakeover ? '生成接手计划并选择要接手的数据表或资源' : '请先完成能力检测并确保连接配置可用'} onClick={() => onTakeover(c.id)}>用此连接接手</Button>
                    {c.editable ? <IconButton icon="edit" title="编辑连接" onClick={() => setEditConn(c)} /> : null}
                    {c.origin !== 'dsh' && c.kind !== 'demo' ? <Button size="sm" variant="ghost" icon={c.enabled ? 'pause' : 'play'} onClick={() => void toggle(c)}>{c.enabled ? '停用' : '启用'}</Button> : null}
                    {c.canDelete ? <IconButton icon="trash" title="删除连接" danger onClick={() => void remove(c)} /> : null}
                  </div>
                </div>
                {isOpen ? (
                  <div className="ldb-conn-body">
                    {ins?.loading ? <div className="ldb-row" style={{ padding: 16, justifyContent: 'center' }}><Spinner /><span className="ldb-secondary">正在读取工具与资源清单…</span></div> : ins?.error ? <div className="ldb-alert error"><Icon name="alert" size={15} /><span>能力探测失败：{ins.error}</span></div> : ins?.data ? (
                      <div className="ldb-stack">
                        <div className="ldb-row wrap" style={{ gap: 7 }}>
                          <span className="ldb-meta-chip">服务：{ins.data.serverInfo?.name || '未声明'} {ins.data.serverInfo?.version || ''}</span>
                          <span className="ldb-meta-chip">协议：{ins.data.protocolVersion || '未声明'}</span>
                          {ins.data.capabilities?.listTables ? <span className="ldb-badge green">列表工具 {ins.data.capabilities.listTables}</span> : <span className="ldb-badge red">未识别列表工具</span>}
                          {ins.data.capabilities?.describeTable ? <span className="ldb-badge green">结构工具 {ins.data.capabilities.describeTable}</span> : <span className="ldb-badge gray">无结构工具（按行样本推断）</span>}
                          {ins.data.capabilities?.readQuery ? <span className="ldb-badge green">只读查询 {ins.data.capabilities.readQuery}</span> : <span className="ldb-badge red">未识别只读查询工具</span>}
                          <span className="ldb-badge outline">资源 {ins.data.resources?.length || 0}</span>
                          {ins.data.resourceTemplates?.length ? <span className="ldb-badge outline">资源模板 {ins.data.resourceTemplates.length}</span> : null}
                        </div>
                        {ins.data.capabilities?.warnings?.length ? <div className="ldb-alert warn"><Icon name="alert" size={15} /><span>{ins.data.capabilities.warnings.join('；')}</span></div> : null}
                        <div className="ldb-grid" style={{ gridTemplateColumns: 'minmax(0,1.15fr) minmax(0,0.85fr)', alignItems: 'start' }}>
                          <div>
                            <div className="ldb-h3">工具（{ins.data.tools.length}）</div>
                            {ins.data.tools.length ? <div className="ldb-cap-list">{ins.data.tools.map((t: any) => <div key={t.name} className="ldb-cap-item"><div className="ldb-row wrap"><b className="ldb-mono" style={{ fontSize: 12.5 }}>{t.name}</b>{/read|query|select|list|describe|get|search|find|count/i.test(t.name) ? <span className="ldb-badge green">只读候选</span> : <span className="ldb-badge gray">不用于接手</span>}</div><div className="ldb-hint" style={{ marginTop: 2 }}>{t.description || '无描述'}</div></div>)}</div> : <div className="ldb-hint">该服务没有声明任何工具。</div>}
                          </div>
                          <div>
                            <div className="ldb-h3">资源（{ins.data.resources.length}）</div>
                            {ins.data.resources.length ? <div className="ldb-cap-list">{ins.data.resources.map((r: any) => <div key={r.uri} className="ldb-cap-item"><div className="ldb-row wrap"><b style={{ fontSize: 12.5 }}>{r.name || r.uri}</b><span className="ldb-badge outline">{r.mimeType || 'unknown'}</span></div><div className="ldb-hint ldb-mono" style={{ marginTop: 2 }}>{r.uri}</div>{r.description ? <div className="ldb-hint">{r.description}</div> : null}</div>)}</div> : <div className="ldb-hint">无静态资源</div>}
                            {ins.data.resourceTemplates?.length ? <div style={{ marginTop: 8 }}><div className="ldb-h3">资源模板</div>{ins.data.resourceTemplates.map((r: any) => <div key={r.uriTemplate} className="ldb-hint ldb-mono">{r.uriTemplate}</div>)}</div> : null}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      {data?.connections?.length ? <div className="ldb-row" style={{ marginTop: 14, justifyContent: 'flex-end' }}><Button size="sm" variant="ghost" icon="clock" onClick={onOpenSync}>查看同步记录</Button></div> : null}
      {editConn ? <ConnectionModal conn={editConn} notify={notify} onClose={() => setEditConn(null)} onDone={() => { void load(true); onRefreshParent(); }} /> : null}
    </div>
  );
}

/* ================================== 接手导入 Tab ================================== */

function TakeoverTab({ spaceId, notify, ask, initialConnId, onGoSync, onConnectionsChanged }: { spaceId: string; notify: Notify; ask: Ask; initialConnId?: string | null; onGoSync: () => void; onConnectionsChanged: () => void }) {
  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [conns, setConns] = React.useState<any[]>([]);
  const [connsErr, setConnsErr] = React.useState('');
  const [selectedConn, setSelectedConn] = React.useState<any>(null);
  const [plan, setPlan] = React.useState<any>(null);
  const [planLoading, setPlanLoading] = React.useState(false);
  const [planErr, setPlanErr] = React.useState('');
  const [selectedKeys, setSelectedKeys] = React.useState<Set<string>>(new Set());
  const [targetMode, setTargetMode] = React.useState<'new' | 'existing'>('new');
  const [datasetName, setDatasetName] = React.useState('');
  const [existingDsId, setExistingDsId] = React.useState('');
  const [datasets, setDatasets] = React.useState<any[]>([]);
  const [mode, setMode] = React.useState<'once' | 'sync'>('once');
  const [policy, setPolicy] = React.useState<'replace' | 'skip'>('replace');
  const [intervalMin, setIntervalMin] = React.useState(15);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitErr, setSubmitErr] = React.useState('');
  const [result, setResult] = React.useState<any>(null);
  const [job, setJob] = React.useState<any>(null);
  const [jobErr, setJobErr] = React.useState('');
  const [dsAfter, setDsAfter] = React.useState<any>(null);
  const [kbBusy, setKbBusy] = React.useState(false);
  const [expandedItem, setExpandedItem] = React.useState<string | null>(null);
  const [refreshConns, setRefreshConns] = React.useState(0);
  const panelVisible=React.useContext(PanelVisible);
  const settledJob=React.useRef<string | undefined>(undefined);
  void ask;

  React.useEffect(() => {
    let alive = true;
    call('mcp.connections').then(d => { if (alive) { setConns(d.connections || []); setConnsErr(''); } }).catch(e => { if (alive) setConnsErr(errorText(e)); });
    return () => { alive = false; };
  }, [refreshConns]);

  const chosenItems = React.useMemo(() => (plan?.items || []).filter((i: any) => selectedKeys.has(i.key)), [plan, selectedKeys]);
  const kinds = React.useMemo(() => new Set(chosenItems.map((i: any) => i.kind)), [chosenItems]);
  const kind: 'table' | 'resource' | null = kinds.size === 1 ? [...kinds][0] as any : null;
  const mixedKinds = kinds.size > 1;

  const loadDatasets = useReader(()=>call('dataset.list',{spaceId,type:kind==='table'?'table':'file',pageSize:100}),
    res=>setDatasets(res.items),()=>setDatasets([]),undefined,[spaceId,kind,targetMode]);

  const generatePlan = async (conn: any) => {
    setSelectedConn(conn); setStep(2); setPlan(null); setPlanErr(''); setSubmitErr(''); setSelectedKeys(new Set()); setExpandedItem(null); setResult(null); setJob(null);
    setPlanLoading(true);
    try {
      const p = await call('mcp.plan', { sourceId: conn.id });
      setPlan(p);
      const tables = p.items.filter((i: any) => i.kind === 'table');
      const resources = p.items.filter((i: any) => i.kind === 'resource');
      setSelectedKeys(new Set(tables.length ? tables.map((i: any) => i.key) : resources.map((i: any) => i.key)));
      const single = tables.length === 1 && !resources.length ? tables[0] : null;
      setDatasetName(single ? single.name : `${p.sourceName}·${tables.length ? '数据' : '资料'}`);
      setTargetMode('new'); setExistingDsId(''); setMode('once'); setPolicy('replace');
      setDatasets([]);
      onConnectionsChanged();
    } catch (e) { setPlanErr(errorText(e)); } finally { setPlanLoading(false); }
  };

  const startFromConn = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!initialConnId || !conns.length || startFromConn.current === initialConnId) return;
    const conn = conns.find(c => c.id === initialConnId);
    if (conn) { startFromConn.current = initialConnId; void generatePlan(conn); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialConnId, conns]);

  const toggleItem = (item: any) => {
    const next = new Set(selectedKeys);
    if (next.has(item.key)) next.delete(item.key);
    else {
      for (const k of [...next]) { const it = plan.items.find((i: any) => i.key === k); if (it && it.kind !== item.kind) next.delete(k); }
      next.add(item.key);
    }
    setSelectedKeys(next); setExistingDsId('');
  };
  const selectKind = (k: 'table' | 'resource') => { setSelectedKeys(new Set(plan.items.filter((i: any) => i.kind === k).map((i: any) => i.key))); setExistingDsId(''); };

  const chooseTarget = (next: 'new' | 'existing') => setTargetMode(next);
  React.useEffect(() => { if (targetMode === 'existing' && kind) void loadDatasets(); }, [kind,targetMode,loadDatasets]);

  const submit = async () => {
    setSubmitErr('');
    if (!plan || !selectedConn) return;
    if (!selectedKeys.size) { setSubmitErr('请至少勾选一张数据表或一个资料资源'); return; }
    if (mixedKinds) { setSubmitErr('一次接手只能选择数据表或资料资源中的一类，请重新勾选'); return; }
    if (targetMode === 'existing' && !existingDsId) { setSubmitErr('请选择要接手进入的已有数据集'); return; }
    if (targetMode === 'new' && !datasetName.trim()) { setSubmitErr('请填写新数据集名称'); return; }
    setSubmitting(true);
    try {
      const params: any = {
        spaceId, sourceId: selectedConn.id, planId: plan.id, selectionKeys: [...selectedKeys], mode, policy,
        intervalSeconds: Math.max(60, Math.round(intervalMin * 60)),
      };
      if (targetMode === 'existing') params.datasetId = existingDsId; else params.datasetName = datasetName.trim();
      const res = await call('mcp.takeover', params);
      setResult(res); setJob(null); setJobErr(''); setDsAfter(null); setStep(3);
      notify(`接手任务已创建：${res.datasetName}（${res.selected} 个对象）`);
    } catch (e) { setSubmitErr(errorText(e)); } finally { setSubmitting(false); }
  };

  React.useEffect(() => {
    if (!panelVisible || step !== 3 || !result?.jobId || settledJob.current===result.jobId) return;
    let alive = true;
    const stop = visibleSchedule(async () => {
      try {
        const list = await call('job.list', { id:result.jobId, page:1, pageSize:50 });
        const j = list.items.find((x: any) => x.id === result.jobId);
        if (!alive) return null;
        if (j) {
          setJob(j);
          if (j.status === 'queued' || j.status === 'running') return 1200;
          else {
            if (j.status === 'failed' || j.status === 'cancelled') setJobErr(j.error || (j.status === 'cancelled' ? '任务已取消，可到同步记录中重试并从断点继续' : '接手失败'));
            try { const d = await call('dataset.get', { id: result.datasetId }); if (alive) setDsAfter(d); } catch { /* ignore */ }
            if (alive) { settledJob.current=result.jobId; onConnectionsChanged(); }
            return null;
          }
        } else return 1500;
      } catch { return alive ? 2500 : null; }
    });
    return () => { alive = false; stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelVisible,step,result?.jobId]);

  const createKb = async () => {
    if (!result || !plan) return;
    const isTable = result.kind === 'table' || (dsAfter?.type === 'table');
    setKbBusy(true);
    try {
      const name = `${result.datasetName} · ${isTable ? '数据问答' : '资料检索'}`.slice(0, 50);
      const existing = (dsAfter?.kbRefs || [])[0];
      if (existing) { notify('该数据集已绑定知识库，正在打开'); navigateDatabase({ view: 'kb', id: existing.id }); return; }
      const kb = await call('kb.create', {
        spaceId, name, description: isTable ? `由 MCP 接手的表格数据集“${result.datasetName}”自动建立的数据查询知识库；表摘要可检索，精确统计请调用问数工具。` : `由 MCP 接手的资料数据集“${result.datasetName}”自动建立的知识库，用于离线检索与引用。`,
        type: isTable ? 'data' : 'document', scenario: isTable ? 'data_table' : 'basic', datasetId: result.datasetId, tags: ['MCP接手'],
      });
      if (!isTable) { try { await call('kb.reindex', { kbId: kb.id, force: false }); } catch { /* ignore */ } }
      notify(isTable ? `已建立数据查询知识库“${kb.name}”` : `已建立知识库“${kb.name}”并开始索引资料`);
      navigateDatabase({ view: 'kb', id: kb.id });
    } catch (e) { notify(errorText(e), 'error'); } finally { setKbBusy(false); }
  };

  const reset = () => { setStep(1); setSelectedConn(null); setPlan(null); setSelectedKeys(new Set()); setResult(null); setJob(null); setJobErr(''); setDsAfter(null); setSubmitErr(''); setPlanErr(''); startFromConn.current = null; setRefreshConns(x => x + 1); };

  const progress = job?.progress ?? (step === 3 && (result && !job) ? 0.02 : 0);
  const running = job && (job.status === 'queued' || job.status === 'running');

  return (
    <div>
      {step === 1 ? (
        <div>
          {connsErr ? <div className="ldb-alert error" style={{ marginBottom: 10 }}><Icon name="alert" size={15} /><span>{connsErr}</span></div> : null}
          {!conns.length ? <Empty icon="mcp" title="还没有 MCP 连接" /> : (
            <div className="ldb-stack">
              <div className="ldb-conn-grid">
                {conns.map((c: any) => {
                  const usable = c.enabled && c.status !== 'disabled' && !!c.config;
                  return (
                    <div key={c.id} className="ldb-conn-card" style={{ opacity: usable ? 1 : .62 }}>
                      <div className="ldb-row" style={{ alignItems: 'flex-start', gap: 10 }}>
                        <span className={`ldb-avatar ${c.kind === 'demo' ? 'green' : c.origin === 'dsh' ? 'purple' : 'blue'}`} style={{ width: 36, height: 36, borderRadius: 10 }}><Icon name="mcp" size={17} /></span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="ldb-row wrap" style={{ gap: 6 }}><b>{c.name}</b><span className={`ldb-badge ${c.origin === 'dsh' ? 'accent' : c.kind === 'demo' ? 'green' : 'outline'}`}>{c.origin === 'dsh' ? 'DSH 配置' : c.kind === 'demo' ? '内置演示' : '自定义'}</span></div>
                          <div className="ldb-row wrap" style={{ gap: 6, marginTop: 5 }}><StatusBadge status={c.status} label={c.statusText} /><span className="ldb-badge outline">{c.transport === 'streamable-http' ? 'HTTP' : c.transport === 'stdio' ? 'stdio' : c.transport}</span>{c.syncCount ? <span className="ldb-badge">{c.syncCount} 条同步记录</span> : null}</div>
                          <div className="ldb-hint" style={{ marginTop: 5 }}>{c.description || (c.transport === 'streamable-http' ? c.config?.url : c.config?.command ? `${c.config.command} ${(c.config.args || []).join(' ')}` : 'DSH 连接（需先在 DSH 中连接或授权）')}</div>
                        </div>
                      </div>
                      <div className="ldb-row" style={{ marginTop: 10, justifyContent: 'flex-end' }}><Button size="sm" variant="primary" icon="download" disabled={!usable} onClick={() => void generatePlan(c)}>生成接手计划</Button></div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {step === 2 ? (
        <div className="ldb-stack" style={{ gap: 14 }}>
          {planLoading ? <div className="ldb-card ldb-card-pad"><div className="ldb-row" style={{ padding: 26, justifyContent: 'center' }}><Spinner size={20} /><span className="ldb-secondary">正在连接“{selectedConn?.name}”，枚举数据表、统计行数并读取资源预览…</span></div></div> : null}
          {planErr ? <div className="ldb-card ldb-card-pad"><div className="ldb-alert error"><Icon name="alert" size={15} /><span style={{ flex: 1 }}>生成接手计划失败：{planErr}</span></div><div className="ldb-row" style={{ marginTop: 10 }}><Button icon="arrowLeft" onClick={() => { setStep(1); setSelectedConn(null); setPlan(null); }}>返回选择连接</Button><Button icon="refresh" onClick={() => selectedConn && generatePlan(selectedConn)}>重试</Button></div></div> : null}
          {plan ? (
            <>
              <div className="ldb-card ldb-card-pad">
                <div className="ldb-between" style={{ alignItems: 'flex-start' }}>
                  <div><div className="ldb-row wrap" style={{ gap: 7 }}><b style={{ fontSize: 15 }}>{plan.sourceName}</b><span className="ldb-badge accent">接手计划</span><span className="ldb-meta-chip">服务：{plan.serverInfo?.name || '未声明'} {plan.serverInfo?.version || ''}</span><span className="ldb-meta-chip">协议：{plan.protocolVersion || '未声明'}</span></div><div className="ldb-hint" style={{ marginTop: 5 }}>计划编号 {plan.id} · 有效期至 {fmtTime(plan.expiresAt)}；过期后需要重新生成。计划包含 {plan.items.filter((i: any) => i.kind === 'table').length} 张数据表、{plan.items.filter((i: any) => i.kind === 'resource').length} 个资料资源。</div></div>
                  <div className="ldb-row"><Button size="sm" icon="refresh" onClick={() => selectedConn && generatePlan(selectedConn)}>重新生成计划</Button><Button size="sm" icon="arrowLeft" onClick={() => { setStep(1); setSelectedConn(null); setPlan(null); }}>更换连接</Button></div>
                </div>
                {plan.capabilities?.warnings?.length ? <div className="ldb-alert warn" style={{ marginTop: 10 }}><Icon name="alert" size={15} /><span>{plan.capabilities.warnings.join('；')}</span></div> : null}
                {!plan.capabilities?.readQuery ? <div className="ldb-alert error" style={{ marginTop: 10 }}><Icon name="alert" size={15} /><span>未识别到只读查询工具：无法批量读取表数据，只能接手静态资料资源。若该连接的工具命名特殊，请检查“能力详情”。</span></div> : null}
              </div>

              <div className="ldb-card ldb-card-pad">
                <div className="ldb-between" style={{ marginBottom: 8 }}>
                  <div className="ldb-h2" style={{ margin: 0 }}>2. 勾选要接手的内容</div>
                  <div className="ldb-row wrap">
                    {plan.items.some((i: any) => i.kind === 'table') ? <Button size="xs" onClick={() => selectKind('table')}>全选数据表</Button> : null}
                    {plan.items.some((i: any) => i.kind === 'resource') ? <Button size="xs" onClick={() => selectKind('resource')}>全选资料资源</Button> : null}
                    <Button size="xs" variant="ghost" onClick={() => setSelectedKeys(new Set())}>清空</Button>
                  </div>
                </div>
                <div className="ldb-alert info" style={{ marginBottom: 10 }}><Icon name="info" size={15} /><span>已选 <b>{chosenItems.length}</b> 项（数据表 {chosenItems.filter((i: any) => i.kind === 'table').length}，资料 {chosenItems.filter((i: any) => i.kind === 'resource').length}）</span></div>
                {!plan.items.length ? <Empty icon="folder" title="这个连接没有可接手的数据表或资源" /> : (
                  <div className="ldb-stack">
                    {['table', 'resource'].map((k: any) => {
                      const items = plan.items.filter((i: any) => i.kind === k);
                      if (!items.length) return null;
                      return (
                        <div key={k}>
                          <div className="ldb-h3">{k === 'table' ? `数据表（${items.length}）` : `资料资源（${items.length}）`}{kinds.size && !kinds.has(k) ? <span className="ldb-hint" style={{ fontWeight: 400, marginLeft: 8 }}>已选择另一类，本类不可同时勾选</span> : null}</div>
                          <div className="ldb-stack" style={{ gap: 8 }}>
                            {items.map((it: any) => {
                              const checked = selectedKeys.has(it.key);
                              const otherKind = kinds.size > 0 && !kinds.has(it.kind);
                              const open = expandedItem === it.key;
                              return (
                                <div key={it.key} className={`ldb-plan-item ${checked ? 'active' : ''}`} style={{ opacity: otherKind && !checked ? .58 : 1, alignItems: 'flex-start', cursor: 'pointer' }} onClick={() => toggleItem(it)}>
                                  <input type="checkbox" checked={checked} onChange={() => { /* handled by row click */ }} onClick={e => { e.stopPropagation(); toggleItem(it); }} style={{ marginTop: 4 }} aria-label={`选择 ${it.name}`} />
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div className="ldb-row wrap" style={{ gap: 7 }}>
                                      <span className={`ldb-avatar ${it.kind === 'table' ? 'blue' : 'purple'}`} style={{ width: 28, height: 28, borderRadius: 8 }}><Icon name={it.kind === 'table' ? 'table' : 'file'} size={14} /></span>
                                      <b>{it.name}</b>
                                      {it.kind === 'table' ? <><span className="ldb-badge outline">{it.columns?.length || 0} 列</span>{it.rowCount !== undefined && it.rowCount !== null ? <span className="ldb-badge accent">{fmtNumber(it.rowCount)} 行</span> : <span className="ldb-badge gray">行数未知</span>}{it.columns?.some((c: any) => c.primaryKey) ? <span className="ldb-badge green">主键 {it.columns.find((c: any) => c.primaryKey)?.name}</span> : null}</> : <><span className="ldb-badge outline">{it.mimeType || 'unknown'}</span>{it.sizeBytes ? <span className="ldb-meta-chip">{fmtBytes(it.sizeBytes)}</span> : null}</>}
                                      {it.warnings?.length ? <span className="ldb-badge warn">{it.warnings.length} 条提醒</span> : null}
                                    </div>
                                    {it.kind === 'table' ? (
                                      <>
                                        <div className="ldb-row wrap" style={{ gap: 5, marginTop: 6 }}>{(it.columns || []).slice(0, 12).map((c: any) => <span key={c.name} className="ldb-meta-chip">{c.name}<span className="ldb-hint"> {c.type}</span></span>)}{(it.columns?.length || 0) > 12 ? <span className="ldb-hint">…等 {it.columns.length} 列</span> : null}</div>
                                        {it.warnings?.map((w: string, i: number) => <div key={i} className="ldb-small" style={{ color: 'var(--warn)', marginTop: 3 }}>{w}</div>)}
                                        {it.previewRows?.length ? <button type="button" className="ldb-btn link sm" style={{ marginTop: 5 }} onClick={e => { e.stopPropagation(); setExpandedItem(open ? null : it.key); }}>{open ? '收起预览' : '查看前 5 行预览'}</button> : null}
                                        {open && it.previewRows?.length ? <div className="ldb-table-wrap" style={{ marginTop: 6, maxHeight: 180, overflow: 'auto' }}><table className="ldb-table compact"><thead><tr>{(it.previewColumns || Object.keys(it.previewRows[0])).map((c: string) => <th key={c}>{c}</th>)}</tr></thead><tbody>{it.previewRows.map((r: any, ri: number) => <tr key={ri}>{(it.previewColumns || Object.keys(it.previewRows[0])).map((c: string) => <td key={c}>{r[c] === null || r[c] === undefined ? <span className="ldb-muted">NULL</span> : String(r[c])}</td>)}</tr>)}</tbody></table></div> : null}
                                      </>
                                    ) : (
                                      <><div className="ldb-hint ldb-mono" style={{ marginTop: 4 }}>{it.uri}</div>{it.previewText ? <div className="ldb-small ldb-secondary" style={{ marginTop: 4, whiteSpace: 'pre-wrap', maxHeight: 58, overflow: 'hidden' }}>{it.previewText}</div> : null}</>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="ldb-card ldb-card-pad">
                <div className="ldb-h2" style={{ marginBottom: 10 }}>3. 目标数据集与接手策略</div>
                <div className="ldb-form-grid">
                  <Field label="目标数据集" className="full" hint={kind === 'table' ? '数据表只能接手到表格数据集' : kind === 'resource' ? '资料资源只能接手到文件数据集' : '请先勾选对象'}>
                    <div className="ldb-row wrap" style={{ gap: 16 }}>
                      <label className="ldb-check"><input type="radio" name="target-mode" checked={targetMode === 'new'} onChange={() => void chooseTarget('new')} />新建数据集</label>
                      <label className="ldb-check"><input type="radio" name="target-mode" checked={targetMode === 'existing'} disabled={!kind} onChange={() => void chooseTarget('existing')} />接手到已有数据集</label>
                    </div>
                  </Field>
                  {targetMode === 'new' ? <Field label="新数据集名称" hint="留空时由服务端按连接名与类型生成；名称重复会自动追加序号"><input className="ldb-input" maxLength={60} value={datasetName} onChange={e => setDatasetName(e.target.value)} /></Field> : <Field label="选择已有数据集" hint="只会列出当前业务空间内类型匹配的数据集"><Select value={existingDsId} onChange={e => setExistingDsId(e.target.value)}><option value="">请选择数据集</option>{datasets.map((d: any) => <option key={d.id} value={d.id}>{d.name}（{d.type === 'table' ? `${d.tables?.length ?? d.counts?.tables ?? 0} 张表 / ${fmtNumber(d.counts?.rows)} 行` : `${d.counts?.files ?? 0} 个文件`}）</option>)}</Select></Field>}
                  <Field label="接手方式"><div className="ldb-row wrap" style={{ gap: 16 }}><label className="ldb-check"><input type="radio" name="take-mode" checked={mode === 'once'} onChange={() => setMode('once')} />一次性接手（快照）</label><label className="ldb-check"><input type="radio" name="take-mode" checked={mode === 'sync'} onChange={() => { setMode('sync'); setPolicy('replace'); }} />持续同步</label></div></Field>
                  <Field label={mode === 'sync' ? '同步间隔（分钟）' : '持续同步间隔（仅持续同步可用）'} hint="最短 1 分钟，默认 15 分钟；到期由插件后台自动排队同步"><input className="ldb-input" type="number" min={1} max={10080} disabled={mode !== 'sync'} value={intervalMin} onChange={e => setIntervalMin(Math.max(1, Math.min(10080, Number(e.target.value) || 15)))} /></Field>
                  <Field label="同步策略" className="full" hint={policy === 'skip' ? '已存在的同名非空表整表跳过，只接手新表或空表；适合不想覆盖本地已有数据的场景。' : '每次接手/同步都会读取源表完整快照，复核行数后写成新版本并原子切换；旧版本与失败时的旧快照都会保留。'}>
                    <div className="ldb-row wrap" style={{ gap: 16 }}>
                      <label className="ldb-check"><input type="radio" name="policy" checked={policy === 'replace'} onChange={() => setPolicy('replace')} />全量快照（原子切换新版本）</label>
                      <label className="ldb-check"><input type="radio" name="policy" checked={policy === 'skip'} onChange={() => setPolicy('skip')} />跳过已有表（已有数据不覆盖）</label>
                    </div>
                  </Field>
                </div>
                                {mixedKinds ? <div className="ldb-alert error" style={{ marginTop: 10 }}><Icon name="alert" size={15} /><span>不能同时选择数据表和资料资源，请只保留其中一类。</span></div> : null}
                {submitErr ? <div className="ldb-alert error" style={{ marginTop: 10 }}><Icon name="alert" size={15} /><span>{submitErr}</span></div> : null}
                <div className="ldb-row" style={{ marginTop: 12, justifyContent: 'flex-end' }}><Button onClick={() => { setStep(1); setSelectedConn(null); setPlan(null); }}>上一步</Button><Button variant="primary" icon="download" loading={submitting} disabled={!selectedKeys.size || mixedKinds} onClick={submit}>{mode === 'sync' ? '开始接手并持续同步' : '开始接手'}</Button></div>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {step === 3 && result ? (
        <div className="ldb-card ldb-card-pad ldb-stack" style={{ gap: 12 }}>
          <div className="ldb-between" style={{ alignItems: 'flex-start' }}>
            <div><div className="ldb-row wrap" style={{ gap: 7 }}><b style={{ fontSize: 16 }}>{running ? '正在接手…' : job?.status === 'succeeded' ? '接手完成' : job?.status === 'failed' ? '接手失败' : job?.status === 'cancelled' ? '接手已取消' : '接手任务已提交'}</b><StatusBadge status={job?.status || 'queued'} label={JOB_STATUS_LABEL[job?.status || 'queued']} /><span className="ldb-badge outline">{result.kind === 'table' ? '数据表' : '资料资源'}</span><span className="ldb-badge accent">{result.mode === 'sync' ? '持续同步' : '一次性接手'}</span></div><div className="ldb-hint" style={{ marginTop: 5 }}>目标数据集：<b>{result.datasetName}</b> · {result.selected} 个对象 · 任务编号 {result.jobId}</div></div>
            <Button size="sm" icon="clock" onClick={() => navigateDatabase({ view: 'task' })}>去任务页</Button>
          </div>
          <ProgressBar value={progress} tone={job?.status === 'failed' || job?.status === 'cancelled' ? 'red' : job?.status === 'succeeded' ? 'green' : 'accent'} />
          <div className="ldb-small ldb-secondary">{job?.message || '任务排队中，正在准备连接源 MCP…'}（{Math.round(progress * 100)}%）</div>
                    {jobErr ? <div className="ldb-alert error"><Icon name="alert" size={15} /><span style={{ flex: 1 }}>接手未完成：{jobErr}</span></div> : null}
          {job?.status === 'succeeded' ? (
            <div className="ldb-alert success"><Icon name="check" size={16} /><span>已接手 {fmtNumber(job.result?.totals?.targetRows)} 行 / {fmtNumber(job.result?.resources || 0)} 个资料文件；共 {job.result?.batches ?? 0} 批。</span></div>
          ) : null}
          {dsAfter ? (
            <div className="ldb-card ldb-card-pad" style={{ background: 'var(--layer2)' }}>
              <div className="ldb-h2">本地已保存内容</div>
              {dsAfter.type === 'table' ? (
                <div className="ldb-table-wrap"><table className="ldb-table compact"><thead><tr><th>表名</th><th>版本</th><th className="num">行数</th><th>字段</th></tr></thead><tbody>{dsAfter.tables.map((t: any) => <tr key={t.id}><td><b>{t.name}</b></td><td>v{t.version}</td><td className="num">{fmtNumber(t.rowCount)}</td><td className="ldb-small ldb-secondary">{(t.columns || []).slice(0, 8).map((c: any) => `${c.name}(${c.type})`).join('、')}{(t.columns?.length || 0) > 8 ? ' …' : ''}</td></tr>)}</tbody></table></div>
              ) : (
                <div className="ldb-row wrap" style={{ gap: 6 }}>{dsAfter.assets.slice(0, 12).map((a: any) => <span key={a.id} className="ldb-meta-chip"><Icon name="file" size={12} />{a.name}</span>)}<span className="ldb-hint">共 {dsAfter.assets.length} 个资料文件</span></div>
              )}
            </div>
          ) : null}
          <div className="ldb-row wrap" style={{ marginTop: 4 }}>
            {job?.status === 'succeeded' || dsAfter ? (
              <>
                <Button variant="primary" icon="book" loading={kbBusy} onClick={createKb}>{dsAfter?.type === 'table' ? '建立数据查询知识库' : '为该数据集建立知识库'}</Button>
                <Button icon="folder" onClick={() => navigateDatabase({ view: 'dataset', id: result.datasetId })}>去数据集查看</Button>
                <Button icon="edit" onClick={() => navigateDatabase({ view: 'dataset', id: result.datasetId })}>直接问数 / 查看数据</Button>
              </>
            ) : null}
            {!running ? <Button icon="clock" onClick={onGoSync}>查看同步记录</Button> : null}
            {!running ? <Button icon="plus" onClick={reset}>再接手一个</Button> : null}
          </div>
          {jobErr && (job?.status === 'failed' || job?.status === 'cancelled') ? <div className="ldb-row"><Button icon="refresh" onClick={async () => { if (!result?.recordId) return; try { const r = await call('mcp.sync.run', { recordId: result.recordId }); notify('已从断点重新排队'); onGoSync(); void r; } catch (e) { notify(errorText(e), 'error'); } }}>重试并断点续传</Button></div> : null}
        </div>
      ) : null}
    </div>
  );
}

/* ================================== 同步记录 Tab ================================== */

function SyncTab({ spaceId, notify, ask, onTakeover, reloadKey = 0 }: { spaceId: string; notify: Notify; ask: Ask; onTakeover: () => void; reloadKey?: number }) {
  const [data, setData] = React.useState<any>(null);
  const [err, setErr] = React.useState('');
  const [busyId, setBusyId] = React.useState('');
  const [openEvents, setOpenEvents] = React.useState<Set<string>>(new Set());
  const [tick, setTick] = React.useState(0);
  const load = useReader(()=>call('mcp.sync.list',{spaceId}),res=>{setData(res);setErr('');},
    (e,silent)=>{if (!silent) setErr(errorText(e));},undefined,[spaceId]);
  React.useEffect(() => { void load(); }, [load, tick, reloadKey]);
  const active = !!data?.records?.some((r: any) => r.activeJob || r.status === 'queued' || r.status === 'running');
  useVisibleRefresh(active,1800,()=>load(true));

  const act = async (id: string, fn: () => Promise<any>, okMsg?: string) => {
    setBusyId(id);
    try { await fn(); if (okMsg) notify(okMsg); await load(true); } catch (e) { notify(errorText(e), 'error'); } finally { setBusyId(''); }
  };
  const run = (r: any) => act(r.id, () => call('mcp.sync.run', { recordId: r.id }), `已提交“${r.datasetName}”的同步任务`);
  const pause = (r: any) => act(r.id, () => call('mcp.sync.pause', { recordId: r.id, paused: !r.paused }), r.paused ? '已恢复持续同步' : '已暂停持续同步');
  const disconnect = async (r: any) => {
    const ok = await ask({ title: '断开同步并保留本地数据', message: <>断开“<b>{r.sourceName}</b> → {r.datasetName}”后，后续定时同步会停止；本地数据集、表格、资料与索引全部保留，可继续离线查询与检索。确定断开吗？</>, danger: true, confirmText: '断开同步' });
    if (!ok) return;
    await act(r.id, () => call('mcp.sync.disconnect', { recordId: r.id }), '已断开同步，本地数据集已保留');
  };
  const remove = async (r: any) => {
    const ok = await ask({ title: '删除同步记录', message: <>只删除同步记录“<b>{r.datasetName}</b>”及其后续调度，<b>不会删除已接手的数据集与本地数据</b>。确定删除吗？</>, danger: true, confirmText: '删除记录' });
    if (!ok) return;
    await act(r.id, () => call('mcp.sync.delete', { recordId: r.id }), '同步记录已删除，数据集保留');
  };
  const toggleEvents = (id: string) => { const n = new Set(openEvents); n.has(id) ? n.delete(id) : n.add(id); setOpenEvents(n); };
  const eventsFor = (recordId: string) => (data?.events || []).filter((e: any) => e.recordId === recordId);

  if (!data) return <div className="ldb-row" style={{ padding: 40, justifyContent: 'center' }}><Spinner /><span className="ldb-secondary">加载同步记录…</span></div>;
  const records = data.records || [];
  return (
    <div>
      <div className="ldb-toolbar">
        <span className="ldb-spacer" />
        <Button icon="refresh" onClick={() => setTick(t => t + 1)}>刷新</Button>
        <Button variant="primary" icon="plus" onClick={onTakeover}>去接手导入</Button>
      </div>
      {err ? <div className="ldb-alert error" style={{ marginBottom: 10 }}><Icon name="alert" size={15} /><span>{err}</span></div> : null}
      {!records.length ? <Empty icon="mcp" title="还没有接手或同步记录" action={<Button variant="primary" icon="download" onClick={onTakeover}>去接手导入</Button>} /> : (
        <div className="ldb-stack">
          {records.map((r: any) => {
            const activeJob = r.activeJob;
            const evs = eventsFor(r.id);
            const evOpen = openEvents.has(r.id);
            const disconnected = r.disconnected;
            return (
              <div key={r.id} className="ldb-card ldb-card-pad">
                <div className="ldb-between" style={{ alignItems: 'flex-start', gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="ldb-row wrap" style={{ gap: 7 }}>
                      <b style={{ fontSize: 15 }}>{r.sourceName}</b>
                      <Icon name="arrowRight" size={14} />
                      <button type="button" className="ldb-btn link" style={{ fontSize: 14, fontWeight: 600 }} onClick={() => navigateDatabase({ view: 'dataset', id: r.datasetId })}>{r.datasetName}</button>
                      <StatusBadge status={r.status} label={SYNC_STATUS_LABEL[r.status] || r.status} />
                      <span className={`ldb-badge ${r.mode === 'sync' ? 'accent' : 'outline'}`}>{r.mode === 'sync' ? '持续同步' : '一次性接手'}</span>
                      {r.paused && !disconnected ? <span className="ldb-badge warn">已暂停</span> : null}
                      {disconnected ? <span className="ldb-badge gray"><Icon name="shield" size={11} />已断开 · 本地保留</span> : null}
                      {r.datasetType === 'table' ? <span className="ldb-badge outline">表格</span> : <span className="ldb-badge outline">文件</span>}
                    </div>
                    <div className="ldb-row wrap" style={{ gap: 6, marginTop: 7 }}>
                      <span className="ldb-meta-chip">对象：{r.tableName || '—'}</span>
                      <span className="ldb-meta-chip">源 {fmtNumber(r.sourceRows)} → 本地 {fmtNumber(r.targetRows)}</span>
                      <span className="ldb-meta-chip">新增 {fmtNumber(r.inserted)}</span><span className="ldb-meta-chip">更新 {fmtNumber(r.updated)}</span><span className="ldb-meta-chip">跳过 {fmtNumber(r.skipped)}</span><span className="ldb-meta-chip">删除 {fmtNumber(r.deleted)}</span>
                      <span className="ldb-meta-chip">策略：{r.policy === 'skip' ? '跳过已有表' : '全量快照'}</span>
                    </div>
                    <div className="ldb-hint" style={{ marginTop: 6 }}>最近成功：{fmtTime(r.lastSuccessAt)} · 创建：{fmtTime(r.createdAt)}{r.mode === 'sync' && !disconnected ? ` · 下次自动同步：${r.paused ? '已暂停' : fmtTime(r.nextRunAt)}` : ''}{r.itemKeys?.length ? ` · 已记录 ${r.itemKeys.length} 个接手对象断点` : ''}</div>
                    {r.error ? <div className="ldb-alert error" style={{ marginTop: 8 }}><Icon name="alert" size={15} /><span style={{ flex: 1 }}>{r.error}</span></div> : null}
                    {activeJob ? <div style={{ marginTop: 9 }}><ProgressBar value={activeJob.progress} tone="accent" /><div className="ldb-hint" style={{ marginTop: 4 }}>{activeJob.message || '正在同步…'}（{Math.round((activeJob.progress || 0) * 100)}%）</div></div> : null}
                  </div>
                  <div className="ldb-row wrap" style={{ justifyContent: 'flex-end', maxWidth: 290 }}>
                    {!disconnected && !activeJob ? <Button size="sm" variant="primary" icon="play" loading={busyId === r.id} onClick={() => void run(r)} disabled={r.status === 'queued' || r.status === 'running'}>{r.status === 'failed' || r.status === 'cancelled' ? '重试同步' : r.mode === 'once' ? '立即重新接手' : '立即同步'}</Button> : null}
                    {r.mode === 'sync' && !disconnected ? <Button size="sm" icon={r.paused ? 'play' : 'pause'} loading={busyId === r.id} onClick={() => void pause(r)}>{r.paused ? '恢复定时' : '暂停定时'}</Button> : null}
                    <Button size="sm" icon="folder" onClick={() => navigateDatabase({ view: 'dataset', id: r.datasetId })}>打开数据集</Button>
                    {!disconnected ? <Button size="sm" icon="shield" onClick={() => void disconnect(r)} title="停止后续同步，保留本地数据与离线查询">断开保留</Button> : null}
                    <IconButton icon="trash" title="删除同步记录（保留数据集）" danger onClick={() => void remove(r)} />
                  </div>
                </div>
                <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                  <button type="button" className="ldb-btn link sm" onClick={() => toggleEvents(r.id)}><Icon name={evOpen ? 'chevronDown' : 'chevronRight'} size={13} />事件时间线（{evs.length}）</button>
                  {evOpen ? (evs.length ? <div className="ldb-timeline" style={{ marginTop: 8 }}>{evs.map((e: any) => (
                    <div key={e.id} className="ldb-timeline-item"><span className={`ldb-timeline-dot ${e.status === 'succeeded' ? 'green' : e.status === 'failed' ? 'red' : 'warn'}`} /><div style={{ flex: 1, minWidth: 0 }}><div className="ldb-row wrap" style={{ gap: 6 }}><b>{e.kind === 'takeover' ? '一次性接手' : e.kind === 'disconnect' ? '断开同步' : '同步'}</b><StatusBadge status={e.status} /><span className="ldb-hint">{fmtTime(e.createdAt)}</span></div><div className="ldb-small ldb-secondary" style={{ marginTop: 2 }}>{e.status === 'succeeded' ? `源 ${fmtNumber(e.sourceRows)} → 本地 ${fmtNumber(e.targetRows)}；新增 ${e.inserted} / 更新 ${e.updated} / 跳过 ${e.skipped} / 删除 ${e.deleted}；${e.batches || 0} 批` : (typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail))}</div></div></div>
                  ))}</div> : <div className="ldb-hint" style={{ marginTop: 6 }}>暂无事件</div>) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ================================== MCP 面板（可嵌入数据库工作台 MCP 页签） ================================== */

export function McpPanel({ spaceId, refreshKey = 0, notify, ask }: { spaceId: string; refreshKey?: number; notify: Notify; ask: Ask }) {
  const [tab, setTab] = React.useState<'connections' | 'takeover' | 'sync'>('connections');
  const [connVersion, setConnVersion] = React.useState(0);
  const [connCount, setConnCount] = React.useState(0);
  const [syncCount, setSyncCount] = React.useState(0);
  const [addOpen, setAddOpen] = React.useState(false);
  const [takeoverConnId, setTakeoverConnId] = React.useState<string | null>(null);
  const [takeoverNonce, setTakeoverNonce] = React.useState(0);
  const [tick, setTick] = React.useState(0);

  const legacyCounts = React.useRef(false);
  const loadCounts = useReader(async()=>{
    if (!legacyCounts.current) {
      try { return await call('mcp.counts',{spaceId}); }
      catch(e) {
        if (!errorText(e).includes('未知操作')) throw e;
        legacyCounts.current=true;
      }
    }
    const [c,s]=await Promise.all([call('mcp.connections'),call('mcp.sync.list',{spaceId})]);
    return {connections:c.summary.total,records:s.records.length};
  },res=>{setConnCount(res.connections);setSyncCount(res.records);},()=>{},undefined,[spaceId]);
  React.useEffect(()=>{void loadCounts();},[loadCounts,connVersion,tick,refreshKey]);
  useVisibleRefresh(true,8000,()=>loadCounts(true));
  React.useEffect(() => {
    const onTab = (e: any) => { const t = e?.detail; if (t === 'connections' || t === 'takeover' || t === 'sync') setTab(t); };
    window.addEventListener('dsh-localdb:mcp-tab', onTab as EventListener);
    return () => window.removeEventListener('dsh-localdb:mcp-tab', onTab as EventListener);
  }, []);

  const onTakeover = (connId: string) => { setTakeoverConnId(connId); setTakeoverNonce(n => n + 1); setTab('takeover'); };
  const refreshAll = () => { setConnVersion(v => v + 1); setTick(t => t + 1); };

  return (
    <>
      <div className="ldb-tabs ldb-sub-tabs">
        <button type="button" className={`ldb-tab ${tab === 'connections' ? 'active' : ''}`} onClick={() => setTab('connections')}><Icon name="link" size={15} />已有连接{connCount ? <span className="count">{connCount}</span> : null}</button>
        <button type="button" className={`ldb-tab ${tab === 'takeover' ? 'active' : ''}`} onClick={() => { setTakeoverConnId(null); setTab('takeover'); }}><Icon name="download" size={15} />接手导入</button>
        <button type="button" className={`ldb-tab ${tab === 'sync' ? 'active' : ''}`} onClick={() => { setTab('sync'); refreshAll(); }}><Icon name="clock" size={15} />同步记录{syncCount ? <span className="count">{syncCount}</span> : null}</button>
        <span className="ldb-spacer" />
      </div>
      {tab === 'connections' ? <ConnectionsTab spaceId={spaceId} notify={notify} ask={ask} reloadKey={connVersion + refreshKey} onRefreshParent={refreshAll} onTakeover={onTakeover} onAdd={() => setAddOpen(true)} onOpenSync={() => { setTab('sync'); refreshAll(); }} /> : null}
      {tab === 'takeover' ? <TakeoverTab key={`${spaceId}-${takeoverNonce}`} spaceId={spaceId} notify={notify} ask={ask} initialConnId={takeoverConnId} onGoSync={() => { setTab('sync'); refreshAll(); }} onConnectionsChanged={refreshAll} /> : null}
      {tab === 'sync' ? <SyncTab spaceId={spaceId} notify={notify} ask={ask} reloadKey={connVersion + refreshKey} onTakeover={() => { setTakeoverConnId(null); setTab('takeover'); }} /> : null}
      {addOpen ? <ConnectionModal notify={notify} onClose={() => setAddOpen(false)} onDone={refreshAll} /> : null}
    </>
  );
}

/* ================================== MCP 独立主面板（原生 DSH 的 localdb.mcp 面板或旧版兜底） ================================== */

export function McpApp() {
  const { notify, host } = useToasts();
  const { ask, confirmElement } = useConfirm();
  const [boot, setBoot] = React.useState<any>(null);
  const [spaceId, setSpaceId] = React.useState<string>(() => { try { return localStorage.getItem('dsh-localdb-space') || 'default'; } catch { return 'default'; } });
  const [bootErr, setBootErr] = React.useState('');
  const [refreshKey, setRefreshKey] = React.useState(0);

  const loadMeta = React.useCallback(async () => {
    try {
      const b = await call('bootstrap');
      setBoot(b); setBootErr('');
      setSpaceId(prev => b.spaces.some((s: any) => s.id === prev) ? prev : (b.defaultSpaceId || b.spaces[0]?.id || 'default'));
    } catch (e) { setBootErr(errorText(e)); }
  }, []);
  React.useEffect(() => { void loadMeta(); }, [loadMeta]);

  return (
    <div className="ldb-root">
      <div className="ldb-shell">
        {bootErr ? <div className="ldb-alert error" style={{ marginBottom: 12 }}><Icon name="alert" size={16} /><span style={{ flex: 1 }}>{bootErr}</span><Button size="sm" onClick={() => void loadMeta()}>重试</Button></div> : null}
        <div className="ldb-header">
          <div>
            <h1 className="ldb-title"><span className="ldb-avatar purple" style={{ width: 34, height: 34, borderRadius: 10 }}><Icon name="mcp" size={18} /></span>MCP</h1>
          </div>
          <div className="ldb-header-actions">
            <div className="ldb-row" style={{ gap: 4 }} title="当前业务空间">
              <Icon name="layers" size={15} /><Select aria-label="当前业务空间" className="sm" style={{ width: 164 }} value={spaceId} onChange={e => { const id = e.target.value; setSpaceId(id); try { localStorage.setItem('dsh-localdb-space', id); } catch { /* ignore */ } }}>{boot?.spaces?.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
            </div>
            <Button size="sm" icon="database" onClick={() => navigateDatabase({ view: 'db-tab', tab: 'dataset' })}>去数据集</Button>
            <IconButton icon="refresh" title="刷新" onClick={() => { void loadMeta(); setRefreshKey(k => k + 1); }} />
          </div>
        </div>
        <McpPanel spaceId={spaceId} refreshKey={refreshKey} notify={notify} ask={ask} />
      </div>
      {confirmElement}
      {host}
    </div>
  );
}
