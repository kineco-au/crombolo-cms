/**
 * The look of the dialogs this plugin opens on the page itself, outside any element's
 * shadow root, so they match the back office's own: its type, colours and buttons.
 */
import { actionElement } from './dialog-actions.js'

const STYLE_ID = 'crombolo-dialog-styles'

const CSS = `
dialog.crombolo-dialog {
  width: min(40rem, calc(100vw - 2rem));
  max-height: calc(100vh - 4rem);
  padding: 0;
  border: 1px solid var(--uui-color-border, #d8d7d9);
  border-radius: var(--uui-border-radius, 3px);
  background: var(--uui-color-surface, #fff);
  color: var(--uui-color-text, #060606);
  box-shadow: var(--uui-shadow-depth-5, 0 10px 30px rgb(0 0 0 / 0.2));
  font-family: var(--uui-font-family, inherit);
  font-size: 14px;
  line-height: 1.5;
}
dialog.crombolo-dialog::backdrop { background: rgb(0 0 0 / 0.35); }
dialog.crombolo-dialog h4 { margin: var(--uui-size-space-5, 20px) 0 var(--uui-size-space-2, 6px); font-size: 15px; font-weight: 700; }
dialog.crombolo-dialog p { margin: 0 0 var(--uui-size-space-3, 12px); color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-dialog ul { margin: 0 0 var(--uui-size-space-3, 12px); padding: 0; list-style: none; display: grid; gap: var(--uui-size-space-3, 12px); }
dialog.crombolo-dialog ul ul { margin: var(--uui-size-space-2, 6px) 0; padding-left: var(--uui-size-space-4, 16px); gap: var(--uui-size-space-1, 3px); color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-dialog li > button { margin-top: var(--uui-size-space-2, 6px); }
dialog.crombolo-dialog label { display: flex; align-items: center; gap: var(--uui-size-space-2, 6px); margin: var(--uui-size-space-2, 6px) 0; }
dialog.crombolo-dialog input:not([type='checkbox']), dialog.crombolo-dialog textarea {
  font: inherit; min-width: 16rem; padding: 6px 10px;
  border: 1px solid var(--uui-color-border-standalone, #c2c2c2);
  border-radius: var(--uui-border-radius, 3px);
  background: var(--uui-color-surface, #fff); color: inherit;
}
dialog.crombolo-dialog textarea { flex: 1; resize: vertical; }
dialog.crombolo-dialog input[type='checkbox'] { accent-color: var(--uui-color-selected, #3544b1); }
dialog.crombolo-dialog button {
  font: inherit; font-weight: 700; padding: 6px 16px; margin-right: var(--uui-size-space-2, 6px); cursor: pointer;
  border: 1px solid var(--uui-color-border-standalone, #c2c2c2);
  border-radius: var(--uui-border-radius, 3px);
  background: var(--uui-color-surface, #fff); color: var(--uui-color-interactive, #1b264f);
}
dialog.crombolo-dialog button:hover:not(:disabled) { border-color: var(--uui-color-interactive-emphasis, #3544b1); color: var(--uui-color-interactive-emphasis, #3544b1); }
dialog.crombolo-dialog button:disabled { opacity: 0.5; cursor: default; }
dialog.crombolo-connection-dialog { width: min(28rem, calc(100vw - 2rem)); }
dialog.crombolo-connection-dialog::backdrop { background: rgb(0 0 0 / 0.45); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); }
dialog.crombolo-connection-dialog .next { font-size: 13px; }
dialog.crombolo-changes-dialog { width: min(1280px, calc(100vw - 2rem)); height: calc(100vh - 4rem); }
dialog.crombolo-changes-dialog uui-dialog-layout { height: 100%; }
dialog.crombolo-handover-dialog ul.workspaces { gap: 0; border-top: 1px solid var(--uui-color-divider, #e9e9eb); }
dialog.crombolo-handover-dialog ul.workspaces li { display: flex; justify-content: space-between; gap: var(--uui-size-space-4, 16px); padding: var(--uui-size-space-3, 12px) 0; border-bottom: 1px solid var(--uui-color-divider, #e9e9eb); }
dialog.crombolo-handover-dialog ul.workspaces li span { color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-handover-dialog label { flex-direction: column; align-items: stretch; gap: var(--uui-size-space-1, 3px); margin-top: var(--uui-size-space-4, 16px); }
dialog.crombolo-handover-dialog label > span { font-weight: 700; }
dialog.crombolo-handover-dialog label > input { width: 100%; box-sizing: border-box; min-width: 0; }
dialog.crombolo-handover-dialog [role='listbox'] { border: 1px solid var(--uui-color-border, #d8d7d9); border-radius: var(--uui-border-radius, 3px); overflow: hidden; }
dialog.crombolo-handover-dialog [role='listbox'] button { display: block; width: 100%; margin: 0; border: 0; border-radius: 0; text-align: left; font-weight: 400; color: inherit; }
dialog.crombolo-handover-dialog [role='listbox'] button:hover { background: var(--uui-color-surface-emphasis, #f3f3f5); }
dialog.crombolo-workspace-dialog label { display: grid; grid-template-columns: 12rem minmax(0, 1fr); align-items: start; column-gap: var(--uui-size-space-4, 16px); }
dialog.crombolo-workspace-dialog label > span:first-child { padding-top: 7px; }
dialog.crombolo-workspace-dialog label > input, dialog.crombolo-workspace-dialog label > textarea { min-width: 0; width: 100%; box-sizing: border-box; }
dialog.crombolo-workspace-dialog label > [role='group'] { justify-self: start; }
dialog.crombolo-workspace-dialog .field { display: grid; grid-template-columns: 12rem minmax(0, 1fr); align-items: start; column-gap: var(--uui-size-space-4, 16px); }
dialog.crombolo-workspace-dialog .field > span:first-child { padding-top: 0; }
dialog.crombolo-workspace-dialog .field .audience > [role='group'] { justify-self: start; }
dialog.crombolo-new-form-dialog { width: min(480px, calc(100vw - 2rem)); }
dialog.crombolo-new-form-dialog form { display: grid; gap: var(--uui-size-space-5, 16px); }
dialog.crombolo-new-form-dialog form > label { flex-direction: column; align-items: stretch; gap: var(--uui-size-space-1, 3px); margin: 0; }
dialog.crombolo-new-form-dialog form > label > span, dialog.crombolo-new-form-dialog legend { font-weight: 700; }
dialog.crombolo-new-form-dialog input:not([type='checkbox']), dialog.crombolo-new-form-dialog select {
  font: inherit; width: 100%; min-width: 0; min-height: 40px; box-sizing: border-box; padding: 0 12px;
  border: 1px solid var(--uui-color-border-standalone, #c2c2c2); border-radius: var(--uui-border-radius, 3px);
  background: var(--uui-color-surface, #fff); color: inherit;
}
dialog.crombolo-new-form-dialog fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
dialog.crombolo-new-form-dialog legend { padding: 0 0 var(--uui-size-space-2, 6px); }
dialog.crombolo-new-form-dialog fieldset > div { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 16px; max-height: 16rem; overflow: auto; padding: 10px 14px; border: 1px solid var(--uui-color-border-standalone, #c2c2c2); border-radius: var(--uui-border-radius, 3px); }
dialog.crombolo-new-form-dialog fieldset label { min-height: 32px; margin: 0; }
dialog.crombolo-new-form-dialog input[type='checkbox'] { width: 18px; height: 18px; margin: 0; }
dialog.crombolo-new-form-dialog .problem { margin: 0; color: var(--uui-color-danger-standalone, #d42054); }
dialog.crombolo-go-live-dialog { width: min(30rem, calc(100vw - 2rem)); }
dialog.crombolo-go-live-dialog fieldset { margin: 0; padding: 0; border: 0; }
dialog.crombolo-go-live-dialog .to-accept { margin-bottom: var(--uui-size-space-5, 20px); }
dialog.crombolo-go-live-dialog .to-accept input { width: 20px; height: 20px; margin: 0; accent-color: var(--uui-color-positive, #0b8152); }
dialog.crombolo-go-live-dialog .to-accept crombolo-losing-pages { display: block; padding-left: 26px; }
dialog.crombolo-go-live-dialog legend { padding: 0; font-weight: 700; }
dialog.crombolo-go-live-dialog label { min-height: 44px; margin: 0; cursor: pointer; }
dialog.crombolo-go-live-dialog input[type='radio'] { min-width: 0; width: 20px; height: 20px; margin: 0; accent-color: var(--uui-color-positive, #0b8152); }
dialog.crombolo-go-live-dialog .when { display: flex; flex-wrap: wrap; align-items: center; gap: var(--uui-size-space-3, 12px); }
dialog.crombolo-go-live-dialog fieldset .when { padding-left: 30px; }
dialog.crombolo-go-live-dialog .when input { min-width: 0; min-height: 44px; box-sizing: border-box; }
dialog.crombolo-go-live-dialog .when span { color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-go-live-dialog [role='alert'] { margin: var(--uui-size-space-3, 12px) 0 0; color: var(--uui-color-danger-standalone, #d42054); }
dialog.crombolo-scheduled-dialog { width: min(30rem, calc(100vw - 2rem)); }
dialog.crombolo-scheduled-dialog .row { display: flex; justify-content: space-between; gap: var(--uui-size-space-4, 16px); padding: 8px 0; border-bottom: 1px solid var(--uui-color-divider, #e9e9eb); }
dialog.crombolo-scheduled-dialog .row span:last-child, dialog.crombolo-scheduled-dialog .when { color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-scheduled-dialog .warning { margin-top: var(--uui-size-space-3, 12px); padding: var(--uui-size-space-3, 12px) var(--uui-size-space-4, 14px); border-radius: 8px; background: #fdf1d6; color: #5c4600; }
dialog.crombolo-scheduled-dialog fieldset { display: grid; gap: 10px; min-width: 0; margin: 0 0 var(--uui-size-space-5, 20px); padding: 0; border: 0; }
dialog.crombolo-scheduled-dialog legend { padding: 0 0 10px; color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-scheduled-dialog legend strong { color: var(--uui-color-text, #060606); }
dialog.crombolo-scheduled-dialog .choice { display: grid; gap: 4px; margin: 0; padding: 10px 14px; border: 1px solid var(--uui-color-border, #d8d7d9); border-radius: 8px; cursor: pointer; }
dialog.crombolo-scheduled-dialog .choice:has(input:checked) { border-color: var(--uui-color-positive, #0b8152); box-shadow: inset 0 0 0 1px var(--uui-color-positive, #0b8152); }
dialog.crombolo-scheduled-dialog .choice .name { display: flex; align-items: center; gap: 10px; min-height: 32px; }
dialog.crombolo-scheduled-dialog .choice input { min-width: 0; width: 20px; height: 20px; margin: 0; accent-color: var(--uui-color-positive, #0b8152); }
dialog.crombolo-scheduled-dialog .choice .when { font-size: 13px; }
dialog.crombolo-scheduled-dialog .choice .value { overflow-wrap: anywhere; max-height: 12rem; overflow: auto; }
dialog.crombolo-scheduled-dialog .choice pre { margin: 0; max-height: 12rem; overflow: auto; font-size: 12px; }
dialog.crombolo-release-dialog { width: min(40rem, calc(100vw - 2rem)); }
dialog.crombolo-release-dialog .tick, dialog.crombolo-release-dialog .into label { gap: 14px; min-height: 52px; margin: 0; cursor: pointer; }
dialog.crombolo-release-dialog .tick .words { flex: 1; }
dialog.crombolo-release-dialog .tick .words span, dialog.crombolo-release-dialog .tick .in { color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-release-dialog .tick.held { cursor: default; color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-release-dialog .tag { padding: 3px 12px; border-radius: 999px; font-size: 13px; font-weight: 700; }
dialog.crombolo-release-dialog input:is([type='checkbox'], [type='radio']) { min-width: 0; width: 20px; height: 20px; margin: 0; accent-color: var(--uui-color-positive, #0b8152); }
dialog.crombolo-release-dialog fieldset { min-width: 0; margin: 0 0 var(--uui-size-space-5, 20px); padding: 0; border: 0; }
dialog.crombolo-release-dialog legend { padding: 0 0 10px; color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-release-dialog legend strong { color: var(--uui-color-text, #060606); }
dialog.crombolo-release-dialog .count { display: block; margin: var(--uui-size-space-4, 16px) 0 10px; }
dialog.crombolo-release-dialog .sides { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: 10px; }
dialog.crombolo-release-dialog .choice { display: grid; align-content: start; gap: 4px; margin: 0; padding: 10px 14px; border: 1px solid var(--uui-color-border, #d8d7d9); border-radius: 8px; cursor: pointer; }
dialog.crombolo-release-dialog .choice:has(input:checked) { border-color: var(--uui-color-positive, #0b8152); box-shadow: inset 0 0 0 1px var(--uui-color-positive, #0b8152); }
dialog.crombolo-release-dialog .choice .name { display: flex; align-items: center; gap: 10px; min-height: 32px; }
dialog.crombolo-release-dialog .choice .value, dialog.crombolo-release-dialog .choice pre { margin: 0; max-height: 12rem; overflow: auto; overflow-wrap: anywhere; }
dialog.crombolo-release-dialog .warning { margin-top: 10px; padding: var(--uui-size-space-3, 12px) var(--uui-size-space-4, 14px); border-radius: 8px; background: #fdf1d6; color: #5c4600; }
dialog.crombolo-release-dialog [role='alert'] { margin: var(--uui-size-space-3, 12px) 0 0; color: var(--uui-color-danger-standalone, #d42054); }
dialog.crombolo-undo-dialog { width: min(520px, calc(100vw - 2rem)); }
dialog.crombolo-undo-dialog p { color: inherit; }
dialog.crombolo-undo-dialog ul.rows { gap: 0; max-height: 50vh; overflow: auto; }
dialog.crombolo-undo-dialog ul.rows li { display: flex; justify-content: space-between; gap: var(--uui-size-space-4, 16px); padding: 7px 0; border-bottom: 1px solid var(--uui-color-divider, #e9e9eb); }
dialog.crombolo-undo-dialog ul.rows li:last-child { border-bottom: 0; }
dialog.crombolo-undo-dialog p + ul.rows { border-top: 1px solid var(--uui-color-divider, #e9e9eb); }
dialog.crombolo-undo-dialog ul.rows li span { overflow-wrap: anywhere; }
dialog.crombolo-undo-dialog ul.rows li span:last-child { flex: none; max-width: 50%; color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-undo-dialog [role='alert'] { margin: var(--uui-size-space-3, 12px) 0 0; color: var(--uui-color-danger-standalone, #d42054); }
dialog.crombolo-language-dialog { width: min(560px, calc(100vw - 2rem)); }
dialog.crombolo-language-dialog h4 { margin: var(--uui-size-space-5, 20px) 0 0; }
dialog.crombolo-language-dialog h4:first-of-type { margin-top: 0; }
dialog.crombolo-language-dialog ul.rows { gap: 0; margin: 0; }
dialog.crombolo-language-dialog ul.rows li { display: flex; justify-content: space-between; align-items: center; gap: var(--uui-size-space-4, 16px); padding: 8px 0; border-bottom: 1px solid var(--uui-color-divider, #e9e9eb); }
dialog.crombolo-language-dialog ul.rows li:last-child { border-bottom: 0; }
dialog.crombolo-language-dialog ul.rows li > :first-child { overflow-wrap: anywhere; }
dialog.crombolo-language-dialog ul.rows li > :last-child:not(:first-child) { flex: none; }
dialog.crombolo-language-dialog ul.rows li > span:last-child:not(:first-child, .tag) { color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-language-dialog a, dialog.crombolo-language-dialog button.more { color: var(--uui-color-interactive-emphasis, #3544b1); text-decoration: underline; }
dialog.crombolo-language-dialog button.more { margin: 0; padding: 0; border: 0; background: none; font-weight: 400; }
dialog.crombolo-language-dialog .tag { padding: 2px 12px; border-radius: 999px; background: #fbe7b8; color: #5c4200; font-size: 13px; font-weight: 700; }
dialog.crombolo-language-dialog .tag.approved { background: #d9f2e3; color: #0b5a35; }
dialog.crombolo-language-dialog .tag.scheduled { background: #dbe8f7; color: #1b4a7a; }
dialog.crombolo-language-dialog [role='alert'] { margin: var(--uui-size-space-3, 12px) 0 0; color: var(--uui-color-danger-standalone, #d42054); }
dialog.crombolo-media-version-dialog { width: min(35rem, calc(100vw - 2rem)); }
dialog.crombolo-media-version-dialog .file { display: flex; align-items: center; gap: var(--uui-size-space-4, 16px); margin-bottom: var(--uui-size-space-4, 16px); overflow-wrap: anywhere; }
dialog.crombolo-media-version-dialog img { flex: none; width: 96px; height: 72px; object-fit: cover; border-radius: var(--uui-border-radius, 3px); }
dialog.crombolo-media-version-dialog [role='alert'] { color: var(--uui-color-danger-standalone, #d42054); }
dialog.crombolo-main-ask-dialog { width: min(24rem, calc(100vw - 2rem)); --uui-menu-item-flat-structure: 1; }
dialog.crombolo-main-ask-dialog hr { margin: var(--uui-size-space-1, 3px) 0; border: 0; border-top: 1px solid var(--uui-color-divider, #f6f6f7); }
dialog.crombolo-covered-dialog crombolo-callout { margin-bottom: var(--uui-size-space-4, 16px); }
dialog.crombolo-without-approval-dialog { width: min(36rem, calc(100vw - 2rem)); }
dialog.crombolo-without-approval-dialog h3 { margin: 0 0 var(--uui-size-space-2, 6px); font-size: 15px; font-weight: 700; }
dialog.crombolo-without-approval-dialog ul.rows { gap: 0; border-top: 1px solid var(--uui-color-divider, #e9e9eb); }
dialog.crombolo-without-approval-dialog li.row { display: flex; justify-content: space-between; align-items: center; gap: var(--uui-size-space-4, 16px); padding: var(--uui-size-space-3, 12px) 0; border-bottom: 1px solid var(--uui-color-divider, #e9e9eb); }
dialog.crombolo-without-approval-dialog li.tick { justify-content: flex-start; align-items: flex-start; }
dialog.crombolo-without-approval-dialog li.tick input { flex: none; margin: 3px 0 0; }
dialog.crombolo-without-approval-dialog li.tick label { display: block; margin: 0; }
dialog.crombolo-without-approval-dialog ul.to-accept { max-height: 40vh; overflow: auto; }
dialog.crombolo-without-approval-dialog .name { display: flex; flex-direction: column; }
dialog.crombolo-without-approval-dialog .hint { color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-save-into-dialog { width: min(32rem, calc(100vw - 2rem)); }
dialog.crombolo-save-into-dialog .workspaces { border: 1px solid var(--uui-color-border, #d8d7d9); border-radius: var(--uui-border-radius, 3px); max-height: 18rem; overflow: auto; }
dialog.crombolo-save-into-dialog .workspaces label { display: flex; align-items: center; gap: var(--uui-size-space-3, 12px); margin: 0; min-height: 52px; padding: var(--uui-size-space-1, 3px) var(--uui-size-space-3, 12px); border-bottom: 1px solid var(--uui-color-divider, #e9e9eb); cursor: pointer; }
dialog.crombolo-save-into-dialog .workspaces label:last-child { border-bottom: 0; }
dialog.crombolo-save-into-dialog .workspaces label.picked { background: var(--uui-color-surface-emphasis, #f3f3f5); }
dialog.crombolo-save-into-dialog .workspaces input { min-width: 0; width: 18px; height: 18px; accent-color: var(--uui-color-positive, #0b8152); }
dialog.crombolo-save-into-dialog .words { display: flex; flex-direction: column; }
dialog.crombolo-save-into-dialog .words span { color: var(--uui-color-text-alt, #515054); font-size: 13px; }
dialog.crombolo-save-into-dialog .already { margin: var(--uui-size-space-4, 16px) 0 0; padding: var(--uui-size-space-3, 12px) var(--uui-size-space-4, 14px); border-radius: var(--uui-border-radius, 3px); background: var(--uui-color-warning, #fbd142); color: var(--uui-color-warning-contrast, #000); }
dialog.crombolo-save-into-dialog .already a { color: inherit; font-weight: 700; }
dialog.crombolo-workspace-dialog .own-draft { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 16px; min-height: 44px; box-sizing: border-box; margin-bottom: var(--uui-size-space-4, 16px); padding: 6px 14px; border-radius: 8px; background: #dde8f3; color: #1d3f63; }
dialog.crombolo-workspace-dialog .own-draft a { display: inline-flex; align-items: center; min-height: 44px; box-sizing: border-box; padding: 0 20px; border: 1px solid #1d3f63; border-radius: 999px; background: #ffffff; color: #1d3f63; font-weight: 700; text-decoration: none; }
dialog.crombolo-workspace-dialog .own-draft a:focus-visible { outline: 2px solid #1b5fa8; outline-offset: 2px; }
dialog.crombolo-picture-dialog { width: min(440px, calc(100vw - 2rem)); }
dialog.crombolo-picture-dialog .frame { position: relative; overflow: hidden; width: min(300px, 100%); aspect-ratio: 1; margin: 0 auto; border-radius: 12px; background: #7d7d7d; cursor: grab; touch-action: none; user-select: none; }
dialog.crombolo-picture-dialog .frame:active { cursor: grabbing; }
dialog.crombolo-picture-dialog .frame:focus-visible { outline: 2px solid var(--uui-color-focus, #3879ff); outline-offset: 2px; }
dialog.crombolo-picture-dialog .frame img { position: absolute; max-width: none; }
dialog.crombolo-picture-dialog .circle { position: absolute; inset: 0; border: 2px solid #ffffff; border-radius: 50%; box-shadow: 0 0 0 150px rgb(0 0 0 / 0.5); pointer-events: none; }
dialog.crombolo-picture-dialog .zoom { gap: 16px; width: min(300px, 100%); min-height: 44px; margin: 6px auto 0; font-weight: 700; }
dialog.crombolo-picture-dialog .zoom input { flex: 1; min-width: 0; padding: 0; border: 0; accent-color: var(--uui-color-current, #a43b22); }
dialog.crombolo-picture-dialog .another { display: block; min-height: 44px; margin: 0 auto; padding: 0; border: 0; background: none; color: var(--uui-color-interactive-emphasis, #3544b1); font-weight: 400; text-decoration: underline; }
dialog.crombolo-picture-dialog [role='alert'] { margin: 0; color: var(--uui-color-danger-standalone, #d42054); text-align: center; }
dialog.crombolo-rollback-dialog { width: min(48rem, calc(100vw - 2rem)); }
dialog.crombolo-rollback-dialog .versions { border: 1px solid var(--uui-color-border, #d8d7d9); border-radius: var(--uui-border-radius, 3px); max-height: 16rem; overflow: auto; }
dialog.crombolo-rollback-dialog .versions label { display: flex; align-items: center; gap: var(--uui-size-space-3, 12px); margin: 0; padding: var(--uui-size-space-3, 12px); border-bottom: 1px solid var(--uui-color-divider, #e9e9eb); cursor: pointer; }
dialog.crombolo-rollback-dialog .versions label:last-child { border-bottom: 0; }
dialog.crombolo-rollback-dialog .versions label.picked { background: var(--uui-color-surface-emphasis, #f3f3f5); }
dialog.crombolo-rollback-dialog .versions input { min-width: 0; accent-color: var(--uui-color-selected, #3544b1); }
dialog.crombolo-rollback-dialog .when { display: flex; flex-direction: column; flex: 1; }
dialog.crombolo-rollback-dialog .when span { color: var(--uui-color-text-alt, #515054); }
dialog.crombolo-rollback-dialog .fields { display: grid; gap: 0; border-top: 1px solid var(--uui-color-divider, #e9e9eb); }
dialog.crombolo-rollback-dialog .field { display: grid; grid-template-columns: 14rem minmax(0, 1fr) minmax(0, 1fr); gap: var(--uui-size-space-4, 16px); padding: var(--uui-size-space-3, 12px) 0; border-bottom: 1px solid var(--uui-color-divider, #e9e9eb); }
dialog.crombolo-rollback-dialog .field .name { display: flex; flex-direction: column; align-items: flex-start; gap: var(--uui-size-space-1, 3px); }
dialog.crombolo-rollback-dialog .field .now { color: var(--uui-color-text-alt, #515054); overflow-wrap: anywhere; }
dialog.crombolo-rollback-dialog .field .then { overflow-wrap: anywhere; }
`

/** Adds the dialogs' look to the page, once. */
export function useDialogStyles() {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.append(style)
}

/**
 * A dialog on the page itself, titled and laid out as every other is, and opened. `parts`
 * are its content; an `actionElement` among them joins its buttons, after the one that
 * closes it, `closeLabel`.
 */
export function pageDialog(title, parts, className = '', closeLabel = 'Close') {
  useDialogStyles()
  const box = document.createElement('dialog')
  box.className = `crombolo-dialog ${className}`.trim()
  box.setAttribute('aria-label', title)
  const layout = document.createElement('uui-dialog-layout')
  layout.headline = title
  const close = actionElement({ kind: 'secondary', label: closeLabel, onClick: () => box.close() })
  layout.append(close, ...parts)
  box.append(layout)
  box.addEventListener('close', () => box.remove())
  document.body.append(box)
  box.showModal()
  return box
}
