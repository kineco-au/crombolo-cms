/**
 * Story 747: a form's type in the type designer: its fields in the order a visitor meets them,
 * those of its compositions first, each opening its settings. In place of Umbraco's design
 * editor, whose tabs and groups a form's type has none of.
 */
import {
  UMB_COMPOSITION_PICKER_MODAL,
  UMB_CONTENT_TYPE_WORKSPACE_CONTEXT,
} from '@umbraco-cms/backoffice/content-type'
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbId } from '@umbraco-cms/backoffice/id'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { ask } from './ask.js'
import { readOnlyWords } from './definition-tree-model.js'
import { FORM_FIELD } from './form-field-modal.js'
import {
  fieldNotes,
  INPUT_NAMES,
  inOrder,
  inputOf,
  moved,
  newProperty,
  renamedIn,
  ruleField,
} from './form-field-model.js'
import { listFormInputs } from './site-forms-client.js'
import { CROMBOLO_TYPE_FILES_CONTEXT } from './type-files-context.js'

const COMPOSITIONS = 'Umb.Repository.DocumentType.Composition'

export class CromboloFormTypeFieldsElement extends UmbLitElement {
  static properties = {
    _inputs: { state: true },
    _types: { state: true },
    _readonly: { state: true },
    _because: { state: true },
  }

  #workspace

  constructor() {
    super()
    this._types = []
    this._inputs = []
    listFormInputs().then((inputs) => {
      this._inputs = inputs
    })
    this.consumeContext(UMB_CONTENT_TYPE_WORKSPACE_CONTEXT, (workspace) => {
      this.#workspace = workspace
      this.observe(
        workspace?.structure.contentTypes,
        (types) => (this._types = types ?? []),
        '_types',
      )
      this.observe(
        workspace?.readOnlyGuard?.permitted,
        (readonly) => (this._readonly = readonly === true),
        '_readonly',
      )
    })
    this.consumeContext(CROMBOLO_TYPE_FILES_CONTEXT, (context) => {
      this.observe(
        context?.files,
        (files) => (this._because = files?.readOnlyBecause ?? undefined),
        '_files',
      )
    })
  }

  get #own() {
    const unique = this.#workspace?.structure.getOwnerContentTypeUnique()
    return inOrder(this._types.find((type) => type.unique === unique)?.properties)
  }

  /** The fields its compositions give it, each with the type it is from. */
  get #composed() {
    const unique = this.#workspace?.structure.getOwnerContentTypeUnique()
    return this._types
      .filter((type) => type.unique !== unique)
      .flatMap((type) => inOrder(type.properties).map((property) => ({ property, from: type })))
  }

  #write(properties) {
    this.#workspace?.structure.updateOwnerContentType({ properties })
  }

  async #open(property) {
    const own = this.#own
    const composed = this.#composed.map((one) => one.property)
    const at = own.findIndex((one) => one.unique === property.unique)
    const before = [...composed, ...(at < 0 ? own : own.slice(0, at))]
    const answer = await umbOpenModal(this, FORM_FIELD, {
      data: {
        property,
        inputs: this._inputs,
        fields: before.map((one) => ruleField(one, this._inputs)),
        others: [...composed, ...own]
          .filter((one) => one.unique !== property.unique)
          .map((one) => one.alias),
      },
    }).catch(() => undefined)
    if (!answer?.property) return
    const now = this.#own
    this.#write(
      at < 0
        ? [...now, answer.property]
        : renamedIn(
            now.map((one) => (one.unique === property.unique ? answer.property : one)),
            property.alias,
            answer.property.alias,
          ),
    )
  }

  #add = () => {
    const last = this.#own.at(-1)?.sortOrder ?? -1
    this.#open(newProperty(UmbId.new(), last + 1))
  }

  async #remove(property) {
    if (
      await ask(this, {
        headline: `Delete "${property.name}"?`,
        content: 'What has been answered is kept.',
        confirmLabel: 'Delete',
      })
    )
      this.#write(this.#own.filter((one) => one.unique !== property.unique))
  }

  async #move(property, by) {
    this.#write(moved(this.#own, property.unique, by))
    await this.updateComplete
    const row = this.renderRoot.querySelector(`[data-unique="${property.unique}"]`)
    const same = row?.querySelector(by < 0 ? '.up' : '.down')
    const button = same?.disabled ? row.querySelector(by < 0 ? '.down' : '.up') : same
    button?.focus()
  }

  async #compose() {
    const { structure } = this.#workspace
    const own = structure.getOwnerContentType()
    const kept = (type) => (compositions) =>
      compositions
        .filter((one) => one.compositionType === type)
        .map((one) => one.contentType.unique)
    const selection = kept('Composition')(own.compositions)
    const answer = await umbOpenModal(this, UMB_COMPOSITION_PICKER_MODAL, {
      data: {
        compositionRepositoryAlias: COMPOSITIONS,
        unique: own.unique,
        selection,
        usedForInheritance: [],
        usedForComposition: selection,
        isElement: false,
        currentPropertyAliases: this.#own.map((property) => property.alias),
        isNew: this.#workspace.getIsNew(),
        entityType: this.#workspace.getEntityType(),
      },
    }).catch(() => undefined)
    if (!answer) return
    this.#workspace.setCompositions(
      answer.selection.map((unique) => ({
        contentType: { unique },
        compositionType: 'Composition',
      })),
    )
  }

  #kind(property) {
    const input = inputOf(property, this._inputs)
    return (input?.extension ? input.name : INPUT_NAMES[input?.input]) ?? ''
  }

  #row(property, from, at, count) {
    const names = html`<strong>${property.name}</strong
      ><span class="notes">${from ? `From ${from.name}` : fieldNotes(property)}</span
      ><span class="kind">${this.#kind(property)}</span>`
    if (from || this._readonly) return html`<li><div class="field">${names}</div></li>`
    return html`<li data-unique=${property.unique}>
      <button type="button" class="field" @click=${() => this.#open(property)}>${names}</button>
      <uui-button
        class="up"
        compact
        label=${`Move ${property.name} up`}
        ?disabled=${at === 0}
        @click=${() => this.#move(property, -1)}
        ><uui-icon name="icon-navigation-up"></uui-icon
      ></uui-button>
      <uui-button
        class="down"
        compact
        label=${`Move ${property.name} down`}
        ?disabled=${at === count - 1}
        @click=${() => this.#move(property, 1)}
        ><uui-icon name="icon-navigation-down"></uui-icon
      ></uui-button>
      <uui-button compact label=${`Delete ${property.name}`} @click=${() => this.#remove(property)}
        ><uui-icon name="icon-trash"></uui-icon
      ></uui-button>
    </li>`
  }

  render() {
    const own = this.#own
    const composed = this.#composed
    const words = readOnlyWords("Forms' types", this._because)
    return html`<div id="bar">
        ${
          this._readonly
            ? nothing
            : html`<uui-button
                  look="outline"
                  compact
                  label="Compositions…"
                  @click=${() => this.#compose()}
                  ><uui-icon name="icon-merge"></uui-icon> Compositions…</uui-button
                >
                <uui-button look="outline" compact label="Add a field" @click=${this.#add}
                  ><uui-icon name="icon-add"></uui-icon> Add a field</uui-button
                >`
        }
        <slot name="actions"></slot>
      </div>
      <div id="fields">
        ${
          words
            ? html`<p role="status"><uui-icon name="icon-lock"></uui-icon>${words}</p>`
            : nothing
        }
        ${
          own.length + composed.length > 0
            ? html`<ul aria-label="Fields">
                ${composed.map(({ property, from }) => this.#row(property, from))}
                ${repeat(
                  own,
                  (property) => property.unique,
                  (property, at) => this.#row(property, undefined, at, own.length),
                )}
              </ul>`
            : nothing
        }
      </div>`
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    #bar {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: flex-end;
      gap: var(--uui-size-space-3);
      min-height: calc(var(--uui-size-16) + var(--uui-size-1));
      padding: 0 var(--uui-size-layout-1);
      border-bottom: 1px solid var(--uui-color-border);
      background: var(--uui-color-surface);
      box-sizing: border-box;
    }
    #fields {
      flex: 1;
      min-height: 0;
      overflow: auto;
      padding: var(--uui-size-layout-1);
    }
    p {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      margin: 0 0 var(--uui-size-space-4);
      color: var(--uui-color-text-alt);
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      overflow: hidden;
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-1);
      min-height: 48px;
      padding-right: var(--uui-size-space-3);
      border-bottom: 1px solid var(--uui-color-divider);
    }
    li:last-child {
      border-bottom: 0;
    }
    li:hover,
    li:focus-within {
      background: var(--uui-color-surface-emphasis);
    }
    .field {
      display: flex;
      flex: 1;
      align-items: center;
      align-self: stretch;
      gap: var(--uui-size-space-4);
      min-width: 0;
      padding: 0 var(--uui-size-space-5);
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
    }
    button.field {
      cursor: pointer;
    }
    button.field:focus-visible {
      outline: 2px solid var(--uui-color-focus);
      outline-offset: -2px;
    }
    strong {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .notes,
    .kind {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .kind {
      width: 90px;
    }
  `
}

if (!customElements.get('crombolo-form-type-fields'))
  customElements.define('crombolo-form-type-fields', CromboloFormTypeFieldsElement)
