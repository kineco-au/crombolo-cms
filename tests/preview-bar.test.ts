/** Story 582: when the preview's bar folds its apps away, and which of them stays. */
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEVELOPER_TOOLS_APP } from '../packages/backoffice-host/plugin/developer-tools.js'
import { foldFor, staysInBar } from '../packages/backoffice-host/plugin/preview-bar-model.js'
import { PREVIEW_MEMBER_APP } from '../packages/backoffice-host/plugin/preview-member.js'
import { ROOT } from '../scripts/packages.ts'

const OPEN = { folded: false }

describe("the preview's bar", () => {
  test('folds once its apps are wider than their room, and says what they need', () => {
    expect(foldFor(OPEN, { window: 800, room: 600, row: 600 })).toEqual(OPEN)
    expect(foldFor(OPEN, { window: 800, room: 600, row: 640 })).toEqual({
      folded: true,
      needs: 840,
    })
  })

  test('stays folded, whatever its folded row measures, until the window is that wide', () => {
    const folded = { folded: true, needs: 840 }
    expect(foldFor(folded, { window: 839, room: 700, row: 180 })).toEqual(folded)
    expect(foldFor(folded, { window: 840, room: 700, row: 180 })).toEqual(OPEN)
  })

  test('folds again, for longer, where an app grew meanwhile', () => {
    const wide = foldFor({ folded: true, needs: 840 }, { window: 840, room: 700, row: 180 })
    expect(foldFor(wide, { window: 840, room: 640, row: 700 })).toEqual({
      folded: true,
      needs: 900,
    })
  })

  test('keeps Page tools in it, and no other app', () => {
    expect(staysInBar(DEVELOPER_TOOLS_APP)).toBe(true)
    expect(staysInBar(PREVIEW_MEMBER_APP)).toBe(false)
    expect(staysInBar({ meta: { staysInBar: 'yes' } })).toBe(false)
  })

  test('is given its place by the fork, which shows no preview app itself', () => {
    const chunks = join(ROOT, 'packages/backoffice-dist/dist/chunks')
    const bar = readdirSync(chunks)
      .filter((name) => name.startsWith('preview.element-') && name.endsWith('.js'))
      .map((name) => readFileSync(join(chunks, name), 'utf8'))
      .find((source) => source.includes('Preview Mode'))
    expect(bar).toContain('<crombolo-preview-apps></crombolo-preview-apps>')
    expect(bar).not.toContain('<umb-extension-slot type="previewApp">')
  })
})
