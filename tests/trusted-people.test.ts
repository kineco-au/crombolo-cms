/** What is for trusted people only, by the same words everywhere it is said (story 853). */
import { describe, expect, test } from 'bun:test'
import {
  areaName,
  LISTED_PERMISSION_NAMES,
  SECTION_NAMES,
  trustedAreasOf,
  trustedLine,
} from '@crombolo/core'
import { AREAS } from '../packages/backoffice-host/plugin/group-editor-words.js'
import { type TrustRuleView, trustedLines } from '../packages/cli/src/remote/trust.ts'

type Area = { section?: string; kind?: string; label: string; line: string; trusted?: string }
const areas = AREAS as Area[]
const SEVEN = ['Settings', 'Code', 'Form entries', 'Members', 'Custom tables', 'Releases', 'Users']

describe('for trusted people only', () => {
  test('the back office marks the seven, and says of each what the command line does', () => {
    expect(
      areas
        .filter((area) => area.trusted)
        .map((area) => area.label)
        .sort(),
    ).toEqual([...SEVEN].sort())
    for (const { section, label, trusted } of areas) {
      if (!section) continue
      const named = SECTION_NAMES.find(({ name }) => name === areaName(section))
      expect([label, named?.trusted]).toEqual([label, trusted])
    }
    const entries = LISTED_PERMISSION_NAMES.filter(({ area }) => area === 'form-entries')
    const words = areas.find(({ kind }) => kind === 'forms')?.trusted
    expect(entries.map((p) => p.trusted)).toEqual([words, words, words])
    expect(LISTED_PERMISSION_NAMES.filter((p) => p.trusted)).toEqual(entries)
  })

  test('Insights and Settings are described alike in both', () => {
    for (const name of ['insights', 'settings']) {
      const line = areas.find(({ section }) => section && areaName(section) === name)?.line
      expect(`${SECTION_NAMES.find((s) => s.name === name)?.says}.`).toBe(line as string)
    }
  })

  test('a group is told by each of the seven it holds, by any name or permission of theirs', () => {
    for (const area of areas) {
      const group = {
        sections: area.section ? [area.section] : [],
        permissions: area.kind ? ['Crombolo.FormEntry.Read'] : [],
      }
      expect([area.label, trustedAreasOf(group)]).toEqual([
        area.label,
        area.trusted ? [area.label] : [],
      ])
    }
    expect(
      trustedAreasOf({
        sections: ['users', 'code', 'site', 'Acme.Section.Reports', 'settings'],
        permissions: ['Umb.Document.Read', 'Crombolo.FormEntry.Manage'],
      }),
    ).toEqual(['Settings', 'Code', 'Form entries', 'Users'])
  })

  test('the lines the command line says', () => {
    expect(trustedLine('What they write runs on the server.')).toBe(
      'Trusted people only: what they write runs on the server.',
    )
    const rule = (trusted?: TrustRuleView['trusted']) =>
      trustedLines({ trusted } as unknown as TrustRuleView)
    expect(rule([{ group: 'deploys', areas: ['Settings', 'Code'] }])).toEqual([
      'deploys has Settings and Code, which are for trusted people only.',
    ])
    expect(
      rule([
        { group: 'a', areas: ['Users'] },
        { group: 'b', areas: ['Settings', 'Code', 'Users'] },
      ]),
    ).toEqual([
      'a has Users, which is for trusted people only.',
      'b has Settings, Code and Users, which are for trusted people only.',
    ])
    expect(rule()).toEqual([])
  })
})
