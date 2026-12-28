/** Story 940: what a test leaves behind is looked at as `crombolo content check` looks at a site. */
import { damageOf } from '@crombolo/server/content-commands'
import type { Harness } from './harness.ts'

/** Fails with each finding in words. `but` takes away what the test does on purpose. */
export async function expectUndamaged(
  { server }: Pick<Harness, 'server'>,
  but: (finding: Awaited<ReturnType<typeof damageOf>>['findings'][number]) => boolean = () => false,
): Promise<void> {
  const { findings } = await damageOf(server.db, server.config)
  const left = findings.filter((finding) => !but(finding))
  if (left.length === 0) return
  throw new Error(
    [
      'The site is left damaged:',
      ...left.map(
        ({ kind, item, culture, workspace, problem }) =>
          `  ${kind}: ${item.type} "${item.name}" (${item.key})${culture ? ` in ${culture}` : ''}${workspace ? ` in the workspace "${workspace.name}"` : ''}: ${problem}`,
      ),
    ].join('\n'),
  )
}
