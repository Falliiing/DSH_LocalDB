import * as React from 'react';

export const PanelVisible = React.createContext(true);

/** Schedule after completion. A hidden page owns no timer and never cancels a host job. */
export function visibleSchedule(run: () => Promise<number | null>, firstDelay = 0): () => void {
  let stopped = false, running = false, resume = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function schedule(ms: number) {
    clearTimeout(timer);
    if (stopped || document.hidden) return;
    if (ms === 0) void tick();
    else timer = setTimeout(() => void tick(), ms);
  }
  async function tick() {
    if (stopped || document.hidden) return;
    if (running) { resume = true; return; }
    running = true;
    let delay: number | null;
    try { delay = await run(); }
    catch { delay = 5000; }
    finally { running = false; }
    if (stopped) return;
    if (delay === null) { dispose(); return; }
    const next = resume ? 0 : delay;
    resume = false;
    schedule(next);
  }
  function changed() { if (document.hidden) clearTimeout(timer); else schedule(0); }
  function dispose() {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', changed);
  }
  document.addEventListener('visibilitychange', changed);
  schedule(firstDelay);
  return dispose;
}

export function useVisibleRefresh(enabled: boolean, ms: number, action: () => Promise<unknown>) {
  const shown = React.useContext(PanelVisible);
  const wasHidden = React.useRef(!shown);
  const current = React.useRef(action);
  React.useLayoutEffect(() => { current.current = action; });
  React.useEffect(() => {
    if (!shown) { wasHidden.current=true; return; }
    const delay=wasHidden.current ? 0 : ms;
    wasHidden.current=false;
    if (!enabled) return;
    return visibleSchedule(async () => { await current.current(); return ms; }, delay);
  }, [enabled, ms, shown]);
}

// A late result from a previous space, detail page or search cannot replace
// the latest one. A manual reload may supersede a poll, never the reverse.
export function useReader<T>(
  read: () => Promise<T>, publish: (data:T) => void, failure: (error:unknown,silent:boolean)=>void,
  loading: ((value:boolean)=>void) | undefined, dependencies: React.DependencyList,
) {
  const state = React.useMemo(() => ({ mounted:false, request:0, busy:false }), dependencies);
  React.useLayoutEffect(() => {
    state.mounted=true;
    return () => { state.mounted=false; state.request++; state.busy=false; };
  },[state]);
  return React.useCallback(async (silent=false) => {
    if (!state.mounted || (silent && state.busy)) return;
    const id=++state.request;
    state.busy=true;
    if (!silent) loading?.(true);
    try {
      const result=await read();
      if (id===state.request) publish(result);
    } catch (e) {
      if (id===state.request) failure(e,silent);
    } finally {
      if (id===state.request) { state.busy=false; loading?.(false); }
    }
  },[state]);
}

