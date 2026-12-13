/**
 * The words Settings, Commerce uses (story 574). Pure, so the tests read it outside
 * a browser. They name the shop, never an API, a token or a status code.
 */

const TOPICS = {
  'products/create': 'New products',
  'products/update': 'Product changes',
  'products/delete': 'Products removed',
  'collections/create': 'New collections',
  'collections/update': 'Collection changes',
  'collections/delete': 'Collections removed',
  'inventory_levels/update': 'Stock changes',
}

/** A notice's topic as an administrator reads it. */
export const topicName = (topic) => TOPICS[topic] ?? topic.replace(/[/_]/g, ' ')

const day = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

export const when = (iso) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''

const THREE_MONTHS_MS = 92 * 24 * 60 * 60 * 1000

/** Whether the shop answers, and the version it is read with. */
export function connectionLines(status, now = new Date()) {
  const shop = status.platform ?? 'The shop'
  const lines = [
    {
      tone: status.answering ? 'positive' : 'danger',
      text: status.answering ? `${shop} is answering.` : `${shop} is not answering.`,
    },
  ]
  if (status.served)
    lines.push({
      tone: 'danger',
      text: `${shop} no longer offers version ${status.version}, and is answering as ${status.served}. Move the site to a newer version.`,
    })
  else if (status.version && status.supportedUntil) {
    const ends = new Date(`${status.supportedUntil}T00:00:00`)
    const soon = ends.getTime() - now.getTime() < THREE_MONTHS_MS
    lines.push({
      tone: soon ? 'warning' : 'default',
      text: soon
        ? `Version ${status.version} is supported until ${day(status.supportedUntil)}. Move the site to a newer version before then.`
        : `Version ${status.version}, supported until ${day(status.supportedUntil)}.`,
    })
  } else if (status.version) lines.push({ tone: 'default', text: `Version ${status.version}.` })
  return lines
}

/** Whether a topic is sent to this site, as a short phrase. */
export function webhookState(hook) {
  if (hook.subscribed === null) return ''
  if (hook.subscribed) return 'Sent here'
  if (hook.elsewhere) return `Sent to ${hook.elsewhere}`
  return 'Not sent'
}

export const arrivalText = (hook) =>
  hook.lastArrival ? `Last arrived ${when(hook.lastArrival)}` : 'Not arrived yet'

/** The hour's failed requests, in a line. */
export function failuresText(failures) {
  const count = failures?.count ?? 0
  if (count === 0) return 'No requests to the shop failed in the last hour.'
  const many = count === 1 ? '1 request to the shop failed' : `${count} requests to the shop failed`
  return failures.last
    ? `${many} in the last hour. The last, at ${when(failures.last.at)}: ${failures.last.message}`
    : `${many} in the last hour.`
}

const PROBLEMS = {
  gone: 'No longer in the shop',
  draft: 'Not yet for sale',
  unlisted: 'Not offered on this site',
}

export const problemText = (problem) => PROBLEMS[problem] ?? problem

/** What a picked item is called: its title, else its handle. */
export const itemName = (row) => row.title ?? row.ref?.handle ?? row.ref?.id ?? ''

export const pagesText = (count) => (count === 1 ? 'Used on 1 page' : `Used on ${count} pages`)
