import * as React from 'react';
import { useReader, useVisibleRefresh } from './refresh';
import { call, uploadFile, errorText, fmtTime, fmtBytes, fmtNumber, TYPE_LABEL, SCENARIO_LABEL, KB_STATUS_LABEL, JOB_STATUS_LABEL } from './api';
import { Select, Button, Icon, IconButton, Modal, Field, Empty, Pagination, StatusBadge, Segmented, TagsInput, Spinner, ProgressBar, typeIcon, typeTone, CopyButton, JsonView, useConfirm, type Notify, type ConfirmOptions } from './ui';
import { ChunkConfigEditor, DEFAULT_CHUNK, MetadataFieldsEditor, KbSearchPanel, AssetPreviewModal, ChunkEditModal, EvidenceModal, type ChunkCfg, type MetaField } from './kb-parts';

type Ask = (opts: ConfirmOptions) => Promise<boolean>;

const TYPE_CHOICES = [
  { value: 'document', title: '文档知识库', desc: '文档搜索 / 视觉理解 / 极速问答', icon: 'book' as const },
  { value: 'data', title: '数据知识库', desc: '绑定表格数据集，支持自然语言问数', icon: 'table' as const },
  { value: 'image', title: '图片知识库', desc: '按文件名、描述与标签检索图片', icon: 'image' as const },
  { value: 'av', title: '音视频知识库', desc: '按描述 / 转写文本检索音视频', icon: 'av' as const },
];

function scenariosFor(type: string) {
  if (type === 'data') return [{ value: 'data_table', title: '数据查询', desc: '表格摘要进入检索，精确统计交给问数 / 只读 SQL' }];
  if (type === 'image') return [{ value: 'image_qa', title: '图片检索问答', desc: '文件名、描述、标签与元数据文本进入索引（本地不含视觉模型）' }];
  if (type === 'av') return [{ value: 'av_qa', title: '音视频检索问答', desc: '描述文本与字幕内容进入索引（本地不含语音转写）' }];
  return [
    { value: 'basic', title: '文档搜索', desc: '标准检索增强，支持引用与原文溯源' },
    { value: 'vision', title: '视觉理解增强', desc: '预留场景位；图片仍按描述文本索引，不调用视觉模型' },
    { value: 'fast', title: '极速检索', desc: '相同本地索引，适合低延迟高频问答' },
  ];
}

/* ================================== 创建知识库弹窗 ================================== */

export function CreateKbModal({ spaceId, notify, onClose, onCreated }: { spaceId: string; notify: Notify; onClose: () => void; onCreated: (kb: any, jobId?: string) => void }) {
  const [type, setType] = React.useState('document');
  const [scenario, setScenario] = React.useState('basic');
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [datasets, setDatasets] = React.useState<any[]>([]);
  const [datasetId, setDatasetId] = React.useState('');
  const [selectedDs, setSelectedDs] = React.useState<any>(null);
  const [tags, setTags] = React.useState<string[]>([]);
  const [chunkConfig, setChunkConfig] = React.useState<ChunkCfg>({ ...DEFAULT_CHUNK });
  const [alpha, setAlpha] = React.useState(0.62);
  const [topK, setTopK] = React.useState(8);
  const [threshold, setThreshold] = React.useState(0.15);
  const [rerank, setRerank] = React.useState(true);
  const [metaOpen, setMetaOpen] = React.useState(false);
  const [vectorOpen, setVectorOpen] = React.useState(false);
  const [metadataFields, setMetadataFields] = React.useState<MetaField[]>([]);
  const [showNewDs, setShowNewDs] = React.useState(false);
  const [newDsName, setNewDsName] = React.useState('');
  const [newDsDesc, setNewDsDesc] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [creatingDs, setCreatingDs] = React.useState(false);
  const [err, setErr] = React.useState('');

  const dsType = type === 'data' ? 'table' : 'file';
  const loadDatasets = React.useCallback(async (selectId?: string) => {
    try {
      const res = await call('dataset.list', { spaceId, type: dsType, pageSize: 100 });
      setDatasets(res.items);
      if (selectId) setDatasetId(selectId);
      else if (!res.items.some((d: any) => d.id === datasetId)) setDatasetId(res.items[0]?.id || '');
    } catch (e) { setErr(errorText(e)); }
  }, [spaceId, dsType, datasetId]);

  React.useEffect(() => {
    const list = scenariosFor(type);
    if (!list.some(s => s.value === scenario)) setScenario(list[0].value);
    setDatasetId(''); setSelectedDs(null); setShowNewDs(false);
    void loadDatasets('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, spaceId]);

  React.useEffect(() => {
    let alive = true;
    if (!datasetId) { setSelectedDs(null); return; }
    call('dataset.get', { id: datasetId }).then(d => { if (alive) setSelectedDs(d); }).catch(() => { if (alive) setSelectedDs(null); });
    return () => { alive = false; };
  }, [datasetId]);

  const createDataset = async () => {
    const nm = newDsName.trim();
    if (!nm) { setErr('请输入数据集名称'); return; }
    setCreatingDs(true); setErr('');
    try {
      const created = await call('dataset.create', { spaceId, name: nm, description: newDsDesc.trim(), type: dsType });
      const res = await call('dataset.list', { spaceId, type: dsType, pageSize: 100 });
      setDatasets(res.items);
      setDatasetId(created.id);
      setShowNewDs(false); setNewDsName(''); setNewDsDesc('');
      notify(`数据集“${created.name}”已创建并选中，继续填写知识库即可`);
    } catch (e) { setErr(errorText(e)); } finally { setCreatingDs(false); }
  };

  const submit = async () => {
    if (!name.trim()) { setErr('请填写知识库名称（1–50 个字符）'); return; }
    if (!description.trim()) { setErr('请填写知识库描述（不能为空）'); return; }
    if (!datasetId) { setErr(dsType === 'table' ? '请先创建或选择一个表格数据集' : '请先创建或选择一个文件数据集'); return; }
    setBusy(true); setErr('');
    try {
      const kb = await call('kb.create', {
        spaceId, name: name.trim(), description: description.trim(), type, scenario, datasetId, tags,
        chunkConfig, vectorConfig: { alpha, topK, threshold, rerank }, metadataFields,
      });
      const hasContent = dsType === 'table' ? (selectedDs?.tables?.length ?? 0) > 0 : (selectedDs?.assets?.length ?? 0) > 0;
      let jobId: string | undefined;
      if (hasContent) {
        const job = await call('kb.reindex', { kbId: kb.id, force: false });
        jobId = job.jobId;
        notify(`知识库“${kb.name}”已创建，正在索引已有内容`);
      } else {
        notify(`知识库“${kb.name}”已创建，接着添加文件或数据即可`);
      }
      onCreated(kb, jobId); onClose();
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };

  const scenarios = scenariosFor(type);
  const estimateBytes = selectedDs ? (selectedDs.counts?.bytes || 0) : 0;
  return (
    <Modal title="创建知识库" onClose={onClose} width={860}
      footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" icon="plus" loading={busy} onClick={submit}>创建知识库</Button></>}>
      <div className="ldb-stack" style={{ gap: 14 }}>
        {err ? <div className="ldb-alert error"><Icon name="alert" size={15} /><span>{err}</span></div> : null}
        <div>
          <div className="ldb-h3">1. 知识库类型</div>
          <div className="ldb-choice-grid four">
            {TYPE_CHOICES.map(c => (
              <button key={c.value} type="button" className={`ldb-choice ${type === c.value ? 'active' : ''}`} onClick={() => setType(c.value)}>
                <span className={`ldb-avatar ${typeTone(c.value)}`}><Icon name={c.icon} size={16} /></span>
                <span><span className="ldb-choice-title">{c.title}</span><span className="ldb-choice-desc" style={{ display: 'block' }}>{c.desc}</span></span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="ldb-h3">2. 场景</div>
          <div className="ldb-choice-grid" style={{ gridTemplateColumns: scenarios.length === 1 ? '1fr' : 'repeat(3, minmax(0,1fr))' }}>
            {scenarios.map(s => (
              <button key={s.value} type="button" className={`ldb-choice ${scenario === s.value ? 'active' : ''}`} onClick={() => setScenario(s.value)}>
                <span><span className="ldb-choice-title">{s.title}</span><span className="ldb-choice-desc" style={{ display: 'block' }}>{s.desc}</span></span>
              </button>
            ))}
          </div>
          {type !== 'document' && type !== 'data' ? <div className="ldb-alert warn" style={{ marginTop: 8 }}><Icon name="info" size={15} /><span>图片、音视频仅按文件名、描述、标签与元数据索引，不含 OCR 与语音转写。</span></div> : null}
        </div>
        <div className="ldb-form-grid">
          <Field label="知识库名称" required hint={`${name.length}/50`}><input className="ldb-input" maxLength={50} value={name} onChange={e => setName(e.target.value)} /></Field>
          <Field label="向量存储路径"><input className="ldb-input ldb-mono" disabled value={`localdb://spaces/${spaceId}/kbs/${name.trim() ? 'pending' : 'new'}`} /></Field>
          <Field label="知识库描述" required className="full" hint={`${description.length}/500`}><textarea className="ldb-textarea" rows={2} maxLength={500} value={description} onChange={e => setDescription(e.target.value)} /></Field>
          <Field label="标签（可选）" className="full"><TagsInput value={tags} onChange={setTags} /></Field>
        </div>
        <div className="ldb-section">
          <div className="ldb-h3">3. 绑定数据集</div>
          <div className="ldb-row wrap">
            <Select aria-label="绑定数据集" style={{ flex: 1, minWidth: 'min(240px, 100%)' }} value={datasetId} onChange={e => setDatasetId(e.target.value)}>
              <option value="">{datasets.length ? `请选择${dsType === 'table' ? '表格' : '文件'}数据集` : `当前空间没有${dsType === 'table' ? '表格' : '文件'}数据集`}</option>
              {datasets.map(d => <option key={d.id} value={d.id}>{d.name}（{d.type === 'table' ? `${d.counts.tables} 张表 / ${fmtNumber(d.counts.rows)} 行` : `${d.counts.files} 个文件`}）</option>)}
            </Select>
            <Button size="sm" icon={showNewDs ? 'close' : 'plus'} onClick={() => setShowNewDs(s => !s)}>{showNewDs ? '取消新建' : '新建数据集'}</Button>
          </div>
          {showNewDs ? (
            <div className="ldb-inline-form" style={{ marginTop: 8 }}>
              <div className="ldb-row wrap">
                <input className="ldb-input sm" style={{ flex: 1, minWidth: 180 }} value={newDsName} onChange={e => setNewDsName(e.target.value)} placeholder="数据集名称" />
                <input className="ldb-input sm" style={{ flex: 2, minWidth: 220 }} value={newDsDesc} onChange={e => setNewDsDesc(e.target.value)} placeholder="数据集描述（可选）" />
                <Button size="sm" variant="primary" loading={creatingDs} onClick={createDataset}>创建并选中</Button>
              </div>
            </div>
          ) : null}
          {selectedDs ? (
            <div className="ldb-row wrap" style={{ marginTop: 8, gap: 8 }}>
              <span className="ldb-badge accent">已绑定：{selectedDs.name}</span>
              {dsType === 'table' ? <span className="ldb-meta-chip">{selectedDs.tables?.length || 0} 张表 · {fmtNumber(selectedDs.counts?.rows)} 行</span> : <span className="ldb-meta-chip">{selectedDs.counts?.files || 0} 个文件 · {selectedDs.counts?.pending || 0} 个待索引</span>}
              <span className="ldb-meta-chip">预计占用 {fmtBytes(estimateBytes)}</span>
              <button type="button" className="ldb-btn link sm" onClick={() => { setShowNewDs(false); void loadDatasets(datasetId); }}><Icon name="refresh" size={13} />刷新数据集</button>
            </div>
          ) : null}</div>
        <div className="ldb-section">
          <button type="button" className="ldb-collapse-head" onClick={() => setVectorOpen(o => !o)}><span className="ldb-row"><Icon name="zap" size={15} />向量检索设置<span className="ldb-hint" style={{ fontWeight: 400 }}>（混合权重 α={alpha.toFixed(2)} · TopK {topK} · 阈值 {threshold}）</span></span><Icon name={vectorOpen ? 'chevronDown' : 'chevronRight'} size={15} /></button>
          {vectorOpen ? (
            <div className="ldb-inline-form" style={{ marginTop: 6 }}>
              <div className="ldb-form-grid">
                <Field label={`关键词 / 向量融合权重 α = ${alpha.toFixed(2)}`}><input className="ldb-range" type="range" min={0.01} max={0.99} step={0.01} value={alpha} onChange={e => setAlpha(Number(e.target.value))} /></Field>
                <div className="ldb-row" style={{ gap: 10 }}>
                  <Field label="默认 TopK"><input className="ldb-input" type="number" min={1} max={50} value={topK} onChange={e => setTopK(Math.max(1, Math.min(50, Number(e.target.value) || 8)))} /></Field>
                  <Field label="默认分数阈值"><input className="ldb-input" type="number" min={0} max={1} step={0.01} value={threshold} onChange={e => setThreshold(Math.max(0, Math.min(1, Number(e.target.value) || 0)))} /></Field>
                </div>
                <div className="full"><label className="ldb-check"><input type="checkbox" checked={rerank} onChange={e => setRerank(e.target.checked)} />启用轻量重排（短语 / 全词命中加权）</label></div>
              </div>
              </div>
          ) : null}
        </div>
        <div className="ldb-section"><ChunkConfigEditor value={chunkConfig} onChange={setChunkConfig} showHeaderRow={type === 'data'} /></div>
        <div className="ldb-section">
          <button type="button" className="ldb-collapse-head" onClick={() => setMetaOpen(o => !o)}><span className="ldb-row"><Icon name="layers" size={15} />元数据字段（可选，{metadataFields.length}/5）</span><Icon name={metaOpen ? 'chevronDown' : 'chevronRight'} size={15} /></button>
          {metaOpen ? <div style={{ marginTop: 6 }}><MetadataFieldsEditor value={metadataFields} onChange={setMetadataFields} /></div> : null}
        </div>
      </div>
    </Modal>
  );
}

/* ================================== 知识库列表 ================================== */

export function KbList({ spaceId, notify, ask, confirmElement, onOpen, refreshKey }: { spaceId: string; notify: Notify; ask: Ask; confirmElement?: React.ReactNode; onOpen: (id: string) => void; refreshKey: number }) {
  const [q, setQ] = React.useState('');
  const [type, setType] = React.useState('all');
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(20);
  const [version, setVersion] = React.useState('all');
  const [data, setData] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(false);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [createOpen, setCreateOpen] = React.useState(false);
    const [err, setErr] = React.useState('');
  const [tick, setTick] = React.useState(0);

  const load = useReader(()=>call('kb.list',{spaceId,type,q,page,pageSize,version}),res=>{setData(res);setErr('');},
    e=>setErr(errorText(e)),setLoading,[spaceId,type,q,page,pageSize,version]);

  React.useEffect(() => {
    setSelected(new Set());
    if (!q) { void load(); return; }
    const t = setTimeout(() => void load(), 150); return () => clearTimeout(t);
  }, [load, refreshKey, tick]);
  React.useEffect(() => { setPage(1); }, [spaceId, type, q, version]);
  const hasActive = !!data?.items?.some((k: any) => k.status === 'pending' || k.status === 'indexing');
  useVisibleRefresh(hasActive,2500,()=>load(true));

  const removeOne = async (kb: any) => {
    const ok = await ask({ title: '删除知识库', message: <>确定删除知识库“<b>{kb.name}</b>”吗？其切片与向量索引会被清除，原数据集和文件不会被删除。</>, danger: true, confirmText: '删除知识库' });
    if (!ok) return;
    try { await call('kb.delete', { id: kb.id }); notify('知识库已删除'); setTick(t => t + 1); } catch (e) { notify(errorText(e), 'error'); }
  };
  const batchDelete = async () => {
    const ids = [...selected]; if (!ids.length) return;
    const ok = await ask({ title: '批量删除知识库', message: `确定删除选中的 ${ids.length} 个知识库吗？切片与索引会清除，数据集保留。`, danger: true, confirmText: '批量删除' });
    if (!ok) return;
    let done = 0; const errors: string[] = [];
    for (const id of ids) { try { await call('kb.delete', { id }); done++; } catch (e) { errors.push(errorText(e)); } }
    setSelected(new Set()); setTick(t => t + 1);
    notify(errors.length ? `已删除 ${done} 个，失败 ${errors.length} 个：${errors[0]}` : `已删除 ${done} 个知识库`, errors.length ? 'error' : 'success');
  };
  const allChecked = !!data?.items?.length && data.items.every((k: any) => selected.has(k.id));
  const toggleAll = () => { const next = new Set(selected); if (allChecked) data.items.forEach((k: any) => next.delete(k.id)); else data.items.forEach((k: any) => next.add(k.id)); setSelected(next); };
  const toggleOne = (id: string) => { const next = new Set(selected); next.has(id) ? next.delete(id) : next.add(id); setSelected(next); };
  const pills = [{ key: 'all', label: '全部' }, { key: 'document', label: '文档' }, { key: 'data', label: '数据' }, { key: 'image', label: '图片' }, { key: 'av', label: '音视频' }];

  return (
    <div>
      <div className="ldb-toolbar">
        <div className="ldb-pills">{pills.map(p => <button key={p.key} type="button" className={`ldb-pill ${type === p.key ? 'active' : ''}`} onClick={() => setType(p.key)}>{p.label}<span className="n">{data?.counts?.[p.key] ?? 0}</span></button>)}</div>
        <span className="ldb-spacer" />
        <div className="ldb-search"><span className="ldb-search-icon"><Icon name="search" size={15} /></span><input className="ldb-input" value={q} onChange={e => setQ(e.target.value)} placeholder="搜索知识库" /></div>
        <Select aria-label="版本筛选" className="sm" style={{ width: 128 }} value={version} onChange={e => setVersion(e.target.value)} title="版本筛选"><option value="all">全部版本</option><option value="latest">当前版本</option></Select>
        <IconButton icon="refresh" title="刷新" onClick={() => setTick(t => t + 1)} />
        <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>创建知识库</Button>
      </div>
      {selected.size ? <div className="ldb-toolbar" style={{ background: 'var(--accent-soft)', padding: '7px 10px', borderRadius: 9 }}><span className="ldb-small">已选择 <b>{selected.size}</b> 项</span><Button size="sm" variant="danger" icon="trash" onClick={batchDelete}>批量删除</Button><Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>取消选择</Button></div> : null}
      {err ? <div className="ldb-alert error" style={{ marginBottom: 10 }}><Icon name="alert" size={15} /><span>{err}</span></div> : null}
      {loading && !data ? <div className="ldb-row" style={{ padding: 40, justifyContent: 'center' }}><Spinner /><span className="ldb-secondary">加载知识库…</span></div> : data?.items?.length ? (
        <>
          <div className="ldb-table-wrap">
            <table className="ldb-table">
              <thead><tr><th style={{ width: 36 }}><input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="全选" /></th><th>知识库名称</th><th>类型 / 场景</th><th>数据来源</th><th className="num">文件数</th><th className="num">切片数</th><th>状态</th><th>更新时间</th><th style={{ textAlign: 'right' }}>操作</th></tr></thead>
              <tbody>{data.items.map((k: any) => (
                <tr key={k.id}>
                  <td><input type="checkbox" checked={selected.has(k.id)} onChange={() => toggleOne(k.id)} aria-label={`选择 ${k.name}`} /></td>
                  <td style={{ maxWidth: 330 }}><div className="ldb-name-cell"><span className={`ldb-avatar ${typeTone(k.type)}`}><Icon name={typeIcon(k.type)} size={16} /></span><div style={{ minWidth: 0 }}><div className="ldb-name ldb-ellipsis" title={k.name}><button type="button" className="ldb-btn link" style={{ fontWeight: 600, color: 'inherit', fontSize: 14, padding: 0 }} onClick={() => onOpen(k.id)}>{k.name}</button></div>{k.description ? <div className="ldb-desc">{k.description}</div> : null}{k.tags?.length ? <div className="ldb-row wrap" style={{ gap: 4, marginTop: 4 }}>{k.tags.slice(0, 3).map((t: string) => <span key={t} className="ldb-badge accent">{t}</span>)}</div> : null}</div></div></td>
                  <td><div className="ldb-row wrap" style={{ gap: 4 }}><span className="ldb-badge outline">{TYPE_LABEL[k.type] || k.type}</span><span className="ldb-badge">{SCENARIO_LABEL[k.scenario] || k.scenario}</span></div></td>
                  <td>{k.dataset ? <div><div className="ldb-small ldb-ellipsis" style={{ maxWidth: 160 }} title={k.dataset.name}>{k.dataset.name}</div><div className="ldb-hint">{k.dataset.type === 'table' ? '表格数据集' : '文件数据集'}</div></div> : <span className="ldb-muted">—</span>}</td>
                  <td className="num">{k.fileCount}</td><td className="num">{fmtNumber(k.chunkCount)}{k.pendingFiles ? <div className="ldb-hint" style={{ color: 'var(--warn)' }}>{k.pendingFiles} 待处理</div> : k.failedFiles ? <div className="ldb-hint" style={{ color: 'var(--danger)' }}>{k.failedFiles} 失败</div> : null}</td>
                  <td><StatusBadge status={k.status} label={KB_STATUS_LABEL[k.status]} /></td>
                  <td className="ldb-nowrap ldb-small ldb-secondary">{fmtTime(k.updatedAt)}</td>
                  <td><div className="actions"><Button size="xs" onClick={() => onOpen(k.id)}>查看</Button><IconButton icon="trash" title="删除知识库" danger onClick={() => removeOne(k)} /></div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Pagination page={page} pageSize={pageSize} total={data.total} onChange={setPage} onPageSize={n => { setPageSize(n); setPage(1); }} />
        </>
      ) : (
        <Empty icon="book" title={q || type !== 'all' ? '没有匹配的知识库' : '还没有知识库'} action={<Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>创建知识库</Button>} />
      )}
      {createOpen ? <CreateKbModal spaceId={spaceId} notify={notify} onClose={() => setCreateOpen(false)} onCreated={(kb) => { setTick(t => t + 1); onOpen(kb.id); }} /> : null}
      {confirmElement}
    </div>
  );
}

/* ================================== 知识库详情 ================================== */

export function KbDetail({ kbId, notify, ask, onBack, onOpenKb, refreshKey }: { kbId: string; notify: Notify; ask: Ask; onBack: () => void; onOpenKb?: (id: string) => void; refreshKey: number }) {
  const [kb, setKb] = React.useState<any>(null);
  const [tab, setTab] = React.useState('docs');
  const [loading, setLoading] = React.useState(true);
  const [err, setErr] = React.useState('');
  const [tick, setTick] = React.useState(0);
  const [reindexing, setReindexing] = React.useState(false);

  const load = useReader(()=>call('kb.get',{id:kbId}),res=>{setKb(res);setErr('');},
    e=>setErr(errorText(e)),setLoading,[kbId]);
  React.useEffect(() => { setKb(null); setTab('docs'); void load(); }, [load, refreshKey]);
  React.useEffect(() => { setTick(0); }, [kbId]);
  const active = kb && (kb.status === 'pending' || kb.status === 'indexing');
  useVisibleRefresh(!!active,2000,()=>{setTick(x=>x+1);return load(true);});

  const reindex = async (force: boolean) => {
    if (!kb) return; setReindexing(true);
    try {
      await call('kb.reindex', { kbId: kb.id, force });
      notify(force ? '已提交全量重建索引任务' : '已提交待处理文件索引任务');
      await load(true); setTick(t => t + 1);
    } catch (e) { notify(errorText(e), 'error'); } finally { setReindexing(false); }
  };
  const remove = async () => {
    if (!kb) return;
    const ok = await ask({ title: '删除知识库', message: <>确定删除“<b>{kb.name}</b>”吗？切片与向量会被清除，绑定的数据集和原始文件保留。</>, danger: true, confirmText: '删除知识库' });
    if (!ok) return;
    try { await call('kb.delete', { id: kb.id }); notify('知识库已删除'); onBack(); } catch (e) { notify(errorText(e), 'error'); }
  };

  if (loading && !kb) return <div className="ldb-row" style={{ padding: 60, justifyContent: 'center' }}><Spinner size={20} /><span className="ldb-secondary">加载知识库…</span></div>;
  if (err && !kb) return <div><Button icon="arrowLeft" onClick={onBack}>返回知识库</Button><div className="ldb-alert error" style={{ marginTop: 14 }}>{err}</div></div>;
  if (!kb) return null;
  return (
    <div>
      <div className="ldb-kb-hero">
        <button type="button" className="ldb-back" onClick={onBack} title="返回知识库列表"><Icon name="arrowLeft" size={19} /></button>
        <span className={`ldb-avatar ${typeTone(kb.type)}`} style={{ width: 42, height: 42, borderRadius: 12 }}><Icon name={typeIcon(kb.type)} size={20} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="ldb-row wrap" style={{ gap: 8 }}>
            <h1 className="ldb-title" style={{ fontSize: 21 }}>{kb.name}</h1>
            <span className="ldb-badge outline">{TYPE_LABEL[kb.type] || kb.type}</span><span className="ldb-badge">{SCENARIO_LABEL[kb.scenario] || kb.scenario}</span>
            <StatusBadge status={kb.status} label={KB_STATUS_LABEL[kb.status]} />
            {kb.tags?.map((t: string) => <span key={t} className="ldb-badge accent">{t}</span>)}
          </div>
          {kb.description ? <div className="ldb-subtitle">{kb.description}</div> : null}
          <div className="ldb-row wrap" style={{ gap: 8, marginTop: 7 }}>
            {kb.dataset ? <span className="ldb-meta-chip"><Icon name="folder" size={12} />数据集：{kb.dataset.name}（{kb.dataset.type === 'table' ? '表格' : '文件'}）</span> : <span className="ldb-badge red">数据集已删除</span>}
            <span className="ldb-meta-chip">{kb.fileCount} 个文件 · {fmtNumber(kb.chunkCount)} 个切片（启用 {fmtNumber(kb.enabledChunkCount)}）</span>
            <span className="ldb-meta-chip">更新于 {fmtTime(kb.updatedAt)}</span>
          </div>
        </div>
        <div className="ldb-header-actions">
          <Button icon="refresh" loading={reindexing} onClick={() => void reindex(true)}>重新索引</Button>
          <Button variant="danger" icon="trash" onClick={remove}>删除</Button>
        </div>
      </div>
      {kb.status === 'pending' ? <div className="ldb-alert warn" style={{ marginBottom: 12 }}><Icon name="clock" size={15} /><span style={{ flex: 1 }}>有 {kb.pendingFiles} 个文件等待解析与索引（{kb.failedFiles || 0} 个失败）。</span><Button size="sm" icon="play" loading={reindexing} onClick={() => void reindex(false)}>开始索引</Button></div> : null}
      {kb.status === 'indexing' ? <div className="ldb-alert info" style={{ marginBottom: 12 }}><Spinner size={15} /><span>正在解析和索引，请稍候；列表会自动刷新。{kb.error ? `（${kb.error}）` : ''}</span></div> : null}
      {kb.status === 'partial' || kb.status === 'failed' ? <div className="ldb-alert warn" style={{ marginBottom: 12 }}><Icon name="alert" size={15} /><span style={{ flex: 1 }}>{kb.error || '部分文件索引失败，可在“文档”中查看失败原因并重试。'}</span><Button size="sm" onClick={() => void reindex(false)}>重试失败文件</Button></div> : null}
      <div className="ldb-tabs">
        {[{ key: 'docs', label: '文档', count: kb.fileCount }, { key: 'chunks', label: '切片', count: kb.chunkCount }, { key: 'search', label: '检索测试' }, { key: 'settings', label: '引用与设置' }].map(t => <button key={t.key} type="button" className={`ldb-tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>{t.label}{t.count !== undefined ? <span className="count">{t.count}</span> : null}</button>)}
      </div>
      {tab === 'docs' ? <KbDocsTab kb={kb} notify={notify} ask={ask} reload={async () => { await load(true); setTick(t => t + 1); }} /> : null}
      {tab === 'chunks' ? <KbChunksTab kb={kb} notify={notify} ask={ask} tick={tick} reloadKb={() => void load(true)} /> : null}
      {tab === 'search' ? <KbSearchPanel kb={kb} notify={notify} /> : null}
      {tab === 'settings' ? <KbSettingsTab kb={kb} notify={notify} ask={ask} onSaved={async () => { await load(true); }} onDeleted={onBack} /> : null}
    </div>
  );
}

/* ---------------------------------- 文档 Tab ---------------------------------- */

function KbDocsTab({ kb, notify, ask, reload }: { kb: any; notify: Notify; ask: Ask; reload: () => Promise<void> }) {
  const [docs, setDocs] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [previewId, setPreviewId] = React.useState<string | null>(null);
  const [uploading, setUploading] = React.useState('');
  const [err, setErr] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);
  const load = useReader(()=>call('kb.documents',{kbId:kb.id}),res=>{setDocs(res.items||[]);setErr('');},
    e=>setErr(errorText(e)),setLoading,[kb.id]);
  React.useEffect(() => { void load(); }, [load, kb.updatedAt, kb.status]);

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    if (!kb.datasetId) { notify('该知识库没有绑定数据集，无法上传文件', 'error'); return; }
    const list = Array.from(files);
    let done = 0; const errors: string[] = [];
    for (const f of list) {
      setUploading(`正在上传 ${f.name}（${done + 1}/${list.length}）…`);
      try { await uploadFile('asset.upload', kb.datasetId, f, { kbId: kb.id }); done++; } catch (e) { errors.push(`${f.name}：${errorText(e)}`); }
    }
    setUploading('');
    if (inputRef.current) inputRef.current.value = '';
    if (done) {
      try { await call('kb.reindex', { kbId: kb.id, force: false }); notify(`已上传 ${done} 个文件并提交索引任务${errors.length ? `，${errors.length} 个失败` : ''}`, errors.length ? 'info' : 'success'); }
      catch (e) { notify(`上传完成但提交索引失败：${errorText(e)}`, 'error'); }
    }
    if (errors.length) notify(errors[0], 'error');
    await reload(); await load();
  };
  const removeDoc = async (a: any) => {
    const ok = await ask({ title: '删除文件', message: <>文件“<b>{a.name}</b>”属于数据集“{kb.dataset?.name}”，删除后会从数据集及其他引用它的知识库中一并移除。确定继续吗？</>, danger: true, confirmText: '删除文件' });
    if (!ok) return;
    try { await call('asset.delete', { id: a.id }); notify('文件已删除'); await reload(); await load(); } catch (e) { notify(errorText(e), 'error'); }
  };
  const retryOne = async (a: any) => {
    try { await call('asset.retry', { id: a.id }); await call('kb.reindex', { kbId: kb.id, assetIds: [a.id], force: false }); notify(`已提交“${a.name}”的重试索引`); await reload(); await load(); } catch (e) { notify(errorText(e), 'error'); }
  };
  const reindexOne = async (a: any) => {
    try { await call('kb.reindex', { kbId: kb.id, assetIds: [a.id], force: true }); notify(`已提交“${a.name}”的重新索引`); await reload(); } catch (e) { notify(errorText(e), 'error'); }
  };
  return (
    <div>
      <div className="ldb-toolbar">
        <input ref={inputRef} type="file" multiple className="ldb-hidden" onChange={e => void onFiles(e.target.files)} />
        <Button variant="primary" icon="upload" loading={!!uploading} disabled={!kb.datasetId} onClick={() => inputRef.current?.click()}>添加文件</Button>
        <Button icon="refresh" onClick={async () => { try { await call('kb.reindex', { kbId: kb.id, force: false }); notify('已提交待处理文件索引任务'); await reload(); } catch (e) { notify(errorText(e), 'error'); } }}>索引待处理文件</Button>
        {uploading ? <span className="ldb-small ldb-secondary">{uploading}</span> : null}
        <span className="ldb-spacer" />
              </div>
      {err ? <div className="ldb-alert error"><Icon name="alert" size={15} /><span>{err}</span></div> : null}
      {loading && !docs.length ? <div className="ldb-row" style={{ padding: 30, justifyContent: 'center' }}><Spinner /></div> : !docs.length ? (
        <Empty icon="upload" title="知识库里还没有文件" action={<Button variant="primary" icon="upload" onClick={() => inputRef.current?.click()}>添加文件</Button>} />
      ) : (
        <div className="ldb-table-wrap">
          <table className="ldb-table">
            <thead><tr><th>文件</th><th>类目</th><th>状态</th><th className="num">切片</th><th className="num">大小</th><th>版本</th><th>更新时间</th><th style={{ textAlign: 'right' }}>操作</th></tr></thead>
            <tbody>{docs.map((a: any) => (
              <tr key={a.id}>
                <td style={{ maxWidth: 380 }}><div className="ldb-name-cell"><span className={`ldb-avatar gray`} style={{ width: 30, height: 30 }}><Icon name={a.kind === 'image' ? 'image' : a.kind === 'audio' || a.kind === 'video' ? 'av' : a.kind === 'table' ? 'table' : 'file'} size={15} /></span><div style={{ minWidth: 0 }}><div className="ldb-name ldb-ellipsis" title={a.name}>{a.name}</div><div className="ldb-hint ldb-ellipsis">{a.description || (a.error ? <span style={{ color: 'var(--danger)' }}>{a.error}</span> : `${a.ext.toUpperCase() || 'FILE'}${a.hasText ? ` · 已解析 ${fmtNumber(a.textLength)} 字符` : ''}`)}</div>{a.tags?.length ? <div className="ldb-row wrap" style={{ gap: 4, marginTop: 3 }}>{a.tags.slice(0, 3).map((t: string) => <span key={t} className="ldb-badge accent">{t}</span>)}</div> : null}</div></div></td>
                <td className="ldb-small ldb-secondary">{kb.categories?.find((c: any) => c.id === a.categoryId)?.name || '—'}</td>
                <td><StatusBadge status={a.status === 'ready' ? 'ready' : a.status === 'failed' ? 'failed' : 'pending'} label={a.status === 'ready' ? '已索引' : a.status === 'failed' ? '失败' : '待索引'} /></td>
                <td className="num">{a.chunkCount}</td><td className="num ldb-nowrap">{fmtBytes(a.size)}</td><td>v{a.version}</td><td className="ldb-small ldb-secondary ldb-nowrap">{fmtTime(a.updatedAt)}</td>
                <td><div className="actions"><Button size="xs" onClick={() => setPreviewId(a.id)}>预览</Button><IconButton icon="refresh" title="重新索引该文件" onClick={() => void reindexOne(a)} />{a.status === 'failed' ? <IconButton icon="play" title="重试解析" onClick={() => void retryOne(a)} /> : null}<IconButton icon="trash" title="删除文件" danger onClick={() => void removeDoc(a)} /></div></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {previewId ? <AssetPreviewModal assetId={previewId} onClose={() => setPreviewId(null)} notify={notify} /> : null}
    </div>
  );
}

/* ---------------------------------- 切片 Tab ---------------------------------- */

function KbChunksTab({ kb, notify, ask, tick, reloadKb }: { kb: any; notify: Notify; ask: Ask; tick: number; reloadKb: () => void }) {
  const [q, setQ] = React.useState('');
  const [enabledFilter, setEnabledFilter] = React.useState('all');
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(20);
  const [data, setData] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(false);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [edit, setEdit] = React.useState<any>(null); // null | 'new' | chunk
  const [evidenceId, setEvidenceId] = React.useState<string | null>(null);
  const [err, setErr] = React.useState('');
  const [refresh, setRefresh] = React.useState(0);
  const load = useReader(()=>call('kb.chunks',{kbId:kb.id,q,enabled:enabledFilter==='all'?undefined:enabledFilter==='enabled',page,pageSize}),
    res=>{setData(res);setErr('');},e=>setErr(errorText(e)),setLoading,[kb.id,q,enabledFilter,page,pageSize]);
  React.useEffect(() => {
    if (!q) { void load(); return; }
    const t = setTimeout(() => void load(), 150); return () => clearTimeout(t);
  }, [load, tick, refresh, kb.updatedAt]);
  React.useEffect(() => { setSelected(new Set()); }, [q, enabledFilter, page, kb.id]);

  const toggleEnabled = async (c: any) => {
    try { await call('chunk.update', { id: c.id, enabled: !c.enabled }); await load(true); reloadKb(); }
    catch (e) { notify(errorText(e), 'error'); }
  };
  const remove = async (c: any) => {
    const ok = await ask({ title: '删除切片', message: '确定删除该切片吗？删除后无法恢复，全文索引与向量也会同步清除。', danger: true, confirmText: '删除切片' });
    if (!ok) return;
    try { await call('chunk.delete', { id: c.id }); notify('切片已删除'); await load(true); reloadKb(); } catch (e) { notify(errorText(e), 'error'); }
  };
  const batch = async (op: 'enable' | 'disable' | 'delete') => {
    const ids = [...selected]; if (!ids.length) return;
    if (op === 'delete') {
      const ok = await ask({ title: '批量删除切片', message: `确定删除选中的 ${ids.length} 个切片吗？`, danger: true, confirmText: '删除' });
      if (!ok) return;
    }
    try { const res = await call('chunk.batch', { ids, op }); notify(`已${op === 'enable' ? '启用' : op === 'disable' ? '停用' : '删除'} ${res.affected} 个切片`); setSelected(new Set()); await load(true); reloadKb(); }
    catch (e) { notify(errorText(e), 'error'); }
  };
  const allChecked = !!data?.items?.length && data.items.every((c: any) => selected.has(c.id));
  const toggleAll = () => { const next = new Set(selected); if (allChecked) data.items.forEach((c: any) => next.delete(c.id)); else data.items.forEach((c: any) => next.add(c.id)); setSelected(next); };
  const toggleOne = (id: string) => { const next = new Set(selected); next.has(id) ? next.delete(id) : next.add(id); setSelected(next); };

  return (
    <div>
      <div className="ldb-toolbar">
        <Segmented value={enabledFilter} onChange={v => { setEnabledFilter(v); setPage(1); }} options={[{ value: 'all', label: `全部 ${data?.counts?.total ?? 0}` }, { value: 'enabled', label: `已启用 ${data?.counts?.enabled ?? 0}` }, { value: 'disabled', label: `已停用 ${data?.counts?.disabled ?? 0}` }]} />
        <div className="ldb-search"><span className="ldb-search-icon"><Icon name="search" size={15} /></span><input className="ldb-input" value={q} onChange={e => { setQ(e.target.value); setPage(1); }} placeholder="搜索切片" /></div>
        <span className="ldb-spacer" />
        <Button variant="primary" icon="plus" onClick={() => setEdit('new')}>新增切片</Button>
      </div>
      {selected.size ? <div className="ldb-toolbar" style={{ background: 'var(--accent-soft)', padding: '7px 10px', borderRadius: 9 }}><span className="ldb-small">已选择 <b>{selected.size}</b> 个切片</span><Button size="sm" onClick={() => void batch('enable')}>批量启用</Button><Button size="sm" onClick={() => void batch('disable')}>批量停用</Button><Button size="sm" variant="danger" icon="trash" onClick={() => void batch('delete')}>批量删除</Button><Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>取消选择</Button></div> : null}
      {err ? <div className="ldb-alert error"><Icon name="alert" size={15} /><span>{err}</span></div> : null}
      {data?.items?.length ? (
        <>
          <div className="ldb-row" style={{ marginBottom: 8, paddingLeft: 3 }}><label className="ldb-check ldb-small"><input type="checkbox" checked={allChecked} onChange={toggleAll} />全选本页</label></div>
          <div className="ldb-stack">
            {data.items.map((c: any) => (
              <div key={c.id} className="ldb-chunk-card" style={{ opacity: c.enabled ? 1 : .68 }}>
                <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggleOne(c.id)} aria-label="选择切片" style={{ marginTop: 5 }} />
                <span className="ldb-chunk-index">#{c.chunkNo}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ldb-between">
                    <div className="ldb-row wrap" style={{ gap: 6 }}><b style={{ fontSize: 13.5 }}>{c.title || '未命名切片'}</b><span className="ldb-meta-chip"><Icon name="file" size={11} />{c.assetName}</span><span className="ldb-meta-chip">{c.length} tokens</span>{c.manual ? <span className="ldb-badge">手动</span> : null}{!c.enabled ? <span className="ldb-badge gray">已停用</span> : null}{c.tags?.map((t: string) => <span key={t} className="ldb-badge accent">{t}</span>)}</div>
                    <div className="ldb-row" style={{ gap: 2 }}>
                      <Button size="xs" variant="ghost" icon="eye" onClick={() => setEvidenceId(c.id)}>原文</Button>
                      <Button size="xs" variant="ghost" icon="edit" onClick={() => setEdit(c)}>编辑</Button>
                      <Button size="xs" variant="ghost" icon={c.enabled ? 'pause' : 'play'} onClick={() => void toggleEnabled(c)}>{c.enabled ? '停用' : '启用'}</Button>
                      <IconButton icon="trash" title="删除切片" danger onClick={() => void remove(c)} />
                    </div>
                  </div>
                  <div className="ldb-chunk-content clamp" title="点击“原文”查看完整内容">{c.content}</div>
                  {Object.keys(c.meta || {}).length ? <div className="ldb-row wrap" style={{ gap: 5, marginTop: 6 }}>{Object.entries(c.meta).slice(0, 6).map(([k, v]) => <span key={k} className="ldb-meta-chip">{k}: {String(v)}</span>)}</div> : null}
                </div>
              </div>
            ))}
          </div>
          <Pagination page={page} pageSize={pageSize} total={data.total} onChange={setPage} onPageSize={n => { setPageSize(n); setPage(1); }} />
        </>
      ) : (!loading ? <Empty icon="layers" title={q ? '没有匹配的切片' : '还没有切片'} action={<Button variant="primary" icon="plus" onClick={() => setEdit('new')}>新增切片</Button>} /> : <div className="ldb-row" style={{ padding: 30, justifyContent: 'center' }}><Spinner /></div>)}
      {edit ? <ChunkEditModal kbId={kb.id} chunk={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} notify={notify} onDone={() => { setRefresh(x => x + 1); reloadKb(); }} /> : null}
      {evidenceId ? <EvidenceModal chunkId={evidenceId} onClose={() => setEvidenceId(null)} /> : null}
    </div>
  );
}

/* ---------------------------------- 引用与设置 Tab ---------------------------------- */

function KbSettingsTab({ kb, notify, ask, onSaved, onDeleted }: { kb: any; notify: Notify; ask: Ask; onSaved: () => Promise<void>; onDeleted: () => void }) {
  const [name, setName] = React.useState(kb.name);
  const [description, setDescription] = React.useState(kb.description || '');
  const [tags, setTags] = React.useState<string[]>(kb.tags || []);
  const [chunkConfig, setChunkConfig] = React.useState<ChunkCfg>({ ...DEFAULT_CHUNK, ...(kb.chunkConfig || {}) });
  const [metadataFields, setMetadataFields] = React.useState<MetaField[]>(kb.metadataFields || []);
  const [topK, setTopK] = React.useState(Number(kb.qaConfig?.topK) || 8);
  const [threshold, setThreshold] = React.useState(Number(kb.qaConfig?.threshold) ?? 0.15);
  const [alpha, setAlpha] = React.useState(Number(kb.qaConfig?.alpha) || 0.62);
  const [rerank, setRerank] = React.useState(kb.qaConfig?.rerank !== false);
  const [noAnswer, setNoAnswer] = React.useState(kb.qaConfig?.noAnswerText || '根据当前知识库内容无法回答该问题。');
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    setName(kb.name); setDescription(kb.description || ''); setTags(kb.tags || []); setChunkConfig({ ...DEFAULT_CHUNK, ...(kb.chunkConfig || {}) });
    setMetadataFields(kb.metadataFields || []); setTopK(Number(kb.qaConfig?.topK) || 8); setThreshold(Number(kb.qaConfig?.threshold) ?? 0.15);
    setAlpha(Number(kb.qaConfig?.alpha) || 0.62); setRerank(kb.qaConfig?.rerank !== false); setNoAnswer(kb.qaConfig?.noAnswerText || '根据当前知识库内容无法回答该问题。');
  }, [kb.id, kb.updatedAt]);
  const configChanged = JSON.stringify(chunkConfig) !== JSON.stringify({ ...DEFAULT_CHUNK, ...(kb.chunkConfig || {}) }) || JSON.stringify(metadataFields) !== JSON.stringify(kb.metadataFields || []);

  const save = async () => {
    if (!name.trim()) { notify('知识库名称不能为空', 'error'); return; }
    if (!description.trim()) { notify('知识库描述不能为空', 'error'); return; }
    setSaving(true);
    try {
      const res = await call('kb.update', { id: kb.id, name: name.trim(), description: description.trim(), tags, chunkConfig, metadataFields, qaConfig: { topK, threshold, alpha, rerank, noAnswerText: noAnswer } });
      if (res.needsReindex) {
        const ok = await ask({ title: '重新索引知识库', message: '分段或元数据字段已变更，需要重新生成全部切片与向量。是否现在重建索引？', confirmText: '立即重建' });
        if (ok) { await call('kb.reindex', { kbId: kb.id, force: true }); notify('设置已保存，已提交全量重建索引任务'); }
        else notify('设置已保存；旧切片仍然有效，重新索引后新分段才会生效', 'info');
      } else notify('知识库设置已保存');
      await onSaved();
    } catch (e) { notify(errorText(e), 'error'); } finally { setSaving(false); }
  };
  const remove = async () => {
    const ok = await ask({ title: '删除知识库', message: <>确定删除“<b>{kb.name}</b>”吗？此操作不可恢复。</>, danger: true, confirmText: '删除知识库' });
    if (!ok) return;
    try { await call('kb.delete', { id: kb.id }); notify('知识库已删除'); onDeleted(); } catch (e) { notify(errorText(e), 'error'); }
  };
  return (
    <div className="ldb-grid" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 0.9fr)', alignItems: 'start' }}>
      <div className="ldb-card ldb-card-pad ldb-stack">
        <div className="ldb-h2" style={{ marginBottom: 2 }}>基础信息与检索配置</div>
        <div className="ldb-form-grid">
          <Field label="知识库名称" required className="full"><input className="ldb-input" maxLength={50} value={name} onChange={e => setName(e.target.value)} /></Field>
          <Field label="知识库描述" required className="full"><textarea className="ldb-textarea" rows={2} maxLength={500} value={description} onChange={e => setDescription(e.target.value)} /></Field>
          <Field label="标签" className="full"><TagsInput value={tags} onChange={setTags} /></Field>
        </div>
        <div className="ldb-section"><ChunkConfigEditor value={chunkConfig} onChange={setChunkConfig} defaultOpen showHeaderRow={kb.type === 'data'} /></div>
        <div className="ldb-section">
          <div className="ldb-h3">问答配置（kb.answer 与检索默认值）</div>
          <div className="ldb-form-grid">
            <Field label="默认 TopK"><input className="ldb-input" type="number" min={1} max={50} value={topK} onChange={e => setTopK(Math.max(1, Math.min(50, Number(e.target.value) || 8)))} /></Field>
            <Field label="默认分数阈值"><input className="ldb-input" type="number" min={0} max={1} step={0.01} value={threshold} onChange={e => setThreshold(Math.max(0, Math.min(1, Number(e.target.value) || 0)))} /></Field>
            <Field label={`融合权重 α = ${alpha.toFixed(2)}`}><input className="ldb-range" type="range" min={0.01} max={0.99} step={0.01} value={alpha} onChange={e => setAlpha(Number(e.target.value))} /></Field>
            <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: 7 }}><label className="ldb-check"><input type="checkbox" checked={rerank} onChange={e => setRerank(e.target.checked)} />启用轻量重排</label></div>
            <Field label="无答案回复文案" className="full"><textarea className="ldb-textarea" rows={2} value={noAnswer} onChange={e => setNoAnswer(e.target.value)} /></Field>
          </div>
        </div>
        <div className="ldb-section">
          <div className="ldb-h3">元数据字段（{metadataFields.length}/5）</div>
          <MetadataFieldsEditor value={metadataFields} onChange={setMetadataFields} />
        </div>
        <div className="ldb-row" style={{ justifyContent: 'flex-end', marginTop: 6 }}><Button variant="primary" loading={saving} onClick={save}>保存设置{configChanged ? '（需重建索引）' : ''}</Button></div>
      </div>
      <div className="ldb-stack">
        <div className="ldb-card ldb-card-pad">
          <div className="ldb-h2">引用与存储信息</div>
          <dl className="ldb-kv">
            <dt>知识库 ID</dt><dd className="ldb-mono">{kb.id}</dd>
            <dt>绑定数据集</dt><dd>{kb.dataset ? `${kb.dataset.name}（${kb.dataset.type === 'table' ? '表格' : '文件'}）` : '数据集已删除'}</dd>
            <dt>数据来源</dt><dd>数据集内被绑定文件随上传自动进入；删除知识库不会删除源文件</dd>
            <dt>向量模型</dt><dd>{kb.vectorConfig?.embeddingModel || 'localdb-hash-ngram-v1'}（384 维，本地）</dd>
            <dt>索引存储</dt><dd>SQLite FTS5 全文索引 + Float32 向量 BLOB</dd>
            <dt>切片总数</dt><dd>{fmtNumber(kb.chunkCount)}（启用 {fmtNumber(kb.enabledChunkCount)}）</dd>
          </dl>
        </div>
        <div className="ldb-card ldb-card-pad" style={{ borderColor: 'color-mix(in srgb, var(--danger) 30%, var(--border))' }}>
          <div className="ldb-h2" style={{ color: 'var(--danger)' }}>危险操作</div>
          <div className="ldb-small ldb-secondary" style={{ marginBottom: 10 }}>删除知识库会清除其切片、向量与绑定关系；数据集、原始文件以及其他知识库不受影响。</div>
          <Button variant="danger" icon="trash" onClick={remove}>删除该知识库</Button>
        </div>
      </div>
    </div>
  );
}
