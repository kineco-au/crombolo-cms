/**
 * Story 091: the forms designer's handler operations, which are pure, and the
 * file what they produce writes to.
 */
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadSchemaDirectory, setupText } from '@crombolo/schema'
import {
  addHandler,
  BUILT_IN_HANDLER_SETTINGS,
  describeProblemPath,
  handlerSettings,
  removeHandler,
  setHandlerName,
  setHandlerSetting,
  setHandlerTrigger,
  setHandlerType,
  switchValue,
  uniqueHandlerName,
} from '../packages/backoffice-host/plugin/forms-handlers.js'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const base = () => ({
  alias: 'contactUs',
  name: 'Contact us',
  storeEntries: true,
  requiresApproval: false,
  honeypot: true,
  pages: [
    {
      groups: [
        {
          columns: 1,
          fields: [
            {
              alias: 'email',
              type: 'email',
              caption: 'Email',
              mandatory: false,
              sensitive: false,
              values: [],
              accept: [],
            },
          ],
        },
      ],
    },
  ],
  handlers: [] as {
    key?: string
    type: string
    name: string
    on: string
    settings: Record<string, unknown>
  }[],
})

describe('the handler operations', () => {
  test('adding names each handler uniquely, and leaves the form it was given alone', () => {
    const empty = base()
    const one = addHandler(empty, 'sendEmail', 'Send an e-mail')
    const two = addHandler(one, 'sendEmail', 'Send an e-mail')
    expect(empty.handlers).toEqual([])
    expect(two.handlers.map((handler: { name: string }) => handler.name)).toEqual([
      'Send an e-mail',
      'Send an e-mail 2',
    ])
    expect(two.handlers[0]).toMatchObject({ type: 'sendEmail', on: 'submit', settings: {} })
    expect(uniqueHandlerName(two, 'send an e-mail')).toBe('send an e-mail 3')
  })

  test('a setting is written, and an empty one removed', () => {
    let form = addHandler(base(), 'sendEmail', 'Tell the team')
    form = setHandlerSetting(form, 0, 'to', 'team@example.com')
    form = setHandlerSetting(form, 0, 'template', 'emails/receipt')
    form = setHandlerSetting(form, 0, 'template', '')
    form = setHandlerSetting(form, 0, 'include-sensitive', true)
    expect(form.handlers[0]?.settings).toEqual({
      to: 'team@example.com',
      'include-sensitive': true,
    })
  })

  test('a switch writes nothing when it matches its default', () => {
    const offByDefault = { key: 'include-sensitive', kind: 'boolean' }
    const onByDefault = { key: 'include-standard-fields', kind: 'boolean', defaultValue: true }
    expect(switchValue(offByDefault, true)).toBe(true)
    expect(switchValue(offByDefault, false)).toBeUndefined()
    expect(switchValue(onByDefault, true)).toBeUndefined()
    expect(switchValue(onByDefault, false)).toBe(false)
  })

  test('changing the type drops the old settings; name, trigger and removal do what they say', () => {
    let form = addHandler(base(), 'sendEmail', 'Tell the team')
    form = setHandlerSetting(form, 0, 'to', 'team@example.com')
    form = setHandlerType(form, 0, 'sendToUrl')
    expect(form.handlers[0]).toMatchObject({ type: 'sendToUrl', settings: {} })
    form = setHandlerName(form, 0, 'Tell the CRM')
    form = setHandlerTrigger(form, 0, 'approve')
    expect(form.handlers[0]).toMatchObject({ name: 'Tell the CRM', on: 'approve' })
    expect(setHandlerTrigger(form, 0, 'whenever').handlers[0]?.on).toBe('submit')
    expect(removeHandler(form, 0).handlers).toEqual([])
  })

  test('a setting the designer has no field for is kept as the file has it', () => {
    const form = base()
    form.handlers = [
      { type: 'sendEmail', name: 'w', on: 'submit', settings: { to: 'a@b.com', cc: 'c@d.com' } },
    ]
    expect(setHandlerSetting(form, 0, 'subject', 'Hi').handlers[0]?.settings).toEqual({
      to: 'a@b.com',
      cc: 'c@d.com',
      subject: 'Hi',
    })
  })

  test('what Send email offers, and what a bundle type declares', () => {
    expect(BUILT_IN_HANDLER_SETTINGS.sendEmail.map((setting) => setting.key)).toEqual([
      'to',
      'subject',
      'reply-to',
      'template',
      'attach-uploads',
      'include-sensitive',
    ])
    const declared = [{ key: 'list', label: 'List', kind: 'text' }]
    expect(handlerSettings('crmHandoff', { settings: declared })).toBe(declared)
    expect(handlerSettings('crmHandoff', undefined)).toEqual([])
  })

  test('the file a designed handler writes parses back strictly', () => {
    let form = addHandler(base(), 'sendEmail', 'Tell the team')
    for (const [key, value] of [
      ['to', 'team@example.com'],
      ['subject', 'New enquiry from {email}'],
      ['template', 'emails/receipt'],
      ['include-sensitive', true],
    ] as const)
      form = setHandlerSetting(form, 0, key, value)
    const root = mkdtempSync(join(tmpdir(), 'crombolo-handlers-'))
    try {
      const schemaDir = join(root, 'schema')
      const written = setupText(
        join(schemaDir, '..', 'components', 'forms', 'contactUs.form.ts'),
        undefined,
        { kind: 'form', form: form as never },
        { schemaDir },
      )
      expect(written).toContain("template: 'emails/receipt'")
      writeFiles(root, {
        'schema/schema.ts': SCHEMA_TS,
        'components/forms/contactUs.form.ts': written,
      })
      const loaded = loadSchemaDirectory(schemaDir)
      expect(loaded.problems).toEqual([])
      expect(loaded.set.forms?.[0]?.handlers[0]?.settings).toEqual({
        to: 'team@example.com',
        subject: 'New enquiry from {email}',
        template: 'emails/receipt',
        'include-sensitive': true,
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('where a problem is, in words', () => {
  const form = (() => {
    let made = addHandler(base(), 'sendEmail', 'Tell the team')
    made = addHandler(made, 'crmHandoff', 'Hand off')
    return made
  })()
  const types = new Map([['crmHandoff', { settings: [{ key: 'list', label: 'Mailing list' }] }]])

  test('a handler setting is named by the handler and the field the designer shows', () => {
    expect(describeProblemPath(form, 'handler[0].settings.template')).toBe(
      'Tell the team: E-mail design',
    )
    expect(describeProblemPath(form, 'handler[1].settings.list', types)).toBe(
      'Hand off: Mailing list',
    )
    expect(describeProblemPath(form, 'handler[0].settings.body')).toBe(
      'Tell the team: Message text',
    )
    expect(describeProblemPath(form, 'handler[0].name')).toBe('Tell the team: Name')
    expect(describeProblemPath(form, 'handler[0].on')).toBe('Tell the team: When it runs')
    expect(describeProblemPath(form, 'handler[1].settings')).toBe('Hand off')
  })

  test('anything else is left as the server wrote it', () => {
    expect(describeProblemPath(form, 'page.group.field[0].alias')).toBe('page.group.field[0].alias')
    expect(describeProblemPath(form, '')).toBe('')
  })
})
