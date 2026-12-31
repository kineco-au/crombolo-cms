/**
 * What a media item's History tab (`media-history-tab.js`, story 846) shows, worked out from the
 * server's answers. Pure, so it is tested on its own.
 */
import {
  changeLines,
  compareGroups,
  languageName,
  restoreNotes,
  WHERE,
  when,
} from './history-model.js'

const FILE = 'umbracoFile'
const IMAGES = /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i
const FIRST = [FILE, '@name']

/** A picture's address at a width; undefined for a file that is no picture, or is gone. */
export function pictureOf(file, width) {
  if (!file?.kept || !IMAGES.test(file.src)) return undefined
  return /\.svg$/i.test(file.src) ? file.src : `${file.src}?width=${width}`
}

/** The file a version is known by: one it changed, or its first. */
const changedFile = ({ files, changes }) =>
  files.find((f) => changes.some((c) => c.property === FILE && c.culture === f.culture)) ??
  files.find((f) => changes.some((c) => c.culture === f.culture)) ??
  files[0]

/** The list, newest first: each version, and those deleted or cleaned up. */
export function mediaEntries(history) {
  const { languages, varies } = history
  const line = (item) => ({
    when: when(item.date),
    date: item.date,
    who: item.by?.name ?? 'The site',
    by: item.by ?? undefined,
    changes: changeLines(item.changes, languages, varies),
  })
  return [
    ...history.versions.map((v) => ({
      ...line(v),
      id: v.id,
      current: v.draft,
      where: WHERE[v.where] ?? '',
      files: v.files,
      thumb: changedFile(v),
      gone: v.files.some((f) => !f.kept),
      ...(v.change ? { change: v.change } : {}),
    })),
    ...history.removed.map((r) => line(r)),
  ].sort((a, b) => b.date.localeCompare(a.date))
}

/** The version chosen at first: the one before the current, or the current where it is alone. */
export const firstVersion = (entries) =>
  entries.find((e) => e.id && !e.current) ?? entries.find((e) => e.id)

/** A comparison's rows by language, the file first, each file's row with its two files. */
export function mediaGroups(compared, languages) {
  const shown = {
    ...compared,
    rows: compared.rows.map((row) =>
      row.property === FILE
        ? { ...row, files: [row.from, row.to], from: row.from?.name, to: row.to?.name }
        : row,
    ),
  }
  const fileOf = new Map(
    shown.rows.flatMap((row) => (row.files ? [[row.culture ?? '', row.files]] : [])),
  )
  const rank = (row) => (FIRST.indexOf(row.property) + FIRST.length + 1) % (FIRST.length + 1)
  const plain = (row, sides) => ({
    ...row,
    from: sides[0] ? [{ t: sides[0], k: '' }] : [],
    to: sides[1] ? [{ t: sides[1], k: '' }] : [],
  })
  const textOf = (row) => compared.rows.find((r) => `${r.property}|${r.culture ?? ''}` === row.id)
  return compareGroups(shown, languages).map((group) => ({
    ...group,
    rows: group.rows
      .map((row) => {
        if (row.property === '@crops' || row.property === '@focalPoint') {
          const { from, to } = textOf(row)
          return plain(row, [from, to])
        }
        if (row.property !== FILE) return row
        const files = fileOf.get(row.culture ?? '')
        return files.some((f) => f && !f.kept)
          ? plain({ ...row, files }, files.map(fileWords))
          : { ...row, files }
      })
      .sort((a, b) => rank(a) - rank(b)),
  }))
}

const fileWords = (file) => file && (file.kept ? file.name : `${file.name}, no longer kept`)

/** A language as a button names it: without its region, unless two of the site's would read alike. */
export function shortLanguage(languages, culture) {
  const full = languageName(languages, culture)
  const short = (name) => name.replace(/\s*\([^)]*\)$/, '')
  const alike = languages.filter((l) => short(l.name) === short(full))
  return alike.length > 1 ? full : short(full)
}

/**
 * The bar's buttons for the version chosen: none for the current one. With a file no longer kept
 * the one button says it goes back without it.
 */
export function mediaRestoreActions(picked, { show, varies, languages, may, busy }) {
  if (!picked?.id || picked.current || !may) return []
  const without = picked.files.length > 0 && picked.files.every((f) => !f.kept)
  const button = (scope, label, look = 'primary') => ({
    scope,
    label: without ? `${label} without the file` : label,
    look,
    ...(look === 'primary' ? { color: 'positive' } : {}),
    disabled: Boolean(busy),
  })
  if (!varies) return [button('all', 'Restore')]
  if (show === 'all') return [button('all', 'Restore all languages')]
  const one = button('language', `Restore ${shortLanguage(languages, show)}`)
  return without ? [one] : [button('all', 'Restore all languages', 'outline'), one]
}

/** What to say before restoring: nothing of a file its button already said is not kept. */
export function mediaRestoreNotes(plan, languages, picked) {
  const said = picked.files.length > 0 && picked.files.every((f) => !f.kept)
  return restoreNotes(
    said
      ? { ...plan, notRestored: plan.notRestored.filter((e) => e.reason !== 'file-gone') }
      : plan,
    languages,
  )
}

/** What the delete dialog says: each file that goes, or those that stay where none does. */
export const fileFates = (files) => {
  const going = files.filter((file) => file.goes)
  return (going.length > 0 ? going : files).map(({ src, goes }) => {
    const last = src.split('/').at(-1) ?? src
    let name = last
    try {
      name = decodeURIComponent(last)
    } catch {}
    return {
      src,
      name,
      kept: true,
      text: goes ? `${name} is deleted for good.` : `${name} stays, as it is still used.`,
    }
  })
}
