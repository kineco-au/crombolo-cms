/**
 * Story 695: the Upgrades and imports dashboard's import where a workflow covers what it brings, in the
 * words of artboard 31: where it goes, its button, and where it waits after.
 */
import { describe, expect, test } from 'bun:test'
import {
  coveredSays,
  heldSays,
  importButton,
  importWorkspaceName,
  sentSays,
} from '../packages/backoffice-host/plugin/import-sent-words.js'

describe('the import sent for approval (story 695)', () => {
  test('before it: the workspace, or Main when an administrator skips the workflows', () => {
    expect(coveredSays(false)).toBe('The import goes into a workspace and is sent for approval.')
    expect(coveredSays(true)).toBe('Everything is written to Main without approval.')
    expect(importButton(true, false)).toBe('Send for approval')
    expect(importButton(true, true)).toBe('Import')
    expect(importButton(false, false)).toBe('Import')
  })

  test('after it: where it waits, and on which workflows', () => {
    expect(sentSays('Spring launch, 20 Dec', ['Editorial review', 'Legal review'])).toBe(
      'Spring launch, 20 Dec is waiting for Editorial review and Legal review. Main is unchanged until it is approved.',
    )
    expect(sentSays('Spring', ['A', 'B', 'C'])).toContain('waiting for A, B and C.')
    expect(heldSays('Spring')).toBe(
      'Spring holds the import. Main is unchanged until it is published.',
    )
  })

  test('its workspace is named after the import and the day', () => {
    expect(importWorkspaceName('Spring launch', new Date('2026-12-20T12:00:00Z'))).toBe(
      'Spring launch, 20 Dec 2026',
    )
  })
})
