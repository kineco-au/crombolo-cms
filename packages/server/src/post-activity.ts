/**
 * What a preview's posts did (story 802): one watched while it is answered, for the person whose
 * developer tools are on, kept in the visit's scratch store and read by them alone. What nobody
 * may see is never kept; what is sensitive is marked as it is kept, and withheld as it is read.
 * docs/actions.md, "What a preview's posts did".
 */
import type { Principal } from '@crombolo/api-management/domain'
import {
  namesASecret,
  type ReportFile,
  type ReportIntercepted,
  type ReportLogs,
  type ReportPost,
  type ReportText,
} from '@crombolo/common'
import { hasAccessToSensitiveData } from '@crombolo/core'
import {
  ContentTypeRepository,
  changeScratchRecord,
  type Db,
  keepScratchRecord,
  type ScratchPlace,
  type ScratchRecord,
  scratchRecord,
  scratchRecordsOf,
  trimScratchRecords,
  UNLISTED_SCRATCH,
  type WorkspaceScope,
} from '@crombolo/data'
import { lineText } from '@crombolo/render'
import { PASSWORD } from './entry-answers.ts'
import { entryAccess } from './form-entries-api.ts'
import { listedRecord } from './scratch-listed.ts'
import type { HeldEntry } from './site-entries.ts'
import { type PostAnswer, WatchedPost, watchingPost } from './watched-post.ts'

/** How many posts a visit keeps in each place: its newest. */
export const POSTS_KEPT = 50
/** The longest a value is kept, in characters, and what all of one post's come to. */
export const MOST_TEXT = 500
export const MOST_POST = 40_000
const MOST_FIELDS = 50
const MOST_VALUES = 20
const MOST_LISTED = 20
const MOST_NAME = 200

const WITHHELD = { $: 'withheld' } as const

/** Who may see it: whoever may see a form's sensitive answers, or a member's sensitive properties. */
type Level = 'entry' | 'member'

interface Kept<T> {
  is: T
  sensitive?: Level
}
type Said = Kept<ReportText>

/** A post as the scratch store has it. */
interface KeptPost
  extends Pick<ReportPost, 'id' | 'at' | 'name' | 'action' | 'page' | 'answer' | 'status'> {
  location?: Said
  message?: Said
  errors: Array<{ field: string; message: Said }>
  sent: Array<{ name: string; sensitive?: Level; values: Array<ReportText | ReportFile> }>
  intercepted: Array<{ does: Said; shows?: Said; email?: Kept<ReportIntercepted['email']> }>
  made: Array<{ kind: string; name: Said }>
  queued: string[]
  logs?: Omit<ReportLogs, 'lines'> & {
    lines: Array<Omit<ReportLogs['lines'][number], 'text'> & { text: Said }>
  }
}

// ------------------------------------------------------------------ what is kept

const isSecret = (name: string) => PASSWORD.test(name) || namesASecret(name)

/** Text that is JSON with what its names say is secret withheld; any other as it is. */
function withoutSecrets(
  text: string,
  heard: { secret?(value: string): void; name?(name: string): void } = {},
): string {
  if (!/^\s*[[{]/.test(text)) return text
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return text
  }
  return JSON.stringify(parsed, function (this: Record<string, unknown>, name, value) {
    if (name) heard.name?.(name)
    const labelled = name === 'value' && typeof this.name === 'string' && isSecret(this.name)
    if (value === null || !(labelled || isSecret(name))) return value
    heard.secret?.(typeof value === 'object' ? JSON.stringify(value) : String(value))
    return 'Withheld'
  })
}

/** An address with the values its query names as secret withheld. */
function withoutSecretQuery(address: string): string {
  const [path = '', ...rest] = address.split('?')
  if (rest.length === 0) return address
  const query = rest.join('?').replace(/([^&=#]+)=([^&#]*)/g, (pair, name: string) => {
    return isSecret(decoded(name)) ? `${name}=Withheld` : pair
  })
  return `${path}?${query}`
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text.replaceAll('+', ' '))
  } catch {
    return text
  }
}

/** Text as it is with the line ends and tabs that JSON, or an object logged, writes as letters. */
const unescaped = (text: string) => text.replace(/\\[bfnrtv]/g, ' ')

const APART = /[^\p{L}\p{N}]+/gu
const lettersOf = (text: string) => text.toLowerCase().replace(APART, '')

/** Whether text has a value in it, however it is spaced, cased or written in an address. Pure. */
export function holds(text: string, value: string): boolean {
  const wanted = lettersOf(value)
  const own = value.trim().toLowerCase()
  if (!own) return false
  return [text, decoded(text), unescaped(text)].some((one) => {
    const said = one.toLowerCase()
    if (wanted.length >= 4) return lettersOf(said).includes(wanted)
    return (own.length > 1 && said.includes(own)) || said.split(APART).includes(own)
  })
}

const higher = (a: Level | undefined, b: Level | undefined): Level | undefined =>
  a === 'member' || b === 'member' ? 'member' : (a ?? b)

/** Every property a type marks sensitive, by its alias: what an action's own form is held to. */
async function sensitiveAliases(
  db: Db,
  workspace: WorkspaceScope | undefined,
): Promise<Map<string, Level>> {
  const options = workspace ? { workspace: { id: workspace.id, key: workspace.key } } : {}
  const [pages, members] = await Promise.all([
    new ContentTypeRepository(db, options).all(),
    new ContentTypeRepository(db, { ...options, kind: 'member' }).all(),
  ])
  const out = new Map<string, Level>()
  for (const { alias, formField } of pages.flatMap((type) => type.properties))
    if (formField?.sensitive) out.set(alias.toLowerCase(), 'entry')
  for (const { alias, formField, isSensitive } of members.flatMap((type) => type.properties)) {
    if (isSensitive) out.set(alias.toLowerCase(), 'member')
    else if (formField?.sensitive && !out.has(alias.toLowerCase()))
      out.set(alias.toLowerCase(), 'entry')
  }
  return out
}

interface Posted {
  action: string
  /** Its fields, less those Crombolo adds. */
  fields: ReadonlyArray<readonly [string, FormDataEntryValue]>
  page: string | null
  at: Date
}

/**
 * A post as it is kept: every value held to its name, its size, and what the post has that is
 * secret; and its lines, asked for again once `after()` has written more.
 */
function keptPost(
  watched: WatchedPost,
  { action, fields, page, at }: Posted,
  { answer, status, location, message, errors = [] }: PostAnswer,
  records: readonly ScratchRecord[],
  aliases: ReadonlyMap<string, Level>,
): { post: KeptPost; logs(): NonNullable<KeptPost['logs']> } {
  const { asks, ofForm } = watched
  const secrets = new Set<string>()
  const answers = new Map<string, Level>()
  // An answer an entry holds as sensitive is that under any name it was sent by.
  for (const { kind, data } of records)
    if (kind === 'entry')
      for (const { sensitive, values } of (data as HeldEntry).values)
        if (sensitive) for (const value of values) if (value.trim()) answers.set(value, 'entry')

  const levelOf = (name: string, value: FormDataEntryValue): Level | undefined => {
    // With no form to ask, none is known not to be.
    if (ofForm) return !asks || asks.sensitive.includes(name) ? 'entry' : undefined
    let level = aliases.get(name.toLowerCase())
    if (typeof value !== 'string') return level
    level = higher(level, answers.get(value))
    withoutSecrets(value, {
      name: (inner) => {
        level = higher(level, aliases.get(inner.toLowerCase()))
      },
    })
    return level
  }
  const levels = new Map<string, Level>()
  for (const [name, value] of fields) {
    const text = typeof value === 'string' ? value : value.name
    if (isSecret(name)) secrets.add(text)
    else {
      withoutSecrets(text, { secret: (inner) => secrets.add(inner) })
      const level = higher(levels.get(name), levelOf(name, value))
      if (level) levels.set(name, level)
    }
  }
  let any: Level | undefined
  for (const [name, value] of fields) {
    const level = levels.get(name)
    const text = typeof value === 'string' ? value : value.name
    if (!level || !text.trim()) continue
    any = higher(any, level)
    answers.set(text, higher(answers.get(text), level) as Level)
  }

  let left = MOST_POST
  const cut = (text: string): ReportText => {
    if (left <= 0) return { $: 'large' }
    left -= Math.min(text.length, MOST_TEXT)
    return text.length > MOST_TEXT
      ? { $: 'text', start: text.slice(0, MOST_TEXT), length: text.length }
      : text
  }
  const isHeld = (text: string) => [...secrets].some((secret) => holds(text, secret))
  const said = (given: string, sensitive?: Level, sized = cut): Said => {
    const text = withoutSecrets(given)
    if (isHeld(text)) return { is: WITHHELD }
    let level = sensitive
    for (const [value, its] of answers)
      if (level !== 'member' && holds(text, value)) level = higher(level, its)
    return { is: sized(text), ...(level ? { sensitive: level } : {}) }
  }

  const sent = new Map<string, KeptPost['sent'][number]>()
  for (const [name, value] of fields) {
    if (PASSWORD.test(name) || (!sent.has(name) && sent.size >= MOST_FIELDS)) continue
    const level = levels.get(name)
    const field = sent.get(name) ?? {
      name: name.slice(0, MOST_NAME),
      ...(level ? { sensitive: level } : {}),
      values: [],
    }
    sent.set(name, field)
    if (field.values.length >= MOST_VALUES) continue
    const text = typeof value === 'string' ? withoutSecrets(value) : value.name
    if (isSecret(name) || isHeld(text)) field.values = [WITHHELD]
    else if (typeof value === 'string') field.values.push(cut(text))
    // A browser sends an empty file for an upload nobody chose.
    else if (value.name || value.size > 0)
      field.values.push({ $: 'file', name: value.name.slice(0, MOST_NAME), size: value.size })
  }

  const logs = () => {
    const { lines, ...counts } = watched.lines.logs(
      (line): Said =>
        // One too long to be looked through may have anything in the rest of it.
        line.length === undefined
          ? said(line.text, undefined, (text) => lineText({ ...line, text }))
          : { is: { $: 'large' } },
    )
    return { ...counts, lines }
  }
  const post: KeptPost = {
    id: watched.id,
    at: at.toISOString(),
    name: asks?.component ?? action,
    action,
    page,
    answer,
    status,
    ...(location === undefined ? {} : { location: said(withoutSecretQuery(location)) }),
    ...(message ? { message: said(message) } : {}),
    errors: errors
      .slice(0, MOST_FIELDS)
      .map(({ field, message }) => ({ field: field.slice(0, MOST_NAME), message: said(message) })),
    sent: [...sent.values()],
    // What the site's code shows of an operation it may have made of any answer, in any words.
    intercepted: watched.intercepted.slice(0, MOST_LISTED).map(({ does, shows, email }) => {
      const its = email && `${email.to} ${email.subject}`
      return {
        does: said(does),
        ...(email && its && !isHeld(its)
          ? {
              email: {
                is: {
                  id: email.id,
                  to: email.to.slice(0, MOST_NAME),
                  subject: email.subject.slice(0, MOST_NAME),
                },
                ...(any ? { sensitive: any } : {}),
              },
            }
          : shows === undefined
            ? {}
            : { shows: said(shows, any) }),
      }
    }),
    made: records.slice(0, MOST_LISTED).map((record) => {
      const { kind, name, detail } = listedRecord(record)
      return { kind, name: said(detail ?? name) }
    }),
    queued: watched.queued.slice(0, MOST_LISTED),
  }
  return { post, logs }
}

export interface PostToWatch {
  db: Db
  /** The person whose tools are on, by their user key. */
  person: string
  action: string
  ofForm: boolean
  fields: Posted['fields']
  page(): Promise<string | null>
  workspace?: WorkspaceScope
  /** Where the visit keeps it, a visit started where there is none. */
  place(): ScratchPlace | undefined
  /** Told of what could not be kept, which changes nothing of the post. */
  failed(error: Error): void
}

/** Answers a post, and keeps what it did before its answer is sent. */
export async function watchPost(
  { db, person, action, ofForm, fields, page, workspace, place, failed }: PostToWatch,
  run: () => Promise<Response>,
): Promise<Response> {
  const watched = new WatchedPost()
  watched.ofForm = ofForm
  const at = new Date()
  const response = await watchingPost.run(watched, () => watched.lines.run(run))
  try {
    const answer = watched.answerWith(response)
    const here = place()
    if (!here) return response
    const { visit } = here
    const own = { visit, workspace: here.workspace, person }
    const records: ScratchRecord[] = []
    const asked = new Map(watched.made.map((one) => [`${one.kind}/${one.key}`, one]))
    for (const { kind, key } of asked.values()) {
      if (UNLISTED_SCRATCH.includes(kind)) continue
      // One a refused post took back is no longer there.
      const record = await scratchRecord(db, own, kind, key)
      if (record) records.push(record)
    }
    const aliases = ofForm ? new Map<string, Level>() : await sensitiveAliases(db, workspace)
    const { post, logs } = keptPost(
      watched,
      { action, fields, page: await page(), at },
      answer,
      records,
      aliases,
    )
    const record = () => ({
      kind: 'post' as const,
      key: watched.id,
      data: { ...post, logs: logs() },
    })
    const { changes } = watched.lines
    await keepScratchRecord(db, own, record())
    watched.lines.keep = () =>
      changeScratchRecord(db, own, record()).catch((error: Error) => failed(error))
    if (watched.lines.changes !== changes) await watched.lines.keep()
    await trimScratchRecords(db, own, 'post', POSTS_KEPT)
  } catch (error) {
    failed(error as Error)
  }
  return response
}

// ------------------------------------------------------------------ what is read

/** A post as someone may see it: what is sensitive withheld, unless they may see that now. */
function shownPost(post: KeptPost, may: (level: Level) => boolean): ReportPost {
  const hidden = ({ sensitive }: { sensitive?: Level }) =>
    sensitive !== undefined && !may(sensitive)
  const shown = (one: Said): ReportText => (hidden(one) ? WITHHELD : one.is)
  const { location, message } = post
  return {
    ...post,
    ...(location ? { location: shown(location) } : { location: undefined }),
    ...(message ? { message: shown(message) } : { message: undefined }),
    errors: post.errors.map(({ field, message }) => ({ field, message: shown(message) })),
    sent: post.sent.map(({ name, values, ...field }) => ({
      name,
      values: hidden(field) && values.length > 0 ? [WITHHELD] : values,
    })),
    intercepted: post.intercepted.map(({ does, shows, email }) => ({
      does: shown(does),
      ...(email && !hidden(email)
        ? { email: email.is }
        : email || shows
          ? { shows: shows ? shown(shows) : WITHHELD }
          : {}),
    })),
    made: post.made.map(({ kind, name }) => ({ kind, name: shown(name) })),
    ...(post.logs
      ? {
          logs: {
            ...post.logs,
            lines: post.logs.lines.map(({ text, ...line }) => ({ ...line, text: shown(text) })),
          },
        }
      : { logs: undefined }),
  }
}

/**
 * What a person's own posts in one place did, newest first: those of `visit` where it has any,
 * else of the visit that posted last. With `page`, only those sent from that page.
 */
export async function postsOf(
  db: Db,
  principal: Principal,
  { workspace, visit, page }: { workspace: string; visit?: string; page?: string },
): Promise<ReportPost[]> {
  const all = (await scratchRecordsOf<KeptPost>(db, workspace, principal.id, 'post')).reverse()
  const from = page === undefined ? all : all.filter(({ data }) => data.page === page)
  const its = (from.find((one) => one.visit === visit) ?? from[0])?.visit
  const member = hasAccessToSensitiveData(principal.groups ?? [])
  const entry = member || entryAccess(principal).sensitive
  return from
    .filter((one) => one.visit === its)
    .map(({ data }) => shownPost(data, (level) => (level === 'member' ? member : entry)))
}
