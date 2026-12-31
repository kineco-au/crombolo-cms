/**
 * Story 1138: under *Scheduling*, where its reader may not publish all of it: *Notifications*
 * (`crombolo-notifications`), the groups asked to publish it and a note, then who was told until it
 * is answered; and *Request to publish* (`crombolo-publish-request`), who asks, for whoever was
 * told. docs/workspaces.md, "Request to publish".
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { moment } from './changes-list-model.js'
import { actionButton } from './dialog-actions.js'
import { personOf } from './person.js'
import { workspacesApi } from './workspace-client.js'
import { requestLabel } from './workspace-request-model.js'
import { SCHEDULING_WORDS as WORDS } from './workspace-scheduling-model.js'
import { schedulingStyles } from './workspace-scheduling-styles.js'

const row = (name, about, content, className = '') => html`<div class=${`row ${className}`}>
  <div class="name"><strong>${name}</strong>${about ? html`<span class="quiet">${about}</span>` : nothing}</div>
  ${content}
</div>`

const styles = [
  schedulingStyles,
  css`
    .groups {
      display: grid;
      flex: 1 1 300px;
    }
    .note {
      flex: 1 1 300px;
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
  `,
]

export class CromboloNotificationsElement extends LitElement {
  static properties = {
    /** A workspace's view: one that may be asked for, or was. */
    workspace: { attribute: false },
    /** What publishing it does: *Publish*, or *Unpublish* where it only takes pages down. */
    part: { type: String },
    /** Whether all but the groups is as it must be to ask. */
    ready: { type: Boolean },
    /** Asks for it: `{ groups, note }`. */
    request: { attribute: false },
    withdraw: { attribute: false },
    _groups: { state: true },
    _says: { state: true },
  }

  #note = ''
  #read

  constructor() {
    super()
    this.ready = false
    this._says = ''
  }

  willUpdate(changed) {
    if (!changed.has('workspace') || this.workspace.asks) return
    if (this.#read !== this.workspace.key) {
      this.#note = ''
      this._groups = undefined
    }
    this.#read = this.workspace.key
    void this.#load()
  }

  async #load() {
    const { key } = this.workspace
    try {
      const { groups } = await workspacesApi.publishGroups(key)
      if (this.workspace.key !== key) return
      const was = new Map((this._groups ?? []).map((group) => [group.key, group.chosen]))
      this._groups = groups.map((group) => ({
        ...group,
        chosen: was.get(group.key) ?? group.chosen,
      }))
      this._says = ''
    } catch (error) {
      this._says = error.message
    }
  }

  #tick(key, chosen) {
    this._groups = this._groups.map((group) => (group.key === key ? { ...group, chosen } : group))
  }

  #form() {
    if (this._says) return html`<p class="wrong" role="alert">${this._says}</p>`
    if (!this._groups) return nothing
    if (this._groups.length === 0) return html`<div class="row">${WORDS.nobody}</div>`
    const chosen = this._groups.filter((group) => group.chosen).map((group) => group.key)
    return html`${row(
      WORDS.groups,
      '',
      html`<div class="groups" role="group" aria-label=${WORDS.groups}>
        ${this._groups.map(
          (group) => html`<label class="pick">
            <input
              type="checkbox"
              .checked=${group.chosen}
              @change=${(event) => this.#tick(group.key, event.currentTarget.checked)}
            />
            ${group.name}
          </label>`,
        )}
      </div>`,
      'top',
    )}
    ${row(
      WORDS.note,
      '',
      html`<textarea
        rows="2"
        aria-label=${WORDS.note}
        .value=${this.#note}
        @input=${(event) => {
          this.#note = event.currentTarget.value
        }}
      ></textarea>`,
      'top',
    )}
    <div class="row ends">
      ${actionButton({
        kind: 'primary',
        label: requestLabel(this.part),
        disabled: !this.ready || chosen.length === 0,
        onClick: () => this.request({ groups: chosen, note: this.#note }),
      })}
    </div>`
  }

  #asked() {
    const { at, groups, note, mayWithdraw } = this.workspace.asks
    return html`${row(WORDS.groups, moment(at), html`<span>${groups.join(', ')}</span>`)}
      ${note ? row(WORDS.note, '', html`<span class="note">${note}</span>`) : nothing}
      ${
        mayWithdraw
          ? html`<div class="row ends">
              ${actionButton({
                kind: 'secondary',
                label: WORDS.withdraw,
                disabled: !this.ready,
                onClick: () => this.withdraw(),
              })}
            </div>`
          : nothing
      }`
  }

  render() {
    return html`<section aria-label=${WORDS.notifications}>
      <h2>${WORDS.notifications}</h2>
      ${this.workspace.asks ? this.#asked() : this.#form()}
    </section>`
  }

  static styles = styles
}

export class CromboloPublishRequestElement extends LitElement {
  static properties = {
    /** The request, as the workspace's view has it. */
    asks: { attribute: false },
  }

  render() {
    const { at, by, note } = this.asks
    return html`<section aria-label=${WORDS.request}>
      <h2>${WORDS.request}</h2>
      ${row(WORDS.from, moment(at), personOf(by))}
      ${note ? row(WORDS.note, '', html`<span class="note">${note}</span>`) : nothing}
    </section>`
  }

  static styles = styles
}

if (!customElements.get('crombolo-notifications'))
  customElements.define('crombolo-notifications', CromboloNotificationsElement)
if (!customElements.get('crombolo-publish-request'))
  customElements.define('crombolo-publish-request', CromboloPublishRequestElement)
