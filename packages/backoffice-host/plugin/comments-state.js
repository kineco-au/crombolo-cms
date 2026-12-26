/**
 * The page open in the editor and its comments (story 583), shared by the Comments panel, the
 * marks on its fields and the links that open a thread. Story 849: and what is said in the
 * workspace a screen shows, its rejections, which the panel lists where no page is open. Read
 * again when the server says something changed, and when the tab's workspace does.
 */
import { base as backOffice, callerOf, WORKSPACE_HEADER, workspaceHeaders } from './api.js'
import { itemTalk } from './comments-model.js'
import { INBOX_CHANGED } from './inbox-count.js'
import { inboxHref } from './inbox-model.js'
import { currentSide } from './sides.js'
import { switchWorkspace } from './workspace-choosing.js'
import { currentWorkspace } from './workspace-client.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'
import { showMerged, showWorkspace } from './workspaces-state.js'

export const COMMENTS_PANEL = 'Crombolo.SidePanel.Comments'

const NOT_REACHED = 'Comments could not be reached.'
const ask = callerOf('comments', { otherwise: NOT_REACHED })

/**
 * A request to the comments routes: its answer, or an error in the site's words. In the tab's
 * workspace, or the one `workspace` names by its key.
 */
export const commentsApi = (method, path = '', body = undefined, workspace = undefined) =>
  ask(path, {
    method,
    body,
    headers: workspace ? { [WORKSPACE_HEADER]: workspace } : workspaceHeaders(),
  }).catch((error) => {
    throw error.status === undefined ? new Error(NOT_REACHED) : error
  })

const EMPTY = { threads: [], open: 0, error: undefined, draft: undefined, picked: undefined }

class CommentsState extends EventTarget {
  /** `{ key }` of the page open, or undefined. */
  page
  threads = []
  open = 0
  error
  /** Story 849: `{ key }` of the workspace the screens shown are of, or undefined. */
  workspace
  /** What is said in it, as `GET comments/workspace` answers it; undefined until it is read. */
  talk
  /** The comments of the thread unfolded that were new as it was. */
  fresh = new Set()
  /**
   * The thread being started: `{ property, name, culture }`, `property` null for the page; or
   * `{ item, name }`, on the rejection of an item of the workspace.
   */
  draft
  /** The thread unfolded, by its id. */
  picked
  /** A thread asked for before its page was open. */
  #asked
  /** Story 675: a page whose panel opens once the page is open. */
  #showOn
  #reads = 0
  #talkReads = 0
  #watching = []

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

  /** The threads the panel lists: the page's, or with none open, the workspace's. */
  get listed() {
    return this.page ? this.threads : (this.talk?.threads ?? [])
  }

  get openCount() {
    return this.page ? this.open : (this.talk?.open ?? 0)
  }

  /** Whether anything is written here: a published workspace's are only read. */
  get mayReply() {
    return this.page !== undefined || this.talk?.mayReply === true
  }

  /** Story 849: a screen of a workspace shown, whose comments are read while it is; answers how to stop. */
  inWorkspace(key) {
    const watcher = { key }
    this.#watching.push(watcher)
    this.#follow()
    return () => {
      this.#watching = this.#watching.filter((w) => w !== watcher)
      this.#follow()
    }
  }

  #follow() {
    const key = this.#watching.at(-1)?.key
    if (key === this.workspace?.key) return
    this.#set({
      workspace: key ? { key } : undefined,
      talk: undefined,
      ...(this.page ? {} : EMPTY),
    })
    this.#loadTalk()
  }

  async #loadTalk() {
    const key = this.workspace?.key
    if (!key) return
    const read = ++this.#talkReads
    try {
      const talk = await commentsApi('GET', '/workspace', undefined, key)
      if (read !== this.#talkReads || this.workspace?.key !== key) return
      this.#set({ talk, ...(this.page ? {} : { error: undefined }) })
      if (!this.page) this.#openAsked()
    } catch (error) {
      if (read !== this.#talkReads) return
      // One who may not read it has no comments here, which is not an error to show.
      this.#set({ talk: undefined, ...(this.page || error.status ? {} : { error: error.message }) })
    }
  }

  /** The thread asked for before its screen was open, shown once it is read. */
  #openAsked() {
    if (!this.#asked || !this.listed.some((t) => t.id === this.#asked)) return
    const id = this.#asked
    this.#asked = undefined
    this.show(id)
  }

  /** Reads what the screens open show again. */
  load() {
    return Promise.all([this.#loadPage(), this.#loadTalk()])
  }

  async #loadPage() {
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
      this.#openAsked()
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

  /** Story 849: an item just rejected: the panel at its thread, or at where to say why. */
  async rejected(item) {
    await this.load()
    const { thread, asks } = itemTalk(this.talk, item)
    if (thread?.rejection) {
      if (this.draft) this.cancel()
      this.show(thread.id)
    } else if (asks) this.compose({ item, name: item.name })
  }

  /** Folds a thread away, or unfolds it, which reads it. */
  pick(id) {
    const picked = this.picked === id ? undefined : id
    const thread = this.listed.find((t) => t.id === picked)
    const fresh = new Set((thread?.comments ?? []).filter((c) => c.unread).map((c) => c.id))
    this.#set({ picked, fresh })
    if (this.picked)
      commentsApi('POST', '/read', { thread: id })
        .then(() => fresh.size > 0 && this.#loadTalk())
        .catch(() => {})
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
    const { property, culture, item } = this.draft ?? {}
    if (item) {
      const thread = await commentsApi(
        'POST',
        '/workspace',
        { item: item.key, ...(item.kind ? { kind: item.kind } : {}), text, mentions },
        this.workspace?.key,
      )
      await this.load()
      this.#set({ draft: undefined, picked: thread.id })
      return
    }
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
    const { page, workspace, thread, opens, request, change } = await commentsApi(
      'GET',
      `/threads/${id}`,
    )
    if (opens && opens !== 'page') {
      this.#asked = thread.id
      if (opens === 'request')
        history.pushState(
          null,
          '',
          inboxHref(
            { kind: 'approval', show: 'you', page: 1, item: `workspace:${request}` },
            'here',
            backOffice(),
          ),
        )
      else if (opens === 'published') showMerged(change)
      else showWorkspace(workspace.key, 'request')
      if (this.workspace?.key === workspace.key) await this.#loadTalk()
      return
    }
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
