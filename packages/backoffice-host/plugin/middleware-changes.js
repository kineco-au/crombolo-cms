/** Story 771: what a merge does to the site's middleware, listed beside its routes. */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { middlewareWord } from './middleware-model.js'

/** The Middleware section of a merge; nothing where it changes none. Drawn as Routes is. */
export const middlewareSection = (middleware) =>
  (middleware ?? []).length === 0
    ? nothing
    : html`<div class="field wide middleware">
        <h3>Middleware</h3>
        <ul class="route-list">
          ${middleware.map(
            (one) => html`<li class="card">
              <span class="word">${middlewareWord(one)}</span>
              <span class="address"
                >${one.change === 'order' ? nothing : html`<strong>${one.name}</strong> `}<span
                  class="quiet"
                  >${one.says}</span
                ></span
              >
              ${
                one.badges.length === 0
                  ? nothing
                  : html`<span class="badges">
                      ${one.badges.map(
                        (words) => html`<uui-tag color="warning">${words}</uui-tag>`,
                      )}
                    </span>`
              }
            </li>`,
          )}
        </ul>
      </div>`
