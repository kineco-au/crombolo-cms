/**
 * "Copy to workspace…" (story 678): one page or file a workspace changed, copied or moved
 * into another open workspace the person is in. A dialog picks the workspace and Copy or
 * Move; the back office's own confirmation asks only when something comes along or a change
 * there is replaced. Offered beside "Undo change" in the Changes panel, an item's Actions and
 * its tree menu. docs/workspaces.md.
 */
import { ask } from './ask.js'
import { actionElement } from './dialog-actions.js'
import { pageDialog } from './dialog-styles.js'
import { copyAsk, copyTargets, WORKSPACES_CHANGED, workspacesApi } from './workspace-client.js'

export const COPY_LABEL = 'Copy to workspace…'

const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) node.setAttribute(k, v)
  node.append(...children)
  return node
}

const radio = (name, value, label, checked) => {
  const input = el('input', { type: 'radio', name, value })
  input.checked = checked
  return el('label', {}, input, el('span', {}, label))
}

/**
 * Opens the dialog for `item` (`{ page }` or `{ path }`, called `name`) in the workspace
 * `from`. Answers true once it is in the other workspace, moved or copied; false when cancelled.
 * `back` is "Back to changes"; by default it opens the Changes panel of `from`.
 */
export async function copyChange(host, from, { name, item }, { back } = {}) {
  const { items } = await workspacesApi.list()
  const targets = copyTargets(items, from.key)
  const group = `crombolo-copy-${Math.random().toString(36).slice(2, 8)}`
  return new Promise((resolve) => {
    let done = false
    const said = el('p', { role: 'status' })
    said.style.color = 'var(--uui-color-danger)'
    const places = el('fieldset', {}, el('legend', {}, 'Workspace'))
    places.style.cssText = 'border:0;margin:0 0 var(--uui-size-space-3,12px);padding:0;'
    places.firstChild.style.cssText = 'font-weight:700;padding:0;'
    for (const w of targets) places.append(radio(`${group}-to`, w.key, w.name, false))
    if (targets.length === 0)
      places.append(el('p', {}, 'There is no other workspace to copy it to.'))
    const how = el('fieldset', {}, el('legend', {}, 'Copy or move'))
    how.style.cssText = 'border:0;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:0 24px;'
    how.firstChild.style.cssText =
      'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);'
    how.append(
      radio(`${group}-how`, 'copy', 'Copy', true),
      radio(`${group}-how`, 'move', 'Move', false),
    )
    const go = actionElement({ kind: 'primary', label: 'Copy', disabled: true })
    const chosen = () => box.querySelector(`input[name="${group}-to"]:checked`)?.value
    const moving = () => box.querySelector(`input[name="${group}-how"]:checked`)?.value === 'move'
    const box = pageDialog(
      `Copy ${name} to a workspace`,
      [places, how, said, go],
      'crombolo-copy-dialog',
      'Cancel',
    )
    const refresh = () => {
      const verb = moving() ? 'Move' : 'Copy'
      go.setAttribute('label', verb)
      go.textContent = verb
      if (chosen()) go.removeAttribute('disabled')
      else go.setAttribute('disabled', '')
    }
    box.addEventListener('change', refresh)
    refresh()
    box.addEventListener('close', () => {
      if (!done) resolve(false)
    })
    go.addEventListener('click', async () => {
      const to = chosen()
      if (!to || go.hasAttribute('disabled')) return
      const move = moving()
      said.textContent = ''
      go.setAttribute('disabled', '')
      try {
        const asked = { to, ...item, move }
        const checked = await workspacesApi.copy(from.key, { ...asked, check: true })
        const question = copyAsk(move, name, checked)
        if (question.lines.length > 0) {
          const confirmed = await ask(host, {
            headline: question.headline,
            content: question.lines.join(' '),
            confirmLabel: question.verb,
            color: 'positive',
          })
          if (!confirmed) return
        }
        const copied = await workspacesApi.copy(from.key, { ...asked, confirm: true })
        done = true
        box.close()
        window.dispatchEvent(new CustomEvent(WORKSPACES_CHANGED))
        resolve(true)
        finished(name, copied, back ?? (() => openChanges(from, host)))
      } catch (error) {
        said.textContent = error.message
      } finally {
        refresh()
      }
    })
  })
}

/** "<item> is in <workspace>.", with the way back to the Changes panel. */
function finished(name, { to, changedSince = [] }, back) {
  const stays =
    changedSince.length > 0
      ? ` ${changedSince.join(', ')} ${changedSince.length === 1 ? 'was' : 'were'} changed here meanwhile, so ${changedSince.length === 1 ? 'it stays' : 'they stay'} here too.`
      : ''
  const box = pageDialog(
    '',
    [el('p', {}, `${name} is in ${to.name}.${stays}`)],
    'crombolo-copy-dialog',
    'Back to changes',
  )
  box.querySelector('uui-button')?.addEventListener('click', () => back())
  return box
}

const openChanges = (from, host) =>
  import('./workspace-changes.js').then(({ changesPanel }) => changesPanel(from, host))
