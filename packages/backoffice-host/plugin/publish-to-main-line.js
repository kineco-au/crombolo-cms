/**
 * Story 703: why a publish to Main did not merge, at the top of the page's screen in the
 * workspace that keeps the change. Drawn by `crombolo-screen-banner`; said once, for the page
 * and workspace it is about.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import './callout.js'
import { currentWorkspace } from './workspace-client.js'

/** What is waiting to be said, by the page's `unique`: `{ workspace, said }`. */
const waiting = new Map()

/** Says `said` on the page's screen once the tab is in `workspace`. */
export function sayNotPublished(unique, workspace, said) {
  waiting.set(String(unique), { workspace, said })
}

export class CromboloNotPublishedLineElement extends LitElement {
  static properties = {
    unique: { attribute: false },
    _said: { state: true },
  }

  willUpdate(changed) {
    if (!changed.has('unique')) return
    const held = waiting.get(String(this.unique))
    if (!held || currentWorkspace()?.key !== held.workspace) return
    waiting.delete(String(this.unique))
    this._said = held.said
  }

  render() {
    return this._said
      ? html`<crombolo-callout kind="warning">${this._said}</crombolo-callout>`
      : nothing
  }

  static styles = css`
    :host {
      display: block;
    }
    crombolo-callout {
      margin: var(--uui-size-space-4, 12px) var(--uui-size-layout-1, 24px) 0;
    }
  `
}

if (!customElements.get('crombolo-not-published-line'))
  customElements.define('crombolo-not-published-line', CromboloNotPublishedLineElement)
