/**
 * Story 769: the addresses a merge adds, takes away or changes, listed before the rest of what
 * it does, and what is asked before one that nothing will answer goes.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { ask } from './ask.js'
import { badgeStyles } from './route-badges.js'
import { fileName, lostRoutes, routeBadgeWords, routeQuiet, routeWord } from './routes-model.js'
import { fileLink } from './workspace-client.js'

const url = (path) => new URL(path, document.baseURI).pathname

const link = (file) => html`<a href=${url(fileLink(file))}>${fileName(file)}</a>`

/** The Routes section of a merge; nothing where it changes none. */
export const routesSection = (routes) =>
  (routes ?? []).length === 0
    ? nothing
    : html`<div class="field wide routes">
        <h3>Routes</h3>
        <ul class="route-list">
          ${routes.map(
            (route) => html`<li class="card">
              <span class="word">${routeWord(route)}</span>
              <span class="address"
                ><code>${route.address}</code> <span class="quiet">${routeQuiet(route)}</span></span
              >
              ${
                routeBadgeWords(route).length + route.files.length === 0
                  ? nothing
                  : html`<span class="badges">
                      ${route.files.map(
                        (file) =>
                          html`<uui-tag color="warning"
                            ><span>${link(file)} may still call it</span></uui-tag
                          >`,
                      )}
                      ${routeBadgeWords(route).map(
                        (words) => html`<uui-tag color="warning">${words}</uui-tag>`,
                      )}
                    </span>`
              }
            </li>`,
          )}
        </ul>
      </div>`

/** What is said of addresses nothing will answer, each with the files that may still call it. */
export const lostContent = (routes) =>
  html`${routes.map(
    ({
      address,
      files,
    }) => html`<p style="margin: 0">Nothing will answer <code>${address}</code>.</p>
      ${files.map((file) => html`<p style="margin: 0">${link(file)} may still call it.</p>`)}`,
  )}`

/**
 * The items to accept of a merge's routes, once the person has said yes to each address nothing
 * will answer; undefined where they did not.
 */
export async function askLost(host, routes, { headline, confirmLabel }) {
  const lost = lostRoutes(routes)
  if (lost.length === 0) return []
  const sure = await ask(host, { headline, content: lostContent(lost), confirmLabel })
  return sure ? lost.map((route) => route.accept) : undefined
}

export const routesSectionStyles = [
  badgeStyles,
  css`
    .route-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-2);
    }
    .route-list .card {
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-2) var(--uui-size-space-4);
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
    }
    .route-list .word {
      flex: 0 0 90px;
    }
    .route-list .address {
      flex: 1 1 200px;
    }
    .route-list code {
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    .route-list .quiet {
      color: var(--uui-color-text-alt);
    }
    .route-list .badges {
      margin-top: 0;
    }
  `,
]
