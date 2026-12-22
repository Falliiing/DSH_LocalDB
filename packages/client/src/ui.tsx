import * as React from 'react';

export type IconName = 'database' | 'mcp' | 'search' | 'plus' | 'refresh' | 'upload' | 'trash' | 'edit' | 'copy' | 'check' | 'close'
  | 'chevronRight' | 'chevronLeft' | 'chevronDown' | 'file' | 'table' | 'image' | 'av' | 'sparkles' | 'download' | 'play'
  | 'pause' | 'link' | 'alert' | 'clock' | 'book' | 'layers' | 'eye' | 'arrowLeft' | 'arrowRight' | 'info' | 'more' | 'settings' | 'folder' | 'shield' | 'zap';

const ICON_PATHS: Record<IconName, React.ReactNode> = {
  database: <><ellipse cx="12" cy="5.5" rx="7.5" ry="3" /><path d="M4.5 5.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" /><path d="M4.5 11.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" /></>,
  mcp: <><circle cx="6" cy="6" r="2.2" /><circle cx="18" cy="6" r="2.2" /><circle cx="12" cy="18" r="2.2" /><path d="M6 8.2v2.3c0 1.6 1.3 2.8 2.9 2.8h6.2c1.6 0 2.9-1.2 2.9-2.8V8.2M12 13.3V15.8" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  refresh: <><path d="M20 11a8 8 0 0 0-14.6-4L4 9" /><path d="M4 4v5h5" /><path d="M4 13a8 8 0 0 0 14.6 4l1.4-2" /><path d="M20 20v-5h-5" /></>,
  upload: <><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></>,
  trash: <><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13" /><path d="M10 11v6M14 11v6" /></>,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  chevronRight: <path d="m9 5 7 7-7 7" />,
  chevronLeft: <path d="m15 5-7 7 7 7" />,
  chevronDown: <path d="m5 9 7 7 7-7" />,
  file: <><path d="M6 3h8l4 4v14H6V3Z" /><path d="M14 3v4h4M9 12h6M9 16h6" /></>,
  table: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M3.5 9.5h17M3.5 14.5h17M9.5 4.5v15M15 4.5v15" /></>,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.5" /><path d="m4 17 5-4 4 3 3-2 4 4" /></>,
  av: <><rect x="3" y="5" width="13" height="14" rx="2" /><path d="m16 10 5-3v10l-5-3" /></>,
  sparkles: <><path d="m12 3 1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Z" /><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" /></>,
  download: <><path d="M12 4v12M7 11l5 5 5-5" /><path d="M4 19h16" /></>,
  play: <path d="m8 5 11 7-11 7V5Z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" /></>,
  alert: <><path d="M12 3.5 22 20H2L12 3.5Z" /><path d="M12 9v5M12 17.2v.3" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>,
  book: <><path d="M4 5.5c2.8-1 5.5-1 8 .5 2.5-1.5 5.2-1.5 8-.5V19c-2.8-1-5.5-1-8 .5-2.5-1.5-5.2-1.5-8-.5V5.5Z" /><path d="M12 6v13.5" /></>,
  layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.8" /></>,
  arrowLeft: <path d="M19 12H5M11 6l-6 6 6 6" />,
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6" />,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.3" /></>,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" /></>,
  folder: <path d="M3.5 6.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v8.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V6.5Z" />,
  shield: <><path d="M12 3 19.5 6v5.5c0 4.6-3 7.8-7.5 9.5-4.5-1.7-7.5-4.9-7.5-9.5V6L12 3Z" /><path d="m8.5 12 2.3 2.3 4.7-4.8" /></>,
  zap: <path d="M13 2.5 4.5 13.5H11L10 21.5l8.5-11H12l1-8Z" />,
};

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICON_PATHS[name]}
    </svg>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <span className="ldb-spin"><svg width={size} height={size} viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeOpacity=".22" strokeWidth="2.6" /><path d="M20.5 12a8.5 8.5 0 0 0-8.5-8.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg></span>;
}

export function Button({ children, icon, variant = 'secondary', size, loading, disabled, onClick, title, type = 'button', className = '', style }: {
  children?: React.ReactNode; icon?: IconName; variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid'; size?: 'sm' | 'xs';
  loading?: boolean; disabled?: boolean; onClick?: (e: React.MouseEvent) => void; title?: string; type?: 'button' | 'submit'; className?: string; style?: React.CSSProperties;
}) {
  const cls = ['ldb-btn', variant !== 'secondary' ? variant.replace('-', ' ') : '', size || '', className].filter(Boolean).join(' ');
  return <button type={type} className={cls} onClick={onClick} disabled={disabled || loading} title={title} style={style}>{loading ? <Spinner size={14} /> : icon ? <Icon name={icon} size={size === 'xs' ? 13 : 15} /> : null}{children}</button>;
}

export function IconButton({ icon, title, onClick, danger, disabled, size = 16, className = '' }: { icon: IconName; title: string; onClick?: (e: React.MouseEvent) => void; danger?: boolean; disabled?: boolean; size?: number; className?: string }) {
  return <button type="button" className={`ldb-icon-btn ${danger ? 'danger' : ''} ${className}`} title={title} aria-label={title} onClick={onClick} disabled={disabled}><Icon name={icon} size={size} /></button>;
}

export function Modal({ title, subtitle, onClose, children, footer, width, className = '' }: {
  title: React.ReactNode; subtitle?: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; width?: number | string; className?: string;
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      // A customizable select sends Escape from its focused option, before the picker closes.
      if (e.target instanceof HTMLOptionElement || (e.target instanceof HTMLSelectElement &&
          CSS.supports('selector(select:open)') && e.target.matches(':open'))) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="ldb-modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`ldb-modal ${className}`} style={width ? { width: typeof width === 'number' ? `min(${width}px, 100%)` : width } : undefined} role="dialog" aria-modal="true" onMouseDown={e => e.stopPropagation()}>
        <div className="ldb-modal-head">
          <div><h3 className="ldb-modal-title">{title}</h3>{subtitle ? <div className="ldb-modal-sub">{subtitle}</div> : null}</div>
          <IconButton icon="close" title="关闭" onClick={onClose} />
        </div>
        <div className="ldb-modal-body">{children}</div>
        {footer ? <div className="ldb-modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Field({ label, required, hint, children, className = '' }: { label?: React.ReactNode; required?: boolean; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <label className={`ldb-field ${className}`}>{label ? <span className="ldb-label">{label}{required ? <span className="req">*</span> : null}</span> : null}{children}{hint ? <span className="ldb-hint">{hint}</span> : null}</label>;
}

const canStyleSelect = 'HTMLSelectedContentElement' in globalThis &&
  globalThis.CSS?.supports('appearance: base-select') && CSS.supports('selector(select::picker(select))');

// A separate label allows long names to truncate without hiding the chevron.
export function Select({ children, className = '', ...props }: React.ComponentPropsWithoutRef<'select'>) {
  const field = React.useRef<HTMLSelectElement>(null);
  React.useLayoutEffect(() => {
    // A renamed dataset or updated row count can keep the same option value.
    const select = field.current;
    if (!canStyleSelect || !select) return;
    const displayed = select.querySelector('selectedcontent');
    const label = select.selectedOptions[0]?.textContent ?? '';
    if (displayed && displayed.textContent !== label) displayed.textContent = label;
  }, [children, props.value]);
  return <select ref={field} {...props} className={`ldb-select ${className}`}>
    {canStyleSelect && <button type="button">{React.createElement('selectedcontent')}</button>}
    {children}
  </select>;
}

export function Empty({ icon = 'database', title, desc, action }: { icon?: IconName; title: string; desc?: React.ReactNode; action?: React.ReactNode }) {
  return <div className="ldb-empty"><span className="icon"><Icon name={icon} size={23} /></span><h3>{title}</h3>{desc ? <p>{desc}</p> : null}{action ? <div style={{ marginTop: 6 }}>{action}</div> : null}</div>;
}

export function Pagination({ page, pageSize, total, onChange, onPageSize }: { page: number; pageSize: number; total: number; onChange: (p: number) => void; onPageSize?: (n: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  return (
    <div className="ldb-pagination">
      <span>共 {total} 条</span>
      {onPageSize ? <Select aria-label="每页条数" className="sm" style={{ width: 96 }} value={pageSize} onChange={e => onPageSize(Number(e.target.value))}>{[10, 20, 50, 100].map(n => <option key={n} value={n}>{n} 条/页</option>)}</Select> : null}
      <IconButton icon="chevronLeft" title="上一页" disabled={page <= 1} onClick={() => onChange(page - 1)} />
      <span style={{ minWidth: 58, textAlign: 'center' }}>{page} / {pages}</span>
      <IconButton icon="chevronRight" title="下一页" disabled={page >= pages} onClick={() => onChange(page + 1)} />
    </div>
  );
}

const STATUS_TONE: Record<string, string> = {
  ready: 'green', succeeded: 'green', connected: 'green', active: 'green', synced: 'green', completed: 'green',
  pending: 'warn', queued: 'warn', running: 'accent', indexing: 'accent', partial: 'warn', stale: 'warn', paused: 'warn', cancelled: 'gray',
  failed: 'red', error: 'red', unreachable: 'red', needs_auth: 'warn',
  empty: 'gray', disabled: 'gray', untested: 'gray', disconnected: 'gray', draft: 'gray',
};
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const tone = STATUS_TONE[status] || 'gray';
  const text = label ?? ({ ready: '已就绪', succeeded: '已完成', connected: '可用', pending: '待处理', queued: '排队中', running: '执行中', indexing: '索引中', partial: '部分失败', stale: '需同步', failed: '失败', empty: '空', disabled: '已停用', untested: '未检测', disconnected: '已断开', paused: '已暂停', cancelled: '已取消', unreachable: '不可达', needs_auth: '需授权', synced: '已同步' } as Record<string, string>)[status] ?? status;
  return <span className={`ldb-badge ${tone}`}><i className="ldb-dot" />{text}</span>;
}

export function Tabs({ tabs, value, onChange }: { tabs: Array<{ key: string; label: React.ReactNode; count?: number }>; value: string; onChange: (key: string) => void }) {
  return <div className="ldb-tabs">{tabs.map(t => <button key={t.key} type="button" className={`ldb-tab ${value === t.key ? 'active' : ''}`} onClick={() => onChange(t.key)}>{t.label}{t.count !== undefined ? <span className="count">{t.count}</span> : null}</button>)}</div>;
}

export function Segmented({ options, value, onChange }: { options: Array<{ value: string; label: string }>; value: string; onChange: (v: string) => void }) {
  return <div className="ldb-seg">{options.map(o => <button key={o.value} type="button" className={value === o.value ? 'active' : ''} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}

export function TagsInput({ value, onChange, placeholder = '输入后按回车添加标签' }: { value: string[]; onChange: (tags: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = React.useState('');
  const tags = Array.isArray(value) ? value : [];
  const add = () => {
    const parts = draft.split(/[,，\n]/).map(s => s.trim()).filter(Boolean);
    if (!parts.length) return;
    const next = [...tags];
    for (const p of parts) if (!next.includes(p)) next.push(p);
    onChange(next.slice(0, 20)); setDraft('');
  };
  return (
    <div className="ldb-input" style={{ height: 'auto', minHeight: 34, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', padding: '4px 7px' }}>
      {tags.map(t => <span key={t} className="ldb-badge accent" style={{ gap: 3 }}>{t}<button type="button" onClick={() => onChange(tags.filter(x => x !== t))} style={{ border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 0, display: 'inline-flex' }} aria-label={`移除 ${t}`}><Icon name="close" size={11} /></button></span>)}
      <input value={draft} onChange={e => setDraft(e.target.value)} onBlur={add} placeholder={tags.length ? '' : placeholder} onKeyDown={e => { if (e.key === 'Enter' || e.key === ',' || e.key === '，') { e.preventDefault(); add(); } else if (e.key === 'Backspace' && !draft && tags.length) onChange(tags.slice(0, -1)); }} style={{ border: 0, outline: 0, background: 'transparent', color: 'var(--text)', flex: 1, minWidth: 90, height: 24, fontSize: 13, fontFamily: 'inherit' }} />
    </div>
  );
}

export function CopyButton({ text, label = '复制', size = 'sm' }: { text: string; label?: string; size?: 'sm' | 'xs' }) {
  const [done, setDone] = React.useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
    setDone(true); setTimeout(() => setDone(false), 1500);
  };
  return <Button size={size} variant="ghost" icon={done ? 'check' : 'copy'} onClick={copy}>{done ? '已复制' : label}</Button>;
}

export function Highlight({ text, terms }: { text: string; terms: string[] }) {
  const clean = (terms || []).filter(t => t && t.length > 0).sort((a, b) => b.length - a.length);
  if (!clean.length) return <>{text}</>;
  const re = new RegExp(`(${clean.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  const parts = String(text).split(re);
  return <>{parts.map((p, i) => i % 2 === 1 ? <mark key={i} className="ldb-mark">{p}</mark> : <React.Fragment key={i}>{p}</React.Fragment>)}</>;
}

export function JsonView({ value, maxHeight = 300 }: { value: unknown; maxHeight?: number }) {
  return <pre className="ldb-code" style={{ maxHeight, overflow: 'auto', margin: 0 }}>{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre>;
}

/* ---------------------------------- Toast & Confirm ---------------------------------- */

export type Notify = (text: string, type?: 'success' | 'error' | 'info') => void;

export function useToasts() {
  const [toasts, setToasts] = React.useState<Array<{ id: number; text: string; type: 'success' | 'error' | 'info' }>>([]);
  const seq = React.useRef(0);
  const notify: Notify = React.useCallback((text, type = 'success') => {
    const id = ++seq.current;
    setToasts(list => [...list.slice(-3), { id, text, type }]);
    setTimeout(() => setToasts(list => list.filter(t => t.id !== id)), type === 'error' ? 6500 : 3800);
  }, []);
  const host = <div className="ldb-toasts">{toasts.map(t => <div key={t.id} className={`ldb-toast ${t.type}`}><span style={{ marginTop: 1, flex: 'none', color: t.type === 'error' ? 'var(--danger)' : t.type === 'success' ? 'var(--success)' : 'var(--accent)' }}><Icon name={t.type === 'error' ? 'alert' : t.type === 'success' ? 'check' : 'info'} size={15} /></span><span style={{ flex: 1 }}>{t.text}</span><button type="button" onClick={() => setToasts(list => list.filter(x => x.id !== t.id))} style={{ border: 0, background: 'transparent', color: 'var(--text3)', cursor: 'pointer', padding: 0 }} aria-label="关闭"><Icon name="close" size={14} /></button></div>)}</div>;
  return { toasts, notify, host };
}

export interface ConfirmOptions { title: string; message: React.ReactNode; confirmText?: string; cancelText?: string; danger?: boolean }
export function useConfirm() {
  const [state, setState] = React.useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const ask = React.useCallback((options: ConfirmOptions) => new Promise<boolean>(resolve => setState({ ...options, resolve })), []);
  const close = (value: boolean) => { state?.resolve(value); setState(null); };
  const element = state ? (
    <Modal title={state.title} onClose={() => close(false)} width={440} footer={<><Button onClick={() => close(false)}>{state.cancelText || '取消'}</Button><Button variant={state.danger ? 'danger-solid' : 'primary'} onClick={() => close(true)}>{state.confirmText || '确认'}</Button></>}>
      <div style={{ fontSize: 13.5, lineHeight: 1.7, color: 'var(--text2)' }}>{state.message}</div>
    </Modal>
  ) : null;
  return { ask, confirmElement: element };
}

export function ProgressBar({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'green' | 'red' }) {
  const pct = Math.max(0, Math.min(100, Math.round((Number(value) || 0) * 100)));
  return <div className={`ldb-progress ${tone === 'green' ? 'green' : tone === 'red' ? 'red' : ''}`}><i style={{ width: `${pct}%` }} /></div>;
}

export function typeIcon(type: string): IconName {
  if (type === 'data' || type === 'table') return 'table';
  if (type === 'image') return 'image';
  if (type === 'av') return 'av';
  return 'file';
}

export function typeTone(type: string): string {
  if (type === 'data' || type === 'table') return 'green';
  if (type === 'image') return 'purple';
  if (type === 'av') return 'warn';
  return '';
}
