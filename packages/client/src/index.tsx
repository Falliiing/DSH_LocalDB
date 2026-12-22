import * as React from 'react';
import { ensureStyles } from './styles';
import { Icon, Button } from './ui';
import { DatabaseApp } from './db-data';
import { McpApp } from './mcp-page';
import { PanelVisible } from './refresh';
import { registerDatabaseNavigator, navigateMcpTab, type PendingRoute } from './routes';

export const inject = ['slots'];

const PANEL_HOME = 'localdb.home';
const PANEL_MCP = 'localdb.mcp';

/** 取布局服务（旧版本可能没有 layout，或只能通过 ctx.get 读取）。 */
function getLayout(ctx: any): { selectPanel?: (id: string | null) => void } | undefined {
  try {
    const viaGet = typeof ctx?.get === 'function' ? ctx.get('layout') : undefined;
    if (viaGet && typeof viaGet.selectPanel === 'function') return viaGet;
  } catch { /* ignore */ }
  try {
    const direct = ctx?.layout;
    if (direct && typeof direct.selectPanel === 'function') return direct;
  } catch { /* ignore */ }
  return undefined;
}

function selectMainPanel(ctx: any, id: string): boolean {
  const layout = getLayout(ctx);
  if (!layout?.selectPanel) return false;
  try { layout.selectPanel(id); return true; } catch { return false; }
}

/** 检查标准插槽是否已经接受了本插件的 main 面板注册（用于判断是否需要旧版本悬浮兜底）。 */
function standardRegistered(ctx: any): boolean {
  try {
    const slots = ctx?.slots;
    const list = typeof slots?.entries === 'function' ? slots.entries('main') : typeof slots?.entriesOfSlot === 'function' ? slots.entriesOfSlot('main') : null;
    if (Array.isArray(list)) return list.some((entry: any) => entry?.options?.key === PANEL_HOME || entry?.options?.key === PANEL_MCP);
  } catch { /* ignore */ }
  return false;
}

class PluginBoundary extends React.Component<{ label: string; children?: React.ReactNode }, { error: Error | null }> {
  constructor(props: { label: string; children?: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { try { console.error('[localdb] UI error:', error); } catch { /* ignore */ } }
  render() {
    if (this.state.error) {
      return (
        <div className="ldb-root"><div className="ldb-shell">
          <div className="ldb-alert error" style={{ alignItems: 'flex-start' }}>
            <Icon name="alert" size={17} />
            <div style={{ flex: 1 }}>
              <b>{this.props.label}界面渲染出错</b>
              <div className="ldb-small" style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{this.state.error.message || String(this.state.error)}</div>
              <div className="ldb-hint" style={{ marginTop: 4 }}>数据不会丢失：可点击重试，或重启 DSH 后再打开；如持续出现请查看 DSH 日志。</div>
            </div>
            <Button size="sm" onClick={() => this.setState({ error: null })}>重试渲染</Button>
          </div>
        </div></div>
      );
    }
    return this.props.children;
  }
}

function HomePage() {
  ensureStyles();
  return <PluginBoundary label="数据库"><DatabaseApp /></PluginBoundary>;
}

function McpPage() {
  ensureStyles();
  return <PluginBoundary label="MCP"><McpApp /></PluginBoundary>;
}

export interface LocalDbDatabaseViewProps {
  active?: boolean;
  initialRoute?: PendingRoute;
  /** 嵌入到宿主（如 Claude 桌面皮肤）或数据库内嵌视图时固定展示的栏目；MCP 也是数据库工作台的一个页签。 */
  embeddedView?: 'kb' | 'dataset' | 'task' | 'mcp';
}

/** 供其他插件（如 Claude 桌面皮肤）嵌入渲染的数据库视图。 */
export function LocalDbDatabaseView({ initialRoute, embeddedView, active=true }: LocalDbDatabaseViewProps) {
  ensureStyles();
  return <PanelVisible.Provider value={active}><PluginBoundary label="数据库"><DatabaseApp initialRoute={initialRoute} embeddedView={embeddedView} /></PluginBoundary></PanelVisible.Provider>;
}

/** 供其他插件（如 Claude 桌面皮肤）嵌入渲染的 MCP 视图。 */
export function LocalDbMcpView() {
  ensureStyles();
  return <PluginBoundary label="MCP"><McpApp /></PluginBoundary>;
}

/** 暴露跨插件 UI 桥接：同源 React 实例可直接渲染这些组件。 */
export const LOCALDB_BRIDGE_VERSION = 1;
function installLocalDbBridge(): void {
  try {
    if (typeof window === 'undefined') return;
    (window as any).__DSH_LOCALDB__ = {
      version: LOCALDB_BRIDGE_VERSION,
      ensureStyles,
      DatabaseView: LocalDbDatabaseView,
      McpView: LocalDbMcpView,
    };
    if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      try { window.dispatchEvent(new CustomEvent('dsh-localdb:ready')); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}
installLocalDbBridge();

function DatabasePanelIcon({ size = 18 }: { size?: number }) {
  return <Icon name="database" size={size} />;
}

/**
 * 旧版本/特殊构建兜底：当 sidebar.panellist 与 main 插槽不可用（标准注册未生效）时，
 * 通过 shell.overlay 提供一个悬浮入口和自渲染面板，功能与标准面板完全一致。
 */
function FallbackRoot({ ctx }: { ctx: any }) {
  const [showFab, setShowFab] = React.useState(false);
  const [standard, setStandard] = React.useState(() => standardRegistered(ctx));
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<'home' | 'mcp'>('home');
  React.useEffect(() => {
    ensureStyles();
    if (standard) return;
    const check = () => {
      const ok = standardRegistered(ctx);
      if (ok) { setStandard(true); setShowFab(false); setOpen(false); return true; }
      return false;
    };
    if (check()) return;
    let timer: ReturnType<typeof setTimeout>;
    const retry = () => {
      if (!check()) { setShowFab(true); timer=setTimeout(retry,5000); }
    };
    timer = setTimeout(retry, 2400);
    return () => clearTimeout(timer);
  }, [ctx, standard]);
  React.useEffect(() => {
    if (standard) return;
    const onOpen = (e: any) => {
      if (standardRegistered(ctx)) return;
      setTab(e?.detail === 'mcp' ? 'mcp' : 'home');
      setOpen(true);
    };
    window.addEventListener('dsh-localdb:open-panel', onOpen as EventListener);
    return () => window.removeEventListener('dsh-localdb:open-panel', onOpen as EventListener);
  }, [ctx,standard]);
  if (standard) return null;
  if (!open) {
    if (!showFab) return null;
    return (
      <div className="ldb-fab-wrap">
        <button type="button" className="ldb-fab" title="打开 DSH 本地数据库（旧版本兼容入口）" onClick={() => setOpen(true)}>
          <Icon name="database" size={16} /><span>本地数据库</span>
        </button>
      </div>
    );
  }
  return (
    <div className="ldb-fallback-mask">
      <div className="ldb-fallback-panel">
        <div className="ldb-fallback-head">
          <div className="ldb-row" style={{ gap: 6 }}>
            <button type="button" className={`ldb-tab ${tab === 'home' ? 'active' : ''}`} onClick={() => setTab('home')}><Icon name="database" size={15} />数据库</button>
            <button type="button" className={`ldb-tab ${tab === 'mcp' ? 'active' : ''}`} onClick={() => setTab('mcp')}><Icon name="mcp" size={15} />MCP</button>
          </div>
          <div className="ldb-row" style={{ gap: 6 }}>
            <Button size="sm" variant="ghost" icon="close" onClick={() => setOpen(false)}>关闭</Button>
          </div>
        </div>
        <div className="ldb-fallback-body">
          <PluginBoundary label={tab === 'home' ? '数据库' : 'MCP'}>{tab === 'home' ? <DatabaseApp /> : <McpApp />}</PluginBoundary>
        </div>
      </div>
    </div>
  );
}

export function apply(ctx: any): void {
  ensureStyles();
  let standardOk = false;
  try {
    if (typeof ctx?.slots?.inject === 'function' && typeof ctx?.slots?.register === 'function') {
      // 标准路径：左侧导航只保留“数据库”入口；数据库工作台使用插件内部左侧栏切换（知识库/数据集/任务/MCP），皮肤内嵌时由皮肤左侧“工作台”导航切换
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_HOME }, HomePage));
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_MCP }, McpPage));
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_HOME, order: 55, label: '数据库' }, DatabasePanelIcon));
      standardOk = true;
    }
  } catch (error) {
    standardOk = false;
    try { console.warn('[localdb] 标准插槽注册失败，将使用兼容入口：', error); } catch { /* ignore */ }
  }
  // 兜底路径：无论标准注册是否抛错，都尝试挂载 shell.overlay 的延迟显隐入口。
  // 标准路径正常时它不渲染任何界面；旧版本缺少 panellist/main 时自动提供悬浮入口和完整功能面板。
  try {
    if (typeof ctx?.slots?.inject === 'function' && typeof ctx?.slots?.register === 'function') {
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'localdb.compat-entry', order: 80 }, () => <FallbackRoot ctx={ctx} />));
    }
  } catch (error) {
    try { console.warn('[localdb] shell.overlay 兼容入口不可用：', error); } catch { /* ignore */ }
  }
  // 跨面板跳转：MCP → 知识库/数据集/任务由数据库主面板内的页签处理；MCP 页签深链也切回数据库主面板
  registerDatabaseNavigator((route) => {
    if (!route) return;
    const ok = selectMainPanel(ctx, PANEL_HOME);
    if (!ok) {
      try { window.dispatchEvent(new CustomEvent('dsh-localdb:open-panel', { detail: 'home' })); } catch { /* ignore */ }
    }
  });
  void standardOk;
  void navigateMcpTab;
}
