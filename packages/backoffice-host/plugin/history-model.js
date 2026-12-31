/**
 * What the History tab (`history-tab.js`, story 592) shows, worked out from the server's
 * answers: one list of versions, merges, removed saves and events, newest first; each version's
 * changes grouped by language; a compare grouped by language with the words that differ
 * marked; and what a restore sends. Pure, so it is tested on its own.
 */

/** A moment as the tab says it. */
export const when = (iso) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

const KIND = { save: 'Saved', publish: 'Published', rollback: 'Restored', migrate: 'Upgraded' }
/** Story 691: in a workspace, whose version each is. */
export const WHERE = { main: 'Main', workspace: 'This workspace' }

/**
 * What the newest version is called and what restoring says: the draft in Main; in a workspace,
 * which holds no drafts, the current version (story 851).
 */
export const historyWords = (inWorkspace) =>
  inWorkspace
    ? {
        tag: 'Current',
        newest: 'Current',
        chosen: 'This is the current version.',
        restore: (what) => ['Restore', what].filter(Boolean).join(' '),
        asks: (what, from) => `Restore ${what} from ${from}?`,
        replaces: (changes) =>
          `Restoring replaces these changes: ${changes}. They stay in the history.`,
        replace: 'Restore',
      }
    : {
        tag: 'Draft',
        newest: 'The draft',
        chosen: 'This is the draft.',
        restore: (what) => ['Restore', what, 'as draft'].filter(Boolean).join(' '),
        asks: (what, from) => `Restore ${what} from ${from} as draft?`,
        replaces: (changes) =>
          `There are changes that aren't published: ${changes}. Restoring replaces them; they stay in the history. Nothing is published.`,
        replace: 'Replace draft and restore',
      }

/** A language's name by its code, the code itself when the site has no such language. */
export const languageName = (languages, culture) =>
  culture === null
    ? 'All languages'
    : (languages.find((l) => l.culture.toLowerCase() === culture.toLowerCase())?.name ?? culture)

/** "French: Title, Body", one line per language, in the order they come. */
export function changeLines(changes, languages, varies) {
  if (!varies)
    return changes.length ? [{ language: '', names: changes.map((c) => c.name).join(', ') }] : []
  const groups = new Map()
  for (const c of changes) {
    const label = languageName(languages, c.culture)
    groups.set(label, [...(groups.get(label) ?? []), c.name])
  }
  return [...groups].map(([language, names]) => ({ language, names: names.join(', ') }))
}

/**
 * Every entry of a history, newest first, each with what the list says of it. A merge is one
 * entry in place of its versions (story 714). An entry with a `version` can be compared.
 */
export function timeline(history, show = 'all') {
  const { languages, varies } = history
  const one = show !== 'all' && show !== 'shared'
  const live = (liveIn, whole) => {
    if (liveIn.length === 0) return whole && !varies ? 'Live' : ''
    if (one || !varies) return 'Live'
    return `Live in ${liveIn.map((c) => languageName(languages, c)).join(', ')}`
  }
  const merges = history.workspaces ?? []
  const alone = (v) => !merges.some((m) => m.id === v.workspace)
  return [
    ...merges.map((m) => ({
      type: 'published-workspace',
      id: `workspace-${m.id}`,
      version: m.versions[0],
      before: m.before,
      date: m.date,
      when: when(m.date),
      title: m.name,
      line: `Published ${when(m.date)} by ${m.by?.name ?? 'The site'}${m.sentBy ? ` · sent by ${m.sentBy.name}` : ''}`,
      by: m.by ?? undefined,
      goesLive: m.goesLiveAt ? when(m.goesLiveAt) : '',
      cleaned: m.cleaned,
      change: m.id,
      where: history.versions.some((v) => v.where) ? WHERE.main : '',
      draft: m.draft,
      live: live(m.liveIn, m.live),
      changes: changeLines(m.changes, languages, varies),
    })),
    ...history.versions.filter(alone).map((v) => ({
      type: 'version',
      id: v.id,
      version: v.id,
      before: v.before,
      title: KIND[v.kind] ?? 'Saved',
      line: `${when(v.date)} · ${v.by?.name ?? 'The site'}`,
      by: v.by ?? undefined,
      date: v.date,
      when: when(v.date),
      who: v.by?.name ?? 'The site',
      kind: KIND[v.kind] ?? 'Saved',
      ...(v.change ? { change: v.change } : {}),
      where: WHERE[v.where] ?? '',
      draft: v.draft,
      live: live(v.liveIn, v.live),
      changes: changeLines(v.changes, languages, varies),
    })),
    ...history.removed.filter(alone).map((r, i) => ({
      type: 'record',
      id: `removed-${i}`,
      date: r.date,
      when: when(r.date),
      who: r.by?.name ?? 'The site',
      by: r.by ?? undefined,
      changes: changeLines(r.changes, languages, varies),
    })),
    ...(history.events ?? []).map((e, i) => ({
      type: 'event',
      id: `event-${i}`,
      date: e.date,
      when: when(e.date),
      who: e.by?.name ?? 'The site',
      by: e.by ?? undefined,
      text: e.text,
      detail: e.detail ?? '',
    })),
  ].sort((a, b) => b.date.localeCompare(a.date))
}

/** The entry chosen at first: the newest that is not only the draft. */
export const firstPick = (entries) =>
  entries.find((e) => e.version && !(e.draft && e.type === 'version')) ??
  entries.find((e) => e.version) ??
  entries.find((e) => e.type === 'published-workspace')

const mergeName = (e) => `${e.title}, ${e.when}`

/** What a comparison calls an entry. */
export const entryName = (e, words = historyWords(false)) =>
  e.draft ? words.newest : e.type === 'published-workspace' ? mergeName(e) : e.when

/** Nothing, which an item's first version is compared with. */
export const NOTHING = { version: 'none', name: 'Nothing', at: -1 }

const side = (e, words) => ({
  version: e.version,
  name: entryName(e, words),
  at: e.draft ? Number.POSITIVE_INFINITY : Number(e.version),
  draft: e.draft,
})

/**
 * What an entry can be compared with, newest first, and the one it is at first: the version
 * before it, listed though the language shown leaves it out.
 */
export function comparedWith(entries, picked, words) {
  const sides = entries.filter((e) => e.version && e.id !== picked.id).map((e) => side(e, words))
  const first = picked.before ? picked.before.id : NOTHING.version
  if (!picked.before) sides.push(NOTHING)
  else if (!sides.some((s) => s.version === first))
    sides.push({ version: first, name: when(picked.before.date), at: Number(first) })
  return { sides: sides.sort((a, b) => b.at - a.at), first }
}

/** The two sides of a comparison, the older first whichever was chosen. */
export function inOrder(picked, other, words) {
  const mine = {
    ...side(picked, words),
    ...(picked.type === 'published-workspace' ? { name: mergeName(picked) } : {}),
  }
  const [older, newer] = other.at < mine.at ? [other, mine] : [mine, other]
  return { older, newer, to: newer.draft ? undefined : newer.version }
}

/** How many entries a page of the list holds. */
export const PAGE_SIZE = 5

/** The page numbers under the list, null where some between are left out. */
export function pageNumbers(total, page = 0, size = PAGE_SIZE) {
  const last = Math.max(1, Math.ceil(total / size))
  const near = (n) => n === 1 || n === last || Math.abs(n - (page + 1)) <= 1
  return Array.from({ length: last }, (_, i) => i + 1).flatMap((n) =>
    last <= 5 || near(n) ? [n] : near(n - 1) ? [null] : [],
  )
}

/** The bar's buttons for the entry chosen: none for the draft, or where no version is kept. */
export function restoreActions(
  picked,
  { show, varies, languages, ticked, busy, words = historyWords(false) },
) {
  if (!picked?.version || picked.draft) return []
  const whole =
    show === 'shared'
      ? []
      : show === 'all'
        ? [{ scope: 'all', label: words.restore(varies ? 'all languages' : '') }]
        : [{ scope: 'language', label: words.restore(languageName(languages, show)) }]
  return [
    {
      scope: 'ticked',
      label: words.restore('selected properties'),
      look: 'outline',
      disabled: busy || ticked.length === 0,
    },
    ...whole.map((a) => ({ ...a, look: 'primary', disabled: busy })),
  ]
}

/** A value as text to compare: words for text, one line per item for a list or blocks. */
export function asText(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string')
    return value
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(asText).join('\n')
  if (typeof value === 'object') {
    if (typeof value.markup === 'string') return asText(value.markup)
    return Object.entries(value)
      .filter(([k]) => !/^(key|udi|contentKey|settingsKey|contentTypeKey)$/i.test(k))
      .map(([k, v]) => `${k}: ${asText(v)}`)
      .join(', ')
  }
  return String(value)
}

const tokens = (text) => text.match(/\s+|[^\s]+/g) ?? []

/**
 * The two sides of a change, each a list of `{ t, k }`: `k` is `del` for words only the
 * earlier has, `add` for words only the later has, empty for the words they share.
 */
export function wordDiff(before, after) {
  const a = tokens(before)
  const b = tokens(after)
  // Long values are told apart whole, so the table never waits on a quadratic diff.
  if (a.length * b.length > 250000)
    return before === after
      ? { from: [{ t: before, k: '' }], to: [{ t: after, k: '' }] }
      : { from: before ? [{ t: before, k: 'del' }] : [], to: after ? [{ t: after, k: 'add' }] : [] }
  const lcs = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const from = []
  const to = []
  const push = (list, t, k) => {
    const last = list[list.length - 1]
    if (last && last.k === k) last.t += t
    else list.push({ t, k })
  }
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push(from, a[i], '')
      push(to, b[j], '')
      i++
      j++
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) push(from, a[i++], 'del')
    else push(to, b[j++], 'add')
  }
  while (i < a.length) push(from, a[i++], 'del')
  while (j < b.length) push(to, b[j++], 'add')
  return { from, to }
}

const isBlocks = (value) =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((b) => b && typeof b === 'object' && typeof b.key === 'string' && 'values' in b)

const blockText = (block) => {
  const { type: _type, alias: _alias, key: _key, values, ...rest } = block
  return Object.entries({ ...values, ...rest })
    .map(([k, v]) => `${k}: ${asText(v)}`)
    .join('\n')
}

/**
 * Two lists of blocks compared a block at a time, matched by key: those changed, added,
 * removed or moved, each with its words marked; undefined when neither side is blocks.
 */
export function blockDiff(before, after) {
  if (!isBlocks(before) && !isBlocks(after)) return undefined
  const from = isBlocks(before) ? before : []
  const to = isBlocks(after) ? after : []
  const was = new Map(from.map((b) => [b.key, b]))
  const is = new Map(to.map((b) => [b.key, b]))
  const orderThen = from.filter((b) => is.has(b.key)).map((b) => b.key)
  const orderNow = to.filter((b) => was.has(b.key)).map((b) => b.key)
  const entry = (block, state, earlier, later) => ({
    key: block.key,
    name: block.alias ?? block.type ?? 'Block',
    state,
    ...wordDiff(earlier ? blockText(earlier) : '', later ? blockText(later) : ''),
  })
  return [
    ...to.flatMap((b) => {
      const earlier = was.get(b.key)
      if (!earlier) return [entry(b, 'Added', undefined, b)]
      if (blockText(earlier) !== blockText(b)) return [entry(b, 'Changed', earlier, b)]
      return orderThen.indexOf(b.key) === orderNow.indexOf(b.key)
        ? []
        : [entry(b, 'Moved', earlier, b)]
    }),
    ...from.filter((b) => !is.has(b.key)).map((b) => entry(b, 'Removed', b, undefined)),
  ]
}

/** A compare's rows grouped by language, shared ones last, each with its words marked. */
export function compareGroups(compared, languages, { all = false } = {}) {
  const groups = new Map()
  for (const row of compared.rows) {
    if (row.same && !all) continue
    const label = languageName(languages, row.culture)
    const diff = wordDiff(asText(row.from), asText(row.to))
    const entry = {
      id: `${row.property}|${row.culture ?? ''}`,
      property: row.property,
      culture: row.culture,
      name: row.name,
      same: row.same,
      removed: row.removed === true,
      blocks: blockDiff(row.from, row.to),
      ...diff,
    }
    groups.set(label, [...(groups.get(label) ?? []), entry])
  }
  return [...groups]
    .map(([name, rows]) => ({ name, shared: name === 'All languages', rows }))
    .sort((x, y) => Number(x.shared) - Number(y.shared))
}

/**
 * What a restore sends: ticked properties, one language, or everything.
 * @param {{ ticked?: string[], show?: string }} [options]
 */
export function restoreBody({ ticked = [], show = 'all' } = {}) {
  if (ticked.length > 0)
    return {
      properties: ticked.map((id) => {
        const [alias, culture] = id.split('|')
        return { alias, culture: culture || null }
      }),
    }
  if (show !== 'all' && show !== 'shared') return { cultures: [show] }
  return {}
}

/** What a restore would do beyond bringing values back (story 599), a line for each kind. */
export function restoreNotes(plan, languages) {
  const named = (list) =>
    list
      .map((e) => (e.culture ? `${e.name} (${languageName(languages, e.culture)})` : e.name))
      .join(', ')
  const left = (reason) => plan.notRestored.filter((e) => e.reason === reason)
  return [
    ['Emptied, as it was then', plan.emptied],
    ['Replaced with the text all languages shared then', plan.replaced],
    ['Kept, as it was added later', plan.kept],
    ["Kept, as the old value can't be used now", left('stored-differently')],
    ['Not brought back, as all languages now share one value', left('shared-now')],
    ['No longer kept', left('file-gone')],
    ['Needs fixing before the next save', plan.refused],
  ]
    .filter(([, list]) => list.length > 0)
    .map(([label, list]) => `${label}: ${named(list)}`)
}

/**
 * The draft's changes not yet live that a restore would replace, in the languages it
 * writes: from the versions after the newest live one, those touching them.
 */
export function pendingChanges(history, body) {
  const versions = history.versions
  const lastLive = versions.findIndex((v) => v.live || v.liveIn.length > 0)
  const unpublished = (lastLive < 0 ? versions : versions.slice(0, lastLive)).filter(
    (v) => v.kind !== 'publish',
  )
  const writes = (c) => {
    if (body.properties)
      return body.properties.some(
        (p) =>
          p.alias === c.property &&
          (p.culture ?? '').toLowerCase() === (c.culture ?? '').toLowerCase(),
      )
    if (body.cultures)
      return (
        c.culture !== null && body.cultures.some((x) => x.toLowerCase() === c.culture.toLowerCase())
      )
    return true
  }
  return unpublished
    .map((v) => ({ ...v, changes: v.changes.filter(writes) }))
    .filter((v) => v.changes.length > 0)
    .map((v) => ({
      when: when(v.date),
      who: v.by?.name ?? 'The site',
      names: [...new Set(v.changes.map((c) => c.name))].join(', '),
    }))
}
