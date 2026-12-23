/**
 * Story 747: *Field settings*, for a field of a form's type: what every property has that a
 * form's field needs, with its choices or limits, *Sensitive*, *Autocomplete* and *Show it when*.
 * Given the property, the fields before it and the data types a visitor can fill in, it answers
 * the property as it was left (`form-field-model.js`).
 */
// For its side effect: registers `umb-input-document`, which the shell loads lazily.
import '@umbraco-cms/backoffice/document'
import '@umbraco-cms/backoffice/components'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbModalBaseElement, UmbModalToken } from '@umbraco-cms/backoffice/modal'
import { actionButtons } from './dialog-actions.js'
import {
  autocompleteFor,
  comparesValue,
  draftOf,
  LIMITS,
  maySubmit,
  operatorsFor,
  pickedLabel,
  propertyOf,
  settingsDraft,
  takesChoices,
  valuesFor,
} from './form-field-model.js'
import { FORM_FIELD_MODAL } from './type-tabs.js'

/** @type {any} */
export const FORM_FIELD = new UmbModalToken(FORM_FIELD_MODAL.alias, {
  modal: { type: 'sidebar', size: 'small' },
})

/** Where a choice field's options come from, as the forms designer puts it. */
const CHOICES_FROM = [
  { value: '', label: 'Options typed here' },
  { value: 'content', label: "A page's child pages" },
  { value: 'dictionary', label: "A dictionary item's children" },
]

const options = (list, value) =>
  list.map(
    (one) =>
      html`<option value=${one.value} .selected=${one.value === value}>${one.label}</option>`,
  )

export default class CromboloFormFieldModalElement extends UmbModalBaseElement {
  static properties = { _draft: { state: true } }

  /** Whether its alias follows its name: until it has been submitted once. */
  get #isNew() {
    return !this.data?.property.alias
  }

  connectedCallback() {
    super.connectedCallback()
    this._draft ??= draftOf(this.data.property, this.data.inputs)
  }

  #set(patch) {
    this._draft = { ...this._draft, ...patch }
  }

  /** What is picked as its data type: one there is, or an extension's field. */
  get #picked() {
    return this.data.inputs.find((one) => one.key === this._draft.dataType)
  }

  #submit() {
    const { property, fields } = this.data
    const picked = this.#picked
    const offered = picked?.extension && !picked.unavailable ? picked : undefined
    this.updateValue({
      property: propertyOf(property, this._draft, picked?.input, fields, offered),
    })
    this._submitModal()
  }

  #text(label, key) {
    return html`<label
      ><span>${label}</span
      ><input
        .value=${this._draft[key]}
        @input=${(event) => this.#set({ [key]: event.target.value })}
    /></label>`
  }

  #choices() {
    const { from, parent, choices } = this._draft
    return html`<label
        ><span>Where the options come from</span
        ><select
          @change=${(event) => this.#set({ from: event.target.value, parent: '' })}
        >
          ${options(CHOICES_FROM, from)}
        </select></label
      >
      ${
        from === 'content'
          ? html`<umb-input-document
              max="1"
              .selection=${parent ? [parent] : []}
              @change=${(event) => this.#set({ parent: event.target.selection?.[0] ?? '' })}
            ></umb-input-document>`
          : from === 'dictionary'
            ? this.#text('Dictionary item', 'parent')
            : html`<label
                ><span>Choices</span
                ><textarea
                  rows="3"
                  .value=${choices}
                  @input=${(event) => this.#set({ choices: event.target.value })}
                ></textarea
              ></label>`
      }`
  }

  #limits(limits) {
    const { limits: typed } = this._draft
    const set = (key, value) => this.#set({ limits: { ...typed, [key]: value } })
    const boxes = limits.filter((limit) => limit.kind !== 'boolean')
    return html`<div class="row">
        ${boxes.map(
          ({ key, label, kind }) => html`<label
            ><span>${label}</span
            ><input
              type=${kind === 'list' ? 'text' : kind}
              step="any"
              .value=${typed[key]}
              @input=${(event) => set(key, event.target.value)}
          /></label>`,
        )}
      </div>
      ${limits
        .filter((limit) => limit.kind === 'boolean')
        .map(
          ({ key, label }) => html`<label class="tick"
            ><input
              type="checkbox"
              .checked=${typed[key]}
              @change=${(event) => set(key, event.target.checked)}
            />${label}</label
          >`,
        )}`
  }

  /** The data types, then each extension's fields under its name; the one picked is there though its extension is off. */
  #types() {
    const inputs = this.data.inputs.filter((one) => !one.unavailable)
    const { dataType } = this._draft
    const picked = this.#picked
    const listed = picked && !picked.unavailable
    const named = (list) => list.map((one) => ({ value: one.key, label: one.name }))
    const extensions = [...new Set(inputs.flatMap((one) => one.extension ?? []))]
    return html`${options(
      [
        ...(listed ? [] : [{ value: dataType, label: pickedLabel(picked) ?? dataType }]),
        ...named(inputs.filter((one) => !one.extension)),
      ],
      dataType,
    )}${extensions.map(
      (name) => html`<optgroup label=${name}>
        ${options(named(inputs.filter((one) => one.extension === name)), dataType)}
      </optgroup>`,
    )}`
  }

  #pick(dataType) {
    const { settings } = this.data.inputs.find((one) => one.key === dataType) ?? {}
    this.#set({ dataType, settings: settingsDraft(settings) })
  }

  /** What an extension's field takes, as the extension says it. */
  #settings(settings) {
    const { settings: typed } = this._draft
    const set = (key, value) => this.#set({ settings: { ...typed, [key]: value } })
    return settings.map(({ key, label, kind }) =>
      kind === 'boolean'
        ? html`<label class="tick"
            ><input
              type="checkbox"
              .checked=${typed[key]}
              @change=${(event) => set(key, event.target.checked)}
            />${label}</label
          >`
        : html`<label
            ><span>${label}</span
            ><input
              type=${kind === 'number' ? 'number' : 'text'}
              step="any"
              .value=${typed[key]}
              @input=${(event) => set(key, event.target.value)}
          /></label>`,
    )
  }

  #tick(label, key) {
    return html`<label class="tick"
      ><input
        type="checkbox"
        .checked=${this._draft[key]}
        @change=${(event) => this.#set({ [key]: event.target.checked })}
      />${label}</label
    >`
  }

  #setRule(at, patch) {
    this.#set({
      rules: this._draft.rules.map((rule, n) => (n === at ? { ...rule, ...patch } : rule)),
    })
  }

  #rule(rule, at) {
    const { fields } = this.data
    const field = fields.find((one) => one.alias === rule.field)
    const operators = operatorsFor(field?.input)
    const values = valuesFor(field, rule.operator)
    // A field that is gone, or no longer before this one, is still the one named.
    const named = field ? fields : [{ alias: rule.field, name: rule.field }, ...fields]
    const start = (next, operator) => valuesFor(next, operator)?.[0].value ?? ''
    return html`<li>
      <select
        aria-label="Field"
        @change=${(event) => {
          const next = fields.find((one) => one.alias === event.target.value)
          this.#setRule(at, {
            field: event.target.value,
            operator: 'equals',
            value: start(next, 'equals'),
          })
        }}
      >
        ${options(
          named.map((one) => ({ value: one.alias, label: one.name })),
          rule.field,
        )}
      </select>
      <select
        aria-label="Rule"
        @change=${(event) => {
          const operator = event.target.value
          const picked = valuesFor(field, operator)
          const value =
            picked?.some((one) => one.value === rule.value) || !picked
              ? rule.value
              : picked[0].value
          this.#setRule(at, { operator, value })
        }}
      >
        ${options(
          operators.map((one) => ({ value: one.operator, label: one.label })),
          rule.operator,
        )}
      </select>
      ${
        !comparesValue(rule.operator)
          ? html`<span></span>`
          : values
            ? html`<select
                aria-label="Value"
                @change=${(event) => this.#setRule(at, { value: event.target.value })}
              >
                ${options(
                  values.some((one) => one.value === rule.value)
                    ? values
                    : [{ value: rule.value, label: rule.value }, ...values],
                  rule.value,
                )}
              </select>`
            : html`<input
                aria-label="Value"
                .value=${rule.value}
                @input=${(event) => this.#setRule(at, { value: event.target.value })}
              />`
      }
      <uui-button
        compact
        label="Remove the rule"
        @click=${() => this.#set({ rules: this._draft.rules.filter((_, n) => n !== at) })}
        ><uui-icon name="icon-trash"></uui-icon
      ></uui-button>
    </li>`
  }

  #conditions() {
    const { rules, match, hides } = this._draft
    const { fields } = this.data
    if (fields.length === 0 && rules.length === 0) return nothing
    const title = hides ? 'Hide it when' : 'Show it when'
    const add = () => {
      const [field] = fields
      const value = valuesFor(field, 'equals')?.[0].value ?? ''
      this.#set({ rules: [...rules, { field: field.alias, operator: 'equals', value }] })
    }
    return html`<fieldset>
      <legend>${title}</legend>
      ${
        rules.length > 1
          ? html`<select
              aria-label="How many of the rules"
              @change=${(event) => this.#set({ match: event.target.value })}
            >
              ${options(
                [
                  { value: 'all', label: 'All of these hold' },
                  { value: 'any', label: 'Any of these holds' },
                ],
                match,
              )}
            </select>`
          : nothing
      }
      <ul>
        ${rules.map((rule, at) => this.#rule(rule, at))}
      </ul>
      ${
        fields.length > 0
          ? html`<button type="button" class="link" @click=${add}>Add a rule</button>`
          : nothing
      }
    </fieldset>`
  }

  render() {
    const draft = this._draft
    if (!draft) return nothing
    const { others } = this.data
    const { input, extension, settings = [] } = this.#picked ?? {}
    const texts = ['text', 'textarea', 'email', 'number', 'date'].includes(input)
    return html`<umb-body-layout headline="Field settings">
      <div id="settings">
        <div class="named">
          <span>Name</span>
          <umb-input-with-alias
            label="Name"
            required
            .value=${draft.name}
            .alias=${draft.alias}
            ?auto-generate-alias=${this.#isNew}
            @change=${(event) =>
              this.#set({ name: event.target.value ?? '', alias: event.target.alias ?? '' })}
          ></umb-input-with-alias>
        </div>
        ${this.#text('Description', 'description')}
        <label
          ><span>Data type</span
          ><select @change=${(event) => this.#pick(event.target.value)}>
            ${this.#types()}
          </select></label
        >
        ${this.#settings(settings)}
        ${!extension && takesChoices(input) ? this.#choices() : nothing}
        ${!extension && LIMITS[input] ? this.#limits(LIMITS[input]) : nothing}
        <div class="ticks">
          ${this.#tick('Mandatory', 'mandatory')}${this.#tick('Sensitive', 'sensitive')}
        </div>
        <label
          ><span>Autocomplete</span
          ><select @change=${(event) => this.#set({ autocomplete: event.target.value })}>
            ${options(autocompleteFor(draft.autocomplete), draft.autocomplete)}
          </select></label
        >
        ${this.#conditions()}
        ${
          draft.mandatory || texts
            ? html`<details>
                <summary>Messages</summary>
                ${draft.mandatory ? this.#text('When left empty', 'mandatoryMessage') : nothing}
                ${
                  texts
                    ? html`${this.#text('Must match (a regular expression)', 'regEx')}
                      ${draft.regEx ? this.#text('When it does not match', 'regExMessage') : nothing}`
                    : nothing
                }
              </details>`
            : nothing
        }
      </div>
      ${actionButtons(
        { kind: 'secondary', label: 'Close', onClick: () => this._rejectModal() },
        {
          kind: 'primary',
          label: 'Submit',
          disabled: !maySubmit(draft, others, settings),
          onClick: () => this.#submit(),
        },
      )}
    </umb-body-layout>`
  }

  static styles = css`
    #settings {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-5);
    }
    label,
    .named {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-1);
      min-width: 0;
      font-weight: 700;
    }
    .tick {
      flex-direction: row;
      align-items: center;
      gap: var(--uui-size-space-3);
      min-height: 32px;
    }
    .ticks,
    .row {
      display: flex;
      gap: var(--uui-size-space-5);
    }
    .row > label {
      flex: 1;
    }
    input:not([type='checkbox']),
    select,
    textarea {
      box-sizing: border-box;
      width: 100%;
      min-width: 0;
      min-height: 40px;
      padding: var(--uui-size-space-2) var(--uui-size-space-4);
      border: 1px solid var(--uui-color-border-standalone);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font: inherit;
      font-weight: 400;
    }
    textarea {
      min-height: 84px;
      resize: vertical;
    }
    input[type='checkbox'] {
      width: 18px;
      height: 18px;
      margin: 0;
      accent-color: var(--uui-color-selected);
    }
    fieldset {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      padding: 0 0 var(--uui-size-space-2);
      font-weight: 700;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: grid;
      grid-template-columns: 1fr 1.2fr 1fr auto;
      gap: var(--uui-size-space-2);
    }
    .link {
      align-self: flex-start;
      min-height: 40px;
      padding: 0;
      border: 0;
      background: none;
      color: var(--uui-color-interactive-emphasis);
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }
    summary {
      min-height: 32px;
      font-weight: 700;
      cursor: pointer;
    }
    details[open] {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-4);
    }
    details label {
      margin-top: var(--uui-size-space-3);
    }
    :focus-visible {
      outline: 2px solid var(--uui-color-focus);
      outline-offset: 1px;
    }
  `
}

if (!customElements.get('crombolo-form-field-modal'))
  customElements.define('crombolo-form-field-modal', CromboloFormFieldModalElement)
