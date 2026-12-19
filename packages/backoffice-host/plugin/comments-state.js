/**
 * The page open in the editor and its comments (story 583), shared by the Comments panel, the
 * marks on its fields and the links that open a thread. Read again when the server says
 * something changed, and when the tab's workspace does.
 */
import { INBOX_CHANGED } from './inbox-count.js'
import { currentSide } from './sides.js'
import { switchWorkspace } from './workspace-choosing.js'
import { currentWorkspace, workspaceHeaders } from './workspace-client.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

export const COMMENTS_PANEL = 'Crombolo.SidePanel.Comments'

const backOffice = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

/**
 * A request to the comments routes: its answer, or an error in the site's words. In the tab's
 * workspace, or the one `workspace` names by its key.
 */
export async function commentsApi(method, path = '', body, workspace) {
  const response = await fetch(`${backOffice()}/crombolo/api/comments${path}`, {
    method,
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(workspace ? { 'crombolo-workspace': workspace } : workspaceHeaders()),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch(() => undefined)
  if (response?.status === 204) return undefined
  const answer = await response?.json().catch(() => undefined)
  if (!response?.ok) throw new Error(answer?.message ?? 'Comments could not be reached.')
  return answer
}

const EMPTY = { threads: [], open: 0, error: undefined, draft: undefined, picked: undefined }

class CommentsState extends EventTarget {
  /** `{ key }` of the page open, or undefined. */
  page
  threads = []
  open = 0
  error
  /** The thread being started: `{ property, name, culture }`, `property` null for the page. */
  draft
  /** The thread unfolded, by its id. */
  picked
  /** A thread asked for before its page was open. */
  #asked
  /** Story 675: a page whose panel opens once the page is open. */
  #showOn
  #reads = 0

  #set(changes) {
    Object.assign(this, changes)
    this.dispatchEvent(new Event('change'))
  }

  opened(key) {
    if (this.page?.key === key) return
    this.#set({ ...EMPTY, page: { key } })
    this.load()
  }

  closed(key) {
    if (this.page?.key === key) this.#set({ ...EMPTY, page: undefined })
  }

  async load() {
    const key = this.page?.key
    if (!key) return
    const read = ++this.#reads
    try {
      const found = await commentsApi('GET', `?page=${encodeURIComponent(key)}`)
      if (read !== this.#reads || this.page?.key !== key) return
      this.#set({ threads: found.threads, open: found.open, error: undefined })
      if (this.#showOn === key) {
        this.#showOn = undefined
        this.dispatchEvent(new Event('show'))
      }
      if (this.#asked && found.threads.some((t) => t.id === this.#asked)) {
        const id = this.#asked
        this.#asked = undefined
        this.show(id)
      }
    } catch (error) {
      if (read === this.#reads) this.#set({ threads: [], open: 0, error: error.message })
    }
  }

  /** Starts a thread on a field, or on the page. */
  compose(draft) {
    this.#set({ draft, picked: undefined })
    this.dispatchEvent(new Event('show'))
  }

  cancel() {
    this.#set({ draft: undefined })
  }

  /** Folds a thread away, or unfolds it, which reads it. */
  pick(id) {
    this.#set({ picked: this.picked === id ? undefined : id })
    if (this.picked) commentsApi('POST', '/read', { thread: id }).catch(() => {})
  }

  /** Story 675: opens the panel beside a page, now or once it is open. */
  showOn(key) {
    if (this.page?.key === key) this.dispatchEvent(new Event('show'))
    else this.#showOn = key
  }

  /** Opens the panel at a thread. */
  show(id) {
    if (id && this.picked !== id) this.pick(id)
    this.dispatchEvent(new Event('show'))
  }

  /** Runs a change and reads the page's threads again; rejects in the site's words. */
  async change(method, path, body) {
    const thread = await commentsApi(method, path, body)
    await this.load()
    return thread
  }

  async start(text, mentions) {
    const { property, culture } = this.draft ?? {}
    const thread = await this.change('POST', '', {
      page: this.page?.key,
      text,
      mentions,
      ...(property ? { property, culture } : {}),
    })
    this.#set({ draft: undefined, picked: thread.id })
  }

  /** Story 675: opens a page in a workspace, by their keys, with its comments beside it. */
  async openPage(pageKey, workspace) {
    if (workspace && currentWorkspace()?.key !== workspace)
      await switchWorkspace(workspace, { reopen: false })
    this.showOn(pageKey)
    history.pushState(
      null,
      '',
      `${backOffice()}/section/content/workspace/document/edit/${pageKey}`,
    )
  }

  /** Opens a thread wherever it is: its workspace, its page, then the panel at it. */
  async openThread(id) {
    const { page, workspace, thread } = await commentsApi('GET', `/threads/${id}`)
    const here = currentWorkspace()
    const inNamed = here && here.key !== 'main'
    const path = `${backOffice()}/section/content/workspace/document/edit/${page.key}${
      thread.culture ? `/${encodeURIComponent(thread.culture)}` : ''
    }`
    const there = location.pathname.includes(`/document/edit/${page.key}`)
    this.#asked = thread.id
    if (workspace ? here?.key !== workspace.key : inNamed)
      await switchWorkspace(workspace?.key ?? null, { reopen: there })
    if (there) await this.load()
    else history.pushState(null, '', path)
  }
}

export const commentsState = new CommentsState()

const reload = () => commentsState.load()
window.addEventListener(INBOX_CHANGED, reload)
window.addEventListener(WORKSPACE_CHOSEN, reload)

/** Whether pages here have comments: the live side's are another site's. */
export const commentsHere = () => currentSide() !== 'live'
