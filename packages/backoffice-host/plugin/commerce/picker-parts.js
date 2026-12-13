/**
 * One product or collection as the commerce pickers draw it (story 566): its
 * image, title, price, and a word when it is not for sale or has gone.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { priceLabel, statusLabel, usedOnLabel } from './picker-model.js'

const base = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

/** "Used on n other pages", opening the list of them, each to its editor (story 574). */
export function renderUsedOn(pages) {
  if (!pages || pages.length === 0) return nothing
  return html`<details class="used">
    <summary>${usedOnLabel(pages.length)}</summary>
    <ul>
      ${pages.map(
        (page) =>
          html`<li><a href=${`${base()}/section/content/workspace/document/edit/${page.key}`}>${page.name || 'Untitled page'}</a></li>`,
      )}
    </ul>
  </details>`
}

/** An item the shop answered, or a reference to one it no longer has. */
export function renderItem(item, { missing = false, ref } = {}) {
  if (missing || !item)
    return html`<span class="item">
      <span class="thumb" aria-hidden="true"></span>
      <span class="text">
        <span class="title">${ref?.handle || ref?.id || ''}</span>
        <span class="status gone">Missing</span>
      </span>
    </span>`
  const status = statusLabel(item)
  const price = priceLabel(item.price, document.documentElement.lang || undefined)
  return html`<span class="item">
    ${
      item.image
        ? html`<img class="thumb" src=${item.image.url} alt="" loading="lazy" />`
        : html`<span class="thumb" aria-hidden="true"></span>`
    }
    <span class="text">
      <span class="title">${item.title}</span>
      ${price ? html`<span class="price">${price}</span>` : nothing}
      ${status ? html`<span class="status">${status}</span>` : nothing}
    </span>
  </span>`
}

export const itemStyles = css`
  .item {
    display: flex;
    align-items: center;
    gap: var(--uui-size-space-3, 9px);
    flex: 1;
    min-width: 0;
  }
  .thumb {
    width: 40px;
    height: 40px;
    flex: none;
    object-fit: cover;
    border-radius: var(--uui-border-radius, 3px);
    background: var(--uui-color-surface-alt, #f3f3f5);
  }
  .text {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--uui-size-space-3, 9px);
    min-width: 0;
  }
  .title {
    font-weight: 600;
  }
  .price {
    color: var(--uui-color-text-alt, #666);
  }
  .status {
    font-size: var(--uui-type-small-size, 0.8rem);
    color: var(--uui-color-warning-standalone, #9b6a00);
  }
  .status.gone {
    color: var(--uui-color-danger-standalone, #b42318);
  }
  .used {
    position: relative;
    font-size: var(--uui-type-small-size, 0.8rem);
    color: var(--uui-color-text-alt, #666);
  }
  .used summary {
    cursor: pointer;
  }
  .used ul {
    position: absolute;
    z-index: 2;
    margin: var(--uui-size-space-1, 3px) 0 0;
    padding: var(--uui-size-space-3, 9px) var(--uui-size-space-5, 15px);
    min-width: 12rem;
    background: var(--uui-color-surface, #fff);
    border: 1px solid var(--uui-color-border, #d8d7d9);
    border-radius: var(--uui-border-radius, 3px);
    box-shadow: var(--uui-shadow-depth-2, 0 2px 6px rgb(0 0 0 / 15%));
  }
`
