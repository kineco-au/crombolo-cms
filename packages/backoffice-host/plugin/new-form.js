/**
 * Story 747: *New form*: a name, a type and an action, then the form's file is written and
 * opened in the editor. Over a type editors also use, its fields are ticked one by one.
 */
import { html, nothing, render } from '@umbraco-cms/backoffice/external/lit'
import { actionButtons } from './dialog-actions.js'
import { useDialogStyles } from './dialog-styles.js'
import { makeForm, newFormChoices } from './site-forms-client.js'
import {
  actionsFor,
  askedOf,
  asksWhich,
  fieldName,
  KEEP_ENTRIES,
  mayMake,
  siteFormHref,
} from './site-forms-model.js'

const open = (path) => {
  const at = new URL(siteFormHref(path), document.baseURI)
  window.history.pushState(null, '', at.pathname + at.search)
}

/** Asks for a new form in `folder` of `components/forms/`, makes it, and opens its file. */
export async function askNewForm(folder = '') {
  const choices = await newFormChoices()
  if (!choices.ok || choices.readOnlyBecause) return
  const { types, actions } = choices
  const state = { name: '', type: types[0], fields: [], action: '', folder }
  let busy = false
  let problem

  useDialogStyles()
  const box = document.createElement('dialog')
  box.className = 'crombolo-dialog crombolo-new-form-dialog'
  box.setAttribute('aria-label', 'New form')
  const change = (patch) => {
    Object.assign(state, patch)
    problem = undefined
    draw()
  }

  const submit = async (event) => {
    event.preventDefault()
    if (busy || !mayMake(state)) return
    busy = true
    draw()
    const made = await makeForm(askedOf(state))
    busy = false
    if (made.ok) {
      box.close()
      open(made.path)
      return
    }
    problem = made.message
    draw()
  }

  const fields = () => html`<fieldset>
    <legend>Fields</legend>
    <div>
      ${state.type.fields.map(
        (field) => html`<label>
          <input
            type="checkbox"
            .checked=${state.fields.includes(field.alias)}
            @change=${(event) =>
              change({
                fields: event.target.checked
                  ? [...state.fields, field.alias]
                  : state.fields.filter((alias) => alias !== field.alias),
              })}
          />${fieldName(state.type, field)}</label
        >`,
      )}
    </div>
  </fieldset>`

  const draw = () =>
    render(
      html`<uui-dialog-layout headline="New form">
        <form @submit=${submit}>
          <label
            ><span>Name</span
            ><input
              name="name"
              autocomplete="off"
              .value=${state.name}
              @input=${(event) => change({ name: event.target.value })}
          /></label>
          <label
            ><span>Type</span
            ><select
              name="type"
              @change=${(event) =>
                change({ type: types[event.target.selectedIndex], fields: [], action: '' })}
            >
              ${types.map(
                (type) => html`<option ?selected=${type === state.type}>${type.name}</option>`,
              )}
            </select></label
          >
          ${asksWhich(state.type) ? fields() : nothing}
          <label
            ><span>Action</span
            ><select name="action" @change=${(event) => change({ action: event.target.value })}>
              <option value="" .selected=${state.action === ''}>${KEEP_ENTRIES}</option>
              ${actionsFor(actions, state.type).map(
                (action) =>
                  html`<option value=${action.id} .selected=${state.action === action.id}>
                    ${action.id}
                  </option>`,
              )}
            </select></label
          >
          ${problem ? html`<p class="problem" role="alert">${problem}</p>` : nothing}
        </form>
        ${actionButtons(
          { kind: 'secondary', label: 'Cancel', onClick: () => box.close() },
          {
            kind: 'primary',
            label: 'Create',
            disabled: busy || !mayMake(state),
            onClick: () => box.querySelector('form').requestSubmit(),
          },
        )}
      </uui-dialog-layout>`,
      box,
    )

  draw()
  box.addEventListener('close', () => box.remove())
  document.body.append(box)
  box.showModal()
  box.querySelector('input').focus()
}
