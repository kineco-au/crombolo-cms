/** An import into a site that has content: staged as a change and published, as `crombolo site deploy` does. */
import { importStager } from '@crombolo/cli'
import { installBundleContent } from '@crombolo/server'
import type { Harness } from './harness.ts'

type Install = Parameters<typeof installBundleContent>

/** `installBundleContent` on the site of `h`, what it brings live once this returns. */
export async function importPublished(
  { server }: Pick<Harness, 'server'>,
  input: Omit<Install[2], 'stage'>,
  vouch?: Install[3],
): ReturnType<typeof installBundleContent> {
  const stager = importStager(server.config, { server, publishes: true })
  const result = await installBundleContent(
    server.db,
    server.config,
    { ...input, stage: stager.stage },
    vouch,
  )
  if (result.staged && !result.staged.publishedToMain)
    throw new Error(`The import was not published: ${JSON.stringify(result.staged)}`)
  await server.poll()
  return result
}
