/**
 * How the page's editor and the panel its frame is in speak (story 582): the panel says what to
 * show, and the editor what it has open and what became of it. Both are the back office's own,
 * on one origin; nothing else is heard.
 */
import { askedIn, PAGE_EDITOR_MESSAGE } from './page-editor-model.js'

/** The editor's side. `tell` says something to the panel. */
export function panelOf(show, on = globalThis.window) {
  const receive = (event) => {
    if (event.source !== on.parent || event.origin !== on.location.origin) return
    const target = askedIn(event.data)
    if (target) show(target)
  }
  on.addEventListener('message', receive)
  return {
    tell: (does, more) =>
      on.parent.postMessage({ crombolo: PAGE_EDITOR_MESSAGE, does, ...more }, on.location.origin),
    stop: () => on.removeEventListener('message', receive),
  }
}

/** The panel's side, for the frame `frame()` answers. */
export function editorIn({ frame, heard }, on = globalThis.window) {
  const receive = (event) => {
    if (!event.source || event.source !== frame()?.contentWindow) return
    if (event.origin !== on.location.origin) return
    if (event.data?.crombolo === PAGE_EDITOR_MESSAGE) heard(event.data)
  }
  on.addEventListener('message', receive)
  return {
    show: (target) =>
      frame()?.contentWindow?.postMessage(
        { crombolo: PAGE_EDITOR_MESSAGE, does: 'show', target },
        on.location.origin,
      ),
    stop: () => on.removeEventListener('message', receive),
  }
}
