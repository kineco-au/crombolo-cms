/**
 * Story 691: rolling back a page or a Library item in a workspace. The versions are Main's and
 * the workspace's own, newest first, each tagged; picking one shows what rolls back, the value
 * now struck beside the version's, a field Main changed since tagged. *Roll back* brings the
 * whole version back as the workspace's newest version, removing none. In Main, Umbraco's own
 * rollback stays, and a covered item's refusal opens a workspace through the covered prompt.
 */
import { UMB_ACTION_EVENT_CONTEXT } from '@umbraco-cms/backoffice/action'
import {
  UmbEntityActionBase,
  UmbEntityUpdatedEvent,
  UmbRequestReloadStructureForEntityEvent,
} from '@umbraco-cms/backoffice/entity-action'
import { actionElement } from './dialog-actions.js'
import { pageDialog } from './dialog-styles.js'
import { itemHistory, restoreVersion, rollsBack } from './history-client.js'
import {
  fieldRows,
  ROLLBACK_WORDS,
  shownWhen,
  versionOf,
  versionRows,
} from './workspace-rollback-model.js'

const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) node.setAttribute(k, v)
  node.append(...children)
  return node
}

const tag = (words, look) => el('uui-tag', { look, color: 'default' }, words)

const VERSIONS_TAKE = 200

/** Opens the screen for one item; answers whether anything was rolled back. */
export async function rollBackInWorkspace(key) {
  const first = await itemHistory(key, 'all', 0, VERSIONS_TAKE)
  if (!first.ok) {
    pageDialog('', [el('p', { role: 'alert' }, first.message ?? '')], 'crombolo-rollback-dialog')
    return false
  }
  let history = first
  let picked
  let rolled = false
  const group = `crombolo-rollback-${Math.random().toString(36).slice(2, 8)}`
  const versions = el('div', { role: 'radiogroup', 'aria-label': ROLLBACK_WORDS.versions })
  versions.className = 'versions'
  const heading = el('h4', {}, ROLLBACK_WORDS.rollsBack)
  const fields = el('div', { class: 'fields' })
  const said = el('p', { role: 'status' })
  const go = actionElement({ kind: 'primary', label: ROLLBACK_WORDS.rollBack, disabled: true })
  const box = pageDialog(
    ROLLBACK_WORDS.title(history.page?.name ?? ''),
    [versions, heading, fields, said, go],
    'crombolo-rollback-dialog',
    ROLLBACK_WORDS.cancel,
  )

  const ready = (on) => (on ? go.removeAttribute('disabled') : go.setAttribute('disabled', ''))

  const drawVersions = () => {
    versions.replaceChildren(
      ...versionRows(history).map((row) => {
        const input = el('input', { type: 'radio', name: group, value: row.id })
        input.checked = row.id === picked
        input.disabled = !row.pickable
        const when = el(
          'span',
          { class: 'when' },
          el('strong', {}, row.when),
          el('span', {}, row.who),
        )
        return el(
          'label',
          { class: row.id === picked ? 'picked' : undefined },
          input,
          when,
          tag(row.tag, row.ours ? 'primary' : 'secondary'),
        )
      }),
    )
  }

  const drawFields = async () => {
    fields.replaceChildren()
    if (!picked) return
    const answer = await rollsBack(picked)
    if (!answer.ok) {
      said.textContent = answer.message ?? ''
      return
    }
    fields.replaceChildren(
      ...fieldRows(answer.rows).map((row) =>
        el(
          'div',
          { class: 'field' },
          el(
            'span',
            { class: 'name' },
            el('strong', {}, row.field),
            ...(row.main ? [tag(ROLLBACK_WORDS.changedInMain, 'secondary')] : []),
          ),
          el('s', { class: 'now' }, row.now),
          el('span', { class: 'then' }, row.atVersion),
        ),
      ),
    )
  }

  versions.addEventListener('change', async (event) => {
    picked = event.target?.value
    said.textContent = ''
    drawVersions()
    ready(Boolean(picked))
    await drawFields()
  })

  go.addEventListener('click', async () => {
    if (!picked || go.hasAttribute('disabled')) return
    ready(false)
    said.textContent = ''
    const version = versionOf(history, picked)
    const done = await restoreVersion(picked, {})
    if (!done.ok) {
      said.textContent = done.message ?? ''
      ready(true)
      return
    }
    rolled = true
    const again = await itemHistory(key, 'all', 0, VERSIONS_TAKE)
    if (again.ok) history = again
    drawVersions()
    await drawFields()
    said.textContent = ROLLBACK_WORDS.rolledBackTo(shownWhen(version?.date ?? ''))
    ready(true)
  })

  drawVersions()
  return new Promise((resolve) => box.addEventListener('close', () => resolve(rolled)))
}

/** The *Rollback* action of a page or a Library item in a workspace. */
export class CromboloWorkspaceRollbackAction extends UmbEntityActionBase {
  async execute() {
    const { unique, entityType } = this.args
    if (!(await rollBackInWorkspace(unique))) return
    const events = await this.getContext(UMB_ACTION_EVENT_CONTEXT).catch(() => undefined)
    events?.dispatchEvent(new UmbRequestReloadStructureForEntityEvent({ unique, entityType }))
    events?.dispatchEvent(new UmbEntityUpdatedEvent({ unique, entityType }))
    // An item's screen open on it shows the workspace's copy as it now is.
    if (decodeURIComponent(location.pathname).includes(String(unique))) location.reload()
  }
}

export { CromboloWorkspaceRollbackAction as api }
