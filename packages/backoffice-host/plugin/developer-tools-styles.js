/** The Page tools panel's styles (story 800), as text: it is drawn in more than one window. */
export const PANEL_STYLES = `
  :host { display: block; }
  * { box-sizing: border-box; }
  .pn {
    --line: var(--uui-color-border, #e5d5c8);
    --soft: var(--uui-color-text-alt, #6b5247);
    --card: var(--uui-color-surface, #fff);
    --accent: var(--uui-color-selected, #a03d22);
    position: relative; display: flex; flex-direction: column; min-width: 0; height: 100%;
    background: var(--uui-color-surface-alt, #fffaf3); color: var(--uui-color-text, #2b1a13);
    font-family: inherit; font-size: 14px; line-height: 1.4;
  }
  .pn.side { border-left: 1px solid var(--line); }
  .pn.bottom { border-top: 1px solid var(--line); }
  .pn.window { height: 100vh; font-family: Lato, sans-serif; }
  button { font: inherit; color: inherit; cursor: pointer; }
  :focus-visible { outline: 2px solid var(--uui-color-focus, #1b5fa8); outline-offset: 2px; }
  .edge { position: absolute; z-index: 1; touch-action: none; }
  .side .edge { left: -3px; top: 0; bottom: 0; width: 6px; cursor: col-resize; }
  .bottom .edge { top: -3px; left: 0; right: 0; height: 6px; cursor: row-resize; }
  .edge:hover, .edge:focus-visible { background: var(--accent); }
  .pt { display: flex; align-items: center; justify-content: space-between; flex: none;
    padding: 6px 8px 6px 14px; border-bottom: 1px solid var(--line); font-weight: 700; }
  .ics { display: inline-flex; gap: 2px; }
  .ic { width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center;
    padding: 0; border-radius: 6px; border: 1px solid transparent; background: none; }
  .ic.on { background: var(--uui-color-surface-emphasis, #f3e3d6); border-color: var(--line); }
  .tabs { display: flex; flex: none; padding: 0 6px; overflow-x: auto; background: var(--card);
    border-bottom: 1px solid var(--line); }
  .tab { padding: 10px 8px; font-size: 13px; font-weight: 700; color: var(--soft); white-space: nowrap;
    background: none; border: 0; border-bottom: 3px solid transparent; }
  .tab.on { color: inherit; border-bottom-color: var(--accent); }
  .tab:focus-visible { outline-offset: -2px; }
  .n { margin-left: 4px; padding: 0 7px; border-radius: 999px; font-size: 12px;
    background: #fbe3e0; color: #7a1f14; }
  .pb { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 12px;
    padding: 12px 14px; }
  .pb.above { flex: none; overflow: visible; }
  .bottom .pb.above { flex-direction: column; align-items: stretch; }
  .editor { flex: 1; min-height: 0; width: 100%; border: 0; border-top: 1px solid var(--line); }
  [hidden] { display: none; }
  .where { display: flex; align-items: center; gap: 10px; }
  .crumbs { display: flex; flex-wrap: wrap; gap: 2px 8px; min-width: 0; min-height: 20px;
    margin-right: auto; overflow-wrap: anywhere; }
  .crumbs span { color: var(--soft); }
  .pick { align-self: center; flex: none; }
  .ro { display: inline-flex; align-items: center; gap: 5px; margin: 0; padding: 3px 10px;
    border-radius: 999px; }
  .offered { display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 10px 14px; border: 1px solid #1b6fd1; border-radius: 10px;
    background: color-mix(in srgb, #1b6fd1 8%, var(--card)); }
  .offered .fb { align-self: center; flex: none; }
  .li.two { grid-template-columns: 1fr max-content; }
  .left, .details { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .bottom .pb { flex-direction: row; align-items: flex-start; }
  .bottom .left, .bottom .details { flex: 1 1 0; }
  p { margin: 0; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; }
  .fb { min-height: 32px; display: inline-flex; align-items: center; align-self: flex-start; gap: 8px;
    padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--card);
    font-weight: 700; font-size: 13px; }
  .fb.on { background: var(--accent); border-color: var(--accent);
    color: var(--uui-color-selected-contrast, #fff); }
  .sw { position: relative; flex: none; width: 28px; height: 16px; border-radius: 999px;
    background: var(--soft); }
  .sw i { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%;
    background: #fff; }
  .on .sw { background: #fff; }
  .on .sw i { left: 14px; background: #a03d22; }
  .box { background: var(--card); border: 1px solid var(--line); border-radius: 10px; }
  .tree { padding: 6px; }
  .tr { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 30px;
    padding-right: 8px; border-radius: 6px; cursor: default; }
  .tr:hover { background: var(--uui-color-surface-emphasis, #f8f1ea); }
  .tr.sel { background: color-mix(in srgb, var(--accent) 14%, var(--card));
    box-shadow: inset 3px 0 0 var(--accent); }
  .tr:focus-visible { outline-offset: -2px; }
  .what { display: inline-flex; align-items: center; min-width: 0; }
  .what strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .twist { flex: none; width: 14px; color: var(--soft); }
  .k { flex: none; margin-left: 8px; padding: 1px 6px; border-radius: 4px; font-size: 12px;
    font-weight: 700; color: var(--soft); background: var(--uui-color-surface-emphasis, #f1e7de); }
  .k.changed { background: #fdf1d6; color: #5c4600; }
  .tag { flex: none; margin-left: 8px; padding: 1px 8px; border-radius: 999px; font-size: 12px;
    font-weight: 700; background: #fbe3e0; color: #7a1f14; }
  .mut { color: var(--soft); }
  .ms { font-size: 13px; white-space: nowrap; }
  .threw { padding: 10px 14px; border-radius: 8px; background: #fbe3e0; color: #7a1f14;
    overflow-wrap: anywhere; }
  .sec { margin: 0; font-size: 13px; font-weight: 700; color: var(--soft); }
  .kv { display: grid; grid-template-columns: minmax(96px, max-content) 1fr; gap: 6px 14px;
    align-items: baseline; margin: 0; padding: 10px 12px; }
  .kv dt { color: var(--soft); }
  .kv dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .li { display: grid; grid-template-columns: 130px 1fr max-content; gap: 10px; align-items: baseline;
    padding: 9px 12px; border-top: 1px solid var(--line); }
  .li:first-child { border-top: 0; }
  .li > .mono, .val { min-width: 0; overflow-wrap: anywhere; }
  .src { font-size: 13px; }
  .src.fallback, .src.default { padding: 3px 12px; border-radius: 999px; font-weight: 700; }
  .src.fallback { background: #fdf1d6; color: #5c4600; }
  .src.default { background: #e9ded5; color: #4a2c1f; }
  .lines { margin: 0; padding: 0; list-style: none; }
  .lines li { padding: 9px 12px; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  .lines li:first-child { border-top: 0; }
  .lines .said { display: grid; grid-template-columns: 120px 1fr max-content; gap: 10px;
    align-items: baseline; }
  .said .tag { margin: 0 4px 0 0; }
  .said a { font-weight: 700; }
  .found.sel { background: color-mix(in srgb, var(--accent) 14%, var(--card));
    box-shadow: inset 3px 0 0 var(--accent); }
  .found:first-child { border-top-left-radius: 10px; border-top-right-radius: 10px; }
  .found:last-child { border-bottom-left-radius: 10px; border-bottom-right-radius: 10px; }
  .found button { padding: 0; border: 0; background: none; text-align: left; }
  .found .mut { font-size: 13px; }
  .found a { font-weight: 700; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }
  .post { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%;
    padding: 9px 12px; border: 0; background: none; text-align: left; }
  .post strong { overflow-wrap: anywhere; }
  .tag.good { background: #d9f2e3; color: #0b5a35; }
  .part { padding: 8px 12px; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  .part .sec { margin-bottom: 4px; }
  .part .kv { padding: 0; }
  .fb.last { margin-left: auto; }
  .fb.switch[aria-checked='true'] .sw { background: #2fa56a; }
  .fb.switch[aria-checked='true'] .sw i { left: 14px; }
  .logged { margin: 0; padding: 0; list-style: none; overflow: hidden; }
  .logged li { display: grid; grid-template-columns: 76px 1fr; gap: 10px; align-items: baseline;
    padding: 8px 12px; border-top: 1px solid var(--line); }
  .logged li:first-child { border-top: 0; }
  .logged li > div { min-width: 0; }
  .logged li.sel { background: color-mix(in srgb, var(--accent) 14%, var(--card));
    box-shadow: inset 3px 0 0 var(--accent); }
  .wrote { white-space: pre-wrap; overflow-wrap: anywhere; }
  .when { font-size: 13px; color: var(--soft); overflow-wrap: anywhere; }
  .level { padding: 1px 10px; border-radius: 999px; font-size: 12px; font-weight: 700;
    background: #e9ded5; color: #4a2c1f; }
  .level.warning { background: #fdf1d6; color: #5c4600; }
  .level.error { background: #fbe3e0; color: #7a1f14; }
  .link { padding: 0; border: 0; background: none; font-weight: 700; text-align: left;
    text-decoration: underline; color: var(--uui-color-interactive, #8f3a20); }
  .held { display: flex; justify-content: space-between; gap: 10px; }
  .held a { flex: none; font-weight: 700; }
  .kv a { font-weight: 700; }
  .ran { margin: 0; padding-left: 20px; }
  .ran .k { white-space: nowrap; }
  .said { padding: 10px 12px; overflow-wrap: anywhere; }
  .total { font-size: 18px; }
  .tm { overflow: hidden; }
  .tm .part { padding: 9px 12px; border-top: 1px solid var(--line); }
  .tm .part:first-child { border-top: 0; }
  .tm .part.sel { background: color-mix(in srgb, var(--accent) 14%, var(--card));
    box-shadow: inset 3px 0 0 var(--accent); }
  .tm button { display: grid; grid-template-columns: minmax(0, 170px) 1fr 56px; gap: 10px;
    align-items: center; width: 100%; padding: 0; border: 0; background: none; text-align: left; }
  .tm button strong { overflow-wrap: anywhere; }
  .tm .time { text-align: right; white-space: nowrap; }
  .tm .bar { display: block; height: 8px; border-radius: 4px; background: var(--accent); }
  .tm .sum { margin-top: 2px; font-size: 13px; }
  .tm ul { margin: 6px 0 0; padding: 6px 10px; list-style: none; background: var(--card);
    border: 1px solid var(--line); border-radius: 8px; }
  .tm li { display: flex; justify-content: space-between; gap: 10px; padding: 3px 0; }
  .tm li .mono { min-width: 0; overflow-wrap: anywhere; }
  a { color: var(--uui-color-interactive, #8f3a20); }
`
