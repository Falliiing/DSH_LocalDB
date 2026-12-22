export const CSS = `
.ldb-root {
  --bg: var(--dsw-alias-bg-base, #ffffff);
  --panel: var(--dsw-alias-bg-layer-1, #ffffff);
  --layer2: var(--dsw-alias-bg-layer-2, #f6f7f9);
  --layer3: var(--dsw-alias-bg-layer-3, #eef0f4);
  --border: var(--dsw-alias-border-l2, #e3e5ea);
  --border-soft: var(--dsw-alias-border-l1, #eef0f3);
  --border-strong: var(--dsw-alias-border-l3, #cfd3db);
  --text: var(--dsw-alias-label-primary, #1c1f26);
  --text2: var(--dsw-alias-label-secondary, #4d5563);
  --text3: var(--dsw-alias-label-tertiary, #8a919e);
  --accent: var(--dsw-alias-state-business-primary, #3b6cff);
  --ldb-pick: var(--ldb-picker-accent, var(--accent));
  --ldb-pick-bg: var(--pick-fill, color-mix(in srgb, var(--ldb-pick) 12%, var(--panel)));
  --ldb-pick-edge: var(--pick-edge, color-mix(in srgb, var(--ldb-pick) 75%, var(--border)));
  --accent-soft: color-mix(in srgb, var(--accent) 10%, transparent);
  --accent-border: color-mix(in srgb, var(--accent) 32%, transparent);
  --danger: var(--dsw-alias-state-error-primary, #e5484d);
  --danger-soft: color-mix(in srgb, var(--danger) 10%, transparent);
  --success: var(--dsw-alias-state-success-primary, #18a058);
  --success-soft: color-mix(in srgb, var(--success) 12%, transparent);
  --warn: var(--dsw-alias-state-warn-primary, #d97706);
  --warn-soft: color-mix(in srgb, var(--warn) 12%, transparent);
  --hover: var(--dsw-alias-interactive-bg-hover, rgba(120, 130, 150, 0.08));
  --active: var(--dsw-alias-interactive-bg-active, rgba(120, 130, 150, 0.14));
  --radius: var(--dsw-radius-md, 10px);
  --radius-sm: var(--dsw-radius-sm, 7px);
  --radius-lg: var(--dsw-radius-lg, 14px);
  --shadow: 0 12px 36px rgba(15, 23, 42, 0.16), 0 2px 8px rgba(15, 23, 42, 0.08);
  --mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  height: 100%;
  width: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  background: var(--bg);
  color: var(--text);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
  font-size: 14px;
  line-height: 1.55;
  box-sizing: border-box;
}
.ldb-root *, .ldb-root *::before, .ldb-root *::after { box-sizing: border-box; }
.ldb-root.ldb-embedded { font-family: var(--ui, var(--dsw-font-family, inherit)); }
.ldb-root ::-webkit-scrollbar { width: 10px; height: 10px; }
.ldb-root ::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--text3) 36%, transparent); border-radius: 8px; border: 2px solid transparent; background-clip: content-box; }
.ldb-shell { max-width: 1280px; margin: 0 auto; padding: 26px 32px 64px; }
.ldb-shell.narrow { max-width: 1120px; }
.ldb-frame { min-height: 100%; }
.ldb-frame.has-sidenav { max-width: 1440px; margin: 0 auto; display: flex; align-items: flex-start; }
.ldb-frame.has-sidenav > .ldb-shell { flex: 1; min-width: 0; max-width: none; margin: 0; }
.ldb-sidenav { position: sticky; top: 0; align-self: flex-start; flex: 0 0 212px; width: 212px; padding: 26px 0 26px 24px; display: flex; flex-direction: column; gap: 4px; }
.ldb-sidenav-head { font-size: 12px; font-weight: 600; color: var(--text3); letter-spacing: .04em; padding: 0 12px 8px; }
.ldb-sidenav-nav { display: flex; flex-direction: column; gap: 4px; }
.ldb-sidenav-item { appearance: none; border: 0; background: transparent; color: var(--text2); width: 100%; height: 40px; padding: 0 12px; border-radius: 10px; display: flex; align-items: center; gap: 9px; font: inherit; font-size: 14px; font-weight: 500; cursor: pointer; text-align: left; transition: background .12s, color .12s; }
.ldb-sidenav-item:hover { background: var(--hover); color: var(--text); }
.ldb-sidenav-item.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.ldb-sidenav-item .count { margin-left: auto; font-size: 11.5px; background: var(--panel); color: var(--text2); padding: 1px 6px; border-radius: 10px; }
.ldb-sidenav-item.active .count { color: var(--accent); }
.ldb-sidenav-foot { margin-top: 14px; padding: 12px 12px 0; border-top: 1px solid var(--border-soft); font-size: 12px; color: var(--text3); line-height: 1.55; overflow-wrap: anywhere; }
.ldb-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; margin-bottom: 18px; }
.ldb-title { font-size: 24px; font-weight: 650; letter-spacing: -0.02em; margin: 0; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ldb-subtitle { margin: 6px 0 0; color: var(--text2); font-size: 13.5px; max-width: 760px; }
.ldb-header-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; flex-shrink: 0; }
.ldb-header > div:first-child { min-width: 0; }
.ldb-h2 { font-size: 16px; font-weight: 620; margin: 0 0 10px; display: flex; align-items: center; gap: 8px; }
.ldb-h3 { font-size: 14px; font-weight: 600; margin: 0 0 8px; }
.ldb-muted { color: var(--text3); }
.ldb-secondary { color: var(--text2); }
.ldb-small { font-size: 12.5px; }
.ldb-mono { font-family: var(--mono); font-size: 12.5px; }
.ldb-row { display: flex; align-items: center; gap: 8px; }
.ldb-row.wrap { flex-wrap: wrap; }
.ldb-between { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ldb-spacer { flex: 1; }
.ldb-stack { display: flex; flex-direction: column; gap: 12px; }
.ldb-grid { display: grid; gap: 14px; }
.ldb-hidden { display: none !important; }
.ldb-nowrap { white-space: nowrap; }
.ldb-ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }

.ldb-btn { appearance: none; border: 1px solid var(--border); background: var(--panel); color: var(--text); height: 34px; padding: 0 13px; border-radius: 8px; font-size: 13.5px; font-weight: 500; display: inline-flex; align-items: center; justify-content: center; gap: 6px; cursor: pointer; white-space: nowrap; transition: background .12s, border-color .12s, opacity .12s; font-family: inherit; }
.ldb-btn:hover { background: var(--hover); }
.ldb-btn:disabled { opacity: .48; cursor: not-allowed; }
.ldb-btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.ldb-btn.primary:hover { filter: brightness(1.06); background: var(--accent); }
.ldb-btn.danger { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 36%, var(--border)); }
.ldb-btn.danger:hover { background: var(--danger-soft); }
.ldb-btn.danger.solid { background: var(--danger); color: #fff; border-color: var(--danger); }
.ldb-btn.ghost { border-color: transparent; background: transparent; color: var(--text2); }
.ldb-btn.ghost:hover { background: var(--hover); color: var(--text); }
.ldb-btn.sm { height: 28px; padding: 0 9px; font-size: 12.5px; border-radius: 7px; }
.ldb-btn.xs { height: 24px; padding: 0 7px; font-size: 12px; border-radius: 6px; }
.ldb-btn.link { border: 0; background: transparent; color: var(--accent); padding: 0 4px; height: auto; }
.ldb-btn.link:hover { background: transparent; text-decoration: underline; }
.ldb-icon-btn { width: 32px; height: 32px; padding: 0; border-radius: 8px; border: 1px solid transparent; background: transparent; color: var(--text2); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
.ldb-icon-btn:hover { background: var(--hover); color: var(--text); }
.ldb-icon-btn.sm { width: 26px; height: 26px; border-radius: 6px; }
.ldb-icon-btn.danger:hover { background: var(--danger-soft); color: var(--danger); }

.ldb-input, .ldb-select, .ldb-textarea { width: 100%; border: 1px solid var(--border); background: var(--panel); color: var(--text); border-radius: 8px; padding: 0 10px; height: 34px; font-size: 13.5px; font-family: inherit; outline: none; transition: border-color .12s, box-shadow .12s; }
.ldb-textarea { padding: 8px 10px; height: auto; resize: vertical; min-height: 72px; line-height: 1.55; }
.ldb-input:focus, .ldb-textarea:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
.ldb-input.sm, .ldb-select.sm { height: 30px; font-size: 12.5px; padding: 0 8px; }
.ldb-input:disabled, .ldb-select:disabled { background: var(--layer2); color: var(--text3); cursor: not-allowed; }
.ldb-select { min-width: 0; max-width: 100%; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.ldb-select:enabled:hover { border-color: var(--border-strong); }
.ldb-select:enabled:focus-visible, .ldb-key input:focus { border-color: var(--ldb-pick-edge); box-shadow: 0 0 0 3px var(--ldb-pick-bg); }

/* Keep native selection, keyboard navigation, popup placement and form events. */
@supports (appearance: base-select) and selector(select::picker(select)) {
  .ldb-select, .ldb-select::picker(select) { appearance: base-select; }
  .ldb-select { align-items: center; gap: 6px; line-height: 20px; overflow: hidden; }
  .ldb-select:enabled:open { border-color: var(--ldb-pick-edge); box-shadow: 0 0 0 3px var(--ldb-pick-bg); }
  .ldb-root .ldb-select > button { display: block; flex: 1; min-width: 0; overflow: hidden; pointer-events: none; color: inherit; font: inherit; text-align: start; background: none; padding: 0; border: none; }
  .ldb-select selectedcontent { display: block; flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .ldb-select::picker-icon, .ldb-key::after {
    content: ""; flex: none; margin-inline-start: auto; width: 14px; height: 14px;
    background: currentColor; color: var(--text2);
    clip-path: polygon(13% 37%, 21% 29%, 50% 58%, 79% 29%, 87% 37%, 50% 74%);
  }
  .ldb-select:open::picker-icon, .ldb-key:has([aria-expanded=true])::after { transform: rotate(180deg); color: var(--ldb-pick); }
  .ldb-key { position: relative; anchor-scope: --ldb-key; }
  .ldb-key input.sm { padding-inline-end: 28px; anchor-name: --ldb-key; }
  .ldb-key::after { position: absolute; top: calc(50% - 7px); inset-inline-end: 8px; pointer-events: none; }
  .ldb-key-list {
    position: fixed; inset: 0; position-anchor: --ldb-key; position-area: bottom span-right;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
    position-visibility: anchors-visible; user-select: none;
  }
  .ldb-select::picker(select), .ldb-key-list {
    box-sizing: border-box; margin: 5px 0; padding: 5px; border-radius: 12px;
    border: 1px solid var(--border); background: var(--panel); color: var(--text);
    box-shadow: var(--menu-shadow, 0 2px 6px #1815090d, 0 10px 28px #1815091c);
    min-width: min(max(anchor-size(width), 158px), 100%); width: max-content;
    max-width: min(max(anchor-size(width), 420px), calc(100% - 6px)); max-height: min(336px, calc(100% - 10px));
    overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent;
    font: inherit; font-size: 14px; line-height: 20px; text-align: start;
  }
  .ldb-select option, .ldb-key-list [role=option] {
    display: flex; align-items: center; gap: 12px; min-height: 36px; padding: 7px 10px;
    border-radius: 8px; color: var(--text); background: transparent; cursor: pointer;
    white-space: normal; overflow-wrap: anywhere; font: inherit; text-align: start;
  }
  .ldb-select option:disabled { color: var(--text3); cursor: not-allowed; }
  .ldb-select option:enabled:hover, .ldb-key-list [role=option]:hover { background: var(--hover); }
  .ldb-select option:checked, .ldb-key-list [aria-selected=true] { background: var(--ldb-pick-bg); font-weight: 550; }
  .ldb-select option:checked:enabled:hover, .ldb-key-list [aria-selected=true]:hover {
    background: color-mix(in srgb, var(--ldb-pick) 8%, var(--ldb-pick-bg));
  }
  .ldb-select option:enabled:focus-visible, .ldb-key-list .active {
    outline: 1px solid var(--ldb-pick-edge); outline-offset: -1px;
  }
  .ldb-select option::checkmark, .ldb-key-list [role=option]::after {
    content: ""; order: 1; margin-inline-start: auto; flex: none; width: 16px; height: 16px;
    background: var(--ldb-pick); clip-path: polygon(8% 52%, 16% 44%, 38% 66%, 84% 20%, 92% 28%, 38% 82%);
  }
  .ldb-key-list [aria-selected=false]::after { visibility: hidden; }
  @media (max-width: 600px), (pointer: coarse) {
    .ldb-select option, .ldb-key-list [role=option] { min-height: 42px; }
  }
  @media (forced-colors: active) {
    .ldb-select::picker-icon, .ldb-key::after, .ldb-select option::checkmark, .ldb-key-list [role=option]::after { forced-color-adjust: none; background: CanvasText; }
    .ldb-select option:enabled:focus-visible, .ldb-key-list .active { outline: 2px solid Highlight; }
  }
  @media (prefers-reduced-motion: no-preference) {
    .ldb-select::picker-icon, .ldb-key::after { transition: transform .14s ease, color .12s; }
    .ldb-select::picker(select), .ldb-key-list:popover-open { animation: ldb-open .13s cubic-bezier(.22,.8,.35,1); }
    [data-reduce-motion=true] .ldb-select::picker-icon, [data-reduce-motion=true] .ldb-key::after { transition: none; }
    [data-reduce-motion=true] .ldb-select::picker(select), [data-reduce-motion=true] .ldb-key-list:popover-open { animation: none; }
  }
}
.ldb-search { position: relative; display: flex; align-items: center; min-width: 200px; flex: 1; max-width: 320px; }
.ldb-search .ldb-input { padding-left: 30px; }
.ldb-search .ldb-search-icon { position: absolute; left: 9px; color: var(--text3); pointer-events: none; display: flex; }
.ldb-field { display: flex; min-width: 0; flex-direction: column; gap: 5px; }
.ldb-label { font-size: 12.5px; font-weight: 550; color: var(--text2); display: flex; align-items: center; gap: 4px; }
.ldb-label .req { color: var(--danger); }
.ldb-hint { font-size: 12px; color: var(--text3); line-height: 1.5; }
.ldb-check { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; font-size: 13px; color: var(--text); user-select: none; }
.ldb-check input { accent-color: var(--accent); width: 14px; height: 14px; margin: 0; }
.ldb-range { width: 100%; accent-color: var(--accent); }

.ldb-tabs { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; border-bottom: 1px solid var(--border); margin-bottom: 18px; white-space: nowrap; }
.ldb-tab { appearance: none; border: 0; background: transparent; color: var(--text2); height: 38px; padding: 0 14px; font-size: 14px; font-weight: 500; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; border-bottom: 2px solid transparent; margin-bottom: -1px; font-family: inherit; }
.ldb-tab:hover { color: var(--text); }
.ldb-tab.active { color: var(--accent); border-bottom-color: var(--accent); font-weight: 600; }
.ldb-tab .count { font-size: 12px; background: var(--layer2); color: var(--text2); padding: 1px 6px; border-radius: 10px; }
.ldb-seg { display: inline-flex; background: var(--layer2); padding: 3px; border-radius: 9px; gap: 2px; }
.ldb-seg button { appearance: none; border: 0; background: transparent; height: 27px; padding: 0 11px; border-radius: 7px; font-size: 12.5px; color: var(--text2); cursor: pointer; font-family: inherit; white-space: nowrap; }
.ldb-seg button.active { background: var(--panel); color: var(--text); font-weight: 550; box-shadow: 0 1px 3px rgba(0,0,0,.1); }

.ldb-pills { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ldb-pill { appearance: none; border: 1px solid transparent; background: transparent; height: 30px; padding: 0 11px; border-radius: 16px; font-size: 13px; color: var(--text2); cursor: pointer; display: inline-flex; align-items: center; gap: 5px; font-family: inherit; }
.ldb-pill:hover { background: var(--hover); color: var(--text); }
.ldb-pill.active { background: var(--accent-soft); color: var(--accent); border-color: var(--accent-border); font-weight: 550; }
.ldb-pill .n { font-size: 11.5px; opacity: .8; }

.ldb-badge { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px; border-radius: 6px; font-size: 12px; font-weight: 500; background: var(--layer2); color: var(--text2); white-space: nowrap; line-height: 1; }
.ldb-badge.accent { background: var(--accent-soft); color: var(--accent); }
.ldb-badge.green { background: var(--success-soft); color: var(--success); }
.ldb-badge.warn { background: var(--warn-soft); color: var(--warn); }
.ldb-badge.red { background: var(--danger-soft); color: var(--danger); }
.ldb-badge.gray { background: var(--layer2); color: var(--text3); }
.ldb-badge.outline { background: transparent; border: 1px solid var(--border); color: var(--text2); }
.ldb-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; display: inline-block; }

.ldb-guide { border: 1px solid var(--border-soft); background: var(--layer2); border-radius: 12px; padding: 11px 14px; display: flex; align-items: center; gap: 14px; margin-bottom: 16px; flex-wrap: wrap; }
.ldb-guide-steps { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12.5px; color: var(--text2); flex: 1; }
.ldb-guide-step { display: inline-flex; align-items: center; gap: 6px; }
.ldb-guide-step .num { width: 18px; height: 18px; border-radius: 50%; background: var(--panel); border: 1px solid var(--border); display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 600; color: var(--accent); }
.ldb-guide-arrow { color: var(--text3); }

.ldb-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.ldb-card { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius-lg); }
.ldb-card-pad { padding: 16px 18px; }
.ldb-card-hover:hover { border-color: var(--border-strong); box-shadow: 0 2px 10px rgba(15,23,42,.05); }
.ldb-table-wrap { border: 1px solid var(--border); border-radius: 12px; background: var(--panel); overflow: auto; }
.ldb-table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.ldb-table th { text-align: left; font-weight: 550; font-size: 12.5px; color: var(--text3); padding: 10px 12px; border-bottom: 1px solid var(--border); background: var(--layer2); white-space: nowrap; position: sticky; top: 0; z-index: 1; }
.ldb-table td { padding: 11px 12px; border-bottom: 1px solid var(--border-soft); vertical-align: middle; }
.ldb-table tr:last-child td { border-bottom: 0; }
.ldb-table tbody tr:hover td { background: var(--hover); }
.ldb-table td.num, .ldb-table th.num { text-align: right; font-variant-numeric: tabular-nums; }
.ldb-table.compact th, .ldb-table.compact td { padding: 7px 9px; font-size: 12.5px; }
.ldb-table .actions { display: flex; align-items: center; gap: 2px; justify-content: flex-end; }
.ldb-name-cell { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
.ldb-avatar { width: 34px; height: 34px; border-radius: 9px; flex: none; background: var(--accent-soft); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; }
.ldb-avatar.gray { background: var(--layer2); color: var(--text2); }
.ldb-avatar.green { background: var(--success-soft); color: var(--success); }
.ldb-avatar.warn { background: var(--warn-soft); color: var(--warn); }
.ldb-avatar.purple { background: color-mix(in srgb, #7c5cff 12%, transparent); color: #7c5cff; }
.ldb-name { font-weight: 580; color: var(--text); line-height: 1.4; }
.ldb-desc { font-size: 12.5px; color: var(--text3); margin-top: 2px; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

.ldb-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 54px 24px; text-align: center; color: var(--text2); border: 1px dashed var(--border); border-radius: var(--radius-lg); background: var(--layer2); }
.ldb-empty .icon { width: 46px; height: 46px; border-radius: 14px; background: var(--panel); border: 1px solid var(--border); display: inline-flex; align-items: center; justify-content: center; color: var(--accent); }
.ldb-empty h3 { margin: 2px 0 0; font-size: 15px; font-weight: 600; color: var(--text); }
.ldb-empty p { margin: 0; font-size: 13px; max-width: 460px; color: var(--text3); }

.ldb-pagination { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 12px 2px 0; font-size: 12.5px; color: var(--text2); flex-wrap: wrap; }
.ldb-progress { height: 6px; border-radius: 4px; background: var(--layer3); overflow: hidden; }
.ldb-progress > i { display: block; height: 100%; border-radius: 4px; background: var(--accent); transition: width .25s; }
.ldb-progress.green > i { background: var(--success); }
.ldb-progress.red > i { background: var(--danger); }
.ldb-alert { display: flex; gap: 9px; align-items: flex-start; padding: 10px 12px; border-radius: 10px; font-size: 13px; line-height: 1.5; background: var(--layer2); color: var(--text2); border: 1px solid var(--border-soft); }
.ldb-alert.warn { background: var(--warn-soft); border-color: color-mix(in srgb, var(--warn) 25%, transparent); color: color-mix(in srgb, var(--warn) 80%, var(--text)); }
.ldb-alert.error { background: var(--danger-soft); border-color: color-mix(in srgb, var(--danger) 25%, transparent); color: var(--danger); }
.ldb-alert.info { background: var(--accent-soft); border-color: var(--accent-border); color: color-mix(in srgb, var(--accent) 78%, var(--text)); }
.ldb-alert.success { background: var(--success-soft); border-color: color-mix(in srgb, var(--success) 25%, transparent); color: color-mix(in srgb, var(--success) 75%, var(--text)); }

/* Modal */
.ldb-modal-mask { position: fixed; inset: 0; z-index: 1200; background: rgba(12, 16, 24, 0.48); backdrop-filter: blur(3px); display: flex; align-items: flex-start; justify-content: center; padding: 7vh 20px 30px; overflow-y: auto; }
.ldb-modal { width: min(640px, 100%); background: var(--panel); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow); display: flex; flex-direction: column; max-height: 86vh; overflow: hidden; }
.ldb-modal-head { padding: 16px 20px 12px; border-bottom: 1px solid var(--border-soft); display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex: none; }
.ldb-modal-title { font-size: 17px; font-weight: 640; margin: 0; }
.ldb-modal-sub { font-size: 12.5px; color: var(--text3); margin-top: 3px; }
.ldb-modal-body { padding: 16px 20px; overflow-y: auto; flex: 1; min-height: 0; }
.ldb-modal-foot { padding: 12px 20px; border-top: 1px solid var(--border-soft); display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex: none; background: var(--panel); }
.ldb-sheet { width: min(760px, 100%); }
.ldb-sheet.wide { width: min(920px, 100%); }
.ldb-section { border-top: 1px solid var(--border-soft); margin-top: 16px; padding-top: 14px; }
.ldb-section:first-child { border-top: 0; margin-top: 0; padding-top: 0; }
.ldb-collapse-head { display: flex; align-items: center; justify-content: space-between; width: 100%; border: 0; background: transparent; color: var(--text); padding: 9px 0; cursor: pointer; font-weight: 600; font-size: 13.5px; font-family: inherit; }
.ldb-collapse-head:hover { color: var(--accent); }
.ldb-choice-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.ldb-choice { text-align: left; border: 1.5px solid var(--border); background: var(--panel); border-radius: 12px; padding: 13px 14px; cursor: pointer; display: flex; gap: 11px; align-items: flex-start; color: var(--text); font-family: inherit; position: relative; }
.ldb-choice:hover { border-color: var(--border-strong); background: var(--hover); }
.ldb-choice.active { border-color: var(--accent); background: var(--accent-soft); }
.ldb-choice .ldb-avatar { width: 32px; height: 32px; }
.ldb-choice-title { font-weight: 600; font-size: 14px; }
.ldb-choice-desc { font-size: 12px; color: var(--text3); margin-top: 2px; line-height: 1.45; }
.ldb-choice-grid.four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.ldb-form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 14px; }
.ldb-form-grid .full { grid-column: 1 / -1; }
.ldb-inline-form { background: var(--layer2); border: 1px solid var(--border-soft); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }

/* Toast */
.ldb-toasts { position: fixed; z-index: 2000; right: 22px; bottom: 22px; display: flex; flex-direction: column; gap: 8px; pointer-events: none; max-width: min(440px, calc(100vw - 40px)); }
.ldb-toast { pointer-events: auto; background: var(--panel); color: var(--text); border: 1px solid var(--border); box-shadow: var(--shadow); border-radius: 11px; padding: 10px 13px; font-size: 13.5px; display: flex; align-items: flex-start; gap: 8px; animation: ldb-slide-in .18s ease-out; line-height: 1.45; }
.ldb-toast.success { border-left: 3px solid var(--success); }
.ldb-toast.error { border-left: 3px solid var(--danger); }
.ldb-toast.info { border-left: 3px solid var(--accent); }
@keyframes ldb-slide-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }

/* KB detail & chunks */
.ldb-kb-hero { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
.ldb-back { appearance: none; border: 0; background: transparent; color: var(--text2); cursor: pointer; width: 32px; height: 32px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; flex: none; margin-top: 2px; }
.ldb-back:hover { background: var(--hover); color: var(--text); }
.ldb-chunk-card { border: 1px solid var(--border); background: var(--panel); border-radius: 11px; padding: 12px 14px; display: flex; gap: 11px; align-items: flex-start; }
.ldb-chunk-card:hover { border-color: var(--border-strong); }
.ldb-chunk-index { flex: none; min-width: 34px; height: 24px; padding: 0 6px; border-radius: 6px; background: var(--layer2); color: var(--text3); font-size: 12px; display: inline-flex; align-items: center; justify-content: center; font-family: var(--mono); }
.ldb-chunk-content { white-space: pre-wrap; word-break: break-word; font-size: 13.5px; line-height: 1.65; color: var(--text); margin-top: 5px; }
.ldb-chunk-content.clamp { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.ldb-chunk-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; color: var(--text3); }
.ldb-hit { border: 1px solid var(--border); border-radius: 12px; background: var(--panel); padding: 13px 15px; }
.ldb-hit + .ldb-hit { margin-top: 10px; }
.ldb-hit-rank { width: 26px; height: 26px; border-radius: 8px; background: var(--accent-soft); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; font-weight: 650; font-size: 12.5px; flex: none; }
.ldb-scores { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11.5px; color: var(--text3); }
.ldb-scores b { color: var(--text2); font-weight: 600; font-variant-numeric: tabular-nums; }
.ldb-mark { background: color-mix(in srgb, #ffb400 34%, transparent); color: inherit; border-radius: 2px; padding: 0 1px; }
.ldb-score-bar { width: 64px; height: 5px; border-radius: 3px; background: var(--layer3); overflow: hidden; display: inline-block; vertical-align: middle; }
.ldb-score-bar i { display: block; height: 100%; background: var(--accent); border-radius: 3px; }
.ldb-answer { border: 1px solid var(--accent-border); background: var(--accent-soft); border-radius: 12px; padding: 14px 16px; }
.ldb-answer-text { white-space: pre-wrap; font-size: 14px; line-height: 1.7; }
.ldb-code { background: var(--layer2); border: 1px solid var(--border-soft); border-radius: 9px; padding: 10px 12px; font-family: var(--mono); font-size: 12.5px; white-space: pre-wrap; word-break: break-word; line-height: 1.6; color: var(--text); overflow-x: auto; }
.ldb-kv { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 6px 12px; font-size: 13px; }
.ldb-kv dt { color: var(--text3); }
.ldb-kv dd { margin: 0; word-break: break-word; }
.ldb-meta-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 5px; background: var(--layer2); color: var(--text2); font-size: 11.5px; }
.ldb-dataset-layout { display: grid; grid-template-columns: 210px minmax(0, 1fr); gap: 16px; align-items: start; }
.ldb-cat-list { display: flex; flex-direction: column; gap: 2px; }
.ldb-cat-item { appearance: none; border: 0; background: transparent; display: flex; align-items: center; justify-content: space-between; gap: 6px; width: 100%; text-align: left; padding: 7px 9px; border-radius: 8px; cursor: pointer; color: var(--text2); font-size: 13px; font-family: inherit; }
.ldb-cat-item:hover { background: var(--hover); color: var(--text); }
.ldb-cat-item.active { background: var(--accent-soft); color: var(--accent); font-weight: 550; }
.ldb-cat-item .n { font-size: 11.5px; color: var(--text3); }
.ldb-steps { display: flex; gap: 6px; margin-bottom: 16px; align-items: center; flex-wrap: wrap; }
.ldb-step { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--text3); padding: 4px 10px; border-radius: 16px; background: var(--layer2); }
.ldb-step.active { color: var(--accent); background: var(--accent-soft); font-weight: 600; }
.ldb-step.done { color: var(--success); background: var(--success-soft); }
.ldb-step-num { width: 17px; height: 17px; border-radius: 50%; background: color-mix(in srgb, currentColor 15%, transparent); display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 650; }
.ldb-query-bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.ldb-query-bar .ldb-input { flex: 1; min-width: 260px; }
.ldb-result-note { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12.5px; color: var(--text2); }
.ldb-conn-card { border: 1px solid var(--border); border-radius: 13px; background: var(--panel); padding: 15px 16px; display: flex; gap: 13px; align-items: flex-start; }
.ldb-conn-card + .ldb-conn-card { margin-top: 10px; }
.ldb-plan-item { border: 1.5px solid var(--border); border-radius: 12px; padding: 11px 13px; background: var(--panel); cursor: pointer; display: flex; gap: 10px; align-items: flex-start; }
.ldb-plan-item + .ldb-plan-item { margin-top: 8px; }
.ldb-plan-item.active { border-color: var(--accent); background: var(--accent-soft); }
.ldb-plan-item.disabled { opacity: .55; cursor: not-allowed; }
.ldb-radio-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px; }
.ldb-radio-card { border: 1.5px solid var(--border); border-radius: 11px; padding: 11px 12px; cursor: pointer; background: var(--panel); text-align: left; font-family: inherit; color: var(--text); }
.ldb-radio-card.active { border-color: var(--accent); background: var(--accent-soft); }
.ldb-radio-card .t { font-weight: 600; font-size: 13.5px; display: flex; align-items: center; gap: 6px; }
.ldb-radio-card .d { font-size: 12px; color: var(--text3); margin-top: 3px; line-height: 1.45; }
.ldb-timeline { display: flex; flex-direction: column; gap: 0; }
.ldb-timeline-item { display: flex; gap: 11px; padding: 9px 0; border-bottom: 1px solid var(--border-soft); }
.ldb-timeline-item:last-child { border-bottom: 0; }
.ldb-timeline-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--text3); margin-top: 6px; flex: none; }
.ldb-timeline-dot.green { background: var(--success); }
.ldb-timeline-dot.red { background: var(--danger); }
.ldb-timeline-dot.warn { background: var(--warn); }
.ldb-fallback-fab { position: fixed; right: 22px; bottom: 22px; z-index: 1100; display: flex; gap: 8px; }
.ldb-fallback-overlay { position: fixed; inset: 24px; z-index: 1150; background: var(--panel); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow); overflow: hidden; display: flex; flex-direction: column; }
.ldb-fallback-overlay .ldb-root { flex: 1; height: auto; }
.ldb-side-icon { width: 20px; height: 20px; display: inline-flex; align-items: center; justify-content: center; }
.ldb-step-arrow { color: var(--text3); font-size: 12px; }
.ldb-step .n { width: 17px; height: 17px; border-radius: 50%; background: color-mix(in srgb, currentColor 15%, transparent); display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 650; }
.ldb-conn-card { flex-direction: column; align-items: stretch; gap: 0; }
.ldb-conn-head { display: flex; gap: 13px; align-items: flex-start; }
.ldb-conn-body { margin-top: 12px; padding-top: 12px; border-top: 1px dashed var(--border); }
.ldb-conn-cmd { margin-top: 5px; font-size: 12px; color: var(--text2); background: var(--layer2); border-radius: 6px; padding: 4px 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ldb-conn-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
.ldb-conn-grid .ldb-conn-card + .ldb-conn-card { margin-top: 0; }
.ldb-cap-list { display: flex; flex-direction: column; gap: 6px; }
.ldb-cap-item { border: 1px solid var(--border-soft); border-radius: 9px; padding: 8px 10px; background: var(--layer2); }
.ldb-fab-wrap { position: fixed; right: 22px; bottom: 22px; z-index: 1100; pointer-events: auto; }
.ldb-fab { display: inline-flex; align-items: center; gap: 7px; padding: 10px 15px; border-radius: 999px; border: 1px solid var(--border); background: var(--panel); color: var(--text); font-size: 13px; font-weight: 600; font-family: inherit; cursor: pointer; box-shadow: var(--shadow); }
.ldb-fab:hover { border-color: var(--accent); color: var(--accent); }
.ldb-fallback-mask { position: fixed; inset: 0; z-index: 1150; background: rgba(20, 22, 28, .42); display: flex; align-items: center; justify-content: center; padding: 24px; pointer-events: auto; }
.ldb-fallback-panel { width: min(1320px, 100%); height: min(900px, 100%); background: var(--bg); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow); overflow: hidden; display: flex; flex-direction: column; }
.ldb-fallback-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 14px; border-bottom: 1px solid var(--border); background: var(--panel); flex: none; }
.ldb-fallback-body { flex: 1; min-height: 0; overflow: auto; }
.ldb-fallback-body .ldb-root { height: auto; min-height: 100%; }
.ldb-fallback-body .ldb-tabs { top: 0; }
.ldb-spin { animation: ldb-spin 1s linear infinite; display: inline-flex; }
@keyframes ldb-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: no-preference) {
  .ldb-root:not(.ldb-embedded) .ldb-header { animation: ldb-open 160ms cubic-bezier(.22,.8,.35,1); }
  .ldb-tab, .ldb-seg button { transition: color .12s, border-color .12s, background-color .12s; }
}
@keyframes ldb-open { from { opacity:.4; transform:translateY(3px); } to { opacity:1; transform:translateY(0); } }
@media (prefers-reduced-motion: reduce) {
  .ldb-root *, .ldb-root *::before, .ldb-root *::after { animation:none !important; transition:none !important; }
}
[data-reduce-motion=true] .ldb-embedded * { animation:none !important; transition:none !important; }

@media (max-width: 900px) {
  .ldb-tab { padding-inline: 8px; gap: 4px; }
  .ldb-shell { padding: 20px 18px 50px; }
  .ldb-frame.has-sidenav { flex-direction: column; }
  .ldb-frame.has-sidenav > .ldb-shell { width: 100%; }
  .ldb-sidenav { position: static; width: 100%; flex: none; padding: 18px 18px 0; flex-direction: row; align-items: center; flex-wrap: wrap; gap: 6px; }
  .ldb-sidenav-head, .ldb-sidenav-foot { display: none; }
  .ldb-sidenav-nav { flex-direction: row; flex-wrap: wrap; gap: 4px; }
  .ldb-sidenav-item { width: auto; height: 34px; padding: 0 10px; font-size: 13px; }
  .ldb-choice-grid.four { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ldb-dataset-layout { grid-template-columns: 1fr; }
  .ldb-radio-cards { grid-template-columns: 1fr; }
  .ldb-form-grid { grid-template-columns: 1fr; }
  .ldb-header { flex-direction: column; }
  .ldb-header-actions { justify-content: flex-start; }
}
`;

let injected = false;
export function ensureStyles(): void {
  if (injected || typeof document === 'undefined') return;
  injected = true;
  if (document.getElementById('dsh-localdb-style')) return;
  const style = document.createElement('style');
  style.id = 'dsh-localdb-style';
  style.textContent = CSS;
  document.head.appendChild(style);
}
