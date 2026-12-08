/**
 * Received files on the live side (story 548): what each row says, the filters by where a
 * file came from, and the folders a copy may go in. Pure but for the back office's own
 * address, which `root` stands in for.
 */
import { day, fileSize, isPicture } from './live-items.js'

/** The built-in Folder media type, the only kind the folder picker lists. */
export const FOLDER_TYPE = 'f38bd2d7-65d0-48e6-95dc-87ce06ec2d3d'

/** How many files a page of the list reads. */
export const RECEIVED_PAGE = 50

const backOffice = () =>
  (globalThis.document?.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )

/** Where the live side lists received files. */
export const receivedHref = (root = backOffice()) => `${root}/live/section/approvals/view/received`

/**
 * The filter's choices: every file, those sent with forms, each form, those made on the live
 * site. Forms come from the live inbox's overview when the person may read entries.
 *
 * @param {Array<{ key: string, name: string }>} forms
 * @param {string} chosen
 */
export function receivedFilters(forms, chosen = '') {
  return [
    { value: '', name: 'Everything' },
    { value: 'forms', name: 'Sent with forms' },
    ...forms.map((form) => ({ value: `form:${form.key}`, name: form.name })),
    { value: 'media', name: 'Made on the live site' },
  ].map((option) => ({ ...option, selected: option.value === chosen }))
}

/** The query a filter asks the list with. @param {string} filter */
export function receivedQuery(filter) {
  if (filter === 'forms' || filter === 'media') return { from: filter }
  if (filter.startsWith('form:')) return { from: 'forms', form: filter.slice('form:'.length) }
  return {}
}

/**
 * Where a file came from, in a few words.
 *
 * @param {{ kind: 'form', form: { name: string } } | { kind: 'member', name: string } | { kind: 'extension', name: string, member?: string }} from
 */
export function fromWords(from) {
  if (from?.kind === 'form') return `Sent with ${from.form.name}`
  if (from?.kind === 'extension')
    return from.member ? `${from.member}, through ${from.name}` : `Through ${from.name}`
  if (from?.kind === 'member') return `By ${from.name}`
  return ''
}

/** A file's type as a person reads it: its extension, else its kind. */
export function typeWords(file) {
  const extension = /\.([a-z0-9]{1,8})$/i.exec(file?.name ?? '')?.[1]
  if (extension) return extension.toUpperCase()
  return (file?.mime ?? '').split(';')[0].split('/').pop()?.toUpperCase() ?? ''
}

/**
 * An earlier copy, as a line linking to it.
 *
 * @param {{ at: string, by: string, folder: string, link: string }} added
 * @param {(iso: string) => string} [format]
 */
export const addedLine = (added, format = day) => ({
  text: `Added ${format(added.at)} by ${added.by}, to ${added.folder}`,
  link: added.link,
})

/**
 * What a row shows of a received file.
 *
 * @param {{ id: string, name: string, bytes: number, mime: string, at: string, from: any, mediaKey?: string, added?: any[] }} file
 * @param {(iso: string) => string} [format]
 */
export function receivedRow(file, format = day) {
  return {
    id: file.id,
    name: file.name,
    from: fromWords(file.from),
    when: format(file.at),
    size: fileSize(file.bytes),
    type: typeWords(file),
    picture: isPicture(file),
    added: (file.added ?? []).map((added) => addedLine(added, format)),
  }
}

/**
 * The folders among a level of Umbraco's media tree, by name.
 *
 * @param {Array<{ id: string, hasChildren?: boolean, mediaType?: { id: string }, variants?: Array<{ name: string }> }>} items
 */
export const foldersOf = (items) =>
  (items ?? [])
    .filter((item) => item.mediaType?.id?.toLowerCase() === FOLDER_TYPE)
    .map((item) => ({
      key: item.id,
      name: item.variants?.[0]?.name ?? '',
      hasChildren: item.hasChildren === true,
    }))

/** Whether a level holds more than the folders read: the tree lists folders first. */
export const moreFolders = (items, total, read) =>
  read < total && (items ?? []).every((item) => item.mediaType?.id?.toLowerCase() === FOLDER_TYPE)
