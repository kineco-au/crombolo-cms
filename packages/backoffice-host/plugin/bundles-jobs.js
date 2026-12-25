/**
 * The jobs a site's host carries out, as the Marketplace and Installed show them (story 824):
 * the box, giving up, and following them as they change on any server.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UMB_MANAGEMENT_API_SERVER_EVENT_CONTEXT } from '@umbraco-cms/backoffice/management-api'
import { ask } from './ask.js'
import { giveUpJob, listJobs } from './bundles-client.js'
import { endedSince, giveUpWords, jobWords, underWay } from './bundles-jobs-words.js'

/** An event can be missed while the site restarts, so a job under way is read again too. */
const AGAIN_MS = 5000

export function jobBox(job) {
  const { look, headline, lines, who } = jobWords(job)
  return html`<div class="job ${look}" role="status" data-mark="extension-job">
    <strong>
      ${look === 'working' ? html`<uui-loader-circle></uui-loader-circle>` : nothing}${headline}
    </strong>
    ${lines.map((line) => html`<span>${line}</span>`)}
    <span class="who">${who}</span>
  </div>`
}

/** Follows the jobs for an element that keeps them in `_jobs`: undefined where the site has no host. */
export class JobsFollower {
  #host
  #reload
  #timer

  constructor(host, reload) {
    this.#host = host
    this.#reload = reload
    host.addController(this)
    host.consumeContext(UMB_MANAGEMENT_API_SERVER_EVENT_CONTEXT, (context) => {
      if (!context) return
      host.observe(
        context.byEventSourcesAndEventTypes(['Crombolo:ExtensionJobs'], ['Changed']),
        (event) => {
          if (event) this.read()
        },
      )
    })
  }

  hostConnected() {
    this.#timer = setInterval(() => {
      if (this.#host._jobs?.some(underWay)) this.read()
    }, AGAIN_MS)
  }

  hostDisconnected() {
    clearInterval(this.#timer)
  }

  async read() {
    if (!this.#host._jobs) return
    const now = await listJobs().catch(() => undefined)
    if (now?.items) await this.take(now.items)
  }

  /** One asked for here, which may have ended by the time it is read. */
  async started(job) {
    this.#host._jobs = [
      ...(this.#host._jobs ?? []).filter((one) => one.id !== job.id),
      underWay(job) ? job : { ...job, state: 'working' },
    ]
    await this.read()
  }

  /** Keeps what was read, and says how what has ended since went where that is worth saying. */
  keep(items) {
    const { ended, says } = endedSince(this.#host._jobs, items)
    this.#host._jobs = items
    if (says) this.#host._notice = says
    return ended
  }

  /** Keeps it, and reads the rest again where a job started or ended. */
  async take(items) {
    const before = this.#host._jobs ?? []
    const ended = this.keep(items)
    const known = new Set(before.map((job) => job.job))
    if (ended.length > 0 || items.some((job) => !known.has(job.job))) await this.#reload()
  }

  async giveUp(job) {
    if (!(await ask(this.#host, { ...giveUpWords(job), color: 'default' }))) return
    const outcome = await giveUpJob(job.id).catch((error) => ({ message: error.message }))
    if (!outcome.ok) this.#host._notice = outcome.message ?? ''
    await this.read()
  }
}

export const jobStyles = css`
  uui-tag[color='positive'] {
    background: color-mix(in srgb, var(--uui-color-positive, #2bc37c) 14%, var(--uui-color-surface, #fff));
  }
  .job {
    display: grid;
    gap: var(--uui-size-space-1, 3px);
    margin: var(--uui-size-space-3, 9px) 0;
    padding: var(--uui-size-space-3, 9px) var(--uui-size-space-4, 12px);
    border-radius: var(--uui-border-radius, 3px);
    background: var(--uui-color-surface-alt, #f3f3f5);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .job strong {
    display: flex;
    align-items: center;
    gap: var(--uui-size-space-2, 6px);
  }
  .job.silent {
    background: color-mix(in srgb, var(--uui-color-warning, #f0ac00) 20%, var(--uui-color-surface, #fff));
  }
  .job.failed {
    background: color-mix(in srgb, var(--uui-color-danger, #d42054) 14%, var(--uui-color-surface, #fff));
  }
  .job .who {
    color: var(--uui-color-text-alt);
  }
`
