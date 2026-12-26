/**
 * What the user group editor says and how its choices become verbs (story 338).
 * Pure, so the unit tests read it outside a browser and hold its levels to the
 * server's (`@crombolo/core`, `permission-levels.ts`).
 */

import { PERMISSION_DESCRIPTION, PERMISSION_LABEL } from './cli-tokens-words.js'

export const TABS = [
  { id: 'access', label: 'Access' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'exceptions', label: 'Exceptions' },
  { id: 'transfer', label: 'Data Transfer', adminOnly: true },
  { id: 'people', label: 'People' },
]

const CONTENT = 'Umb.Section.Content'
const SETTINGS = 'Umb.Section.Settings'

/**
 * The areas of the back office, as Access lists them, by section alias. The
 * places under Content (stories 385, 419), what a workspace holds, each need Content as
 * well: `under` says so. `trusted` is what someone with a marked one can do (story 853). Form entries is permissions rather than an area: a switch, with
 * what is below it (story 854).
 */
export const AREAS = [
  {
    section: CONTENT,
    label: 'Site',
    line: 'The places below, under one menu. Each needs this too.',
  },
  {
    section: 'Crombolo.Section.Pages',
    label: 'Pages',
    line: "The site's pages and files.",
    under: CONTENT,
  },
  {
    section: 'Umb.Section.Media',
    label: 'Media',
    line: 'Images, documents and other files.',
    under: CONTENT,
  },
  {
    section: 'Umb.Section.Library',
    label: 'Library',
    line: 'Shared pieces pages are built from: blocks, menus and promos.',
    under: CONTENT,
  },
  {
    section: 'Umb.Section.Translation',
    label: 'Translation',
    line: 'The dictionary of words templates show in each language, and the languages.',
    under: CONTENT,
  },
  {
    section: 'Crombolo.Section.Code',
    label: 'Code',
    line: 'Types, forms, templates, components, stylesheets, scripts and workflows.',
    trusted: 'What they write runs on the server and can reach everything on it.',
    under: CONTENT,
  },
  {
    kind: 'forms',
    label: 'Form entries',
    line: "What visitors send through the site's forms.",
    trusted: 'They can read names, email addresses and other personal details.',
  },
  {
    section: 'Crombolo.Section.Insights',
    label: 'Insights',
    line: "The site's analytics: its most viewed pages, and what visitors search for.",
  },
  {
    section: 'Crombolo.Section.Releases',
    label: 'Releases',
    line: 'Workspaces that go live together.',
    trusted: 'They can choose what goes live together, and when.',
  },
  {
    section: 'Umb.Section.Members',
    label: 'Members',
    line: 'People who sign in to the site itself, their groups and types.',
    trusted: "They can read members' personal details, and change or delete their accounts.",
  },
  {
    section: 'Crombolo.Section.Tables',
    label: 'Custom tables',
    line: "Rows kept by the site's own code and its extensions, such as orders or bookings. To read only.",
    trusted: 'They can read rows that may hold personal details.',
  },
  {
    section: SETTINGS,
    label: 'Settings',
    line: "Redirects, logs, webhooks, extensions and the site's other tools.",
    trusted:
      'They can hide the site from search engines, redirect visitors, and see who signed in and from where.',
  },
  {
    section: 'Umb.Section.Users',
    label: 'Users',
    line: 'The people who use the back office, and their groups.',
    trusted: "They can see everyone's email address, and reset their passwords.",
    under: SETTINGS,
  },
]

/** The mark on an area for trusted people only (story 853). */
export const TRUSTED_ONLY = 'Trusted people only'

/**
 * The sections a site or an extension declares (story 431), as Access lists them after
 * the back office's own. Pure.
 *
 * @param {Array<{ alias: string, label: string, places: Array<{ label: string }> }>} sections
 */
export function declaredAreas(sections) {
  return sections.map((section) => ({
    section: section.alias,
    label: section.label,
    line:
      section.places.length > 1
        ? `${section.places.map((place) => place.label).join(', ')}.`
        : `Its ${section.places[0]?.label ?? 'screens'}.`,
  }))
}

/**
 * What to say of a place the group holds without what it is under, Content or Settings,
 * which can't be saved (stories 385, 429); undefined when nothing needs saying. Pure.
 */
export function needsContent(area, sections) {
  if (!area.under || !sections.includes(area.section) || sections.includes(area.under))
    return undefined
  return area.under === SETTINGS
    ? `${area.label} is in Settings, so the group needs Settings too.`
    : `${area.label} is under Content, so the group needs Content too.`
}

const D = (verb) => `Umb.Document.${verb}`
const E = (verb) => `Umb.Element.${verb}`

const cumulative = (steps) => steps.map((_, i) => steps.slice(0, i + 1).flat())

/** Each kind's levels: an id, a label, a line, and its verbs, each level adding to the one before. */
export const LEVELS = {
  pages: zip(
    [
      ['none', 'None', "Can't open pages"],
      ['see', 'See', 'Read, no changes'],
      ['edit', 'Edit', 'Write and organise drafts'],
      ['publish', 'Edit and publish', 'Also publish, unpublish, roll back'],
      ['full', 'Full control', 'Also delete, protect, set hostnames'],
    ],
    cumulative([
      [],
      [D('Read')],
      [D('Create'), D('Update'), D('Move'), D('Duplicate'), D('Sort'), D('PropertyValue.Write')],
      [D('Publish'), D('Unpublish'), D('Rollback')],
      [
        D('Delete'),
        'Umb.DocumentRecycleBin.Restore',
        D('PublicAccess'),
        D('CultureAndHostnames'),
        D('Permissions'),
      ],
    ]),
  ),
  library: zip(
    [
      ['none', 'None', "Can't open the Library"],
      ['see', 'See', 'Read, no changes'],
      ['edit', 'Edit', 'Write and organise drafts'],
      ['publish', 'Edit and publish', 'Also publish, unpublish, roll back'],
      ['full', 'Full control', 'Also delete'],
    ],
    cumulative([
      [],
      [E('Read')],
      [E('Create'), E('Update'), E('Move'), E('Duplicate')],
      [E('Publish'), E('Unpublish'), E('Rollback')],
      [E('Delete')],
    ]),
  ),
  media: zip(
    [
      ['none', 'None', "Can't open media"],
      ['see', 'See', 'Look, no changes'],
      ['edit', 'Upload and edit', 'Add, change and remove files'],
    ],
    cumulative([[], ['Crombolo.Media.Read'], ['Crombolo.Media.Update']]),
  ),
  forms: zip(
    [
      ['none', 'None', "Can't see form entries"],
      ['see', 'Read', 'See entries, no changes'],
      ['sensitive', 'See sensitive answers', 'Every answer, no changes'],
      ['manage', 'Approve, reject and delete', 'Everything with form entries'],
    ],
    cumulative([
      [],
      ['Crombolo.FormEntry.Read'],
      ['Crombolo.FormEntry.Sensitive'],
      ['Crombolo.FormEntry.Manage'],
    ]),
  ),
}

function zip(words, verbs) {
  return words.map(([id, label, line], i) => ({ id, label, line, verbs: verbs[i] }))
}

/**
 * What Access shows of a group's form entries (story 854): on is reading them, and approving
 * needs seeing the sensitive answers. Pure.
 */
export function formEntriesOf(verbs, alias) {
  const holds = (verb) =>
    (alias ?? '').toLowerCase() === 'admin' || verbs.includes(`Crombolo.FormEntry.${verb}`)
  const on = holds('Read')
  const sensitive = on && holds('Sensitive')
  return { on, sensitive, review: sensitive && holds('Manage') }
}

/** The personal details in custom tables: a toggle beside the area (stories 549, 855). */
export const TABLES_PERSONAL = 'Crombolo.Tables.Personal'

/** Which area each kind belongs to, for "Access is off"; form entries need none. */
export const KIND_AREA = {
  pages: 'Umb.Section.Content',
  library: 'Umb.Section.Library',
  media: 'Umb.Section.Media',
}

export const KIND_LABEL = {
  pages: 'Pages',
  library: 'Library',
  media: 'Media',
  forms: 'Form entries',
}

/** Every verb a kind's levels speak for. */
export const kindVerbs = (kind) => LEVELS[kind].at(-1).verbs

/** The level a group's verbs are for one kind, or 'custom'. */
export function levelOf(kind, verbs) {
  const own = new Set(kindVerbs(kind))
  const held = new Set(verbs.filter((verb) => own.has(verb)))
  const found = LEVELS[kind].find(
    (level) => level.verbs.length === held.size && level.verbs.every((verb) => held.has(verb)),
  )
  return found ? found.id : 'custom'
}

/** A group's verbs with one kind set to a level; nothing else touched. */
export function withLevel(verbs, kind, levelId) {
  const own = new Set(kindVerbs(kind))
  const level = LEVELS[kind].find((l) => l.id === levelId)
  if (!level) throw new Error(`${kind} has no level "${levelId}"`)
  return [...new Set([...verbs.filter((verb) => !own.has(verb)), ...level.verbs])]
}

/** A group's verbs with one verb turned on or off, for Customise. */
export const withVerb = (verbs, verb, on) =>
  on ? [...new Set([...verbs, verb])] : verbs.filter((v) => v !== verb)

/** Whether the Library follows Pages: the same level, translated. */
export function libraryFollowsPages(verbs) {
  const pages = levelOf('pages', verbs)
  return pages !== 'custom' && levelOf('library', verbs) === pages
}

/** What Customise shows for each verb, in plain words. */
export const VERB_WORDS = {
  [D('Read')]: 'See pages',
  [D('Create')]: 'Create pages',
  [D('Update')]: 'Change pages',
  [D('Move')]: 'Move pages',
  [D('Duplicate')]: 'Copy pages',
  [D('Sort')]: 'Reorder pages',
  [D('PropertyValue.Write')]: 'Change any field',
  [D('Publish')]: 'Publish pages',
  [D('Unpublish')]: 'Unpublish pages',
  [D('Rollback')]: 'Roll back to an earlier version',
  [D('Delete')]: 'Delete pages',
  'Umb.DocumentRecycleBin.Restore': 'Restore pages from the recycle bin',
  [D('PublicAccess')]: 'Make a page members-only',
  [D('CultureAndHostnames')]: 'Set languages and hostnames',
  [D('Permissions')]: 'Change who can edit a page',
  [E('Read')]: 'See Library items',
  [E('Create')]: 'Create Library items and folders',
  [E('Update')]: 'Change Library items and folders',
  [E('Move')]: 'Move Library items and folders',
  [E('Duplicate')]: 'Copy Library items',
  [E('Publish')]: 'Publish Library items',
  [E('Unpublish')]: 'Unpublish Library items',
  [E('Rollback')]: "Roll back a Library item's earlier version",
  [E('Delete')]: 'Delete Library items and folders',
  'Crombolo.Media.Read': 'See media',
  'Crombolo.Media.Update': 'Upload, change and remove media',
  'Crombolo.FormEntry.Read': 'See entries',
  'Crombolo.FormEntry.Sensitive': 'See sensitive answers',
  'Crombolo.FormEntry.Manage': 'Approve, reject and delete entries',
}

/** Data Transfer's permissions, as sentences, in order; `under` indents one beneath another. */
export const TRANSFER = [
  {
    group: 'Pull and push',
    verb: 'Crombolo.Remote.Pull',
    label: "Copy this site's content to their own machine",
    line: 'A pull: pages, media and settings, to work on locally.',
  },
  {
    group: 'Pull and push',
    verb: 'Crombolo.Remote.Push',
    label: 'Send content to this site',
    line: 'A push or a content bundle: replaces pages here with theirs.',
  },
  {
    group: 'Pull and push',
    verb: 'Crombolo.Remote.PushProtected',
    under: 'Crombolo.Remote.Push',
    label: '…even when this site is protected, with nobody approving',
    line: 'Production is usually protected.',
  },
  {
    group: 'Types and code',
    verb: 'Crombolo.Remote.ApplyTypes',
    label: "Change this site's structure",
    line: 'Content types, stylesheets and scripts arriving in a bundle.',
  },
  {
    group: 'Types and code',
    verb: 'Crombolo.Remote.InstallCode',
    warning: true,
    label: 'Install code on this site',
    line: 'Templates, server code and whole-site pushes: all of these run on the server. Nobody has this unless a group gives it, administrators included. Keep it on a group of its own, such as "Deployers".',
  },
  {
    group: 'Types and code',
    verb: 'Crombolo.Remote.ApplyChanges',
    label: 'Apply changes from another copy of the site',
    line: 'Pages, media, types and files changed on another copy of this site, staged to look at and then applied. A change that carries templates needs "Install code on this site" too.',
  },
  {
    group: 'Members',
    verb: 'Crombolo.Remote.ImportMembers',
    label: 'Import members to this site',
    line: 'A members file: adds and changes the people who sign in to the site, their passwords included.',
  },
  {
    group: 'Command line',
    verb: 'Crombolo.Tokens.Create',
    label: PERMISSION_LABEL,
    line: `${PERMISSION_DESCRIPTION}. Nobody has this unless a group gives it, administrators included.`,
  },
]

/** Verbs the editor speaks for; anything else a group holds is an extension's, kept as it is. */
export const OWNED_VERBS = new Set([
  ...Object.keys(LEVELS).flatMap((kind) => kindVerbs(kind)),
  TABLES_PERSONAL,
  ...TRANSFER.map((entry) => entry.verb),
])

const levelLabel = (kind, id) => LEVELS[kind].find((level) => level.id === id)?.label ?? 'Custom'

/** An exception as the list says it: where, and what is different there. */
export function exceptionSentence(exception, defaults) {
  if (exception.kind === 'field')
    return {
      where: `${exception.typeName} › ${exception.fieldName}`,
      whereNote: 'a field, on every page of that type',
      what: exception.verbs.includes(D('PropertyValue.Write'))
        ? 'Can change it'
        : "Can see it but can't change it",
    }
  const kind = exception.kind === 'library' ? 'library' : 'pages'
  const here = levelOf(kind, exception.verbs)
  const usual = levelOf(kind, defaults)
  return {
    where: exception.name,
    whereNote: 'and everything below it',
    what: `${KIND_LABEL[kind]}: ${levelLabel(kind, here)}${here === usual ? '' : `, instead of ${levelLabel(kind, usual)}`}`,
  }
}

/** The read-back before an exception is added. */
export function exceptionSummary(groupName, kind, placeName, levelId) {
  if (kind === 'field')
    return levelId === 'edit'
      ? `${groupName} will be able to change ${placeName}.`
      : `${groupName} will see ${placeName} but not change it.`
  const what = {
    none: 'not open',
    see: 'see, but not change,',
    edit: 'see and change, but not publish,',
    publish: 'see, change and publish',
    full: 'do anything with',
  }[levelId]
  return `${groupName} will ${what} ${kind === 'library' ? 'Library items' : 'pages'} under ${placeName}.`
}

/** The site's built-in groups, whose permissions the editor shows but never changes. */
export const SYSTEM_GROUPS = new Set(['admin', 'sensitiveData', 'translator'])

/** Why a built-in group's access and permissions can't be changed here. */
export const systemGroupNote = (alias) =>
  alias.toLowerCase() === 'admin'
    ? 'This is a system group - settings are locked'
    : "This is one of the site's built-in groups, so its access and permissions can't be changed here."

/** What a level shows for a group: an administrator's is always the top one, as they can do everything. */
export const shownLevel = (kind, verbs, alias) =>
  (alias ?? '').toLowerCase() === 'admin' ? LEVELS[kind].at(-1).id : levelOf(kind, verbs)

export const ACCESS_OFF = (label) =>
  `This group can't open ${label}. Turn it on under Access to choose what they can do with it.`
