/** Story 1154: what the recycle bin's screens and dialogs share: rows of two, and the toast. */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'

/** Rows of a name and what is said of it: `{ title?, rows: { label, says }[], more? }`. */
export class CromboloBinRowsElement extends LitElement {
  static properties = {
    title: { attribute: false },
    rows: { attribute: false },
    more: { attribute: false },
  }

  render() {
    return html`${this.title ? html`<p id="title">${this.title}</p>` : nothing}
      <ul aria-labelledby=${this.title ? 'title' : nothing}>
        ${(this.rows ?? []).map(
          ({ label, says }) =>
            html`<li><span>${label}</span> <span class="says">${says}</span></li>`,
        )}
        ${this.more ? html`<li><span>${this.more}</span></li>` : nothing}
      </ul>`
  }

  static styles = css`
    :host {
      display: block;
    }
    p {
      margin: 0 0 6px;
      font-weight: 700;
    }
    ul {
      max-height: 40vh;
      margin: 0;
      padding: 0;
      overflow: auto;
      list-style: none;
      border-top: 1px solid var(--uui-color-divider);
    }
    li {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      padding: 8px 0;
      border-bottom: 1px solid var(--uui-color-divider);
    }
    span {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .says {
      flex: none;
      max-width: 60%;
      color: var(--uui-color-text-alt);
    }
  `
}

if (!customElements.get('crombolo-bin-rows'))
  customElements.define('crombolo-bin-rows', CromboloBinRowsElement)

/** "Restored to Home / Services", with where to read more: `data` is `{ message, href?, label? }`. */
export class CromboloBinToastElement extends LitElement {
  static properties = { data: { attribute: false } }

  render() {
    const { message, href, label } = this.data ?? {}
    return message
      ? html`<uui-toast-notification-layout>
          <span>${message}</span> ${href ? html`<a href=${href}>${label}</a>` : nothing}
        </uui-toast-notification-layout>`
      : nothing
  }

  static styles = css`
    a {
      margin-left: 9px;
      color: inherit;
    }
  `
}

if (!customElements.get('crombolo-bin-toast'))
  customElements.define('crombolo-bin-toast', CromboloBinToastElement)
