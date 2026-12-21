/**
 * Story 716: the bottom bar of a page a workflow covers, open in Main (`covered-save-model.js`).
 * *Save* and *Save and preview* hold *Save as new workspace* and *Save into workspace*: an
 * administrator's click saves the draft in Main, anyone else's opens the menu. *Publish without
 * approval*, with its menu, takes the place of *Save and publish* for those who may use it.
 * Each button overwrites Umbraco's own while its condition holds. Registered by `workspaces.js`.
 */
import {
  UMB_DOCUMENT_PUBLISHING_WORKSPACE_CONTEXT,
  UMB_DOCUMENT_WORKSPACE_CONTEXT,
} from '@umbraco-cms/backoffice/document'
import { createExtensionApi } from '@umbraco-cms/backoffice/extension-api'
import { UmbConditionBase, umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import {
  UmbWorkspaceActionBase,
  UmbWorkspaceActionElement,
  UmbWorkspaceActionMenuItemBase,
} from '@umbraco-cms/backoffice/workspace'
import { sharedCoveredPrompt } from './covered-prompt.js'
import { DRAFT_IN_MAIN_HEADER, nameGiven, SAVED_FROM_MAIN_HEADER } from './covered-prompt-model.js'
import {
  askedOf,
  COVERED_SAVE_CONDITION,
  coveredSaveManifests,
  openThereAddress,
  saveAsNew,
  saveInto,
  shown,
  UMBRACO,
  UNCOVERED,
  COVERED_SAVE_WORDS as W,
  withoutApprovalHeaders,
  workspaceRows,
} from './covered-save-model.js'
import { actionElement } from './dialog-actions.js'
import { useDialogStyles } from './dialog-styles.js'
import { switchWorkspace } from './workspace-choosing.js'
import { currentWorkspace, workspacesApi } from './workspace-client.js'

const inMain = () => {
  const chosen = currentWorkspace()
  return !chosen?.key || chosen.key === 'main'
}

/** What the server is asked about the page a workspace context holds. */
const asOf = (context) => ({
  isNew: context.getIsNew?.(),
  unique: context.getUnique?.(),
  parent: context._internal_getCreateUnderParent?.()?.unique ?? '',
  type: context.getContentTypeUnique?.(),
  name: context.getName?.() ?? '',
})

/** The server's answer for each page open, by its workspace context and what was asked. */
const answers = new WeakMap()

/** The answer for the page as its context stands now, asked once for each page and context. */
function answerFor(context) {
  const asked = askedOf(asOf(context))
  if (!asked || !inMain()) return Promise.resolve(UNCOVERED)
  const key = JSON.stringify({ ...asked, name: undefined })
  const held = answers.get(context) ?? new Map()
  answers.set(context, held)
  if (!held.has(key))
    held.set(
      key,
      workspacesApi.saveChoices(asked).catch(() => UNCOVERED),
    )
  return held.get(key)
}

/** Permitted where the bar shows what `config.match` names (`shown`). */
export class CromboloCoveredSaveCondition extends UmbConditionBase {
  constructor(host, args) {
    super(host, args)
    const match = this.config.match
    this.permitted = shown(UNCOVERED, match)
    this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (context) => {
      if (!context) return
      const decide = async () => {
        this.permitted = shown(await answerFor(context), match)
      }
      this.observe(context.isNew, decide, 'crombolo-covered-new')
      this.observe(context.contentTypeUnique, decide, 'crombolo-covered-type')
    })
  }
}

/** Umbraco's own action the button stands in for, built for the same host. */
async function innerApi(host, alias, args) {
  const manifest = umbExtensionsRegistry.getByAlias(alias)
  return manifest
    ? createExtensionApi(host, manifest, [{ ...args, meta: manifest.meta }])
    : undefined
}

/** An administrator's main click: Umbraco's own Save or Save and preview, kept in Main. */
export class CromboloCoveredSaveAction extends UmbWorkspaceActionBase {
  #inner
  constructor(host, args) {
    super(host, args)
    this.#inner = innerApi(this, args?.meta?.inner, args).then((inner) => {
      if (inner?.isDisabled)
        this.observe(inner.isDisabled, (disabled) => (disabled ? this.disable() : this.enable()))
      return inner
    })
  }

  async execute() {
    const inner = await this.#inner
    if (!inner) return
    await sharedCoveredPrompt().marked({ [DRAFT_IN_MAIN_HEADER]: 'true' }, () => inner.execute())
  }
}

/** Opens a dialog on the page in the back office's look; resolves with what `done` is given. */
function dialog(title, build, kind = 'crombolo-workspace-dialog') {
  return new Promise((resolve) => {
    useDialogStyles()
    const box = document.createElement('dialog')
    box.className = `crombolo-dialog ${kind}`
    box.setAttribute('aria-label', title)
    const layout = document.createElement('uui-dialog-layout')
    layout.headline = title
    let answered = false
    const done = (value) => {
      if (answered) return
      answered = true
      box.close()
      box.remove()
      resolve(value)
    }
    const cancel = actionElement({
      kind: 'secondary',
      label: W.cancel,
      onClick: () => done(undefined),
    })
    const { parts, action, focus } = build(done)
    layout.append(...parts, cancel, action)
    box.append(layout)
    box.addEventListener('cancel', () => done(undefined))
    document.body.append(box)
    box.showModal()
    focus?.()
  })
}

/** *Save as new workspace*: its name, starting as the page's; undefined when cancelled. */
export const askName = (start) =>
  dialog(W.newTitle, (done) => {
    const form = document.createElement('form')
    const label = document.createElement('label')
    const span = document.createElement('span')
    span.textContent = W.name
    const input = document.createElement('input')
    input.type = 'text'
    input.name = 'workspace'
    input.maxLength = 255
    input.value = String(start ?? '').trim()
    label.append(span, input)
    form.append(label)
    const save = actionElement({
      kind: 'primary',
      label: W.confirm,
      disabled: !nameGiven(input.value),
      onClick: () => form.requestSubmit(),
    })
    input.addEventListener('input', () => {
      save.disabled = !nameGiven(input.value)
    })
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const name = nameGiven(input.value)
      if (name) done(name)
    })
    return {
      parts: [form],
      action: save,
      focus: () => {
        input.focus()
        input.select()
      },
    }
  })

/** *Save into workspace*: the one chosen, or undefined when cancelled. */
export const askWhich = (workspaces, page) =>
  dialog(
    W.into,
    (done) => {
      const group = `crombolo-into-${Math.random().toString(36).slice(2, 8)}`
      const rows = workspaceRows(workspaces)
      const list = document.createElement('div')
      list.className = 'workspaces'
      list.setAttribute('role', 'radiogroup')
      list.setAttribute('aria-label', W.into)
      const said = document.createElement('p')
      said.className = 'already'
      said.setAttribute('role', 'alert')
      said.hidden = true
      const save = actionElement({
        kind: 'primary',
        label: W.confirm,
        disabled: true,
        onClick: () => {
          const picked = chosen()
          if (picked && !picked.changesThis) done(picked)
        },
      })
      const chosen = () => {
        const key = list.querySelector(`input[name="${group}"]:checked`)?.value
        return rows.find((row) => row.key === key)
      }
      const refresh = () => {
        const picked = chosen()
        for (const label of list.querySelectorAll('label'))
          label.classList.toggle('picked', label.dataset.key === picked?.key)
        said.replaceChildren()
        said.hidden = !picked?.changesThis
        if (picked?.changesThis && page) {
          const there = document.createElement('a')
          there.href = openThereAddress(document.baseURI, page, picked)
          there.target = '_blank'
          there.rel = 'noopener'
          there.textContent = W.openThere
          said.append(`${W.already(picked.name)} `, there)
        }
        save.disabled = !picked || picked.changesThis
      }
      for (const row of rows) {
        const label = document.createElement('label')
        label.dataset.key = row.key
        const input = document.createElement('input')
        input.type = 'radio'
        input.name = group
        input.value = row.key
        const words = document.createElement('span')
        words.className = 'words'
        const name = document.createElement('strong')
        name.textContent = row.name
        const line = document.createElement('span')
        line.textContent = row.line
        words.append(name, line)
        label.append(input, words)
        list.append(label)
      }
      list.addEventListener('change', refresh)
      return {
        parts: [list, said],
        action: save,
        focus: () => list.querySelector('input')?.focus(),
      }
    },
    'crombolo-save-into-dialog',
  )

/** An administrator's reason to go without approval; undefined when cancelled. */
export const askReason = (label) =>
  dialog(label, (done) => {
    const form = document.createElement('form')
    const why = document.createElement('label')
    const span = document.createElement('span')
    span.textContent = W.reason
    const reason = document.createElement('textarea')
    reason.name = 'reason'
    reason.rows = 2
    why.append(span, reason)
    form.append(why)
    const go = actionElement({
      kind: 'danger',
      label,
      disabled: true,
      onClick: () => form.requestSubmit(),
    })
    reason.addEventListener('input', () => {
      go.disabled = reason.value.trim() === ''
    })
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const given = reason.value.trim()
      if (given) done(given)
    })
    return { parts: [form], action: go, focus: () => reason.focus() }
  })

/** Saves the page into a workspace, new or chosen, then previews it there where asked. */
async function saveElsewhere(host, { does, preview }) {
  const context = await host.getContext(UMB_DOCUMENT_WORKSPACE_CONTEXT)
  if (!context) return
  const answer = await answerFor(context)
  const prompt = sharedCoveredPrompt()
  const run = () => (preview ? context.saveAndPreview() : context.requestSave())
  const moveTo = (key) => switchWorkspace(key, { force: true })
  if (does === 'new') {
    const name = await askName(context.getName?.() ?? '')
    if (!name) return
    await saveAsNew({
      name,
      open: (given) => workspacesApi.open(given),
      inWorkspace: (key) => prompt.inWorkspace(key, run),
      discard: (key) => workspacesApi.discard(key),
      moveTo,
    })
    return
  }
  // Read again, so one that changed since the page opened is offered as it is now.
  const asked = askedOf(asOf(context))
  const fresh = asked ? await workspacesApi.saveChoices(asked).catch(() => answer) : answer
  const picked = await askWhich(
    fresh.workspaces ?? [],
    context.getIsNew?.() ? '' : context.getUnique(),
  )
  if (!picked) return
  await saveInto({
    key: picked.key,
    inWorkspace: (key) => prompt.inWorkspace(key, run, { [SAVED_FROM_MAIN_HEADER]: 'true' }),
    moveTo,
  })
}

/** *Publish without approval* and its menu: what `run` writes goes to Main, saying so. */
async function withoutApproval(host, label, run) {
  const context = await host.getContext(UMB_DOCUMENT_WORKSPACE_CONTEXT)
  const publishing = await host.getContext(UMB_DOCUMENT_PUBLISHING_WORKSPACE_CONTEXT)
  if (!context || !publishing) return
  const answer = await answerFor(context)
  let reason
  if (answer.publish === 'reason') {
    reason = await askReason(label)
    if (!reason) return
  }
  await sharedCoveredPrompt().marked(withoutApprovalHeaders(reason), () => run(publishing))
}

export class CromboloPublishWithoutApprovalAction extends UmbWorkspaceActionBase {
  async execute() {
    await withoutApproval(this, W.publish, (publishing) => publishing.saveAndPublish())
  }
}

const PUBLISHING = {
  schedule: { label: W.schedule, run: (publishing) => publishing.schedule() },
  descendants: { label: W.descendants, run: (publishing) => publishing.publishWithDescendants() },
  unpublish: { label: W.unpublish, run: (publishing) => publishing.unpublish() },
}

export class CromboloCoveredSaveItemAction extends UmbWorkspaceActionMenuItemBase {
  async execute() {
    const meta = this.args?.meta ?? {}
    const publishing = PUBLISHING[meta.does]
    if (publishing) return withoutApproval(this, publishing.label, publishing.run)
    return saveElsewhere(this, meta)
  }
}

/**
 * The bar's button: Umbraco's own, holding only its own menu, or, `meta.mode` `menu`, one button
 * whose click opens that menu.
 */
export class CromboloCoveredActionElement extends UmbWorkspaceActionElement {
  static properties = { _open: { state: true } }

  observeExtensions(aliases) {
    super.observeExtensions(this.manifest?.alias ? [this.manifest.alias] : aliases)
  }

  #toggled(event) {
    this._open = event.newState === 'open'
  }

  #closing() {
    if (this._open) this.renderRoot.querySelector('#menu')?.hidePopover()
  }

  render() {
    if (this.manifest?.meta?.mode !== 'menu') return super.render()
    const meta = this.manifest.meta
    const label = meta.label
    return html`
      <uui-button
        id="trigger"
        data-mark="workspace-action:${this.manifest.alias}"
        popovertarget="menu"
        look=${meta.look ?? 'default'}
        color=${meta.color ?? 'default'}
        label=${label}
        aria-haspopup="menu"
        aria-expanded=${this._open ? 'true' : 'false'}
        >${label}<uui-symbol-expand id="expand" .open=${this._open === true}></uui-symbol-expand
      ></uui-button>
      <uui-popover-container
        id="menu"
        margin="6"
        placement="top-end"
        @toggle=${this.#toggled}
        @click=${this.#closing}
      >
        <umb-popover-layout>
          <uui-scroll-container>
            <umb-action-group-list
              group-type="workspaceActionMenuItemGroup"
              .actions=${this._items}
            ></umb-action-group-list>
          </uui-scroll-container>
        </umb-popover-layout>
      </uui-popover-container>
    `
  }

  static styles = css`
    :host {
      --uui-menu-item-flat-structure: 1;
    }
    #expand {
      margin-left: var(--uui-size-space-2, 6px);
      transform: rotate(-90deg);
    }
    #expand[open] {
      transform: rotate(0deg);
    }
    #menu {
      min-width: 200px;
    }
    umb-popover-layout {
      overflow: visible;
    }
  `
}

if (!customElements.get('crombolo-covered-action'))
  customElements.define('crombolo-covered-action', CromboloCoveredActionElement)

/** Registers the bar's buttons, their menus and their condition; Umbraco's publish yields to it. */
export function registerCoveredSave(extensionRegistry) {
  extensionRegistry.registerMany(
    coveredSaveManifests({
      condition: CromboloCoveredSaveCondition,
      save: CromboloCoveredSaveAction,
      publish: CromboloPublishWithoutApprovalAction,
      item: CromboloCoveredSaveItemAction,
      element: CromboloCoveredActionElement,
    }),
  )
  extensionRegistry.appendCondition(UMBRACO.publish, {
    alias: COVERED_SAVE_CONDITION,
    match: 'umbraco-publish',
  })
}
