/**
 * Story 841: what a tab says and where it goes once its workspace was published, deleted or is
 * no longer the person's to open (`workspace-gone.js`). Pure, but for the message kept in the tab.
 */

export const GO_TO_MAIN = 'Go to Main'

/**
 * The message. `state` is the site's word: `published`, or `gone` for any other reason, said
 * alike so nothing is learnt of a workspace taken from someone. `held` is a tab that stays.
 */
export function goneLine({ name, state, held = false, workspaceOnly = false }) {
  const what = name || 'The workspace'
  return [
    state === 'published'
      ? `${what} was published.`
      : `${what} was deleted, or is no longer open to you.`,
    held
      ? 'Nothing more can be saved in it.'
      : workspaceOnly
        ? 'You are now in Main. Open a new workspace to make changes.'
        : 'You are now in Main.',
  ].join(' ')
}

/** What a workspace holds that has a screen of its own at `…/workspace/<kind>/edit/<unique>`. */
const KINDS = new Set([
  'document',
  'media',
  'element',
  'document-blueprint',
  'document-type',
  'media-type',
  'data-type',
  'template',
  'partial-view',
  'stylesheet',
  'script',
])

const ITEM = /^(.*?)\/workspace\/([a-z-]+)\/(?:edit|create\/parent\/([a-z-]+))\/([^/?#]+)/

/**
 * The item an address opens, or the one a new item is made under: where the Management API
 * reads it, and the section to open where Main does not have it. Undefined for any other.
 */
export function itemAt(pathname) {
  const [, section, kind, parent, raw] = ITEM.exec(pathname ?? '') ?? []
  const read = parent ?? kind
  if (!section || !KINDS.has(read) || raw === 'null') return undefined
  let unique = raw.replaceAll('%dot%', '.')
  try {
    unique = decodeURIComponent(unique)
  } catch {}
  return { read: `/${read}/${encodeURIComponent(unique)}`, section }
}

const CONTENT = /\/workspace\/(?:document|media|element|document-blueprint)\//

/** Whether an address is of an editor that knows all that is unsaved in it. */
export const saysWhatIsUnsaved = (pathname) => CONTENT.test(pathname ?? '')

const KEPT_KEY = 'crombolo.workspace-gone'

/** Keeps the message in the tab until it is closed, so a reload shows it again; or removes it. */
export function keepGone(gone, storage = globalThis.sessionStorage) {
  try {
    if (gone)
      storage?.setItem(KEPT_KEY, JSON.stringify({ name: gone.name ?? '', state: gone.state }))
    else storage?.removeItem(KEPT_KEY)
  } catch {}
}

/** The message kept in the tab, or undefined. */
export function keptGone(storage = globalThis.sessionStorage) {
  try {
    const kept = JSON.parse(storage?.getItem(KEPT_KEY) ?? 'null')
    return kept?.state ? { name: String(kept.name ?? ''), state: String(kept.state) } : undefined
  } catch {
    return undefined
  }
}

/**
 * What to do about a call refused in the workspace `key`: `leave` for Main, `say` it where
 * something is `held` on screen, or nothing. The tab stays in its workspace until it is left, so
 * no change made for that workspace is ever sent to Main.
 */
export async function afterRefusal(key, { current, standing, closing, held }) {
  if (current()?.key !== key) return undefined
  const state = await standing(key).catch(() => 'open')
  if (state === 'open') return undefined
  // The tab may be publishing or deleting it itself, and leaves it then.
  await closing()
  const here = current()
  if (here?.key !== key) return undefined
  return { does: held() ? 'say' : 'leave', gone: { key, name: here.name, state } }
}
