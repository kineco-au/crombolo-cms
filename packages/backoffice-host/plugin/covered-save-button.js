/**
 * Story 720: the *Save* of the plugin's own screens of types and code and settings (story 684),
 * as a workspace's bottom bar says it (`covered-save.js`). Where a workflow covers the kind, in
 * Main, it is a menu of *Save as new workspace*, *Save into workspace* and, an administrator's,
 * *Save without approval*. Story 777: where nothing covers it, in Main, it is the screen's plain
 * Save with the first two in a menu beside it; in a workspace, the plain Save alone. `save` is the screen's
 * own, and resolves once its write is answered.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { sharedCoveredPrompt } from './covered-prompt.js'
import { SAVED_FROM_MAIN_HEADER, SAVED_ITEM_HEADER } from './covered-prompt-model.js'
import { askName, askReason, askWhich, readInto } from './covered-save.js'
import {
  askedOfKind,
  saveAsNew,
  saveInto,
  shown,
  UNCOVERED,
  COVERED_SAVE_WORDS as W,
  withoutApprovalHeaders,
} from './covered-save-model.js'
import { KINDS } from './dialog-actions.js'
import { moveToSaved, quietly } from './saved-in.js'
import { currentWorkspace, workspacesApi } from './workspace-client.js'

const inMain = () => {
  const chosen = currentWorkspace()
  return !chosen?.key || chosen.key === 'main'
}

/** The server's answer for a kind, asked as a screen opens; nothing covers it outside Main. */
const answerFor = (kind) =>
  inMain()
    ? workspacesApi.saveChoices(askedOfKind(kind)).catch(() => UNCOVERED)
    : Promise.resolve(UNCOVERED)

export class CromboloCoveredSaveElement extends UmbLitElement {
  static properties = {
    kind: { type: String },
    item: { type: String },
    label: { type: String },
    look: { type: String },
    named: { type: String },
    placement: { type: String },
    disabled: { type: Boolean },
    save: { attribute: false },
    _answer: { state: true },
    _open: { state: true },
  }

  constructor() {
    super()
    this.label = W.save
    this.look = 'primary'
    this.placement = 'top-end'
    this._answer = UNCOVERED
  }

  connectedCallback() {
    super.connectedCallback()
    if (this.kind)
      void answerFor(this.kind).then((answer) => {
        this._answer = answer
      })
  }

  async #run(does) {
    this.renderRoot.querySelector('#menu')?.hidePopover?.()
    // A save that fails says so on the screen; the write's answer decides what follows.
    const run = () => Promise.resolve(this.save?.()).catch(() => {})
    const prompt = sharedCoveredPrompt()
    if (does === 'without') {
      const reason = await askReason(W.without)
      if (reason) await prompt.marked(withoutApprovalHeaders(reason), run)
      return
    }
    if (does === 'new') {
      const name = await askName(this.named ?? '')
      if (!name) return
      await quietly(() =>
        saveAsNew({
          name,
          open: (given) => workspacesApi.open(given),
          inWorkspace: (key) => prompt.inWorkspace(key, run),
          discard: (key) => workspacesApi.discard(key),
          moveTo: (key) => moveToSaved({ key, name }),
        }),
      )
      return
    }
    const workspaces = await readInto(this, askedOfKind(this.kind, this.item))
    if (!workspaces) return
    const picked = await askWhich(workspaces, location.href, 'item')
    if (!picked) return
    await quietly(() =>
      saveInto({
        key: picked.key,
        inWorkspace: (key) =>
          prompt.inWorkspace(key, run, {
            [SAVED_FROM_MAIN_HEADER]: 'true',
            ...(this.item ? { [SAVED_ITEM_HEADER]: this.item } : {}),
          }),
        moveTo: () => moveToSaved(picked),
      }),
    )
  }

  #toggled(event) {
    this._open = event.newState === 'open'
  }

  render() {
    const kind = KINDS[this.look] ?? KINDS.primary
    const covered = shown(this._answer, 'menu') || shown(this._answer, 'split')
    const plain = html`<uui-button
      look=${kind.look}
      color=${kind.color ?? 'default'}
      label=${this.label}
      ?disabled=${this.disabled}
      @click=${() => this.save?.()}
    ></uui-button>`
    if (!covered && !shown(this._answer, 'offered')) return plain
    const item = (label, does) =>
      html`<uui-menu-item label=${label} @click-label=${() => this.#run(does)}></uui-menu-item>`
    const trigger = html`<uui-button
      id="trigger"
      popovertarget="menu"
      look=${kind.look}
      color=${kind.color ?? 'default'}
      label=${covered ? this.label : W.more(this.label)}
      aria-haspopup="menu"
      aria-expanded=${this._open ? 'true' : 'false'}
      ?compact=${!covered}
      ?disabled=${this.disabled}
      >${covered ? this.label : nothing}<uui-symbol-expand id="expand"></uui-symbol-expand
    ></uui-button>`
    return html`
      ${covered ? trigger : html`<uui-button-group>${plain}${trigger}</uui-button-group>`}
      <uui-popover-container
        id="menu"
        margin="6"
        placement=${this.placement}
        @toggle=${this.#toggled}
      >
        <umb-popover-layout>
          <uui-menu role="menu" aria-label=${this.label}>
            ${item(W.asNew, 'new')}
            ${shown(this._answer, 'into') ? item(W.into, 'into') : nothing}
            ${shown(this._answer, 'without') ? item(W.without, 'without') : nothing}
          </uui-menu>
        </umb-popover-layout>
      </uui-popover-container>
    `
  }

  static styles = css`
    :host {
      display: inline-flex;
      --uui-menu-item-flat-structure: 1;
    }
    #expand {
      transform: rotate(-90deg);
    }
    #trigger:not([compact]) #expand {
      margin-left: var(--uui-size-space-2, 6px);
    }
    #menu {
      min-width: 200px;
    }
  `
}

if (!customElements.get('crombolo-covered-save'))
  customElements.define('crombolo-covered-save', CromboloCoveredSaveElement)
