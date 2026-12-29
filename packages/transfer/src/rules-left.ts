/** Story 978: who may see what is here, where a file that carries it doesn't say. */
import { normaliseUuid } from '@crombolo/core'
import {
  type Db,
  inChunks,
  MediaAccessRepository,
  NodeRepository,
  PublicAccessRepository,
} from '@crombolo/data'
import type { BundleNode } from './model.ts'

/** A page or media item an import leaves for the people it is for here. */
export interface RuleLeft {
  key: string
  kind: 'document' | 'media'
  name: string
}

/** What a file says of an item, for the rules it leaves to be named. */
export type SaidAccess = Pick<RuleLeft, 'key' | 'kind'> & { name?: string }

/** The pages and media items a file carries without saying who may see them. Pure. */
export const saysNoRule = (nodes: readonly BundleNode[]): SaidAccess[] =>
  nodes.flatMap(({ key, kind, access, mediaAccess, variants }) =>
    (kind === 'document' && !access) ||
    (kind === 'media' && !mediaAccess?.rule && !mediaAccess?.readPolicy)
      ? [{ key, kind, name: variants[0]?.name }]
      : [],
  )

/** Of what a file doesn't say who may see, what is not for everyone here, by name. Read-only. */
export async function rulesLeftBy(db: Db, said: readonly SaidAccess[]): Promise<RuleLeft[]> {
  const pages = await new PublicAccessRepository(db).rulesOf(
    said.flatMap((item) => (item.kind === 'document' ? [item.key] : [])),
  )
  const nodes = new NodeRepository(db, { mainOnly: true })
  const media = new MediaAccessRepository(db)
  const names = new Map<string, string | null>()
  for (const keys of inChunks(pages.keys()))
    for (const row of await nodes.byKeys(keys)) names.set(normaliseUuid(row.key), row.text)
  for (const keys of inChunks(said.flatMap((i) => (i.kind === 'media' ? [i.key] : [])))) {
    const rows = await nodes.byKeys(keys)
    const ids = rows.map((row) => row.id)
    const rules = new Map((await media.ofNodes(ids)).map((rule) => [rule.nodeId, rule]))
    const own = await media.itemsAccess(ids)
    for (const row of rows) {
      const policy = own.get(row.id)?.readPolicy ?? 'inherit'
      if (rules.get(row.id)?.publicRead === false || !['inherit', 'public'].includes(policy))
        names.set(normaliseUuid(row.key), row.text)
    }
  }
  return said
    .flatMap(({ key, kind, name }) => {
      const at = normaliseUuid(key)
      return names.has(at) ? [{ key: at, kind, name: name ?? names.get(at) ?? at }] : []
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key))
}

/** How one is named to a person. Pure. */
export const ruleLeftWords = ({ name }: Pick<RuleLeft, 'name'>): string =>
  `"${name}" stays for the people it is for here, as the file doesn't say who may see it.`
