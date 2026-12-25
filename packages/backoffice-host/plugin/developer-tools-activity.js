/** The developer tools' Activity (story 802): what each post made from the preview did. */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import {
  ANSWERS,
  clockOf,
  heldWords,
  isPostOpen,
  madeWords,
  saidText,
} from './developer-tools-activity-model.js'
import { isWithheld } from './developer-tools-model.js'

const EMAILS = '/crombolo/scratch/emails/'

const part = (title, said) => html`<div class="part"><h4 class="sec">${title}</h4>${said}</div>`

const text = (value) =>
  html`<span class=${isWithheld(value) ? 'mut' : ''}>${saidText(value)}</span>`

const fields = (rows) => html`<dl class="kv">
  ${rows.map(
    ([name, values]) => html`<dt><span class="mono">${name}</span></dt>
      <dd>${values.map((value) => html`<div>${text(value)}</div>`)}</dd>`,
  )}
</dl>`

const held = (operation, state) => {
  const { said, shows, email } = heldWords(operation)
  return html`<div class="held">
    <span>${said}${shows === undefined ? nothing : html`<br /><span class="mut">${shows}</span>`}</span>
    ${
      email
        ? html`<a href=${state.pageUrl(`${EMAILS}${email}`)} target="_blank" rel="noopener">See the email</a>`
        : nothing
    }
  </div>`
}

function answered(post) {
  if (post.answer === 'accepted')
    return part(
      'Answered',
      post.location === undefined
        ? 'Accepted'
        : html`Accepted, then sent to <span class="mono">${saidText(post.location)}</span>`,
    )
  const { errors, message, status } = post
  return part(
    ANSWERS[post.answer],
    html`${message === undefined ? nothing : html`<div>${text(message)}</div>`}
    ${errors.length > 0 ? fields(errors.map((one) => [one.field, [one.message]])) : nothing}
    ${message === undefined && errors.length === 0 ? status : nothing}`,
  )
}

function drawn(post, state) {
  const open = isPostOpen(state.posts, post, state.openedPosts)
  const { sent, intercepted, made, queued } = post
  return html`<div class="box">
    <button
      type="button"
      class="post"
      aria-expanded=${String(open)}
      @click=${() => state.openPost(post.id, !open)}
    >
      <span
        ><span class="twist" aria-hidden="true">${open ? '▾' : '▸'}</span> <strong>${post.name}</strong>
        <span class="mut ms">${clockOf(post.at)}</span></span
      ><span class="tag ${post.answer === 'accepted' ? 'good' : ''}">${ANSWERS[post.answer]}</span>
    </button>
    ${
      open
        ? html`${
            sent.length > 0
              ? part('Sent', fields(sent.map(({ name, values }) => [name, values])))
              : nothing
          }
          ${answered(post)}
          ${
            intercepted.length > 0
              ? part(
                  'Not performed',
                  intercepted.map((one) => held(one, state)),
                )
              : nothing
          }
          ${made.length > 0 ? part('Made', madeWords(made)) : nothing}
          ${
            queued.length > 0
              ? part(
                  'Queued',
                  queued.map((name) => html`<div>Job <span class="mono">${name}</span></div>`),
                )
              : nothing
          }`
        : nothing
    }
  </div>`
}

const render = (state) => html`<div class="left">
  ${
    state.posts.length > 0
      ? state.posts.map((post) => drawn(post, state))
      : html`<span class="mut">No posts yet.</span>`
  }
</div>`

export const activityTool = { id: 'activity', label: 'Activity', render }
