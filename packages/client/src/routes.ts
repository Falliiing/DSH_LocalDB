export type PendingRoute = { view: 'kb' | 'dataset' | 'task' | 'db-tab' | 'mcp-tab'; id?: string; tab?: string } | null;

/** 宿主（例如 Claude 桌面皮肤插件）可选提供的导航接管：返回 true 表示已接管，不再切换 DSH 原生面板。 */
export interface LocalDbHostHandler {
  navigate?(route: NonNullable<PendingRoute>): boolean | void;
}

let pending: PendingRoute = null;
let navigator: ((route: PendingRoute) => void) | null = null;

function hostHandler(): LocalDbHostHandler | undefined {
  try { return (window as any).__DSH_LOCALDB_HOST__ as LocalDbHostHandler | undefined; } catch { return undefined; }
}

export function setPendingRoute(route: PendingRoute): void {
  pending = route;
  try { window.dispatchEvent(new CustomEvent('dsh-localdb:route', { detail: route })); } catch { /* ignore */ }
}

export function takePendingRoute(): PendingRoute {
  const route = pending;
  pending = null;
  return route;
}

export function registerDatabaseNavigator(fn: (route: PendingRoute) => void): void {
  navigator = fn;
}

/** 从 MCP 页面跨面板跳转到“数据库”并定位到数据集 / 知识库 / 任务。 */
export function navigateDatabase(route: PendingRoute): void {
  setPendingRoute(route);
  try {
    const host = hostHandler();
    if (route && host && typeof host.navigate === 'function') {
      if (host.navigate(route) === true) return;
    }
  } catch { /* ignore */ }
  try {
    if (navigator) navigator(route);
    else window.dispatchEvent(new CustomEvent('dsh-localdb:route', { detail: route }));
  } catch { /* ignore */ }
}

/** 从其他位置切到 MCP 面板指定标签（已有连接 / 接手导入 / 同步记录）。 */
export function navigateMcpTab(tab: string): void {
  const route: PendingRoute = { view: 'mcp-tab', tab };
  pending = route;
  try {
    const host = hostHandler();
    if (host && typeof host.navigate === 'function' && host.navigate(route as NonNullable<PendingRoute>) === true) return;
  } catch { /* ignore */ }
  try { window.dispatchEvent(new CustomEvent('dsh-localdb:route', { detail: route })); } catch { /* ignore */ }
  try { window.dispatchEvent(new CustomEvent('dsh-localdb:mcp-tab', { detail: tab })); } catch { /* ignore */ }
}