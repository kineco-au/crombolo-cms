/**
 * The developer tools' Route (story 805): how the page's address was matched, and what a visitor
 * there is sent.
 */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { openLink } from './developer-tools-components.js'
import { routeOf } from './developer-tools-route-model.js'

const files = (names) =>
  names.map((name, index) => html`${index > 0 ? ', ' : ''}<span class="mono">${name}</span>`)

const redirectTo = ({ to, by, href }) =>
  html`To <span class="mono">${to}</span>${
    by
      ? html` by ${
          href
            ? html`<a href=${new URL(href, document.baseURI).href} target="_blank" rel="opener">${by}</a>`
            : by
        }`
      : nothing
  }`

const row = (label, value) => html`<dt>${label}</dt><dd>${value}</dd>`

const mono = (text) => (text === null ? 'None' : html`<span class="mono">${text}</span>`)

function answered({ address, domain, language, page, type, template, middleware, redirect }) {
  return html`<dl class="kv">
    ${row('Address', mono(address))}
    ${address === null ? nothing : row('Domain', mono(domain))}
    ${language ? row('Language', language) : nothing} ${row('Page', page)} ${row('Type', type)}
    ${row('Template', template ? html`${mono(template.name)} ${openLink(template.href)}` : 'None')}
    ${row(
      'Middleware',
      middleware.length > 0
        ? html`<ol class="ran">
            ${middleware.map(
              ({ name, ran }) => html`<li>
                <span class="mono">${name}</span>${ran ? nothing : html`<span class="k">Not run in preview</span>`}
              </li>`,
            )}
          </ol>`
        : 'None',
    )}
    ${row('Redirect', redirect ? redirectTo(redirect) : 'None')}
  </dl>`
}

const sent = ({ text, redirect, shared, own, ownFiles }) =>
  text
    ? html`<p class="said">${text}</p>`
    : html`<dl class="kv">
        ${
          redirect
            ? row('Redirect', redirectTo(redirect))
            : html`${row('Shared copy', shared)}
              ${row('Own for each member', ownFiles.length > 0 ? html`Yes: ${files(ownFiles)}` : own)}`
        }
      </dl>`

function render({ report }) {
  const route = routeOf(report)
  if (!route) return nothing
  return html`<div class="left">
    <h3 class="sec">How it was answered</h3>
    <div class="box">${answered(route.answered)}</div>
    <h3 class="sec">What a visitor is sent</h3>
    <div class="box">${sent(route.sent)}</div>
  </div>`
}

export const routeTool = { id: 'route', label: 'Route', render }
