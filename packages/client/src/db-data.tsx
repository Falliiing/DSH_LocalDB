import * as React from 'react';
import { useReader, useVisibleRefresh } from './refresh';
import { call, uploadFile, errorText, fmtTime, fmtBytes, fmtNumber, TYPE_LABEL, JOB_STATUS_LABEL, SYNC_STATUS_LABEL } from './api';
import { Select, Button, Icon, IconButton, Modal, Field, Empty, Pagination, StatusBadge, Segmented, TagsInput, Spinner, ProgressBar, typeIcon, typeTone, CopyButton, JsonView, useToasts, useConfirm, type Notify, type ConfirmOptions, type IconName } from './ui';
import { AssetPreviewModal } from './kb-parts';
import { KbList, KbDetail } from './db-kb';
import { McpPanel } from './mcp-page';
import { navigateDatabase, takePendingRoute, type PendingRoute } from './routes';

type Ask = (opts: ConfirmOptions) => Promise<boolean>;

/* ================================== 拉取弹窗 ================================== */

function PullModal({ spaceId, notify, onClose, onDone, onOpenTasks }: { spaceId: string; notify: Notify; onClose: () => void; onDone: () => void; onOpenTasks: () => void }) {
  const [lines, setLines] = React.useState('');
  const [mode, setMode] = React.useState('once');
  const [busy, setBusy] = React.useState('');
  const [receipts, setReceipts] = React.useState<any[]>([]);
  const [err, setErr] = React.useState('');
  const pull = async () => {
    if (!lines.trim()) { setErr('请输入要拉取的连接名、表名或“连接名/表名”'); return; }
    setBusy('pull'); setErr('');
    try {
      const res = await call('dataset.pull', { spaceId, lines, mode });
      setReceipts(res.receipts || []);
      notify(res.success ? `已拉取 ${res.success} 项${res.failed ? `，${res.failed} 项失败` : ''}` : '没有拉取成功的数据集', res.failed && !res.success ? 'error' : 'success');
      onDone();
    } catch (e) { setErr(errorText(e)); } finally { setBusy(''); }
  };
  const syncAll = async () => {
    setBusy('all'); setErr('');
    try {
      const res = await call('dataset.syncAll', { spaceId });
      notify(res.message, res.count ? 'success' : 'info');
      if (res.count) onDone();
    } catch (e) { setErr(errorText(e)); } finally { setBusy(''); }
  };
  return (
    <Modal title="从 MCP 数据源拉取数据集" onClose={onClose} width={640}
      footer={<><Button icon="layers" loading={busy === 'all'} onClick={syncAll} style={{ marginRight: 'auto' }}>一键同步全部空间默认数据集</Button><Button onClick={onClose}>关闭</Button><Button variant="primary" icon="download" loading={busy === 'pull'} onClick={pull}>拉取并同步</Button></>}>
      <div className="ldb-stack">
        {err ? <div className="ldb-alert error"><Icon name="alert" size={15} /><span>{err}</span></div> : null}
        <Field label="要拉取的数据集（每行一项）" hint="每行：连接名/表名">
          <textarea className="ldb-textarea ldb-mono" rows={5} value={lines} onChange={e => setLines(e.target.value)} placeholder={'内置演示订单库/products\n内置演示订单库/orders'} />
        </Field>
        <Field label="接手方式">
          <div className="ldb-row wrap" style={{ gap: 16 }}>
            <label className="ldb-check"><input type="radio" name="pull-mode" checked={mode === 'once'} onChange={() => setMode('once')} />一次性接手（快照）</label>
            <label className="ldb-check"><input type="radio" name="pull-mode" checked={mode === 'sync'} onChange={() => setMode('sync')} />持续同步（每 15 分钟检查更新）</label>
          </div>
        </Field>
        {receipts.length ? <div><div className="ldb-h3">拉取回执</div><div className="ldb-stack" style={{ gap: 6 }}>{receipts.map((r, i) => <div key={i} className={`ldb-alert ${r.ok ? 'success' : 'error'}`}><Icon name={r.ok ? 'check' : 'alert'} size={15} /><span style={{ flex: 1 }}><b>{r.line}</b>：{r.ok ? `已创建数据集“${r.datasetName}”并提交接手任务（${r.jobId}）` : r.error}</span></div>)}</div></div> : null}
        {receipts.some(r => r.ok) ? <div><Button size="sm" icon="clock" onClick={() => { onClose(); onOpenTasks(); }}>去任务页查看接手进度</Button></div> : null}
      </div>
    </Modal>
  );
}

/* ================================== 创建数据集 ================================== */

function CreateDatasetModal({ spaceId, notify, onClose, onCreated }: { spaceId: string; notify: Notify; onClose: () => void; onCreated: (ds: any) => void }) {
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [type, setType] = React.useState('file');
  const [tags, setTags] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const submit = async () => {
    if (!name.trim()) { setErr('请填写数据集名称'); return; }
    setBusy(true); setErr('');
    try { const ds = await call('dataset.create', { spaceId, name: name.trim(), description: description.trim(), type, tags }); notify(`数据集“${ds.name}”已创建`); onCreated(ds); onClose(); }
    catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="创建数据集" onClose={onClose} width={600}
      footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" icon="plus" loading={busy} onClick={submit}>创建数据集</Button></>}>
      <div className="ldb-stack">
        {err ? <div className="ldb-alert error">{err}</div> : null}
        <div className="ldb-choice-grid">
          <button type="button" className={`ldb-choice ${type === 'file' ? 'active' : ''}`} onClick={() => setType('file')}><span className="ldb-avatar"><Icon name="file" size={16} /></span><span><span className="ldb-choice-title">文件数据集</span><span className="ldb-choice-desc" style={{ display: 'block' }}>存放文档、图片、音视频、CSV 等文件；上传后自动同步给绑定的知识库</span></span></button>
          <button type="button" className={`ldb-choice ${type === 'table' ? 'active' : ''}`} onClick={() => setType('table')}><span className="ldb-avatar green"><Icon name="table" size={16} /></span><span><span className="ldb-choice-title">表格数据集</span><span className="ldb-choice-desc" style={{ display: 'block' }}>导入 CSV / XLSX 或从数据库 MCP 接手，支持自然语言问数与只读 SQL</span></span></button>
        </div>
        <Field label="数据集名称" required hint={`${name.length}/60`}><input className="ldb-input" maxLength={60} value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label="描述（可选）"><textarea className="ldb-textarea" rows={2} value={description} onChange={e => setDescription(e.target.value)} /></Field>
        <Field label="标签（可选）"><TagsInput value={tags} onChange={setTags} /></Field>
      </div>
    </Modal>
  );
}

/* ================================== 数据集列表 ================================== */

export function DatasetList({ spaceId, notify, ask, onOpen, onOpenTasks, refreshKey }: { spaceId: string; notify: Notify; ask: Ask; onOpen: (id: string) => void; onOpenTasks: () => void; refreshKey: number }) {
  const [q, setQ] = React.useState('');
  const [type, setType] = React.useState('all');
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(20);
  const [data, setData] = React.useState<any>(null);
  const [counts, setCounts] = React.useState({ all: 0, file: 0, table: 0 });
  const [loading, setLoading] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [pullOpen, setPullOpen] = React.useState(false);
  const [err, setErr] = React.useState('');
  const [tick, setTick] = React.useState(0);
  const load = useReader(async () => {
    const res=await call('dataset.list', { spaceId, type: type === 'all' ? undefined : type, q, page, pageSize });
    if (res.counts) return res;
    // A still-running older host has no per-type counts. Reuse the visible count.
    const [all,file,table]=await Promise.all(['all','file','table'].map(async key=>key===type?res.total:
      (await call('dataset.list',{spaceId,q,type:key==='all'?undefined:key,pageSize:1})).total));
    return {...res,counts:{all,file,table}};
  }, res=>{ setData(res); setCounts(res.counts); setErr(''); },
  e=>setErr(errorText(e)),setLoading,[spaceId,type,q,page,pageSize]);
  React.useEffect(() => {
    if (!q) { void load(); return; }
    const t = setTimeout(() => void load(), 150); return () => clearTimeout(t);
  }, [load, refreshKey, tick]);
  React.useEffect(() => { setPage(1); }, [spaceId, type, q]);
  const hasPending = !!data?.items?.some((d: any) => d.status === 'pending');
  useVisibleRefresh(hasPending,2500,()=>load(true));

  const remove = async (ds: any) => {
    const ok = await ask({ title: '删除数据集', message: <>确定删除数据集“<b>{ds.name}</b>”吗？其中的文件、表格与切片会一并删除，且不可恢复。</>, danger: true, confirmText: '删除数据集' });
    if (!ok) return;
    try { await call('dataset.delete', { id: ds.id }); notify('数据集已删除'); setTick(t => t + 1); }
    catch (e) { notify(errorText(e), 'error'); }
  };
  return (
    <div>
      <div className="ldb-toolbar">
        <div className="ldb-pills">
          {[{ key: 'all', label: '全部' }, { key: 'file', label: '文件' }, { key: 'table', label: '表格' }].map(p => <button key={p.key} type="button" className={`ldb-pill ${type === p.key ? 'active' : ''}`} onClick={() => setType(p.key)}>{p.label}<span className="n">{(counts as any)[p.key]}</span></button>)}
        </div>
        <span className="ldb-spacer" />
        <div className="ldb-search"><span className="ldb-search-icon"><Icon name="search" size={15} /></span><input className="ldb-input" value={q} onChange={e => setQ(e.target.value)} placeholder="搜索数据集" /></div>
        <IconButton icon="refresh" title="刷新" onClick={() => setTick(t => t + 1)} />
        <Button icon="download" onClick={() => setPullOpen(true)}>拉取</Button>
        <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>创建数据集</Button>
      </div>
      {err ? <div className="ldb-alert error" style={{ marginBottom: 10 }}><Icon name="alert" size={15} /><span>{err}</span></div> : null}
      {loading && !data ? <div className="ldb-row" style={{ padding: 40, justifyContent: 'center' }}><Spinner /><span className="ldb-secondary">加载数据集…</span></div> : data?.items?.length ? (
        <>
          <div className="ldb-table-wrap"><table className="ldb-table">
            <thead><tr><th>数据集名称</th><th>类型</th><th>包含内容</th><th>绑定知识库</th><th>状态</th><th>更新时间</th><th style={{ textAlign: 'right' }}>操作</th></tr></thead>
            <tbody>{data.items.map((d: any) => (
              <tr key={d.id}>
                <td style={{ maxWidth: 360 }}><div className="ldb-name-cell"><span className={`ldb-avatar ${typeTone(d.type)}`}><Icon name={typeIcon(d.type)} size={16} /></span><div style={{ minWidth: 0 }}><div className="ldb-name ldb-ellipsis" title={d.name}><button type="button" className="ldb-btn link" style={{ fontWeight: 600, color: 'inherit', fontSize: 14, padding: 0 }} onClick={() => onOpen(d.id)}>{d.name}</button></div>{d.description ? <div className="ldb-desc">{d.description}</div> : null}<div className="ldb-row wrap" style={{ gap: 4, marginTop: 4 }}>{d.tags?.slice(0, 4).map((t: string) => <span key={t} className="ldb-badge accent">{t}</span>)}{d.autoSync ? <span className="ldb-badge green"><Icon name="refresh" size={11} />持续同步</span> : null}</div></div></div></td>
                <td><span className="ldb-badge outline">{TYPE_LABEL[d.type]}</span></td>
                <td className="ldb-small ldb-secondary">{d.type === 'table' ? <>{d.counts.tables} 张表 · {fmtNumber(d.counts.rows)} 行</> : <>{d.counts.files} 个文件 · {fmtBytes(d.counts.bytes)}</>}</td>
                <td>{d.kbRefs?.length ? <div className="ldb-row wrap" style={{ gap: 4 }}>{d.kbRefs.slice(0, 3).map((k: any) => <span key={k.id} className="ldb-badge accent">{k.name}</span>)}</div> : <span className="ldb-muted">未被引用</span>}</td>
                <td><StatusBadge status={d.status} label={d.type === 'table' ? (d.counts.tables ? '可查询' : '空') : d.status === 'ready' ? '已就绪' : d.status === 'pending' ? `${d.counts.pending} 待索引` : '部分失败'} /></td>
                <td className="ldb-small ldb-secondary ldb-nowrap">{fmtTime(d.updatedAt)}</td>
                <td><div className="actions"><Button size="xs" onClick={() => onOpen(d.id)}>打开</Button><IconButton icon="trash" title="删除数据集" danger onClick={() => void remove(d)} /></div></td>
              </tr>
            ))}</tbody>
          </table></div>
          <Pagination page={page} pageSize={pageSize} total={data.total} onChange={setPage} onPageSize={n => { setPageSize(n); setPage(1); }} />
        </>
      ) : (
        <Empty icon="folder" title={q || type !== 'all' ? '没有匹配的数据集' : '还没有数据集'} action={<div className="ldb-row"><Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>创建数据集</Button><Button icon="download" onClick={() => setPullOpen(true)}>从 MCP 拉取</Button></div>} />
      )}
      {createOpen ? <CreateDatasetModal spaceId={spaceId} notify={notify} onClose={() => setCreateOpen(false)} onCreated={ds => { setTick(t => t + 1); onOpen(ds.id); }} /> : null}
      {pullOpen ? <PullModal spaceId={spaceId} notify={notify} onClose={() => setPullOpen(false)} onDone={() => setTick(t => t + 1)} onOpenTasks={onOpenTasks} /> : null}
    </div>
  );
}

/* ================================== 数据集详情 ================================== */

export function DatasetDetail({ datasetId, notify, ask, onBack, onOpenKb }: { datasetId: string; notify: Notify; ask: Ask; onBack: () => void; onOpenKb: (kbId: string) => void }) {
  const [ds, setDs] = React.useState<any>(null);
  const [tab, setTab] = React.useState('data');
  const [err, setErr] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const load = useReader(()=>call('dataset.get',{id:datasetId}),res=>{setDs(res);setErr('');},
    e=>setErr(errorText(e)),setLoading,[datasetId]);
  React.useEffect(() => { setDs(null); setTab('data'); void load(); }, [load]);
  useVisibleRefresh(ds?.status==='pending',2500,()=>load(true));
  if (loading && !ds) return <div className="ldb-row" style={{ padding: 60, justifyContent: 'center' }}><Spinner size={20} /><span className="ldb-secondary">加载数据集…</span></div>;
  if (err && !ds) return <div><Button icon="arrowLeft" onClick={onBack}>返回数据集</Button><div className="ldb-alert error" style={{ marginTop: 14 }}>{err}</div></div>;
  if (!ds) return null;
  return (
    <div>
      <div className="ldb-kb-hero">
        <button type="button" className="ldb-back" onClick={onBack} title="返回数据集列表"><Icon name="arrowLeft" size={19} /></button>
        <span className={`ldb-avatar ${typeTone(ds.type)}`} style={{ width: 42, height: 42, borderRadius: 12 }}><Icon name={typeIcon(ds.type)} size={20} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="ldb-row wrap" style={{ gap: 8 }}>
            <h1 className="ldb-title" style={{ fontSize: 21 }}>{ds.name}</h1>
            <span className="ldb-badge outline">{TYPE_LABEL[ds.type]}数据集</span>
            <StatusBadge status={ds.status} label={ds.type === 'table' ? (ds.tables.length ? '可查询' : '空') : ds.status === 'ready' ? '已就绪' : ds.status === 'pending' ? `${ds.counts.pending} 个待索引` : '部分失败'} />
            {ds.autoSync ? <span className="ldb-badge green"><Icon name="refresh" size={11} />持续同步</span> : null}
            {ds.tags?.map((t: string) => <span key={t} className="ldb-badge accent">{t}</span>)}
          </div>
          {ds.description ? <div className="ldb-subtitle">{ds.description}</div> : null}
          <div className="ldb-row wrap" style={{ gap: 8, marginTop: 7 }}>
            {ds.type === 'table' ? <span className="ldb-meta-chip">{ds.tables.length} 张表 · {fmtNumber(ds.counts.rows)} 行</span> : <span className="ldb-meta-chip">{ds.counts.files} 个文件 · {fmtBytes(ds.counts.bytes)} · 已索引 {ds.counts.ready}</span>}
            {ds.kbRefs?.length ? ds.kbRefs.map((k: any) => <button key={k.id} type="button" className="ldb-btn xs" onClick={() => onOpenKb(k.id)} title="打开引用的知识库"><Icon name="book" size={12} />{k.name}</button>) : <span className="ldb-meta-chip">尚未被知识库引用</span>}
            <span className="ldb-meta-chip">更新于 {fmtTime(ds.updatedAt)}</span>
          </div>
        </div>
        {ds.type === 'file' ? <Button icon="refresh" onClick={async () => { try { const r = await call('dataset.syncKbs', { datasetId: ds.id, force: false }); notify(r.kbCount ? `已为 ${r.kbCount} 个引用知识库提交同步` : '该数据集尚未被知识库引用', r.kbCount ? 'success' : 'info'); await load(true); } catch (e) { notify(errorText(e), 'error'); } }}>同步知识库</Button> : null}
      </div>
      <div className="ldb-tabs">
        {[{ key: 'data', label: ds.type === 'table' ? '表数据与问数' : '文件与类目' }, { key: 'records', label: '接手与同步记录' }, { key: 'settings', label: '设置' }].map(t => <button key={t.key} type="button" className={`ldb-tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>{t.label}</button>)}
      </div>
      {tab === 'data' ? (ds.type === 'table' ? <TableDatasetData ds={ds} notify={notify} ask={ask} reloadDs={() => load(true)} /> : <FileDatasetData ds={ds} notify={notify} ask={ask} reloadDs={() => load(true)} />) : null}
      {tab === 'records' ? <DatasetRecordsTab ds={ds} /> : null}
      {tab === 'settings' ? <DatasetSettingsTab ds={ds} notify={notify} ask={ask} onSaved={() => load(true)} onDeleted={onBack} /> : null}
    </div>
  );
}

/* ---------------------------------- 文件数据集 ---------------------------------- */

function FileDatasetData({ ds, notify, ask, reloadDs }: { ds: any; notify: Notify; ask: Ask; reloadDs: () => Promise<void> }) {
  const [cat, setCat] = React.useState('all');
  const [uploadCat, setUploadCat] = React.useState('');
  const [newCat, setNewCat] = React.useState('');
  const [showCat, setShowCat] = React.useState(false);
  const [uploading, setUploading] = React.useState('');
  const [previewId, setPreviewId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => { if (cat !== 'all' && cat !== 'none' && !ds.categories.some((c: any) => c.id === cat)) setCat('all'); }, [ds.categories, cat]);
  const assets = ds.assets.filter((a: any) => cat === 'all' ? true : cat === 'none' ? !a.categoryId : a.categoryId === cat);
  const countFor = (key: string) => key === 'all' ? ds.assets.length : key === 'none' ? ds.assets.filter((a: any) => !a.categoryId).length : ds.assets.filter((a: any) => a.categoryId === key).length;

  const addCategory = async () => {
    if (!newCat.trim()) return;
    setBusy(true);
    try { await call('category.create', { datasetId: ds.id, name: newCat.trim() }); setNewCat(''); notify('类目已创建'); await reloadDs(); }
    catch (e) { notify(errorText(e), 'error'); } finally { setBusy(false); }
  };
  const delCategory = async (c: any) => {
    const ok = await ask({ title: '删除类目', message: `删除类目“${c.name}”后，其中文件会变为未分类，不会被删除。`, danger: true, confirmText: '删除类目' });
    if (!ok) return;
    try { await call('category.delete', { id: c.id }); notify('类目已删除'); if (cat === c.id) setCat('all'); await reloadDs(); } catch (e) { notify(errorText(e), 'error'); }
  };
  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = Array.from(files); let done = 0; const errors: string[] = [];
    for (const f of list) {
      setUploading(`正在上传 ${f.name}（${done + 1}/${list.length}）…`);
      try { await uploadFile('asset.upload', ds.id, f, uploadCat ? { categoryId: uploadCat } : {}); done++; } catch (e) { errors.push(`${f.name}：${errorText(e)}`); }
    }
    setUploading('');
    if (inputRef.current) inputRef.current.value = '';
    if (done) {
      try {
        const r = await call('dataset.syncKbs', { datasetId: ds.id, force: false });
        notify(`已上传 ${done} 个文件${r.kbCount ? `，已为 ${r.kbCount} 个知识库提交索引` : ''}${errors.length ? `，${errors.length} 个失败` : ''}`, errors.length ? 'info' : 'success');
      } catch (e) { notify(`上传完成但同步知识库失败：${errorText(e)}`, 'error'); }
    }
    if (errors.length) notify(errors[0], 'error');
    await reloadDs();
  };
  const removeAsset = async (a: any) => {
    const ok = await ask({ title: '删除文件', message: <>确定删除文件“<b>{a.name}</b>”吗？它也会从 {a.kbRefs?.length || 0} 个知识库中移除。</>, danger: true, confirmText: '删除文件' });
    if (!ok) return;
    try { await call('asset.delete', { id: a.id }); notify('文件已删除'); await reloadDs(); } catch (e) { notify(errorText(e), 'error'); }
  };
  const retryAsset = async (a: any) => {
    try { await call('asset.retry', { id: a.id }); const r = await call('dataset.syncKbs', { datasetId: ds.id, force: false }); notify(`已提交“${a.name}”重试解析${r.kbCount ? '并同步知识库' : ''}`); await reloadDs(); } catch (e) { notify(errorText(e), 'error'); }
  };
  return (
    <div className="ldb-dataset-layout">
      <div className="ldb-card ldb-card-pad" style={{ padding: 12 }}>
        <div className="ldb-between" style={{ marginBottom: 8 }}><b style={{ fontSize: 13 }}>类目</b><IconButton icon="plus" title="新建类目" onClick={() => setShowCat(s => !s)} /></div>
        {showCat ? <div className="ldb-row" style={{ marginBottom: 8 }}><input className="ldb-input sm" value={newCat} onChange={e => setNewCat(e.target.value)} placeholder="类目名称" onKeyDown={e => { if (e.key === 'Enter') void addCategory(); }} /><Button size="sm" variant="primary" loading={busy} onClick={addCategory}>添加</Button></div> : null}
        <div className="ldb-cat-list">
          <button type="button" className={`ldb-cat-item ${cat === 'all' ? 'active' : ''}`} onClick={() => setCat('all')}><span className="ldb-row"><Icon name="folder" size={14} />全部文件</span><span className="n">{countFor('all')}</span></button>
          <button type="button" className={`ldb-cat-item ${cat === 'none' ? 'active' : ''}`} onClick={() => setCat('none')}><span className="ldb-row"><Icon name="file" size={14} />未分类</span><span className="n">{countFor('none')}</span></button>
          {ds.categories.map((c: any) => <div key={c.id} className="ldb-row" style={{ gap: 0 }}><button type="button" className={`ldb-cat-item ${cat === c.id ? 'active' : ''}`} onClick={() => setCat(c.id)}><span className="ldb-row ldb-ellipsis"><Icon name="folder" size={14} /><span className="ldb-ellipsis">{c.name}</span></span><span className="n">{countFor(c.id)}</span></button><IconButton icon="trash" title="删除类目" danger className="sm" onClick={() => void delCategory(c)} /></div>)}
        </div>
                {ds.categories.length ? <Select aria-label="上传到类目" className="sm" style={{ marginTop: 4 }} value={uploadCat} onChange={e => setUploadCat(e.target.value)}><option value="">上传到未分类</option>{ds.categories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select> : null}
      </div>
      <div>
        <div className="ldb-toolbar">
          <input ref={inputRef} type="file" multiple className="ldb-hidden" onChange={e => void onFiles(e.target.files)} />
          <Button variant="primary" icon="upload" loading={!!uploading} onClick={() => inputRef.current?.click()}>{cat !== 'all' && cat !== 'none' ? '上传文件到当前类目' : '上传文件'}</Button>
          {uploading ? <span className="ldb-small ldb-secondary">{uploading}</span> : null}
          <span className="ldb-spacer" />
          <span className="ldb-hint">{assets.length} 个文件{ds.kbRefs?.length ? ` · 自动同步到 ${ds.kbRefs.length} 个知识库` : ' · 尚未绑定知识库'}</span>
        </div>
        {!assets.length ? <Empty icon="upload" title={ds.assets.length ? '该类目下没有文件' : '数据集里还没有文件'} action={<Button variant="primary" icon="upload" onClick={() => inputRef.current?.click()}>上传文件</Button>} /> : (
          <div className="ldb-table-wrap"><table className="ldb-table">
            <thead><tr><th>文件</th><th>类目</th><th>状态</th><th className="num">切片</th><th className="num">大小</th><th>更新时间</th><th style={{ textAlign: 'right' }}>操作</th></tr></thead>
            <tbody>{assets.map((a: any) => (
              <tr key={a.id}>
                <td style={{ maxWidth: 420 }}><div className="ldb-name-cell"><span className="ldb-avatar gray" style={{ width: 30, height: 30 }}><Icon name={a.kind === 'image' ? 'image' : a.kind === 'audio' || a.kind === 'video' ? 'av' : a.kind === 'table' ? 'table' : 'file'} size={15} /></span><div style={{ minWidth: 0 }}><div className="ldb-name ldb-ellipsis" title={a.name}>{a.name}</div><div className="ldb-hint ldb-ellipsis">{a.description || (a.error ? <span style={{ color: 'var(--danger)' }}>{a.error}</span> : `${a.ext.toUpperCase() || 'FILE'} · ${a.hasText ? `已解析 ${fmtNumber(a.textLength)} 字符` : '待解析'}`)}</div>{a.tags?.length ? <div className="ldb-row wrap" style={{ gap: 4, marginTop: 3 }}>{a.tags.slice(0, 4).map((t: string) => <span key={t} className="ldb-badge accent">{t}</span>)}{a.kbRefs?.map((k: any) => <span key={k.id} className="ldb-meta-chip">{k.name}</span>)}</div> : null}</div></div></td>
                <td className="ldb-small ldb-secondary">{ds.categories.find((c: any) => c.id === a.categoryId)?.name || '未分类'}</td>
                <td><StatusBadge status={a.status === 'ready' ? 'ready' : a.status === 'failed' ? 'failed' : 'pending'} label={a.status === 'ready' ? '已解析' : a.status === 'failed' ? '解析失败' : '待索引'} /></td>
                <td className="num">{a.chunkCount}</td><td className="num ldb-nowrap">{fmtBytes(a.size)}</td><td className="ldb-small ldb-secondary ldb-nowrap">{fmtTime(a.updatedAt)}</td>
                <td><div className="actions"><Button size="xs" onClick={() => setPreviewId(a.id)}>预览</Button>{a.status === 'failed' ? <IconButton icon="play" title="重试解析" onClick={() => void retryAsset(a)} /> : null}<IconButton icon="trash" title="删除文件" danger onClick={() => void removeAsset(a)} /></div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      {previewId ? <AssetPreviewModal assetId={previewId} onClose={() => setPreviewId(null)} notify={notify} /> : null}
    </div>
  );
}

/* ---------------------------------- 表格数据集与问数 ---------------------------------- */

function TableDatasetData({ ds, notify, ask, reloadDs }: { ds: any; notify: Notify; ask: Ask; reloadDs: () => Promise<void> }) {
  const [activeTableId, setActiveTableId] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [preview, setPreview] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(false);
  const [question, setQuestion] = React.useState('');
  const [sqlMode, setSqlMode] = React.useState(false);
  const [sqlInput, setSqlInput] = React.useState('');
  const [qres, setQres] = React.useState<any>(null);
  const [qerr, setQerr] = React.useState('');
  const [qbusy, setQbusy] = React.useState(false);
  const [uploading, setUploading] = React.useState('');
  const [refresh, setRefresh] = React.useState(0);
  const replaceRef = React.useRef<HTMLInputElement>(null);
  const appendRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => { if (activeTableId && !ds.tables.some((t: any) => t.id === activeTableId)) setActiveTableId(''); }, [ds.tables, activeTableId]);
  React.useEffect(() => {
    let alive = true; setLoading(true);
    call('table.preview', { datasetId: ds.id, tableId: activeTableId || undefined, page, pageSize: 50 })
      .then(p => { if (alive) setPreview(p); }).catch(e => { if (alive) notify(errorText(e), 'error'); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [ds.id, ds.updatedAt, activeTableId, page, refresh]);

  const onUpload = async (file: File | undefined, mode: 'replace' | 'append') => {
    if (!file) return;
    setUploading(`正在${mode === 'append' ? '追加' : '替换'}导入 ${file.name}…`);
    try {
      const res = await uploadFile('table.upload', ds.id, file, { mode });
      const totalRows = res.tables.reduce((s: number, t: any) => s + t.rowCount, 0);
      notify(`已导入 ${res.tables.length} 张表、共 ${fmtNumber(totalRows)} 行（${mode === 'append' ? '追加' : '替换'}）${res.kbIds?.length ? '，已刷新数据知识库摘要' : ''}`);
      setActiveTableId(res.tables[0]?.tableId || ''); setPage(1); setQres(null); setQerr('');
      await reloadDs(); setRefresh(x => x + 1);
    } catch (e) { notify(errorText(e), 'error'); }
    finally { setUploading(''); if (replaceRef.current) replaceRef.current.value = ''; if (appendRef.current) appendRef.current.value = ''; }
  };
  const runQuery = async () => {
    setQerr('');
    if (sqlMode) {
      if (!sqlInput.trim()) { setQerr('请输入只读 SELECT 查询'); return; }
    } else if (!question.trim()) { setQerr('请输入问题，例如：按区域统计已完成订单的成交额，降序'); return; }
    setQbusy(true);
    try {
      const res = call('table.query', { datasetId: ds.id, ...(sqlMode ? { sql: sqlInput.trim() } : { question: question.trim() }) });
      setQres(await res);
    } catch (e) { setQerr(errorText(e)); setQres(null); } finally { setQbusy(false); }
  };
  const inputRef = React.useRef<HTMLInputElement>(null);
  void inputRef;

  if (!ds.tables.length) return (
    <div>
      <input ref={replaceRef} type="file" accept=".csv,.tsv,.xlsx" className="ldb-hidden" onChange={e => void onUpload(e.target.files?.[0], 'replace')} />
      <Empty icon="table" title="表格数据集里还没有数据" action={<Button variant="primary" icon="upload" loading={!!uploading} onClick={() => replaceRef.current?.click()}>{uploading || '导入 CSV / XLSX'}</Button>} />
    </div>
  );
  const table = preview?.table;
  const cols = preview?.columns || [];
  return (
    <div className="ldb-stack" style={{ gap: 16 }}>
      <input ref={replaceRef} type="file" accept=".csv,.tsv,.xlsx" className="ldb-hidden" onChange={e => void onUpload(e.target.files?.[0], 'replace')} />
      <input ref={appendRef} type="file" accept=".csv,.tsv,.xlsx" className="ldb-hidden" onChange={e => void onUpload(e.target.files?.[0], 'append')} />

      <div className="ldb-card ldb-card-pad">
        <div className="ldb-between" style={{ marginBottom: 10 }}>
          <div className="ldb-row wrap"><Icon name="zap" size={17} /><b style={{ fontSize: 15 }}>问数</b></div>
          <div className="ldb-row"><Segmented value={sqlMode ? 'sql' : 'nl'} onChange={v => setSqlMode(v === 'sql')} options={[{ value: 'nl', label: '自然语言问数' }, { value: 'sql', label: '只读 SQL' }]} /></div>
        </div>
        {sqlMode ? (
          <div className="ldb-stack" style={{ gap: 8 }}>
            <textarea className="ldb-textarea ldb-mono" rows={3} value={sqlInput} onChange={e => setSqlInput(e.target.value)} placeholder={`SELECT region, SUM(amount) AS total FROM ${table?.sqlName || '数据表'} GROUP BY region ORDER BY total DESC LIMIT 10`} />
            <div className="ldb-row wrap"><Button variant="primary" icon="play" loading={qbusy} onClick={runQuery}>执行只读 SQL</Button><span className="ldb-hint">当前表：<span className="ldb-mono">{table?.sqlName}</span></span></div>
          </div>
        ) : (
          <>
            <div className="ldb-query-bar">
              <div className="ldb-search" style={{ maxWidth: 'none', flex: 1 }}>
                <span className="ldb-search-icon"><Icon name="search" size={15} /></span>
                <input className="ldb-input" value={question} onChange={e => setQuestion(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void runQuery(); }} placeholder="输入问题" />
              </div>
              <Button variant="primary" icon="sparkles" loading={qbusy} onClick={runQuery}>问数</Button>
            </div>
            </>
        )}
        {qerr ? <div className="ldb-alert error" style={{ marginTop: 10 }}><Icon name="alert" size={15} /><span style={{ whiteSpace: 'pre-wrap' }}>{qerr}</span></div> : null}
        {qres ? (
          <div className="ldb-stack" style={{ marginTop: 12, gap: 9 }}>
            <div className="ldb-result-note"><span className="ldb-badge accent">{qres.generated ? '规划生成' : '手动 SQL'}</span><span>{qres.explanation}</span><span className="ldb-hint">· {fmtNumber(qres.rowCount)} 行 · {qres.elapsedMs} ms{qres.truncated ? ' · 结果已截断（最多 500 行）' : ''}</span></div>
            <div className="ldb-row" style={{ alignItems: 'flex-start' }}><div className="ldb-code" style={{ flex: 1 }}>{qres.sql}</div><CopyButton text={qres.sql} label="复制 SQL" size="sm" /></div>
            {qres.rows.length ? <div className="ldb-table-wrap" style={{ maxHeight: 320, overflow: 'auto' }}><table className="ldb-table compact"><thead><tr>{Object.keys(qres.rows[0]).map(k => <th key={k}>{k}</th>)}</tr></thead><tbody>{qres.rows.map((r: any, i: number) => <tr key={i}>{Object.keys(qres.rows[0]).map(k => <td key={k} style={{ maxWidth: 320 }}>{r[k] === null || r[k] === undefined ? <span className="ldb-muted">NULL</span> : typeof r[k] === 'number' ? r[k].toLocaleString('zh-CN') : String(r[k])}</td>)}</tr>)}</tbody></table></div> : <div className="ldb-alert"><Icon name="info" size={15} /><span>查询成功，但没有符合条件的行。</span></div>}
          </div>
        ) : null}
      </div>

      <div className="ldb-card ldb-card-pad">
        <div className="ldb-between" style={{ marginBottom: 10 }}>
          <div className="ldb-row wrap">
            <Icon name="table" size={17} /><b style={{ fontSize: 15 }}>数据预览</b>
            {ds.tables.length > 1 ? <Select aria-label="选择数据表" className="sm" style={{ width: 180 }} value={activeTableId} onChange={e => { setActiveTableId(e.target.value); setPage(1); }}>{ds.tables.map((t: any) => <option key={t.id} value={t.id}>{t.name}（{fmtNumber(t.rowCount)} 行）</option>)}</Select> : <span className="ldb-badge">{table?.name || ds.tables[0].name}</span>}
            {table ? <span className="ldb-meta-chip">v{table.version} · {fmtNumber(table.rowCount)} 行 · {cols.length} 列</span> : null}
          </div>
          <div className="ldb-row wrap"><Button size="sm" icon="upload" loading={!!uploading} onClick={() => replaceRef.current?.click()}>替换导入</Button><Button size="sm" icon="plus" loading={!!uploading} onClick={() => appendRef.current?.click()}>追加导入</Button><Button size="sm" icon="refresh" onClick={async () => { try { const r = await call('dataset.syncKbs', { datasetId: ds.id, force: true }); notify(r.kbCount ? `已为 ${r.kbCount} 个数据知识库刷新表摘要` : '尚未绑定数据知识库（可在数据库页创建“数据”类型知识库）', r.kbCount ? 'success' : 'info'); await reloadDs(); } catch (e) { notify(errorText(e), 'error'); } }}>刷新知识库摘要</Button></div>
        </div>
        {cols.length ? <div className="ldb-row wrap" style={{ gap: 6, marginBottom: 10 }}>{cols.map((c: any) => <span key={c.name} className="ldb-meta-chip" title={`${c.name} · ${c.type}`}><b>{c.name}</b>&nbsp;{c.type}{c.primaryKey ? ' · PK' : ''}</span>)}</div> : null}
        {loading && !preview ? <div className="ldb-row" style={{ padding: 24, justifyContent: 'center' }}><Spinner /></div> : preview && preview.rows?.length ? (
          <>
            <div className="ldb-table-wrap" style={{ maxHeight: 400, overflow: 'auto' }}><table className="ldb-table compact"><thead><tr>{cols.map((c: any) => <th key={c.name}>{c.name}<span className="ldb-hint" style={{ fontWeight: 400, marginLeft: 4 }}>{c.type}</span></th>)}</tr></thead><tbody>{preview.rows.map((r: any, i: number) => <tr key={i}>{cols.map((c: any) => <td key={c.name} style={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={String(r[c.name] ?? '')}>{r[c.name] === null || r[c.name] === undefined ? <span className="ldb-muted">NULL</span> : typeof r[c.name] === 'number' ? r[c.name].toLocaleString('zh-CN') : String(r[c.name])}</td>)}</tr>)}</tbody></table></div>
            <Pagination page={page} pageSize={50} total={preview.total || 0} onChange={setPage} />
          </>
        ) : <Empty icon="table" title="暂无数据行" />}
      </div>
    </div>
  );
}

/* ---------------------------------- 接手与同步记录 Tab ---------------------------------- */

function DatasetRecordsTab({ ds }: { ds: any }) {
  const [data, setData] = React.useState<any>(null);
  const [err, setErr] = React.useState('');
  React.useEffect(() => {
    let alive = true;
    call('mcp.sync.list', { spaceId: ds.spaceId }).then(d => {
      if (!alive) return;
      setData({ records: d.records.filter((r: any) => r.datasetId === ds.id), events: d.events.filter((e: any) => e.datasetId === ds.id) });
    }).catch(e => { if (alive) setErr(errorText(e)); });
    return () => { alive = false; };
  }, [ds.id, ds.spaceId, ds.updatedAt]);
  if (err) return <div className="ldb-alert error">{err}</div>;
  if (!data) return <div className="ldb-row" style={{ padding: 30, justifyContent: 'center' }}><Spinner /></div>;
  const records = data.records; const events = data.events;
  return (
    <div className="ldb-stack" style={{ gap: 14 }}>
      <div className="ldb-card ldb-card-pad">
        <div className="ldb-h2">同步来源（{records.length}）</div>
        {!records.length ? <div className="ldb-hint">暂无同步记录</div> : records.map((r: any) => (
          <div key={r.id} className="ldb-inline-form" style={{ marginBottom: 8 }}>
            <div className="ldb-between"><div className="ldb-row wrap"><b>{r.sourceName}</b><StatusBadge status={r.status} label={SYNC_STATUS_LABEL[r.status]} /><span className="ldb-badge outline">{r.mode === 'sync' ? '持续同步' : '一次性接手'}</span>{r.disconnected ? <span className="ldb-badge gray">已断开 · 本地保留</span> : null}</div><span className="ldb-hint">{r.tableName}</span></div>
            <div className="ldb-row wrap" style={{ gap: 6 }}><span className="ldb-meta-chip">源 {fmtNumber(r.sourceRows)} 行 → 本地 {fmtNumber(r.targetRows)} 行</span><span className="ldb-meta-chip">新增 {r.inserted}</span><span className="ldb-meta-chip">更新 {r.updated}</span><span className="ldb-meta-chip">跳过 {r.skipped}</span><span className="ldb-meta-chip">删除 {r.deleted}</span><span className="ldb-hint">最近成功：{fmtTime(r.lastSuccessAt)}</span></div>
            {r.error ? <div className="ldb-alert error">{r.error}</div> : null}
          </div>
        ))}
      </div>
      <div className="ldb-card ldb-card-pad">
        <div className="ldb-h2">同步与接手事件（{events.length}）</div>
        {!events.length ? <div className="ldb-hint">暂无事件</div> : <div className="ldb-timeline">{events.map((e: any) => (
          <div key={e.id} className="ldb-timeline-item"><span className={`ldb-timeline-dot ${e.status === 'succeeded' ? 'green' : e.status === 'failed' ? 'red' : 'warn'}`} /><div style={{ flex: 1, minWidth: 0 }}><div className="ldb-row wrap" style={{ gap: 6 }}><b>{e.kind === 'takeover' ? '接手' : e.kind === 'disconnect' ? '断开' : '同步'}</b><StatusBadge status={e.status} /><span className="ldb-small ldb-secondary">{e.sourceName}</span><span className="ldb-hint">{fmtTime(e.createdAt)}</span></div><div className="ldb-small ldb-secondary" style={{ marginTop: 2 }}>{e.status === 'succeeded' ? `源 ${fmtNumber(e.sourceRows)} → 本地 ${fmtNumber(e.targetRows)} 行；新增 ${e.inserted} / 更新 ${e.updated} / 跳过 ${e.skipped} / 删除 ${e.deleted}；${e.batches || 0} 批` : (typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail))}</div></div></div>
        ))}</div>}
      </div>
    </div>
  );
}

/* ---------------------------------- 数据集设置 Tab ---------------------------------- */

function DatasetSettingsTab({ ds, notify, ask, onSaved, onDeleted }: { ds: any; notify: Notify; ask: Ask; onSaved: () => Promise<void>; onDeleted: () => void }) {
  const [name, setName] = React.useState(ds.name);
  const [description, setDescription] = React.useState(ds.description || '');
  const [tags, setTags] = React.useState<string[]>(ds.tags || []);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { setName(ds.name); setDescription(ds.description || ''); setTags(ds.tags || []); }, [ds.id, ds.updatedAt]);
  const save = async () => {
    if (!name.trim()) { notify('数据集名称不能为空', 'error'); return; }
    setBusy(true);
    try { await call('dataset.update', { id: ds.id, name: name.trim(), description: description.trim(), tags }); notify('数据集设置已保存'); await onSaved(); }
    catch (e) { notify(errorText(e), 'error'); } finally { setBusy(false); }
  };
  const remove = async () => {
    const ok = await ask({ title: '删除数据集', message: <>确定删除数据集“<b>{ds.name}</b>”吗？其中所有文件、表格与切片都会一并删除，且不可恢复。</>, danger: true, confirmText: '永久删除' });
    if (!ok) return;
    try { await call('dataset.delete', { id: ds.id }); notify('数据集已删除'); onDeleted(); } catch (e) { notify(errorText(e), 'error'); }
  };
  return (
    <div className="ldb-grid" style={{ gridTemplateColumns: 'minmax(0,1.3fr) minmax(0,0.8fr)', alignItems: 'start' }}>
      <div className="ldb-card ldb-card-pad ldb-stack">
        <div className="ldb-h2" style={{ margin: 0 }}>基础设置</div>
        <Field label="数据集名称" required><input className="ldb-input" maxLength={60} value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label="描述"><textarea className="ldb-textarea" rows={3} value={description} onChange={e => setDescription(e.target.value)} /></Field>
        <Field label="标签"><TagsInput value={tags} onChange={setTags} /></Field>
        <div className="ldb-row" style={{ justifyContent: 'flex-end' }}><Button variant="primary" loading={busy} onClick={save}>保存设置</Button></div>
      </div>
      <div className="ldb-stack">
        <div className="ldb-card ldb-card-pad"><div className="ldb-h2">存储信息</div><dl className="ldb-kv"><dt>数据集 ID</dt><dd className="ldb-mono">{ds.id}</dd><dt>类型</dt><dd>{ds.type === 'table' ? '表格数据集' : '文件数据集'}</dd><dt>本地路径</dt><dd className="ldb-mono" style={{ fontSize: 12 }}>{ds.storagePath}</dd><dt>引用知识库</dt><dd>{ds.kbRefs?.length ? ds.kbRefs.map((k: any) => k.name).join('、') : '无'}</dd><dt>创建时间</dt><dd>{fmtTime(ds.createdAt)}</dd></dl></div>
        <div className="ldb-card ldb-card-pad" style={{ borderColor: 'color-mix(in srgb, var(--danger) 30%, var(--border))' }}><div className="ldb-h2" style={{ color: 'var(--danger)' }}>危险操作</div><div className="ldb-small ldb-secondary" style={{ marginBottom: 10 }}>若数据集正被知识库引用，删除会被拒绝；请先解除引用或删除对应知识库。</div><Button variant="danger" icon="trash" onClick={remove}>删除数据集</Button></div>
      </div>
    </div>
  );
}

/* ================================== 任务中心 ================================== */

export function TasksPage({ notify, ask, refreshKey }: { notify: Notify; ask: Ask; refreshKey: number }) {
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(20);
  const [data, setData] = React.useState<any>(null);
  const [err, setErr] = React.useState('');
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [tick, setTick] = React.useState(0);
  const load = useReader(()=>call('job.list',{page,pageSize}),res=>{setData(res);setErr('');},
    (e,silent)=>{if (!silent) setErr(errorText(e));},undefined,[page,pageSize]);
  React.useEffect(() => { void load(); }, [load, refreshKey, tick]);
  useVisibleRefresh(!!data?.active,1800,()=>load(true));
  const cancel = async (job: any) => { try { await call('job.cancel', { id: job.id }); notify('已提交取消请求'); await load(); } catch (e) { notify(errorText(e), 'error'); } };
  const retry = async (job: any) => {
    try {
      const res = await call('job.retry', { id: job.id });
      const list = await call('job.list', { page: 1, pageSize: 1 });
      const created = list.items.find((j: any) => j.id === res.jobId);
      if (created?.type === 'takeover' && created.payload?.policy === 'skip') { /* noop */ }
      notify(`已重新排队：${job.title}（${res.jobId.slice(0, 12)}…）`); setPage(1); setTick(t => t + 1); await load();
    } catch (e) { notify(errorText(e), 'error'); }
  };
  const typeLabel: Record<string, string> = { index: '知识库索引', takeover: 'MCP 接手 / 同步', pull: '数据集拉取' };
  return (
    <div>
      <div className="ldb-toolbar"><span className={`ldb-badge ${data?.active ? 'accent' : 'gray'}`}>运行中 / 排队中：{data?.active ?? 0}</span><span className="ldb-spacer" /><IconButton icon="refresh" title="刷新" onClick={() => setTick(t => t + 1)} /></div>
      {err ? <div className="ldb-alert error"><Icon name="alert" size={15} /><span>{err}</span></div> : null}
      {!data ? <div className="ldb-row" style={{ padding: 36, justifyContent: 'center' }}><Spinner /></div> : !data.items.length ? <Empty icon="clock" title="还没有任务" /> : (
        <>
          <div className="ldb-table-wrap"><table className="ldb-table">
            <thead><tr><th>任务</th><th>类型</th><th style={{ width: 160 }}>进度</th><th>状态</th><th>创建 / 结束</th><th style={{ textAlign: 'right' }}>操作</th></tr></thead>
            <tbody>{data.items.map((job: any) => (
              <React.Fragment key={job.id}>
                <tr>
                  <td style={{ maxWidth: 360 }}><div className="ldb-name ldb-ellipsis" title={job.title}>{job.title}</div><div className="ldb-hint ldb-ellipsis">{job.error ? <span style={{ color: 'var(--danger)' }}>{job.error}</span> : job.message}</div></td>
                  <td><span className="ldb-badge outline">{typeLabel[job.type] || job.type}</span></td>
                  <td><ProgressBar value={job.progress} tone={job.status === 'failed' ? 'red' : job.status === 'succeeded' ? 'green' : 'accent'} /><div className="ldb-hint" style={{ marginTop: 3 }}>{Math.round((job.progress || 0) * 100)}%</div></td>
                  <td><StatusBadge status={job.status} label={JOB_STATUS_LABEL[job.status]} /></td>
                  <td className="ldb-small ldb-secondary ldb-nowrap">{fmtTime(job.createdAt)}<div className="ldb-hint">{job.finishedAt ? fmtTime(job.finishedAt) : '—'}</div></td>
                  <td><div className="actions">{Object.keys(job.result || {}).length || job.error ? <Button size="xs" variant="ghost" onClick={() => setExpanded(expanded === job.id ? null : job.id)}>{expanded === job.id ? '收起' : '结果'}</Button> : null}{job.status === 'queued' || job.status === 'running' ? <Button size="xs" variant="ghost" icon="close" onClick={() => void cancel(job)}>取消</Button> : null}{job.status === 'failed' || job.status === 'cancelled' ? <Button size="xs" icon="refresh" onClick={() => void retry(job)}>重试</Button> : null}</div></td>
                </tr>
                {expanded === job.id ? <tr><td colSpan={6} style={{ background: 'var(--layer2)' }}><div className="ldb-stack" style={{ gap: 6 }}>{job.error ? <div className="ldb-alert error">{job.error}</div> : null}<JsonView value={{ id: job.id, payload: job.payload, result: job.result }} maxHeight={260} /></div></td></tr> : null}
              </React.Fragment>
            ))}</tbody>
          </table></div>
          <Pagination page={page} pageSize={pageSize} total={data.total} onChange={setPage} onPageSize={n => { setPageSize(n); setPage(1); }} />
        </>
      )}
    </div>
  );
}

/* ================================== 空间与系统弹窗 ================================== */

function SpaceModal({ boot, spaceId, onSwitch, onChanged, notify, ask, onClose }: { boot: any; spaceId: string; onSwitch: (id: string) => void; onChanged: () => Promise<void>; notify: Notify; ask: Ask; onClose: () => void }) {
  const [name, setName] = React.useState('');
  const [desc, setDesc] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const add = async () => {
    if (!name.trim()) { notify('请输入空间名称', 'error'); return; }
    setBusy(true);
    try { const sp = await call('space.create', { name: name.trim(), description: desc.trim() }); setName(''); setDesc(''); notify(`业务空间“${sp.name}”已创建`); await onChanged(); onSwitch(sp.id); }
    catch (e) { notify(errorText(e), 'error'); } finally { setBusy(false); }
  };
  const remove = async (sp: any) => {
    const ok = await ask({ title: '删除业务空间', message: <>确定删除业务空间“<b>{sp.name}</b>”吗？其中所有知识库、数据集、文件与切片都会被永久删除，无法恢复。</>, danger: true, confirmText: '永久删除空间' });
    if (!ok) return;
    try { await call('space.delete', { id: sp.id }); notify('业务空间已删除'); if (spaceId === sp.id) onSwitch('default'); await onChanged(); } catch (e) { notify(errorText(e), 'error'); }
  };
  return (
    <Modal title="业务空间" onClose={onClose} width={620} footer={<Button onClick={onClose}>完成</Button>}>
      <div className="ldb-stack">
        <div className="ldb-stack" style={{ gap: 8 }}>
          {boot.spaces.map((sp: any) => (
            <div key={sp.id} className={`ldb-plan-item ${spaceId === sp.id ? 'active' : ''}`} onClick={() => onSwitch(sp.id)}>
              <span className="ldb-avatar" style={{ width: 30, height: 30 }}><Icon name="database" size={15} /></span>
              <div style={{ flex: 1, minWidth: 0 }}><div className="ldb-row wrap"><b>{sp.name}</b>{sp.id === 'default' ? <span className="ldb-badge">默认</span> : null}{spaceId === sp.id ? <span className="ldb-badge accent">当前使用</span> : null}</div><div className="ldb-hint">{sp.kbCount} 个知识库 · {sp.datasetCount} 个数据集</div></div>
              {sp.id !== 'default' ? <IconButton icon="trash" title="删除空间" danger onClick={e => { e.stopPropagation(); void remove(sp); }} /> : null}
            </div>
          ))}
        </div>
        <div className="ldb-inline-form">
          <b style={{ fontSize: 13 }}>新建业务空间</b>
          <div className="ldb-row wrap"><input className="ldb-input sm" style={{ flex: 1, minWidth: 140 }} value={name} onChange={e => setName(e.target.value)} placeholder="空间名称" /><input className="ldb-input sm" style={{ flex: 2, minWidth: 200 }} value={desc} onChange={e => setDesc(e.target.value)} placeholder="描述（可选）" /><Button size="sm" variant="primary" icon="plus" loading={busy} onClick={add}>创建</Button></div>
        </div>
      </div>
    </Modal>
  );
}

function SystemModal({ notify, onClose }: { notify: Notify; onClose: () => void }) {
  const [info, setInfo] = React.useState<any>(null);
  const [backups, setBackups] = React.useState<any[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const load = React.useCallback(async () => {
    try { const [i, b] = await Promise.all([call('system.info'), call('system.backups')]); setInfo(i); setBackups(b.items || []); setErr(''); }
    catch (e) { setErr(errorText(e)); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  const backup = async () => {
    setBusy(true);
    try { const m = await call('system.backup'); notify(`备份已生成：${m.id}（含数据库与 spaces 文件）`); await load(); }
    catch (e) { notify(errorText(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title="备份与存储信息" onClose={onClose} width={680}
      footer={<><Button variant="primary" icon="download" loading={busy} onClick={backup}>立即创建完整备份</Button><Button onClick={onClose}>关闭</Button></>}>
      {err ? <div className="ldb-alert error">{err}</div> : !info ? <div className="ldb-row" style={{ padding: 26, justifyContent: 'center' }}><Spinner /></div> : (
        <div className="ldb-stack">
          <div className="ldb-card ldb-card-pad" style={{ background: 'var(--layer2)' }}>
            <dl className="ldb-kv">
              <dt>数据目录</dt><dd className="ldb-mono" style={{ wordBreak: 'break-all' }}>{info.dataDir}</dd>
              <dt>数据库文件</dt><dd className="ldb-mono">{fmtBytes(info.dbBytes)} · 源文件 {info.blobFiles} 个 / {fmtBytes(info.blobBytes)}</dd>
              <dt>插件版本</dt><dd>{info.version}</dd>
              <dt>运行环境</dt><dd>Node {info.node} · SQLite {info.sqlite} · {info.platform}/{info.arch}</dd>
              <dt>向量模型</dt><dd>{info.embeddingModel}</dd>
              <dt>内容统计</dt><dd>{info.counts.spaces} 个空间 · {info.counts.knowledgeBases} 个知识库 · {info.counts.datasets} 个数据集 · {info.counts.chunks} 个切片 · {info.counts.tables} 张表</dd>
            </dl>
          </div>
          <div><div className="ldb-h3">已有备份（{backups.length}）</div>{!backups.length ? <div className="ldb-hint">暂无备份</div> : <div className="ldb-stack" style={{ gap: 6 }}>{backups.map(b => <div key={b.id} className="ldb-row" style={{ background: 'var(--layer2)', padding: '8px 10px', borderRadius: 8 }}><Icon name="shield" size={16} /><div style={{ flex: 1, minWidth: 0 }}><div className="ldb-small"><b>{b.id}</b></div><div className="ldb-hint">{fmtTime(b.createdAt)} · v{b.version} · 数据库 + spaces/</div></div><CopyButton text={`${info.dataDir}\\backups\\${b.id}`} label="复制路径" size="xs" /></div>)}</div>}</div>
        </div>
      )}
    </Modal>
  );
}

/* ================================== 数据库主应用 ================================== */

function routeTab(route: PendingRoute | undefined): 'kb' | 'dataset' | 'task' | 'mcp' | null {
  if (!route) return null;
  if (route.view === 'kb') return 'kb';
  if (route.view === 'dataset') return 'dataset';
  if (route.view === 'task') return 'task';
  if (route.view === 'mcp-tab') return 'mcp';
  if (route.view === 'db-tab' && (route.tab === 'kb' || route.tab === 'dataset' || route.tab === 'task' || route.tab === 'mcp')) return route.tab;
  return null;
}

export function DatabaseApp({ initialRoute, embeddedView }: { initialRoute?: PendingRoute; embeddedView?: 'kb' | 'dataset' | 'task' | 'mcp' }) {
  const { notify, host } = useToasts();
  const { ask, confirmElement } = useConfirm();
  const [boot, setBoot] = React.useState<any>(null);
  const [spaceId, setSpaceId] = React.useState<string>(() => { try { return localStorage.getItem('dsh-localdb-space') || 'default'; } catch { return 'default'; } });
  const [tab, setTab] = React.useState<'kb' | 'dataset' | 'task' | 'mcp'>(() => embeddedView ?? routeTab(initialRoute) ?? 'kb');
  const [kbId, setKbId] = React.useState<string | null>(null);
  const [datasetId, setDatasetId] = React.useState<string | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [activeJobs, setActiveJobs] = React.useState(0);
  const [bootErr, setBootErr] = React.useState('');
  const [spaceOpen, setSpaceOpen] = React.useState(false);
  const [systemOpen, setSystemOpen] = React.useState(false);

  const loadBoot = React.useCallback(async () => {
    try {
      const b = await call('bootstrap');
      setBoot(b);
      setActiveJobs(b.activeJobs || 0);
      setBootErr('');
      setSpaceId(prev => {
        if (b.spaces.some((s: any) => s.id === prev)) return prev;
        const next = b.defaultSpaceId || b.spaces[0]?.id || 'default';
        try { localStorage.setItem('dsh-localdb-space', next); } catch { /* ignore */ }
        return next;
      });
    } catch (e) { setBootErr(errorText(e)); }
  }, []);
  React.useEffect(() => { void loadBoot(); }, [loadBoot]);
  const readActive = useReader(()=>call('job.list',{activeOnly:true,countOnly:true,pageSize:1}),
    result=>setActiveJobs(result.active||0),()=>{},undefined,[]);
  // The embedded layout has no local task badge. Its task page refreshes itself.
  useVisibleRefresh(!embeddedView,4000,()=>readActive(true));

  const applyRoute = React.useCallback((route: PendingRoute) => {
    if (!route) return;
    if (route.view === 'kb') { setKbId(route.id || null); setDatasetId(null); setTab('kb'); }
    else if (route.view === 'dataset') { setDatasetId(route.id || null); setKbId(null); setTab('dataset'); }
    else if (route.view === 'task') { setKbId(null); setDatasetId(null); setTab('task'); }
    else if (route.view === 'mcp-tab') {
      setKbId(null); setDatasetId(null); setTab('mcp');
      if (route.tab) { const sub = route.tab; window.setTimeout(() => { try { window.dispatchEvent(new CustomEvent('dsh-localdb:mcp-tab', { detail: sub })); } catch { /* ignore */ } }, 0); }
    }
    else if (route.view === 'db-tab' && (route.tab === 'kb' || route.tab === 'dataset' || route.tab === 'task' || route.tab === 'mcp')) { setKbId(null); setDatasetId(null); setTab(route.tab); }
  }, []);
  React.useEffect(() => {
    const route = initialRoute ?? takePendingRoute();
    if (initialRoute) takePendingRoute();
    applyRoute(route);
    const onRoute = () => applyRoute(takePendingRoute());
    window.addEventListener('dsh-localdb:route', onRoute as EventListener);
    return () => window.removeEventListener('dsh-localdb:route', onRoute as EventListener);
  }, [applyRoute, initialRoute]);

  const switchSpace = (id: string) => {
    setSpaceId(id); try { localStorage.setItem('dsh-localdb-space', id); } catch { /* ignore */ }
    setKbId(null); setDatasetId(null); setRefreshKey(k => k + 1);
  };
  const openKb = (id: string) => { setKbId(id); setDatasetId(null); };
  const openDataset = (id: string) => { setDatasetId(id); setKbId(null); };
  const selectMainTab = (next: 'kb' | 'dataset' | 'task' | 'mcp') => {
    setKbId(null); setDatasetId(null);
    if (embedded) {
      // 皮肤内嵌时让宿主导航同步页面与侧栏高亮：知识库 ↔ localdb-kb，数据集 ↔ localdb-dataset，任务 ↔ localdb-task，MCP ↔ localdb-mcp。
      if (next === 'kb') { navigateDatabase({ view: 'kb' }); return; }
      if (next === 'dataset') { navigateDatabase({ view: 'dataset' }); return; }
      if (next === 'task') { navigateDatabase({ view: 'task' }); return; }
      navigateDatabase({ view: 'mcp-tab', tab: 'connections' });
      return;
    }
    setTab(next);
  };
  const embedded = !!embeddedView;
  const mainNav: { key: 'kb' | 'dataset' | 'task' | 'mcp'; label: string; icon: IconName }[] = [
    { key: 'kb', label: '知识库', icon: 'book' },
    { key: 'dataset', label: '数据集', icon: 'folder' },
    { key: 'mcp', label: 'MCP', icon: 'mcp' },
    { key: 'task', label: '任务', icon: 'clock' },
  ];
  const viewTitle = tab === 'kb' ? '知识库' : tab === 'dataset' ? '数据集' : tab === 'task' ? '任务' : 'MCP';
  const viewIcon = tab === 'kb' ? 'book' : tab === 'dataset' ? 'folder' : tab === 'task' ? 'clock' : 'mcp';

  return (
    <div className={`ldb-root${embedded ? ' ldb-embedded' : ''}`}>
      <div className={`ldb-frame${embedded ? '' : ' has-sidenav'}`}>
        {!embedded ? <aside className="ldb-sidenav" aria-label="数据库导航">
          <div className="ldb-sidenav-head">本地数据库</div>
          <nav className="ldb-sidenav-nav">
            {mainNav.map(item => <button key={item.key} type="button" className={`ldb-sidenav-item ${tab === item.key ? 'active' : ''}`} aria-current={tab === item.key ? 'page' : undefined} onClick={() => selectMainTab(item.key)}><Icon name={item.icon} size={16} /><span>{item.label}</span>{item.key === 'task' && activeJobs ? <span className="count">{activeJobs}</span> : null}</button>)}
          </nav>
        </aside> : null}
        <div className="ldb-shell">
          {bootErr ? <div className="ldb-alert error" style={{ marginBottom: 14 }}><Icon name="alert" size={16} /><span style={{ flex: 1 }}>{bootErr}</span><Button size="sm" onClick={() => void loadBoot()}>重试</Button></div> : null}
          {kbId ? <KbDetail kbId={kbId} notify={notify} ask={ask} onBack={() => { setKbId(null); setRefreshKey(k => k + 1); }} onOpenKb={openKb} refreshKey={refreshKey} /> : datasetId ? <DatasetDetail datasetId={datasetId} notify={notify} ask={ask} onBack={() => { setDatasetId(null); setRefreshKey(k => k + 1); }} onOpenKb={openKb} /> : (
            <>
              <div className="ldb-header">
                <div>
                  <h1 className="ldb-title"><span className={`ldb-avatar${tab === 'mcp' ? ' purple' : ''}`} style={{ width: 34, height: 34, borderRadius: 10 }}><Icon name={viewIcon} size={18} /></span>{viewTitle}</h1>
                </div>
                <div className="ldb-header-actions">
                  {tab === 'mcp' ? <Button size="sm" icon="database" onClick={() => navigateDatabase({ view: 'db-tab', tab: 'dataset' })}>去数据集</Button> : null}
                  <div className="ldb-row" style={{ gap: 4 }} title="切换业务空间">
                    <Icon name="layers" size={15} /><Select aria-label="当前业务空间" className="sm" style={{ width: 164 }} value={spaceId} onChange={e => switchSpace(e.target.value)}>{boot?.spaces?.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
                  </div>
                  <Button size="sm" icon="plus" onClick={() => setSpaceOpen(true)}>空间</Button>
                  <Button size="sm" icon="shield" onClick={() => setSystemOpen(true)}>备份与信息</Button>
                  <IconButton icon="refresh" title="刷新" onClick={() => { void loadBoot(); setRefreshKey(k => k + 1); }} />
                </div>
              </div>
              {tab === 'kb' ? <KbList spaceId={spaceId} notify={notify} ask={ask} onOpen={openKb} refreshKey={refreshKey} /> : null}
              {tab === 'dataset' ? <DatasetList spaceId={spaceId} notify={notify} ask={ask} onOpen={openDataset} onOpenTasks={() => selectMainTab('task')} refreshKey={refreshKey} /> : null}
              {tab === 'task' ? <TasksPage notify={notify} ask={ask} refreshKey={refreshKey} /> : null}
              {tab === 'mcp' ? <McpPanel spaceId={spaceId} refreshKey={refreshKey} notify={notify} ask={ask} /> : null}
            </>
          )}
        </div>
      </div>
      {spaceOpen && boot ? <SpaceModal boot={boot} spaceId={spaceId} onSwitch={(id) => { switchSpace(id); setSpaceOpen(false); }} onChanged={loadBoot} notify={notify} ask={ask} onClose={() => setSpaceOpen(false)} /> : null}
      {systemOpen ? <SystemModal notify={notify} onClose={() => setSystemOpen(false)} /> : null}
      {confirmElement}
      {host}
    </div>
  );
}
