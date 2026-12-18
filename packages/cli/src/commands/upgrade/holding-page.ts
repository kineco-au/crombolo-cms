import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

interface Collected {
  fallback: string | null
  bytes: number
  pages: Array<{
    document: string
    host: string | null
    culture: string | null
    url: string
    bytes: number
    html?: string
    files: Array<{ path: string; type: string; bytes: number; data?: string }>
    left: Array<{ url: string; why: string }>
  }>
}

const size = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** Story 636: the holding pages an upgrade would collect, before it runs. */
export default class UpgradeHoldingPage extends BaseCommand {
  static override summary =
    'collect the pages shown while the site is upgraded, and say what they hold'
  static override description = [
    'Collects each holding page (`seo set holdingPage`) as a server on the last release would before an upgrade: rendered, with the stylesheets, fonts, scripts and pictures it uses on this site. Lists each with its size and what was left out.',
    '--to writes each copy to a folder, one per page, to open before upgrading.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> upgrade holding-page',
    '<%= config.bin %> upgrade holding-page --to holding-copy',
  ]
  static override flags = {
    ...profileFlags,
    to: Flags.string({ summary: 'write each copy to this folder', helpValue: '<folder>' }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'fallback', type: 'string', nullable: true },
      { name: 'bytes', type: 'number' },
      {
        name: 'pages',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'document', type: 'string' },
            { name: 'host', type: 'string', nullable: true },
            { name: 'culture', type: 'string', nullable: true },
            { name: 'url', type: 'string' },
            { name: 'bytes', type: 'number' },
            { name: 'files', type: 'array', items: { type: 'object' } },
            { name: 'left', type: 'array', items: { type: 'object' } },
          ],
        },
      },
      { name: 'written', type: 'string', nullable: true },
    ],
    errors: ['refused', 'auth'],
  } as const

  async run() {
    const { flags } = await this.parse(UpgradeHoldingPage)
    // Loaded as the command runs, so declaring it loads no site package.
    const { workSite } = await import('../../support/work-site.ts')
    const site = await workSite(flags)
    try {
      if (!site.offers('holding-pages'))
        throw new CliError(
          'refused',
          'This site needs a newer crombolo to collect its holding page.',
          {
            hint: `${site.site} has to be upgraded first.`,
          },
        )
      const where = site.where()
      this.say(`  ${where}`)
      const collected = await site.json<Collected>(
        'GET',
        `holding-pages${flags.to ? '?files' : ''}`,
      )
      if (collected.fallback) this.say(`  The built-in page would be shown: ${collected.fallback}.`)
      for (const page of collected.pages) {
        const scope = [page.host, page.culture].filter(Boolean).join(', ') || 'anywhere'
        this.say(`  ${scope}: ${page.url}  ${size(page.bytes)}, ${page.files.length} file(s)`)
        for (const left of page.left) this.say(`    left out ${left.url}: ${left.why}`)
      }
      if (collected.pages.length > 0) this.say(`  ${size(collected.bytes)} in all`)
      let written: string | null = null
      if (flags.to) {
        written = resolve(flags.to)
        collected.pages.forEach((page, index) => {
          const folder = join(
            written as string,
            `${index + 1}-${page.host ?? 'any'}${page.culture ? `-${page.culture}` : ''}`,
          )
          mkdirSync(folder, { recursive: true })
          writeFileSync(join(folder, 'index.html'), page.html ?? '')
          for (const file of page.files) {
            const target = join(folder, file.path.split('?')[0]?.replace(/^\/+/, '') ?? '')
            if (!target.startsWith(folder)) continue
            mkdirSync(dirname(target), { recursive: true })
            writeFileSync(target, Buffer.from(file.data ?? '', 'base64'))
          }
        })
        this.say(`  written to ${written}`)
      }
      return {
        where,
        fallback: collected.fallback,
        bytes: collected.bytes,
        pages: collected.pages.map(({ html: _html, ...page }) => ({
          ...page,
          files: page.files.map(({ data: _data, ...file }) => file),
        })),
        written,
      }
    } finally {
      await site.close()
    }
  }
}
