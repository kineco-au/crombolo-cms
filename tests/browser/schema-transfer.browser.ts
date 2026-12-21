/**
 * Story 342: Settings → Schema, in place of Umbraco's Models Builder. The
 * schema downloads as a zip of its files; an uploaded one waits on the Changes
 * dashboard and applies only from there.
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { writeZip } from '../../packages/server/src/zip.ts'
import { expect, settle, signIn, test } from './fixtures.ts'

/** The throwaway site this run's server was given: the one its other sites are not. */
function siteDir(): string {
  const tmp = join(process.cwd(), 'output')
  const newest = readdirSync(tmp)
    .filter(
      (entry) =>
        entry.startsWith('browser-site-') &&
        existsSync(join(tmp, entry, 'components', 'content-types', 'everyEditor.type.ts')),
    )
    .map((entry) => ({ entry, at: statSync(join(tmp, entry)).mtimeMs }))
    .sort((a, b) => b.at - a.at)[0]?.entry
  if (!newest) throw new Error('no browser site directory')
  return join(tmp, newest)
}

// Story 708: a member type, since a webhook is the environment's own and no import carries one.
const NOTE_TYPE = `import { memberType } from '@crombolo/crombolo/schema'

export const browserSchemaNote = memberType({ name: 'Browser schema note' })
`

test('the Schema card exports, and an upload waits for approval on Changes', async ({ page }) => {
  const target = join(siteDir(), 'schema', 'member-types', 'browserSchemaNote.type.ts')
  await signIn(page)
  await page.goto('/crombolo/section/settings')
  const card = page.locator('crombolo-settings-card[heading="Schema"]')
  await expect(card).toContainText('Import or export the model data types', { timeout: 30_000 })
  await card.click()
  await settle(page)

  const screen = page.locator('crombolo-schema-transfer')
  await expect(screen.getByRole('button', { name: 'Download the schema' })).toBeVisible()
  // Umbraco's own screen is gone, and nothing on this one talks code.
  await expect(page.locator('umb-models-builder-dashboard')).toHaveCount(0)
  await expect(screen).not.toContainText(/TypeScript|C#|Models ?Builder/)

  const download = page.waitForEvent('download')
  await screen.getByRole('button', { name: 'Download the schema' }).click()
  expect((await download).suggestedFilename()).toBe('schema.zip')

  await screen.locator('input[type=file]').setInputFiles({
    name: 'browser-schema-note.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      writeZip([
        {
          path: 'schema/member-types/browserSchemaNote.type.ts',
          bytes: new TextEncoder().encode(NOTE_TYPE),
        },
      ]),
    ),
  })
  await expect(screen.getByRole('status')).toContainText('waiting for approval')
  expect(existsSync(target)).toBe(false)

  await screen.getByRole('link', { name: 'Review it on the Changes dashboard' }).click()
  await settle(page)
  const changes = page.locator('crombolo-changes-dashboard')
  await expect(changes).toContainText('Schema import')
  await expect(changes).toContainText('browserSchemaNote')
  await changes.getByRole('button', { name: 'Apply' }).click()
  await expect(changes).toContainText('The schema import was applied.')
  expect(existsSync(target)).toBe(true)
})
