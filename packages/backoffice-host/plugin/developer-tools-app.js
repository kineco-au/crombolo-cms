/**
 * The preview toolbar's *Page tools* switch (story 800), and what joins the page in the frame
 * to the panel while it is on. Registered by `developer-tools.js`.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { UMB_PREVIEW_CONTEXT } from '@umbraco-cms/backoffice/preview'
import { AppFrame, isInApp } from './app-preview-frame.js'
import {
  enterPreview,
  readActivity,
  readAppPage,
  readDeveloperTools,
  readReport,
  switchDeveloperTools,
} from './developer-tools.js'
import { pageIn } from './developer-tools-frame.js'
import { CHOSEN_KEY, MAIN, writeStored } from './workspace-contract.js'

/** How long a page that has loaded may take to say which report is its own; an app's, that it is there. */
const QUIET = 1500
const QUIET_APP = 2000

export default class CromboloDeveloperToolsElement extends UmbLitElement {
  static properties = {
    _allowed: { state: true },
    _on: { state: true },
  }

  #preview
  #page
  #state
  #panel
  #quiet
  #heard
  #code = false
  /** The page is drawn by the site's app (story 827), whose pages are at these origins. */
  #inApp = isInApp()
  #apps = []
  #appFrame
  #appPage
  #heardApp
  /** What the app said of its page, by the report's id asked for with it, and in which visit. */
  #appSaid = { id: '', key: '', page: undefined }

  constructor() {
    super()
    this._allowed = false
    this._on = false
  }

  async connectedCallback() {
    super.connectedCallback()
    const [{ allowed, code, on, apps }] = await Promise.all([
      readDeveloperTools(),
      this.getContext(UMB_PREVIEW_CONTEXT).then((preview) => {
        this.#preview = preview
        if (this.#inApp && this.isConnected) this.#cover(true)
      }),
    ])
    if (!this.isConnected) return
    this.#apps = apps ?? []
    this._allowed = allowed
    // What drew the app's page is the app's own.
    this.#code = code && !this.#inApp
    this._on = on
    if (this.#inApp) this.#watchApp()
    if (on) await this.#start()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop()
    this.#appFrame?.stop()
    this.#appPage?.stop()
    this.#heardApp?.removeEventListener('load', this.#onAppLoad, true)
  }

  /** Nothing of the app is seen until it says it is there: a browser's words for a refusal are not. */
  #cover(on) {
    const wrapper = this.#preview?.getIFrameWrapper()
    if (wrapper) wrapper.style.visibility = on ? 'hidden' : ''
  }

  #watchApp() {
    this.#appPage = pageIn({
      frame: this.#frame,
      apps: this.#apps,
      ready: () => {},
      over: () => {},
      pick: () => {},
      readyApp: () => this.#appFrame.ready(),
    })
    this.#appFrame = new AppFrame({
      show: () => this.#cover(false),
      leave: (url) => location.replace(url),
    })
    this.#heardApp = this.#preview.getIFrameWrapper()
    this.#heardApp?.addEventListener('load', this.#onAppLoad, true)
    // It may have loaded before anyone listened.
    this.observe(this.#preview.iframeReady, (ready) => {
      if (ready) this.#onAppLoad()
    })
  }

  #onAppLoad = () => {
    this.#appPage.hello()
    this.#appFrame.loaded()
  }

  /** The app's page said what it is: asked of the server once for each time it is loaded or changes. */
  #readyApp(page, visit) {
    clearTimeout(this.#quiet)
    const key = JSON.stringify([visit, page])
    if (this.#appSaid.key !== key) this.#appSaid = { id: crypto.randomUUID(), key, page }
    this.#state?.ready(this.#appSaid.id)
  }

  async #readApp(id) {
    const opened = new URLSearchParams(location.search)
    const report = await readAppPage({
      ...this.#appSaid.page,
      id: opened.get('id'),
      culture: opened.get('culture'),
    })
    if (report && this.#appSaid.id === id) this.#page?.parts(report.app)
    return report
  }

  #frame = () => this.#preview?.getIFrameWrapper()?.querySelector('iframe') ?? undefined

  /** Draws the page again, on whichever origin it is. */
  #reload = () => {
    const frame = this.#frame()
    if (!frame) return
    // It stays where the person has gone in the app.
    if (this.#inApp && this.#page) this.#page.reload()
    else if (frame.contentDocument) frame.contentDocument.location.reload()
    else frame.setAttribute('src', frame.src)
  }

  #onLoad = () => {
    this.#page?.hello()
    clearTimeout(this.#quiet)
    this.#quiet = setTimeout(() => this.#state?.none(), this.#inApp ? QUIET_APP : QUIET)
  }

  async #start() {
    const [{ DeveloperToolsPanel }, { DeveloperToolsState }, model, { PageToolsEdit }] =
      await Promise.all([
        import('./developer-tools-panel.js'),
        import('./developer-tools-state.js'),
        import('./developer-tools-model.js'),
        import('./page-tools-edit.js'),
      ])
    if (this.#panel || !this._on || !this.isConnected) return
    const kept = model.storedPanel()
    this.#page = pageIn({
      frame: this.#frame,
      ...(this.#inApp ? { apps: this.#apps } : {}),
      readyApp: (page, visit) => this.#readyApp(page, visit),
      drawn: (marks) => this.#state?.drawn(marks),
      ready: (id) => {
        clearTimeout(this.#quiet)
        this.#state?.ready(id)
      },
      over: (id) => this.#state?.over(id),
      pick: (id) => this.#state?.pick(id),
      posted: () => this.#state?.posted(),
      overField: (mark) => this.#state?.edit.over(mark),
      pickField: (mark) => {
        this.#state?.edit.pick(mark)
      },
      stopped: () => {
        this.#state?.pickFields(false)
        this.#panel?.focusPick()
      },
    })
    this.#state = new DeveloperToolsState({
      page: this.#page,
      read: (id) => (this.#inApp ? this.#readApp(id) : readReport(id)),
      readPosts: readActivity,
      changed: () => this.#panel?.draw(),
      code: this.#code,
      hover: kept.hover,
      keepHover: (hover) => {
        kept.hover = hover
        model.storePanel(kept)
      },
      everything: kept.everything,
      keepEverything: (everything) => {
        kept.everything = everything
        model.storePanel(kept)
      },
    })
    this.#state.edit = new PageToolsEdit({
      page: this.#page,
      ask: (does, more) => this.#panel?.askEditor(does, more),
      changed: () => this.#panel?.draw(),
      move: async (workspace) => {
        const chosen = workspace.key === MAIN.key ? undefined : workspace
        writeStored(CHOSEN_KEY, chosen)
        await enterPreview(this.#state?.report?.page.key)
        this.#reload()
      },
      restart: () => this.#panel?.restartEditor(),
      reload: (saved) => {
        // The preview hears of its own page's saves in Main, and draws it again itself.
        const hears =
          !this.#state?.report?.workspace &&
          saved.toLowerCase() === new URLSearchParams(location.search).get('id')?.toLowerCase()
        if (!hears) this.#reload()
      },
    })
    this.#panel = new DeveloperToolsPanel({
      state: this.#state,
      kept,
      preview: this.#preview,
      closed: async () => {
        await this.#turn(false)
        this.renderRoot.querySelector('button')?.focus()
      },
      reload: this.#reload,
    })
    this.#heard = this.#preview.getIFrameWrapper()
    // A load does not bubble: heard on its way down.
    this.#heard?.addEventListener('load', this.#onLoad, true)
    this.#panel.open()
    this.#page.hello()
  }

  #stop() {
    clearTimeout(this.#quiet)
    this.#heard?.removeEventListener('load', this.#onLoad, true)
    if (this.#inApp) {
      this.#page?.mode('off')
      this.#page?.outline([])
    }
    this.#page?.stop()
    this.#state?.stop()
    this.#panel?.close()
    this.#heard = undefined
    this.#page = undefined
    this.#state = undefined
    this.#panel = undefined
  }

  async #turn(on) {
    if (!on && this.#panel && !(await this.#panel.mayClose())) return
    if (!on) this.#stop()
    this._on = on
    try {
      const kept = await switchDeveloperTools(on)
      this._on = kept.on
    } catch (error) {
      this._on = !on
      const notifications = await this.getContext(UMB_NOTIFICATION_CONTEXT)
      notifications?.peek('danger', { data: { message: error.message } })
      if (this._on) await this.#start()
      return
    }
    if (this._on) await this.#start()
    // An app's page is the same with the tools on.
    if (!this.#inApp) this.#reload()
  }

  render() {
    if (!this._allowed) return nothing
    return html`<button
      type="button"
      role="switch"
      aria-checked=${String(this._on)}
      @click=${() => this.#turn(!this._on)}
    >
      <span class=${this._on ? 'sw on' : 'sw'}><i></i></span>Page tools
    </button>`
  }

  static styles = css`
    :host {
      display: flex;
    }
    button {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 0 12px;
      border: 1px solid #7a5a4c;
      border-radius: 8px;
      background: none;
      color: #fff;
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
    }
    button:focus-visible {
      outline: 2px solid var(--uui-color-focus, #1b5fa8);
      outline-offset: -2px;
    }
    .sw {
      position: relative;
      flex: none;
      width: 34px;
      height: 20px;
      border-radius: 999px;
      background: #7a5a4c;
    }
    .sw i {
      position: absolute;
      top: 2px;
      left: 2px;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: #fff;
    }
    .sw.on {
      background: #2fa56a;
    }
    .sw.on i {
      left: 16px;
    }
  `
}

customElements.define('crombolo-developer-tools', CromboloDeveloperToolsElement)
