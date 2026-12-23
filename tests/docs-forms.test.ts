/**
 * Story 753: the examples in docs/forms.md, written into a site as each block names its file, with
 * the few files they import beside them, type-checked as a site would be and checked as
 * `crombolo components check` does.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'

const GUIDE = readFileSync(join(ROOT, 'docs', 'forms.md'), 'utf8')
const SCHEMA = '@crombolo/crombolo/schema'

/** What the examples import and do not show. */
const BESIDE = {
  'components/content-types/contactDetails.type.ts': `import { composition, textstring } from '${SCHEMA}'

export const contactDetails = composition({
  name: 'Contact details',
  properties: { phone: { type: textstring, name: 'Phone' } },
})
`,
  'components/lib/tables.ts':
    'export const hold = async (name: string, guests: number) => name !== "" && guests < 13\n',
  'components/content-types/callbackRequest.type.ts': `import { formType, textstring } from '${SCHEMA}'

export const callbackRequest = formType({
  name: 'Callback request',
  properties: { phone: { type: textstring, name: 'Phone', mandatory: true } },
})
`,
  'components/content-types/tradeApplication.type.ts': `import { email, formType, textstring } from '${SCHEMA}'

export const tradeApplication = formType({
  name: 'Trade application',
  requiresApproval: true,
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true },
    email: { type: email, name: 'Email', mandatory: true },
  },
})
`,
  'components/content-types/enquiry.type.ts': `import { email, formType, textstring } from '${SCHEMA}'

export const enquiry = formType({
  name: 'Enquiry',
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true },
    email: { type: email, name: 'Email', mandatory: true },
  },
})
`,
  'components/content-types/lead.type.ts': `import { pageType, textstring } from '${SCHEMA}'

export const lead = pageType({
  name: 'Lead',
  allowAtRoot: true,
  properties: {
    name: { type: textstring, name: 'Name' },
    email: { type: textstring, name: 'Email' },
  },
})
`,
  'components/content-types/lead.tsx': 'export default () => <main />\n',
  'components/content-types/contactMessage.type.ts': `import { email, formType } from '${SCHEMA}'

export const contactMessage = formType({
  name: 'Contact message',
  properties: { email: { type: email, name: 'Email', mandatory: true } },
})
`,
  'components/actions/messages.ts': `import { formAction } from '@crombolo/crombolo/server'
import { contactMessage } from '../content-types/contactMessage.type.ts'

export const send = formAction(contactMessage, (entry) => entry.accept())
`,
}

/** Each fenced block whose first line names its file. */
function examples(): Map<string, string> {
  const files = new Map<string, string>()
  for (const [, text] of GUIDE.matchAll(/^```tsx?\n([\s\S]*?)^```/gm)) {
    const named = /^\/\/ (components\/\S+)/.exec(text as string)
    if (named) files.set(named[1] as string, text as string)
  }
  return files
}

let site: LocalSite

beforeAll(async () => {
  site = localSite('docs-forms')
  const own = (await Bun.file(join(ROOT, 'apps/site/tsconfig.json')).json()) as {
    compilerOptions: Record<string, unknown>
  }
  writeFileSync(
    join(site.dir, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: own.compilerOptions, include: ['components', 'schema'] }),
  )
  for (const [file, text] of [
    ...Object.entries(BESIDE),
    ...examples(),
    ['package.json', '{ "name": "site", "type": "module" }\n'] as const,
  ]) {
    mkdirSync(dirname(join(site.dir, file)), { recursive: true })
    writeFileSync(join(site.dir, file), text)
  }
})
afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

describe('docs/forms.md', () => {
  test('has the files it names', () => {
    expect([...examples().keys()].sort()).toEqual([
      'components/actions/bookings.ts',
      'components/actions/callback.ts',
      'components/actions/enquiries.ts',
      'components/actions/leads.ts',
      'components/actions/trade.ts',
      'components/content-types/formBlock.tsx',
      'components/content-types/formBlock.type.ts',
      'components/content-types/tableBooking.type.ts',
      'components/forms/contact.tsx',
      'components/forms/tableBookings.tsx',
    ])
  })

  test('its definitions are valid, and its components compile and type-check', () => {
    const types = cli(site, ['types', 'check', '--static'])
    expect(types.code, types.out + types.err).toBe(0)
    const components = cli(site, ['components', 'check'])
    expect(components.code, components.out + components.err).toBe(0)
  }, 120_000)

  test('its forms are read as it says', () => {
    const shown = cli(site, ['forms', 'show', 'tableBookings'])
    expect(shown.code, shown.err).toBe(0)
    expect(shown.out).toContain('sent to the action bookings.book')
    expect(cli(site, ['forms', 'show', 'contact']).out).toContain(
      'takes from its page: button, recipients',
    )
  }, 60_000)
})
