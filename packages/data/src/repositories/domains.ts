/**
 * Culture and hostnames (Umbraco's `umbracoDomain`): hostnames that make a
 * document a site root, each with a culture, plus an optional wildcard that only
 * sets the culture of a branch. The wildcard is stored as Umbraco stores it, a
 * row named `*<node id>`.
 */
import type { Db } from '../database.ts'

export interface DomainAssignment {
  defaultIsoCode: string | null
  domains: Array<{ domainName: string; isoCode: string }>
}

export interface DomainRow {
  nodeId: number
  domainName: string
  isoCode: string | null
  isWildcard: boolean
  sortOrder: number
}

/** A hostname as a change keeps it of a page it deletes (story 931); null is the page's own language. */
export interface KeptDomain {
  name: string | null
  isoCode: string | null
}

export type SetDomainsResult =
  | { status: 'ok' }
  | { status: 'invalidLanguage'; isoCode: string }
  | { status: 'invalidName'; domainName: string }
  | { status: 'conflict'; domainName: string }

/** `https://Example.com/en/` → `example.com/en`; what matching and uniqueness compare. */
export function normaliseDomainName(name: string): string {
  return name
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/+$/, '')
    .toLowerCase()
}

/** A hostname with an optional path, or a path alone, which answers on any hostname. */
const VALID_DOMAIN = /^(?:[a-z0-9.-]+(:\d+)?(\/[a-z0-9._~%-]+)*|(\/[a-z0-9._~%-]+)+)$/i

export class DomainRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  async all(): Promise<DomainRow[]> {
    const rows = await this.#db.q
      .selectFrom('domain as d')
      .leftJoin('language as l', 'l.id', 'd.language_id')
      .select(['d.node_id', 'd.domain_name', 'd.sort_order', 'l.iso_code'])
      .orderBy('d.node_id')
      .orderBy('d.sort_order')
      .orderBy('d.id')
      .execute()
    return rows.map((row) => ({
      nodeId: Number(row.node_id),
      domainName: String(row.domain_name),
      isoCode: (row.iso_code as string | null) ?? null,
      isWildcard: String(row.domain_name).startsWith('*'),
      sortOrder: Number(row.sort_order),
    }))
  }

  async forNode(nodeId: number): Promise<DomainAssignment> {
    const rows = (await this.all()).filter((row) => row.nodeId === nodeId)
    return {
      defaultIsoCode: rows.find((row) => row.isWildcard)?.isoCode ?? null,
      domains: rows
        .filter((row) => !row.isWildcard)
        .map((row) => ({ domainName: row.domainName, isoCode: row.isoCode ?? '' })),
    }
  }

  /** Story 931: what each of these nodes has, by its id; one with none is absent. */
  async keptOf(nodeIds: readonly number[]): Promise<Map<number, KeptDomain[]>> {
    const asked = new Set(nodeIds)
    const out = new Map<number, KeptDomain[]>()
    for (const row of await this.all())
      if (asked.has(row.nodeId))
        out.set(row.nodeId, [
          ...(out.get(row.nodeId) ?? []),
          { name: row.isWildcard ? null : row.domainName, isoCode: row.isoCode },
        ])
    return out
  }

  /** Story 931: those of these hostnames another page has, or whose language is gone, and which. */
  async cannotHave(domains: readonly KeptDomain[]): Promise<Map<KeptDomain, 'taken' | 'language'>> {
    if (domains.length === 0) return new Map()
    const taken = new Set((await this.all()).map((row) => row.domainName))
    const languages = new Set(
      (await this.#db.q.selectFrom('language').select('iso_code').execute()).map((l) =>
        String(l.iso_code).toLowerCase(),
      ),
    )
    const why = ({ name, isoCode }: KeptDomain) => {
      if (name !== null && taken.has(name)) return 'taken'
      return isoCode !== null && !languages.has(isoCode.toLowerCase()) ? 'language' : undefined
    }
    return new Map(
      domains.flatMap((domain) => {
        const cannot = why(domain)
        return cannot ? [[domain, cannot] as const] : []
      }),
    )
  }

  /** Story 931: gives a page made again what it had, but for what it can't have. */
  async putBack(nodeId: number, domains: readonly KeptDomain[]): Promise<void> {
    const cannot = await this.cannotHave(domains)
    const languages = await this.#db.q.selectFrom('language').select(['id', 'iso_code']).execute()
    let order = 0
    for (const domain of domains) {
      if (cannot.has(domain)) continue
      const { name, isoCode } = domain
      const language = languages.find(
        (l) => String(l.iso_code).toLowerCase() === isoCode?.toLowerCase(),
      )
      await this.#db.q
        .insertInto('domain')
        .values({
          node_id: nodeId,
          language_id: language?.id ?? null,
          domain_name: name ?? `*${nodeId}`,
          sort_order: name === null ? 0 : order++,
        })
        .execute()
    }
  }

  /** Replaces a node's domains. Names are unique across the site, and each culture must exist. */
  async setForNode(nodeId: number, assignment: DomainAssignment): Promise<SetDomainsResult> {
    const languages = await this.#db.q.selectFrom('language').select(['id', 'iso_code']).execute()
    const languageId = (iso: string) =>
      languages.find((l) => String(l.iso_code).toLowerCase() === iso.toLowerCase())?.id
    if (assignment.defaultIsoCode && languageId(assignment.defaultIsoCode) === undefined)
      return { status: 'invalidLanguage', isoCode: assignment.defaultIsoCode }
    const names: string[] = []
    for (const domain of assignment.domains) {
      if (languageId(domain.isoCode) === undefined)
        return { status: 'invalidLanguage', isoCode: domain.isoCode }
      const name = normaliseDomainName(domain.domainName)
      if (!VALID_DOMAIN.test(name)) return { status: 'invalidName', domainName: domain.domainName }
      if (names.includes(name)) return { status: 'conflict', domainName: domain.domainName }
      names.push(name)
    }
    const taken = (await this.all()).filter(
      (row) => !row.isWildcard && row.nodeId !== nodeId && names.includes(row.domainName),
    )
    if (taken[0]) return { status: 'conflict', domainName: taken[0].domainName }

    await this.#db.transaction(async (tx) => {
      await tx.q.deleteFrom('domain').where('node_id', '=', nodeId).execute()
      if (assignment.defaultIsoCode)
        await tx.q
          .insertInto('domain')
          .values({
            node_id: nodeId,
            language_id: languageId(assignment.defaultIsoCode),
            domain_name: `*${nodeId}`,
            sort_order: 0,
          })
          .execute()
      for (const [index, domain] of assignment.domains.entries())
        await tx.q
          .insertInto('domain')
          .values({
            node_id: nodeId,
            language_id: languageId(domain.isoCode),
            domain_name: names[index] as string,
            sort_order: index,
          })
          .execute()
    })
    return { status: 'ok' }
  }
}
