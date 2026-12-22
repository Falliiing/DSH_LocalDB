import * as React from 'react';
import { call, fileUrl, errorText, fmtBytes, fmtTime } from './api';
import { Select, Button, Field, Icon, IconButton, Modal, Segmented, TagsInput, Spinner, Highlight, CopyButton, JsonView, Empty, type Notify } from './ui';

/* ---------------------------------- 分段配置 ---------------------------------- */

export interface ChunkCfg { strategy: string; maxTokens: number; overlap: number; delimiter: string; regex: string; headerRow?: boolean; parentMode?: boolean }
export const DEFAULT_CHUNK: ChunkCfg = { strategy: 'smart', maxTokens: 600, overlap: 40, delimiter: '\n\n', regex: '', headerRow: true };

export const CHUNK_STRATEGIES = [
  { value: 'smart', label: '智能分段（按标题 / 段落 / 句子）', desc: '优先按标题分节，再按段落和句子聚合' },
  { value: 'length', label: '固定长度分段', desc: '按最大长度切分，可设置重叠' },
  { value: 'page', label: '按页分段', desc: '按换页符或 --- page N --- 分页' },
  { value: 'title', label: '按标题分段', desc: '按 Markdown 标题切分，长节继续细分' },
  { value: 'regex', label: '正则分段', desc: '按自定义正则表达式切分' },
  { value: 'symbol', label: '按分隔符分段', desc: '按指定字符串（如 ### 或空行）切分' },
];

const SAMPLE_TEXT = `# 售后服务政策

## 退换货
未拆封商品支持 7 天无理由退货。质量问题支持 15 天内换货，退款按原支付渠道退回。

## 保修
数码类商品自签收之日起享受 12 个月保修；家居类商品享受 6 个月质保。`;

export function ChunkConfigEditor({ value, onChange, defaultOpen = false, showHeaderRow = false }: { value: ChunkCfg; onChange: (v: ChunkCfg) => void; defaultOpen?: boolean; showHeaderRow?: boolean }) {
  const [open, setOpen] = React.useState(defaultOpen);
  const [sampleOpen, setSampleOpen] = React.useState(false);
  const [sample, setSample] = React.useState(SAMPLE_TEXT);
  const [preview, setPreview] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const set = (patch: Partial<ChunkCfg>) => onChange({ ...value, ...patch });
  const doPreview = async () => {
    setBusy(true); setErr('');
    try { setPreview(await call('chunk.preview', { text: sample.slice(0, 20000), config: value })); }
    catch (e) { setErr(errorText(e)); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <button type="button" className="ldb-collapse-head" onClick={() => setOpen(o => !o)}>
        <span className="ldb-row"><Icon name="layers" size={15} />分段设置<span className="ldb-hint" style={{ fontWeight: 400 }}>（{CHUNK_STRATEGIES.find(s => s.value === value.strategy)?.label.split('（')[0] || '智能分段'}，最大 {value.maxTokens} tokens，重叠 {value.overlap}）</span></span>
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={15} />
      </button>
      {open ? (
        <div className="ldb-inline-form" style={{ marginTop: 6 }}>
          <div className="ldb-form-grid">
            <Field label="分段策略" className="full">
              <Select value={value.strategy} onChange={e => set({ strategy: e.target.value })}>
                {CHUNK_STRATEGIES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </Select>
              <span className="ldb-hint">{CHUNK_STRATEGIES.find(s => s.value === value.strategy)?.desc}</span>
            </Field>
            <Field label="最大分段长度（tokens）" hint="10–6000，中文约等于 1 字 1 token">
              <input className="ldb-input" type="number" min={10} max={6000} value={value.maxTokens} onChange={e => set({ maxTokens: Math.max(10, Math.min(6000, Number(e.target.value) || 600)) })} />
            </Field>
            <Field label="分段重叠长度（tokens）" hint="建议为最大长度的 5%–15%">
              <input className="ldb-input" type="number" min={0} max={1200} value={value.overlap} onChange={e => set({ overlap: Math.max(0, Math.min(1200, Number(e.target.value) || 0)) })} />
            </Field>
            {value.strategy === 'symbol' ? <Field label="分隔符" className="full" hint="支持输入普通文本或换行符，例如 ### 或空行"><input className="ldb-input" value={value.delimiter} onChange={e => set({ delimiter: e.target.value })} placeholder="例如：### 或 \n\n" /></Field> : null}
            {value.strategy === 'regex' ? <Field label="分段正则表达式" className="full" hint="例如：\\n#{2,4}\\s+ 表示按二到四级标题切分"><input className="ldb-input ldb-mono" value={value.regex} onChange={e => set({ regex: e.target.value })} placeholder="\\n\\s*\\n" /></Field> : null}
            {showHeaderRow ? <div className="full"><label className="ldb-check"><input type="checkbox" checked={value.headerRow !== false} onChange={e => set({ headerRow: e.target.checked })} />首行作为表头（数据知识库摘要用）</label></div> : null}
          </div>
          <div>
            <button type="button" className="ldb-btn link sm" onClick={() => setSampleOpen(o => !o)}>{sampleOpen ? '收起分段预览' : '预览分段效果'}</button>
            {sampleOpen ? (
              <div className="ldb-stack" style={{ marginTop: 8 }}>
                <textarea className="ldb-textarea ldb-mono" rows={4} value={sample} onChange={e => setSample(e.target.value)} placeholder="粘贴样本文本" />
                <div className="ldb-row"><Button size="sm" icon="sparkles" loading={busy} onClick={doPreview}>用样本试切</Button>{preview ? <span className="ldb-hint">将生成 {preview.items?.length ?? 0} 个分段</span> : null}</div>
                {err ? <div className="ldb-alert error">{err}</div> : null}
                {preview?.items?.length ? <div style={{ maxHeight: 200, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>{preview.items.slice(0, 6).map((c: any, i: number) => <div key={i} className="ldb-meta-chip" style={{ display: 'block', whiteSpace: 'pre-wrap', padding: '6px 8px' }}><b>#{i + 1} {c.title}</b> · {c.length} tokens{'\n'}{c.content.slice(0, 220)}{c.content.length > 220 ? '…' : ''}</div>)}</div> : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ---------------------------------- 元数据字段 ---------------------------------- */

export interface MetaField { key: string; label?: string; mode: string; value?: string; pattern?: string; keywords?: string[] | string; filter?: boolean; context?: boolean }
const META_MODES = [
  { value: 'constant', label: '固定值' }, { value: 'filename', label: '文件名' }, { value: 'category', label: '所属类目' },
  { value: 'regex', label: '正则提取' }, { value: 'keyword', label: '关键词命中' }, { value: 'model', label: '模型抽取' },
];

export function MetadataFieldsEditor({ value, onChange }: { value: MetaField[]; onChange: (v: MetaField[]) => void }) {
  const fields = Array.isArray(value) ? value : [];
  const update = (i: number, patch: Partial<MetaField>) => onChange(fields.map((f, idx) => idx === i ? { ...f, ...patch } : f));
  const add = () => onChange([...fields, { key: '', label: '', mode: 'constant', value: '', pattern: '', keywords: '', filter: true, context: false }]);
  return (
    <div className="ldb-stack" style={{ gap: 8 }}>
      {fields.map((f, i) => (
        <div key={i} className="ldb-inline-form" style={{ padding: 10, gap: 8 }}>
          <div className="ldb-row wrap" style={{ alignItems: 'flex-end' }}>
            <Field label="字段名（Key）" className="" ><input className="ldb-input sm" style={{ width: 128 }} value={f.key} onChange={e => update(i, { key: e.target.value })} placeholder="如 department" /></Field>
            <Field label="抽取方式"><Select className="sm" style={{ width: 112 }} value={f.mode} onChange={e => update(i, { mode: e.target.value })}>{META_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}</Select></Field>
            {f.mode === 'constant' ? <Field label="固定值"><input className="ldb-input sm" style={{ width: 150 }} value={f.value ?? ''} onChange={e => update(i, { value: e.target.value })} placeholder="值" /></Field> : null}
            {f.mode === 'regex' ? <Field label="正则（取第 1 个捕获组）"><input className="ldb-input sm ldb-mono" style={{ width: 180 }} value={f.pattern ?? ''} onChange={e => update(i, { pattern: e.target.value })} placeholder="编号[:：](\\w+)" /></Field> : null}
            {f.mode === 'keyword' ? <Field label="关键词（逗号分隔）"><input className="ldb-input sm" style={{ width: 180 }} value={Array.isArray(f.keywords) ? f.keywords.join(', ') : (f.keywords ?? '')} onChange={e => update(i, { keywords: e.target.value })} placeholder="财务, 法务, 人事" /></Field> : null}
            {f.mode === 'model' ? <span className="ldb-hint" style={{ paddingBottom: 6 }}>离线模式不调用模型，此字段将留空</span> : null}
            <span className="ldb-spacer" />
            <IconButton icon="trash" title="删除字段" danger onClick={() => onChange(fields.filter((_, idx) => idx !== i))} />
          </div>
          <div className="ldb-row wrap" style={{ gap: 14 }}>
            <label className="ldb-check ldb-small"><input type="checkbox" checked={f.filter !== false} onChange={e => update(i, { filter: e.target.checked })} />可用于检索过滤</label>
            <label className="ldb-check ldb-small"><input type="checkbox" checked={f.context === true} onChange={e => update(i, { context: e.target.checked })} />拼接到向量文本</label>
          </div>
        </div>
      ))}
      <div className="ldb-row"><Button size="sm" icon="plus" disabled={fields.length >= 5} onClick={add}>添加元数据字段（{fields.length}/5）</Button></div>
    </div>
  );
}

/* ---------------------------------- 文件预览 / 证据 / 切片编辑 ---------------------------------- */

export function AssetPreviewModal({ assetId, onClose, notify }: { assetId: string; onClose: () => void; notify?: Notify }) {
  const [data, setData] = React.useState<any>(null);
  const [err, setErr] = React.useState('');
  const [showText, setShowText] = React.useState(true);
  React.useEffect(() => {
    let alive = true;
    call('asset.preview', { id: assetId }).then(d => { if (alive) setData(d); }).catch(e => { if (alive) setErr(errorText(e)); });
    return () => { alive = false; };
  }, [assetId]);
  const a = data?.asset;
  const isImage = a && /^image\/(png|jpeg|gif|webp|bmp)$/i.test(a.mime || '');
  return (
    <Modal title={a?.name || '文件预览'} subtitle={a ? `${fmtBytes(a.size)} · 更新于 ${fmtTime(a.updatedAt)}` : undefined} onClose={onClose} width={820}
      footer={<><a className="ldb-btn sm" href={fileUrl(assetId)} target="_blank" rel="noreferrer"><Icon name="download" size={14} />下载原文件</a><Button size="sm" onClick={onClose}>关闭</Button></>}>
      {err ? <div className="ldb-alert error">{err}</div> : !data ? <div className="ldb-row" style={{ padding: 30, justifyContent: 'center' }}><Spinner /><span className="ldb-secondary">加载预览…</span></div> : (
        <div className="ldb-stack" style={{ gap: 14 }}>
          <div className="ldb-row wrap">
            <span className="ldb-badge outline">{a.ext?.toUpperCase() || 'FILE'}</span>
            <span className="ldb-badge">{a.kind}</span>
            <span className="ldb-meta-chip">版本 v{a.version}</span>
            {a.tags?.map((t: string) => <span key={t} className="ldb-badge accent">{t}</span>)}
            {a.kbRefs?.map((k: any) => <span key={k.id} className="ldb-meta-chip">知识库：{k.name}</span>)}
          </div>
          {a.description ? <div className="ldb-alert info"><Icon name="info" size={15} /><span>{a.description}</span></div> : null}
          {a.error ? <div className="ldb-alert error"><Icon name="alert" size={15} /><span>{a.error}</span></div> : null}
          {a.meta && Object.keys(a.meta).length ? <div><div className="ldb-h3">解析信息</div><JsonView value={a.meta} maxHeight={140} /></div> : null}
          {isImage ? <div style={{ textAlign: 'center', background: 'var(--layer2)', borderRadius: 10, padding: 12 }}><img src={fileUrl(assetId, true)} alt={a.name} style={{ maxWidth: '100%', maxHeight: 360, borderRadius: 6 }} /></div> : null}
          {data.text ? (
            <div>
              <div className="ldb-between" style={{ marginBottom: 6 }}><div className="ldb-h3" style={{ margin: 0 }}>解析文本（{data.text.length} 字符）</div><Button size="xs" variant="ghost" onClick={() => setShowText(s => !s)}>{showText ? '收起' : '展开'}</Button></div>
              {showText ? <pre className="ldb-code" style={{ maxHeight: 280, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{data.text.slice(0, 30000)}{data.text.length > 30000 ? '\n…（已截断，下载原文件查看完整内容）' : ''}</pre> : null}
            </div>
          ) : <div className="ldb-alert"><Icon name="info" size={15} /><span>暂无可显示的文本</span></div>}
          <div>
            <div className="ldb-h3">切片（{data.chunks?.length ?? 0}）</div>
            {data.chunks?.length ? <div style={{ maxHeight: 220, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>{data.chunks.map((c: any) => <div key={c.id} className="ldb-chunk-card" style={{ padding: '8px 10px' }}><span className="ldb-chunk-index">#{c.chunkNo}</span><div style={{ minWidth: 0 }}><div className="ldb-chunk-meta"><b>{c.title}</b><span>· {c.length} tokens</span>{!c.enabled ? <span className="ldb-badge gray">已停用</span> : null}</div><div className="ldb-chunk-content clamp" style={{ fontSize: 12.5 }}>{c.content}</div></div></div>)}</div> : <div className="ldb-hint">还没有切片</div>}
          </div>
        </div>
      )}
    </Modal>
  );
}

export function EvidenceModal({ chunkId, onClose }: { chunkId: string; onClose: () => void }) {
  const [data, setData] = React.useState<any>(null);
  const [err, setErr] = React.useState('');
  React.useEffect(() => { let alive = true; call('chunk.get', { id: chunkId }).then(d => { if (alive) setData(d); }).catch(e => { if (alive) setErr(errorText(e)); }); return () => { alive = false; }; }, [chunkId]);
  return (
    <Modal title={data ? `证据 #${data.chunkNo} · ${data.title || data.assetName}` : '查看证据'} subtitle={data ? `${data.assetName} · ${data.length} tokens · 更新于 ${fmtTime(data.updatedAt)}` : undefined} onClose={onClose} width={760}
      footer={<>{data ? <CopyButton text={data.content} label="复制切片" /> : null}<Button onClick={onClose}>关闭</Button></>}>
      {err ? <div className="ldb-alert error">{err}</div> : !data ? <div className="ldb-row" style={{ padding: 30, justifyContent: 'center' }}><Spinner /></div> : (
        <div className="ldb-stack">
          <div className="ldb-row wrap">
            <span className={`ldb-badge ${data.enabled ? 'green' : 'gray'}`}>{data.enabled ? '已启用' : '已停用'}</span>
            {data.manual ? <span className="ldb-badge">手动切片</span> : null}
            {data.tags?.map((t: string) => <span key={t} className="ldb-badge accent">{t}</span>)}
          </div>
          <pre className="ldb-code" style={{ whiteSpace: 'pre-wrap', maxHeight: 360, overflow: 'auto', fontSize: 13.5, lineHeight: 1.7 }}>{data.content}</pre>
          <dl className="ldb-kv">
            <dt>切片 ID</dt><dd className="ldb-mono">{data.id}</dd>
            <dt>来源文件</dt><dd>{data.assetName}</dd>
            <dt>所属知识库</dt><dd className="ldb-mono">{data.kbId}</dd>
            <dt>元数据</dt><dd>{Object.keys(data.meta || {}).length ? Object.entries(data.meta).map(([k, v]) => <span key={k} className="ldb-meta-chip" style={{ marginRight: 5 }}>{k} = {String(v)}</span>) : '—'}</dd>
            <dt>来源信息</dt><dd className="ldb-mono">{JSON.stringify(data.source || {})}</dd>
          </dl>
        </div>
      )}
    </Modal>
  );
}

export function ChunkEditModal({ kbId, chunk, onClose, onDone, notify }: { kbId: string; chunk?: any; onClose: () => void; onDone: () => void; notify: Notify }) {
  const editing = !!chunk;
  const [title, setTitle] = React.useState(chunk?.title || '');
  const [content, setContent] = React.useState(chunk?.content || '');
  const [tags, setTags] = React.useState<string[]>(chunk?.tags || []);
  const [enabled, setEnabled] = React.useState(chunk?.enabled !== false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const save = async () => {
    if (!content.trim()) { setErr('切片内容不能为空'); return; }
    setBusy(true); setErr('');
    try {
      if (editing) await call('chunk.update', { id: chunk.id, title: title.trim() || '未命名切片', content, tags, enabled });
      else await call('chunk.add', { kbId, title: title.trim() || '手动切片', content, tags, assetId: chunk?.assetId });
      notify(editing ? '切片已更新' : '手动切片已添加');
      onDone(); onClose();
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={editing ? '编辑切片' : '新增手动切片'} subtitle={editing ? `来自 ${chunk.assetName}` : undefined} onClose={onClose} width={720}
      footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" loading={busy} onClick={save}>{editing ? '保存修改' : '添加切片'}</Button></>}>
      <div className="ldb-stack">
        {err ? <div className="ldb-alert error">{err}</div> : null}
        <Field label="切片标题"><input className="ldb-input" value={title} onChange={e => setTitle(e.target.value)} /></Field>
        <Field label="切片内容" required hint={`${content.length} 字符`}><textarea className="ldb-textarea" rows={10} value={content} onChange={e => setContent(e.target.value)} /></Field>
        <Field label="标签"><TagsInput value={tags} onChange={setTags} /></Field>
        <label className="ldb-check"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />启用该切片（停用后不参与检索）</label>
      </div>
    </Modal>
  );
}

/* ---------------------------------- 检索测试 ---------------------------------- */

// Metadata keys allow arbitrary text. Keep the typed key while browsing suggestions.
function MetadataKey({ fields, value, onChange }: { fields: MetaField[]; value: string; onChange: (value: string) => void }) {
  const id = React.useId();
  const list = React.useRef<HTMLSpanElement>(null);
  const [mode, setMode] = React.useState<'closed' | 'all' | 'filter'>('closed');
  const [active, setActive] = React.useState(-1);
  const keys = React.useMemo(() => [...new Set(fields.map(f => f.key).filter(Boolean))], [fields]);
  const query = mode === 'filter' ? value.trim().toLowerCase() : '';
  const matches = React.useMemo(() => query ? keys.filter(k => k.toLowerCase().includes(query)) : keys, [query, keys]);
  const open = mode !== 'closed' && matches.length > 0;
  const changeMode = (next: typeof mode) => { setMode(next); setActive(-1); };
  const choose = (key: string) => { onChange(key); changeMode('closed'); };

  React.useLayoutEffect(() => {
    const menu = list.current;
    if (!menu) return;
    if (open && !menu.matches(':popover-open')) menu.showPopover();
    if (!open && menu.matches(':popover-open')) menu.hidePopover();
    if (open && active >= 0) menu.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const input = { className: 'ldb-input sm', value, placeholder: '如 department' };
  if (!keys.length || typeof CSS === 'undefined' || !CSS.supports('(appearance: base-select) and selector(select::picker(select)) and (anchor-scope: --key)') ||
      !('showPopover' in HTMLElement.prototype)) {
    return <><input {...input} list={id} onChange={e => onChange(e.target.value)} />
      <datalist id={id}>{keys.map(key => <option key={key} value={key} />)}</datalist></>;
  }
  return <span className="ldb-key">
    <input {...input} autoComplete="off" role="combobox" aria-label="元数据 Key" aria-autocomplete="list" aria-expanded={open}
      aria-controls={id} aria-activedescendant={matches[active] ? id + '-' + active : undefined}
      onClick={() => changeMode('all')} onBlur={() => changeMode('closed')}
      onChange={e => { onChange(e.target.value); changeMode('filter'); }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (mode === 'closed') setMode('all');
          const n = matches.length;
          if (n) setActive(e.key === 'ArrowDown' ? (active + 1) % n : active < 1 ? n - 1 : active - 1);
        } else if (open && e.key === 'Enter' && matches[active]) {
          e.preventDefault();
          choose(matches[active]);
        } else if (open && e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          changeMode('closed');
        }
      }} />
    <span id={id} className="ldb-key-list" ref={list} popover="manual" role="listbox" aria-label="元数据字段">
      {open && matches.map((key, i) => <span role="option" key={key} id={id + '-' + i} aria-selected={key === value} className={active === i ? 'active' : ''}
        onMouseDown={e => e.preventDefault()} onClick={e => { e.preventDefault(); choose(key); }}>{key}</span>)}
    </span>
  </span>;
}

export function KbSearchPanel({ kb, notify }: { kb: any; notify: Notify }) {
  const vc = kb.vectorConfig || {};
  const [query, setQuery] = React.useState('');
  const [mode, setMode] = React.useState('hybrid');
  const [topK, setTopK] = React.useState(Number(vc.topK) || 8);
  const [threshold, setThreshold] = React.useState(Number(vc.threshold) ?? 0.15);
  const [alpha, setAlpha] = React.useState(Number(vc.alpha) || 0.62);
  const [rerank, setRerank] = React.useState(vc.rerank !== false);
  const [tagsText, setTagsText] = React.useState('');
  const [metaKey, setMetaKey] = React.useState('');
  const [metaVal, setMetaVal] = React.useState('');
  const [advanced, setAdvanced] = React.useState(false);
  const [result, setResult] = React.useState<any>(null);
  const [answer, setAnswer] = React.useState<any>(null);
  const [busy, setBusy] = React.useState<'' | 'search' | 'answer'>('');
  const [err, setErr] = React.useState('');
  const [evidence, setEvidence] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});

  const params = () => {
    const tags = tagsText.split(/[,，]/).map(s => s.trim()).filter(Boolean);
    const metadata: Record<string, string> = {};
    if (metaKey.trim() && metaVal.trim()) metadata[metaKey.trim()] = metaVal.trim();
    return { kbId: kb.id, query: query.trim(), mode, topK, threshold, alpha, rerank, tags, metadata };
  };
  const runSearch = async () => {
    if (!query.trim()) { setErr('请输入检索问题或关键词'); return; }
    setBusy('search'); setErr(''); setAnswer(null);
    try { setResult(await call('kb.search', params())); }
    catch (e) { setErr(errorText(e)); } finally { setBusy(''); }
  };
  const runAnswer = async () => {
    if (!query.trim()) { setErr('请输入问题'); return; }
    setBusy('answer'); setErr('');
    try { const a = await call('kb.answer', params()); setAnswer(a); setResult({ query: a.query, mode, hits: a.hits || [], total: a.hits?.length ?? 0, elapsedMs: a.elapsedMs, debug: a.debug }); }
    catch (e) { setErr(errorText(e)); } finally { setBusy(''); }
  };
  const hits = result?.hits || [];
  const debug = result?.debug;
  return (
    <div className="ldb-stack" style={{ gap: 16 }}>
      <div className="ldb-card ldb-card-pad ldb-stack">
        <div className="ldb-row wrap" style={{ alignItems: 'flex-start' }}>
          <div className="ldb-search" style={{ maxWidth: 'none', flex: 1 }}>
            <span className="ldb-search-icon"><Icon name="search" size={15} /></span>
            <input className="ldb-input" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void runSearch(); }} placeholder="输入问题或关键词" />
          </div>
          <div className="ldb-row">
            <Button variant="primary" icon="search" loading={busy === 'search'} onClick={runSearch}>检索</Button>
            <Button icon="sparkles" loading={busy === 'answer'} onClick={runAnswer}>生成回答</Button>
          </div>
        </div>
        <div className="ldb-row wrap" style={{ gap: 14 }}>
          <div className="ldb-row" style={{ gap: 6 }}><span className="ldb-small ldb-secondary">模式</span><Segmented value={mode} onChange={setMode} options={[{ value: 'hybrid', label: '混合' }, { value: 'keyword', label: '关键词' }, { value: 'vector', label: '向量' }]} /></div>
          <label className="ldb-row" style={{ gap: 5 }}><span className="ldb-small ldb-secondary">TopK</span><input className="ldb-input sm" type="number" min={1} max={50} style={{ width: 62 }} value={topK} onChange={e => setTopK(Math.max(1, Math.min(50, Number(e.target.value) || 8)))} /></label>
          <label className="ldb-row" style={{ gap: 5 }}><span className="ldb-small ldb-secondary">分数阈值</span><input className="ldb-input sm" type="number" min={0} max={1} step={0.01} style={{ width: 72 }} value={threshold} onChange={e => setThreshold(Math.max(0, Math.min(1, Number(e.target.value) || 0)))} /></label>
          {mode === 'hybrid' ? <label className="ldb-row" style={{ gap: 6, minWidth: 210 }}><span className="ldb-small ldb-secondary">关键词权重 α={alpha.toFixed(2)}</span><input className="ldb-range" type="range" min={0.01} max={0.99} step={0.01} value={alpha} onChange={e => setAlpha(Number(e.target.value))} style={{ width: 110 }} /></label> : null}
          <label className="ldb-check ldb-small"><input type="checkbox" checked={rerank} onChange={e => setRerank(e.target.checked)} />轻量重排（短语 / 全词命中加权）</label>
          <button type="button" className="ldb-btn link sm" onClick={() => setAdvanced(a => !a)}>{advanced ? '收起过滤条件' : '过滤条件'}</button>
        </div>
        {advanced ? (
          <div className="ldb-inline-form" style={{ gap: 10 }}>
            <div className="ldb-form-grid">
              <Field label="标签过滤（需同时包含，逗号分隔）"><input className="ldb-input sm" value={tagsText} onChange={e => setTagsText(e.target.value)} placeholder="例如：售后, 数码" /></Field>
              <div className="ldb-row" style={{ alignItems: 'flex-end', gap: 6 }}>
                <Field label="元数据 Key"><MetadataKey fields={kb.metadataFields || []} value={metaKey} onChange={setMetaKey} /></Field>
                <Field label="等于值"><input className="ldb-input sm" value={metaVal} onChange={e => setMetaVal(e.target.value)} placeholder="精确匹配" /></Field>
              </div>
            </div>
          </div>
        ) : null}
        {err ? <div className="ldb-alert error"><Icon name="alert" size={15} /><span>{err}</span></div> : null}
      </div>

      {answer ? (
        <div className="ldb-answer">
          <div className="ldb-between" style={{ marginBottom: 6 }}><div className="ldb-row"><Icon name="sparkles" size={16} /><b style={{ fontSize: 14 }}>本地抽取式回答</b><span className={`ldb-badge ${answer.answered ? 'green' : 'gray'}`}>{answer.answered ? '已回答' : '无依据'}</span></div><span className="ldb-hint">{answer.elapsedMs} ms</span></div>
          <div className="ldb-answer-text">{answer.answer}</div>
          {answer.answered && answer.citations?.length ? (
            <div className="ldb-row wrap" style={{ marginTop: 10, gap: 6 }}>{answer.citations.map((c: any) => <button key={c.index} type="button" className="ldb-btn xs" onClick={() => setEvidence(c.chunkId)} title={c.excerpt}>[{c.index}] {c.assetName} · {c.title}</button>)}</div>
          ) : null}
          <div className="ldb-hint" style={{ marginTop: 8 }}>{answer.note}</div>
        </div>
      ) : null}

      {result ? (
        <div>
          <div className="ldb-between" style={{ marginBottom: 8 }}>
            <div className="ldb-h2" style={{ margin: 0 }}>检索结果<span className="ldb-badge">{hits.length} 条命中</span></div>
            <div className="ldb-hint">{debug ? `候选 ${debug.candidates} · 关键词命中 ${debug.keywordCandidates} · 向量命中 ${debug.vectorCandidates} · 耗时 ${result.elapsedMs}ms · 模式 ${result.mode}` : `${result.elapsedMs}ms`}</div>
          </div>
          {debug?.terms?.length ? <div className="ldb-row wrap" style={{ marginBottom: 8, gap: 5 }}><span className="ldb-hint">查询词：</span>{debug.terms.map((t: string) => <span key={t} className="ldb-meta-chip">{t}</span>)}<span className="ldb-hint">| 融合 α={debug.alpha} · 阈值 {debug.threshold}</span></div> : null}
          {!hits.length ? <Empty icon="search" title="没有命中达到阈值的切片" /> : hits.map((h: any, i: number) => {
            const open = !!expanded[h.chunkId];
            return (
              <div key={h.chunkId} className="ldb-hit">
                <div className="ldb-row" style={{ alignItems: 'flex-start' }}>
                  <span className="ldb-hit-rank">{i + 1}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="ldb-between" style={{ marginBottom: 4 }}>
                      <div className="ldb-row wrap" style={{ gap: 6 }}><b style={{ fontSize: 14 }}>{h.title || '未命名切片'}</b><span className="ldb-meta-chip">{h.assetName}{h.manual ? '' : ` #${h.chunkNo}`}</span>{h.tags?.slice(0, 4).map((t: string) => <span key={t} className="ldb-badge accent">{t}</span>)}</div>
                      <div className="ldb-scores"><span className="ldb-score-bar"><i style={{ width: `${Math.round(h.score * 100)}%` }} /></span>综合 <b>{Number(h.score).toFixed(3)}</b> · 关键词 <b>{Number(h.keywordScore).toFixed(3)}</b> · 向量 <b>{Number(h.vectorScore).toFixed(3)}</b></div>
                    </div>
                    <div className={`ldb-chunk-content ${open ? '' : 'clamp'}`} style={{ marginTop: 2 }}><Highlight text={h.content} terms={debug?.terms || []} /></div>
                    <div className="ldb-row wrap" style={{ marginTop: 7, gap: 6 }}>
                      {h.length > 280 ? <button type="button" className="ldb-btn link sm" onClick={() => setExpanded(s => ({ ...s, [h.chunkId]: !open }))}>{open ? '收起' : '展开全文'}</button> : null}
                      <Button size="sm" variant="ghost" icon="eye" onClick={() => setEvidence(h.chunkId)}>查看证据</Button>
                      <CopyButton text={h.content} label="复制内容" size="xs" />
                      {Object.keys(h.meta || {}).length ? Object.entries(h.meta).slice(0, 5).map(([k, v]) => <span key={k} className="ldb-meta-chip">{k}: {String(v)}</span>) : null}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (!answer ? <Empty icon="zap" title="检索测试" /> : null)}
      {evidence ? <EvidenceModal chunkId={evidence} onClose={() => setEvidence(null)} /> : null}
    </div>
  );
}
