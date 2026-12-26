/**
 * The media tree read a page at a time (story 197): the Delivery API's media
 * listing, an item by its path of names, and those paths, as indexed queries
 * over `node`, so no request holds the library in memory. The order is
 * Umbraco's: `sort_order`, then the node id. docs/delivery-api.md, "Media".
 */
import {
  type MediaMember,
  type MediaRule,
  nearestMediaRule,
  normaliseUuid,
  ObjectTypes,
  variesByCulture,
} from '@crombolo/core'
import type { AliasableExpression, ExpressionBuilder, SelectQueryBuilder, SqlBool } from 'kysely'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'
import { type Expression, sql } from '../query.ts'
import type { CoreTables } from '../tables.gen.ts'

export type MediaSortField = 'createDate' | 'updateDate' | 'name' | 'sortOrder'

export interface MediaListingQuery {
  /** The parent's node id; -1 for the top level. */
  parentId: number
  /** Its path, for the rule the children inherit; `-1` for the top level. */
  parentPath: string
  /** Every one must match: a media type alias. */
  mediaTypes?: readonly string[]
  /** Every one must match: part of the name, in any case. */
  names?: readonly string[]
  sort?: { field: MediaSortField; ascending: boolean }
  skip: number
  take: number
  /**
   * The language the names are in (null: the default), and whether an item missing from it is
   * left out or listed under its default name; absent: the default's, and all listed (story 581).
   */
  language?: { culture: string | null; missing: 'leaveOut' | 'list' }
  /** Leaves out what this caller may not read; everything when absent. */
  readable?: { rules: ReadonlyMap<number, MediaRule>; member: MediaMember | undefined }
  /** Lists what this workspace made beside Main's (story 866). */
  workspace?: number
}

type Listed = {
  n: CoreTables['node']
  c: CoreTables['content']
  ct: CoreTables['content_type']
  head: CoreTables['content_version']
  own: CoreTables['document_culture_variation']
  main: CoreTables['document_culture_variation']
}
type Aliases = keyof Listed
type Eb = ExpressionBuilder<CoreTables & Listed, Aliases>

/** Main's media, or with a workspace its own and Main's it has no copy of. */
const mediaIn = (workspace: number | undefined) => (eb: Eb) => {
  const main = eb('n.node_object_type', '=', ObjectTypes.Media)
  if (workspace === undefined) return main
  const copy = eb
    .selectFrom('node as copy')
    .select('copy.id')
    .whereRef('copy.unique_id', '=', 'n.unique_id')
    .where('copy.workspace_id', '=', workspace)
  return eb.or([
    eb.and([main, eb.not(eb.exists(copy))]),
    eb.and([
      eb('n.node_object_type', '=', ObjectTypes.WorkspaceMedia),
      eb('n.workspace_id', '=', workspace),
    ]),
  ])
}

const nameOf = (eb: Eb) => eb.fn.coalesce('head.text', 'n.text')

/** The languages names are read in, where some media type varies by language. */
interface NameLanguages {
  asked: number
  main: number
  no: boolean
  yes: boolean
}

type Name = (eb: Eb) => AliasableExpression<string | null>

const blankToNull = (eb: Eb, column: 'own.name' | 'main.name') =>
  eb.fn<string | null>('nullif', [eb.fn('trim', [eb.ref(column)]), eb.val('')])

const VARYING = Array.from({ length: 16 }, (_, flags) => flags).filter(variesByCulture)

/** Whether some media type of a site varies by language. */
export async function mediaVaries(db: Db): Promise<boolean> {
  const varying = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as t', 't.id', 'ct.node_id')
    .select('ct.node_id')
    .where('t.node_object_type', '=', ObjectTypes.MediaType)
    .where('ct.variations', 'in', VARYING)
    .limit(1)
    .executeTakeFirst()
  return varying !== undefined
}

/**
 * An item's name as `mediaInCulture` has it, or null where it is left out: its own language's,
 * or the default's where it falls back for want of a name or a file.
 */
const shownNameOf =
  ({ asked, main, no, yes }: NameLanguages): Name =>
  (eb) => {
    const file = (languageId: number) =>
      eb.exists(
        eb
          .selectFrom('property_value as pv')
          .innerJoin('property_type as pt', 'pt.id', 'pv.property_type_id')
          .select('pv.id')
          .whereRef('pv.node_id', '=', 'n.id')
          .where('pt.alias', '=', 'umbracoFile')
          .where('pv.is_current', '=', yes)
          .where('pv.workspace_id', 'is', null)
          .where('pv.language_id', '=', languageId)
          .where((e) => e(e.fn.coalesce('pv.varchar_value', 'pv.text_value'), '<>', '')),
      )
    const unnamed = eb.not(
      eb.exists(
        eb
          .selectFrom('document_culture_variation as named')
          .select('named.node_id')
          .whereRef('named.node_id', '=', 'n.id'),
      ),
    )
    const mainName = eb.fn.coalesce(
      blankToNull(eb, 'main.name'),
      eb.case().when(unnamed).then(nameOf(eb)).else(null).end(),
    )
    const ownName = asked === main ? mainName : blankToNull(eb, 'own.name')
    const leavesOut = eb('ct.leave_out_where_missing', '=', yes)
    return eb
      .case()
      .when('ct.variations', 'not in', VARYING)
      .then(nameOf(eb))
      .when(
        asked === main
          ? eb('ct.leave_out_where_missing', 'in', [yes, no])
          : eb.or([
              leavesOut,
              eb.and([
                eb(ownName, 'is not', null),
                eb.or([eb(mainName, 'is', null), file(asked), eb.not(file(main))]),
              ]),
            ]),
      )
      .then(ownName)
      .else(mainName)
      .end() as AliasableExpression<string | null>
  }

/** The same, but the default language's name, or any, for one left out. */
const listedNameOf =
  (languages: NameLanguages): Name =>
  (eb) =>
    eb.fn.coalesce(
      shownNameOf(languages)(eb),
      shownNameOf({ ...languages, asked: languages.main })(eb),
      nameOf(eb),
    )

const sortColumns = (name: Name): Record<MediaSortField, (eb: Eb) => Expression<unknown>> => ({
  createDate: (eb) => eb.ref('n.create_date'),
  updateDate: (eb) => eb.fn.coalesce('head.version_date', 'n.create_date'),
  name: (eb) => eb.fn('lower', [name(eb)]),
  sortOrder: (eb) => eb.ref('n.sort_order'),
})

const likeEscape = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`)

/**
 * Who may read a child, as a condition, under one rule: `memberMay('read', …)`
 * with everything but the item's own columns worked out here. Pure.
 */
function readableUnder(
  eb: Eb,
  rule: MediaRule | undefined,
  member: MediaMember | undefined,
): Expression<SqlBool> {
  const held = new Set(member?.groups.map((g) => g.toLowerCase()) ?? [])
  const inGroups = (names: readonly string[]) => names.some((n) => held.has(n.toLowerCase()))
  const groups =
    inGroups(rule?.readGroups ?? []) ||
    Boolean(
      member && rule?.readMembers?.some((key) => key.toLowerCase() === member.key.toLowerCase()),
    )
  const inherited = !rule || rule.publicRead || groups
  const parts: Expression<SqlBool>[] = [eb('c.read_policy', '=', 'public')]
  if (groups) parts.push(eb('c.read_policy', '=', 'groups'))
  if (member) {
    parts.push(eb('c.read_policy', '=', 'members'))
    parts.push(
      eb.and([
        eb('c.read_policy', '=', 'creator'),
        eb('c.creator_member_key', '=', normaliseUuid(member.key)),
      ]),
    )
  }
  if (inherited)
    parts.push(eb.or([eb('c.read_policy', 'is', null), eb('c.read_policy', '=', 'inherit')]))
  return eb.or(parts)
}

export class MediaListingRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  /** The languages to read names in, or undefined on a site whose media does not vary. */
  async #languages(culture: string | null): Promise<NameLanguages | undefined> {
    const yes = this.#db.dialect.boolValue(true) as boolean
    if (!(await mediaVaries(this.#db))) return undefined
    const languages = await this.#db.q
      .selectFrom('language')
      .select(['id', 'iso_code', 'is_default'])
      .execute()
    const main = languages.find((row) => fromDbBool(row.is_default))
    if (!main) return undefined
    const asked =
      culture === null
        ? main
        : languages.find((row) => String(row.iso_code).toLowerCase() === culture.toLowerCase())
    return {
      // A language the site has not: nothing is named in it.
      asked: Number(asked?.id ?? -1),
      main: Number(main.id),
      yes,
      no: this.#db.dialect.boolValue(false) as boolean,
    }
  }

  /** The site's languages, the default first, or undefined where no media type varies by language. */
  async languages(): Promise<string[] | undefined> {
    if (!(await this.#languages(null))) return undefined
    const rows = await this.#db.q
      .selectFrom('language')
      .select(['iso_code', 'is_default'])
      .orderBy('is_default', 'desc')
      .orderBy('id')
      .execute()
    return rows.map((row) => String(row.iso_code))
  }

  /** A listing with the names of these languages beside each item. */
  #named<Q extends SelectQueryBuilder<CoreTables & Listed, Aliases, object>>(
    query: Q,
    languages: NameLanguages | undefined,
  ): Q {
    if (!languages) return query
    return query
      .leftJoin('document_culture_variation as own', (join) =>
        join.onRef('own.node_id', '=', 'n.id').on('own.language_id', '=', languages.asked),
      )
      .leftJoin('document_culture_variation as main', (join) =>
        join.onRef('main.node_id', '=', 'n.id').on('main.language_id', '=', languages.main),
      ) as unknown as Q
  }

  /**
   * A page of a parent's children: their keys in order, and how many match in
   * all. Only the tables a filter or sort reads are joined, so the count over a
   * large folder reads the node index alone where it can.
   */
  async children(query: MediaListingQuery): Promise<{ total: number; keys: string[] }> {
    const mediaTypes = query.mediaTypes ?? []
    const names = query.names ?? []
    const sortsByHead = query.sort?.field === 'name' || query.sort?.field === 'updateDate'
    const db = this.#db
    const languages = await this.#languages(query.language?.culture ?? null)
    const leavesOut = languages !== undefined && query.language?.missing === 'leaveOut'
    const shown = languages ? shownNameOf(languages) : nameOf
    const name = languages && !leavesOut ? listedNameOf(languages) : shown
    const sorts = sortColumns(name)
    const listing = (withHead: boolean) =>
      (
        db.q.selectFrom('node as n') as unknown as SelectQueryBuilder<
          CoreTables & Listed,
          Aliases,
          object
        >
      )
        .$if(Boolean(query.readable) || mediaTypes.length > 0 || Boolean(languages), (q) =>
          q.innerJoin('content as c', 'c.node_id', 'n.id'),
        )
        .$if(mediaTypes.length > 0 || Boolean(languages), (q) =>
          q.innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id'),
        )
        .$if(withHead, (q) =>
          q.leftJoin('content_version as head', (join) =>
            join
              .onRef('head.node_id', '=', 'n.id')
              .on('head.current', '=', db.dialect.boolValue(true)),
          ),
        )
        .$call((q) => this.#named(q, languages))
        .$if(leavesOut, (q) => q.where((eb) => eb(shown(eb), 'is not', null)))
        .where('n.parent_id', '=', query.parentId)
        .where(mediaIn(query.workspace))
        .where('n.trashed', '=', db.dialect.boolValue(false))
        .$call((q) => mediaTypes.reduce((acc, alias) => acc.where('ct.alias', '=', alias), q))
        .$call((q) =>
          names.reduce(
            (acc, part) =>
              acc.where(
                (eb) =>
                  sql<SqlBool>`${eb.fn('lower', [name(eb)])} like ${`%${likeEscape(part.toLowerCase())}%`} escape '\\'`,
              ),
            q,
          ),
        )
        .$if(Boolean(query.readable), (q) =>
          q.where((eb) => {
            // The children share the rule above them, except one with a rule of its own.
            const { rules, member } = query.readable as NonNullable<MediaListingQuery['readable']>
            const own = [...rules.values()]
            const above = readableUnder(eb, nearestMediaRule(query.parentPath, rules), member)
            if (own.length === 0) return eb.or([above])
            return eb.or([
              eb.and([
                eb(
                  'n.id',
                  'not in',
                  own.map((rule) => rule.nodeId),
                ),
                above,
              ]),
              ...own.map((rule) =>
                eb.and([eb('n.id', '=', rule.nodeId), readableUnder(eb, rule, member)]),
              ),
            ])
          }),
        )
    const countHead = names.length > 0 || leavesOut
    const counted = await listing(countHead)
      .select(sql<number>`count(*)`.as('n'))
      .executeTakeFirst()
    const pageHead = countHead || sortsByHead
    const sort = query.sort
    const rows =
      query.take <= 0
        ? []
        : await listing(pageHead)
            .select('n.unique_id')
            .$call((q) =>
              sort ? q.orderBy((eb) => sorts[sort.field](eb), sort.ascending ? 'asc' : 'desc') : q,
            )
            .orderBy('n.sort_order')
            .orderBy('n.id')
            .limit(query.take)
            .offset(Math.max(0, query.skip))
            .execute()
    return {
      total: Number(counted?.n ?? 0),
      keys: rows.map((row) => normaliseUuid(String(row.unique_id))),
    }
  }

  /** The node at a path of names in a language, in any case; the first by sort order. */
  async byPath(
    path: string,
    culture: string | null = null,
  ): Promise<{ id: number; key: string; path: string } | undefined> {
    const languages = await this.#languages(culture)
    let parentId = -1
    let found: { id: number; key: string; path: string } | undefined
    for (const segment of path.split('/').filter(Boolean)) {
      found = await this.#childNamed(parentId, segment, languages)
      if (!found) return undefined
      parentId = found.id
    }
    return found
  }

  /** A node's id and path, by key; undefined for anything not media or in the bin. */
  async byKey(
    key: string,
    workspace?: number,
  ): Promise<{ id: number; key: string; path: string } | undefined> {
    const row = await (
      this.#db.q.selectFrom('node as n') as unknown as SelectQueryBuilder<
        CoreTables & Listed,
        Aliases,
        object
      >
    )
      .select(['n.id', 'n.unique_id', 'n.path'])
      .where('n.unique_id', '=', normaliseUuid(key))
      .where(mediaIn(workspace))
      .where('n.trashed', '=', this.#db.dialect.boolValue(false))
      .executeTakeFirst()
    return row
      ? { id: Number(row.id), key: normaliseUuid(String(row.unique_id)), path: String(row.path) }
      : undefined
  }

  async #childNamed(parentId: number, name: string, languages: NameLanguages | undefined) {
    const named = languages ? listedNameOf(languages) : nameOf
    const lowered = name.toLowerCase()
    const db = this.#db
    const query = (exact: boolean) =>
      (
        db.q.selectFrom('node as n') as unknown as SelectQueryBuilder<
          CoreTables & Listed,
          Aliases,
          object
        >
      )
        .innerJoin('content as c', 'c.node_id', 'n.id')
        .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
        .leftJoin('content_version as head', (join) =>
          join
            .onRef('head.node_id', '=', 'n.id')
            .on('head.current', '=', db.dialect.boolValue(true)),
        )
        .$call((q) => this.#named(q, languages))
        .select((eb) => ['n.id', 'n.unique_id', 'n.path', named(eb).as('name')])
        .where('n.parent_id', '=', parentId)
        .where('n.node_object_type', '=', ObjectTypes.Media)
        .where('n.trashed', '=', db.dialect.boolValue(false))
        .$if(exact, (q) => q.where((eb) => eb(eb.fn('lower', [named(eb)]), '=', lowered)))
        .orderBy('n.sort_order')
        .orderBy('n.id')
        .$if(exact, (q) => q.limit(1))
        .execute()
    let rows = await query(true)
    // SQLite lowers only ASCII, so a name with other letters is matched here.
    if (rows.length === 0 && this.#db.dialect.name === 'sqlite' && /[^ -~]/.test(name))
      rows = (await query(false)).filter((row) => String(row.name).toLowerCase() === lowered)
    const row = rows[0]
    return row
      ? { id: Number(row.id), key: normaliseUuid(String(row.unique_id)), path: String(row.path) }
      : undefined
  }

  /**
   * Who made each item's latest version, by key, in one query for a page: the
   * Media section's folder view shows it (story 246). Null where nobody did.
   */
  async creators(keys: readonly string[]): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>()
    if (keys.length === 0) return out
    const rows = await this.#db.q
      .selectFrom('node as n')
      .innerJoin('content_version as cv', 'cv.node_id', 'n.id')
      .leftJoin('user_account as u', 'u.id', 'cv.user_id')
      .select(['n.unique_id', 'u.user_name'])
      .where(
        'n.unique_id',
        'in',
        keys.map((key) => normaliseUuid(key)),
      )
      .where((eb) =>
        eb(
          'cv.id',
          '=',
          eb
            .selectFrom('content_version as latest')
            .innerJoin('document_version as dv', 'dv.id', 'latest.id')
            .select((e) => e.fn.max('latest.id').as('id'))
            .whereRef('latest.node_id', '=', 'n.id'),
        ),
      )
      .execute()
    for (const row of rows)
      out.set(normaliseUuid(String(row.unique_id)), row.user_name ? String(row.user_name) : null)
    return out
  }

  /** Each node's name in a language, by id: for the paths of names an answer carries. */
  async names(ids: readonly number[], culture: string | null = null): Promise<Map<number, string>> {
    const languages = await this.#languages(culture)
    const named = languages ? listedNameOf(languages) : nameOf
    const wanted = [...new Set(ids.filter((id) => id > 0))]
    const out = new Map<number, string>()
    for (let at = 0; at < wanted.length; at += 500) {
      const slice = wanted.slice(at, at + 500)
      const rows = await (
        this.#db.q.selectFrom('node as n') as unknown as SelectQueryBuilder<
          CoreTables & Listed,
          Aliases,
          object
        >
      )
        .$if(Boolean(languages), (q) =>
          q
            .innerJoin('content as c', 'c.node_id', 'n.id')
            .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id'),
        )
        .$call((q) => this.#named(q, languages))
        .leftJoin('content_version as head', (join) =>
          join
            .onRef('head.node_id', '=', 'n.id')
            .on('head.current', '=', this.#db.dialect.boolValue(true)),
        )
        .select((eb) => ['n.id', named(eb).as('name')])
        .where('n.id', 'in', slice)
        .execute()
      for (const row of rows) out.set(Number(row.id), String(row.name ?? ''))
    }
    return out
  }
}
