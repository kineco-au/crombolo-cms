import { siteStatus } from '@crombolo/server'
import { BaseCommand } from '../base.ts'
import { restoreSays, siteConfig } from '../support/site.ts'
import { unopenedField } from '../support/site-flags.ts'

/**
 * What this environment resolved to, and what is wrong with it, without
 * starting it. Read-only by construction — it opens the database rather than
 * bootstrapping it, so asking a production node how it is never migrates it.
 */
export default class Status extends BaseCommand {
  static override summary =
    'what this environment is, and what is wrong with it, without starting it'
  static override description =
    'Exits 20 when something would stop the site working; the problems are in the output. `crombolo site show` says what the site is.'
  static override access = 'site' as const
  static override partlyRestored = true
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      { name: 'site', type: 'object' },
      { name: 'database', type: 'object' },
      { name: 'schema', type: 'object' },
      { name: 'framework', type: 'object' },
      { name: 'bundles', type: 'object' },
      { name: 'content', type: 'object' },
      { name: 'findings', type: 'object' },
      { name: 'email', type: 'object' },
      {
        name: 'attention',
        type: 'array',
        description: "Settings' cards whose feature needs a secret that is not set",
        items: {
          type: 'object',
          fields: [
            { name: 'card', type: 'string' },
            { name: 'area', type: 'string' },
            { name: 'reason', type: 'string' },
          ],
        },
      },
      { name: 'versions', type: 'object' },
      {
        name: 'servers',
        type: 'array',
        description: 'each server seen running lately, and its release',
        items: {
          type: 'object',
          fields: [
            { name: 'nodeId', type: 'string' },
            { name: 'role', type: 'string', nullable: true },
            { name: 'release', type: 'string', nullable: true },
            { name: 'older', type: 'boolean' },
            { name: 'restart', type: 'boolean' },
          ],
        },
      },
      {
        name: 'memory',
        type: 'object',
        description:
          'the memory limit known here, whether a supervisor restarts the site, and how each running server stands against its own limit',
      },
      {
        name: 'after',
        type: 'object',
        description:
          'how many calls of `after()` the running servers have lost since they started (`lost`), and each server that lost any, with when it started (`servers`)',
        fields: [
          { name: 'lost', type: 'integer' },
          {
            name: 'servers',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'nodeId', type: 'string' },
                { name: 'lost', type: 'integer' },
                { name: 'since', type: 'string' },
              ],
            },
          },
        ],
      },
      {
        name: 'backOffice',
        type: 'object',
        nullable: true,
        description:
          'more than one server serving the back office for longer than a deploy takes: which, since when, and the warning; null otherwise',
      },
      { name: 'problems', type: 'array', items: { type: 'string' } },
      {
        name: 'warnings',
        type: 'array',
        items: { type: 'string' },
        description: 'what is worth fixing but stops nothing, never counted as a problem',
      },
      unopenedField,
      {
        name: 'interceptOnLive',
        type: 'object',
        description:
          "whether the config's rule for where to intercept would intercept on the live site (`config`), and each action whose rule would (`actions`), by id",
        fields: [
          { name: 'config', type: 'boolean' },
          { name: 'actions', type: 'array', items: { type: 'string' } },
        ],
      },
    ],
    outcomes: ['problems_found'],
  } as const

  async run() {
    await this.parse(Status)
    const config = await siteConfig({ partlyRestored: true })
    const report = await siteStatus(config)
    const restoring = await restoreSays(config)
    if (restoring) report.problems.unshift(restoring)
    if (report.problems.length > 0) this.outcome = 'problems_found'

    const line = (label: string, value: string) => this.say(`  ${label.padEnd(10)} ${value}`)
    line('site', `${report.site.name}${report.site.dir ? `   ${report.site.dir}` : ''}`)
    line('components', `${report.site.components}   snapshots in ${report.site.componentsCache}`)
    line(
      'database',
      `${report.database.description}   ${
        report.database.reachable
          ? report.database.installed
            ? 'reachable'
            : 'reachable, not installed'
          : 'unreachable'
      }`,
    )
    const files = report.schema.files ?? 'none'
    const database = report.schema.database
      ? `${report.schema.database.version}+${report.schema.database.revision}`
      : 'not installed'
    line(
      'schema',
      `files ${files}  database ${database}   ${
        !report.database.installed
          ? 'nothing applied yet'
          : report.schema.compatibilityMode
            ? 'compatibility mode'
            : report.schema.pending
              ? 'a deploy is pending'
              : 'up to date'
      }`,
    )
    const { pending, ahead = [] } = report.framework
    line(
      'framework',
      ahead.length > 0
        ? // Story 468: a newer release's additions, which this one runs on; rolled back, most likely.
          `ahead by ${ahead.join(', ')}, which only add: this release runs on it as it is`
        : pending.length === 0
          ? 'no migration pending'
          : // The whole list is a wall of names on a fresh database; `upgrade --plan`
            // is where somebody goes when they want them.
            pending.length > 3
            ? `${pending.length} pending (\`crombolo upgrade --plan\` lists them)`
            : `${pending.length} pending: ${pending.join(', ')}`,
    )
    line(
      'content',
      `${report.content.documents} document(s), ${report.content.media} media, ${report.content.elements} element(s)` +
        `${report.content.lastImport ? `; last import ${report.content.lastImport}` : ''}`,
    )
    line(
      'email',
      report.email.available
        ? (report.email.description ?? 'configured')
        : report.email.provider === 'log'
          ? 'console only, nothing is sent'
          : `${report.email.provider ? "not sent, its key can't be opened" : 'none'} — ${report.email.affects.join(', ')} unavailable`,
    )
    line(
      'findings',
      `${report.findings.blocking} blocking, ${report.findings.person} need a person, ` +
        `${report.findings.auto} automatic, ${report.findings.resolved} resolved`,
    )
    line(
      'versions',
      `crombolo ${report.versions.crombolo}${report.versions.backoffice ? `, backoffice ${report.versions.backoffice}` : ''}, bun ${report.versions.bun}`,
    )
    for (const server of report.servers)
      line(
        'server',
        `${server.nodeId}${server.role ? ` (${server.role})` : ''} on ${server.release ?? 'an earlier release'}`,
      )
    const { limitMb, supervised, servers } = report.memory
    if (limitMb !== null || supervised || servers.length > 0)
      line(
        'memory',
        `${limitMb === null ? 'no limit known' : `${limitMb} MB`}, ${supervised ? 'restarted by a supervisor' : 'no supervisor named (CROMBOLO_SUPERVISED)'}`,
      )
    for (const server of servers)
      line('', `${server.nodeId}: ${server.usedMb} of ${server.limitMb} MB in use`)
    for (const { nodeId, lost, since } of report.after.servers)
      line('after()', `${nodeId}: ${lost} lost since it started, ${since}`)
    for (const needed of report.attention) line('settings', `${needed.area}: ${needed.reason}`)
    // Story 623: said, never counted as a problem, so the exit is unchanged.
    if (report.backOffice) this.say(`\n  ⚠ ${report.backOffice.warning}`)
    for (const problem of report.problems) this.say(`\n  ⚠ ${problem}`)
    // Said, never counted as a problem.
    for (const warning of report.warnings) this.say(`\n  ⚠ ${warning}`)
    this.say(
      '\n`crombolo site show` says what the site is: its languages, types, forms and groups.',
    )
    return report
  }
}
