/** The page numbers under a History tab's list, for pages and for media. */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { pageNumbers } from './history-model.js'

/** The buttons for a list of `total` entries at `current`, `go` told the page asked for. */
export function historyPages(total, current, go) {
  const numbers = pageNumbers(total, current)
  const last = numbers.at(-1) - 1
  if (last === 0) return nothing
  const step = (label, sign, page, off) => html`<uui-button
    compact
    look="outline"
    label=${label}
    ?disabled=${off}
    @click=${() => go(page)}
    >${sign}</uui-button
  >`
  return html`<nav class="pages" aria-label="Pages">
    ${step('Previous page', '‹', current - 1, current === 0)}
    ${numbers.map((n) =>
      n === null
        ? html`<span class="gap">…</span>`
        : html`<uui-button
            compact
            look=${n - 1 === current ? 'primary' : 'outline'}
            label=${String(n)}
            aria-current=${n - 1 === current ? 'page' : 'false'}
            @click=${() => go(n - 1)}
            >${n}</uui-button
          >`,
    )}
    ${step('Next page', '›', current + 1, current === last)}
  </nav>`
}

historyPages.styles = css`
  .pages {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--uui-size-space-1);
    padding: var(--uui-size-space-4) 0;
  }
  .pages uui-button {
    min-width: 44px;
    min-height: 44px;
  }
`
