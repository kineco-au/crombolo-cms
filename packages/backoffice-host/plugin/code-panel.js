/**
 * Story 759: whether the panel beside a component's code editor is open, kept between visits
 * and shared by every kind of component. Pure.
 */

/** Where this browser keeps the panel as it was left: `open` or `closed`. */
export const CODE_PANEL_KEY = 'crombolo.codePanel'

/** Narrower than this, the panel opens over the editor rather than beside it. */
const BESIDE_FROM = 760

export const panelIsNarrow = (width) => width < BESIDE_FROM

/** Whether the panel was left open, or undefined where nobody has opened or closed it. */
export const panelLeftOpen = (storage = globalThis.localStorage) => {
  try {
    return { open: true, closed: false }[storage?.getItem(CODE_PANEL_KEY)]
  } catch {
    return undefined
  }
}

/** Keeps the panel as it is left. */
export const keepPanel = (open, storage = globalThis.localStorage) => {
  try {
    storage?.setItem(CODE_PANEL_KEY, open ? 'open' : 'closed')
  } catch {}
}

/** Whether the panel shows: as it was left, else open wherever it would not cover the code. */
export const panelShows = (leftOpen, narrow) => leftOpen ?? !narrow
