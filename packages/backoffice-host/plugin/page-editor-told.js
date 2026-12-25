/**
 * How the page's editor and the panel its frame is in speak (story 582): the panel says what to
 * show, and the editor what it has open and what became of it. Both are the back office's own,
 * on one origin; nothing else is heard.
 */
import { askedIn, asksToLeave, PAGE_EDITOR_MESSAGE } from './page-editor-model.js'

/** The editor's side. `tell` says something to the panel; `leave` asks to let go of what is unsaved. */
export function panelOf({ show, leave }, on = globalThis.window) {
  // The panel's code runs in the preview's window, also where the panel is in one of its own.
  const isPanel = (source) => source === on.parent || (source && source === on.parent.opener)
  const receive = (event) => {
    if (!isPanel(event.source) || event.origin !== on.location.origin) return
    const target = askedIn(event.data)
    if (target) show(target)
    if (asksToLeave(event.data)) leave()
  }
  on.addEventListener('message', receive)
  return {
    tell: (does, more) =>
      on.parent.postMessage({ crombolo: PAGE_EDITOR_MESSAGE, does, ...more }, on.location.origin),
    stop: () => on.removeEventListener('message', receive),
  }
}

/** The panel's side, for the frame `frame()` answers, in the window `on` the panel is in. */
export function editorIn({ frame, heard }, on = globalThis.window, origin = on.location.origin) {
  const receive = (event) => {
    if (!event.source || event.source !== frame()?.contentWindow) return
    if (event.origin !== origin) return
    if (event.data?.crombolo === PAGE_EDITOR_MESSAGE) heard(event.data)
  }
  on.addEventListener('message', receive)
  return {
    ask: (does, more) =>
      frame()?.contentWindow?.postMessage({ crombolo: PAGE_EDITOR_MESSAGE, does, ...more }, origin),
    stop: () => on.removeEventListener('message', receive),
  }
}
