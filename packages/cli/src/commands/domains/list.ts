import { DomainRepository, NodeRepository } from '@crombolo/data'
import {
  bootstrapDatabase,
  DOMAINS_TS_FILE,
  resolveDomainNode,
  resolvePlaceholders,
} from '@crombolo/server'
import { reachOf } from '@crombolo/server/content-commands'
import { BaseCommand } from '../../base.ts'
import { signedInPerson } from '../../support/acting.ts'
import { readDeclarations } from '../../support/domains.ts'
import { siteConfig } from '../../support/site.ts'

export default class DomainsList extends BaseCommand {
  static override summary = 'the hostnames domains.ts declares, and what is bound here'
  static override access = 'site' as const
  static override section = 'pages' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      {
        name: 'file',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'node', type: 'string' },
            { name: 'host', type: 'string' },
            { name: 'resolved', type: 'string' },
            { name: 'missing', type: 'array', items: { type: 'string' } },
            { name: 'culture', type: 'string', nullable: true },
          ],
        },
      },
      {
        name: 'bound',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'node', type: 'string' },
            { name: 'host', type: 'string' },
            { name: 'culture', type: 'string', nullable: true },
          ],
        },
      },
      {
        name: 'hidden',
        type: 'integer',
        description: 'how many more pages have host names, which you may not open',
      },
    ],
  } as const

  async run() {
    await this.parse(this.ctor)
    const config = await siteConfig()
    const { read, declarations } = readDeclarations(this, config)
    const { db } = await bootstrapDatabase(config)
    try {
      if (!read) this.say(`No ${DOMAINS_TS_FILE}; nothing is deployed from a file here.`)
      const reach = reachOf(db, signedInPerson())
      const hidden = new Set<number | string>()
      const theirs: typeof declarations = []
      for (const declaration of declarations) {
        const { node } = declaration
        const found = await resolveDomainNode(db, node)
        if (found.ok ? await reach.holds(found.node) : !signedInPerson()) theirs.push(declaration)
        else hidden.add(found.ok ? found.node.id : node)
      }
      const file = theirs.map((declaration) => {
        const resolved = resolvePlaceholders(declaration.host)
        // What the file says, and what it comes to here, which is the whole
        // point of a placeholder and the first thing to check when one is wrong.
        const note =
          resolved.missing.length > 0
            ? `  (${resolved.missing.join(', ')} not set here)`
            : resolved.value !== declaration.host
              ? ` → ${resolved.value}`
              : ''
        this.say(
          `  file     ${declaration.node.padEnd(24)} ${declaration.host}${note}${declaration.culture ? `  ${declaration.culture}` : ''}`,
        )
        return {
          node: declaration.node,
          host: declaration.host,
          resolved: resolved.value,
          missing: resolved.missing,
          culture: declaration.culture ?? null,
        }
      })
      // What the database actually answers on, which is the thing a person is
      // usually asking about when a hostname is not working.
      const nodes = new NodeRepository(db)
      const bound = []
      for (const row of await new DomainRepository(db).all()) {
        const page = await nodes.byId(row.nodeId)
        if (page ? !(await reach.holds(page)) : signedInPerson()) {
          hidden.add(row.nodeId)
          continue
        }
        const node = page?.text ?? String(row.nodeId)
        this.say(
          `  bound    ${node.padEnd(24)} ${row.domainName}${row.isoCode ? `  ${row.isoCode}` : ''}`,
        )
        bound.push({ node, host: row.domainName, culture: row.isoCode ?? null })
      }
      if (hidden.size > 0)
        this.say(
          hidden.size === 1
            ? '\n  1 more page you may not open has host names.'
            : `\n  ${hidden.size} more pages you may not open have host names.`,
        )
      return { file, bound, hidden: hidden.size }
    } finally {
      await db.close()
    }
  }
}
