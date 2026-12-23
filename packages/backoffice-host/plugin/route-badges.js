/** Story 767: what stands under a route's address: the pages it hides, and what it turns off. */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { hiddenPages, pageHref } from './routes-model.js'

const url = (path) => new URL(path, document.baseURI).pathname

export function routeBadges(route) {
  const { pages, more } = hiddenPages(route)
  if (pages.length + route.off.length === 0) return nothing
  return html`<span class="badges">
    ${
      pages.length > 0
        ? html`<uui-tag color="warning"
            ><span
              >Hides the ${route.hides.length === 1 ? 'page' : 'pages'}
              ${pages.map(
                (page, n) =>
                  html`${n > 0 ? ', ' : ''}<a href=${url(pageHref(page.key))}>${page.name}</a>`,
              )}${more > 0 ? ` and ${more} more` : ''}</span
            ></uui-tag
          >`
        : nothing
    }
    ${route.off.map((words) => html`<uui-tag color="warning">${words}</uui-tag>`)}
  </span>`
}

export const badgeStyles = css`
  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: var(--uui-size-space-1);
    margin-top: var(--uui-size-space-1);
  }
  .badges uui-tag a {
    color: inherit;
  }
`
