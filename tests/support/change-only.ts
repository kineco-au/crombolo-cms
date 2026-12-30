/** Changes with no workspace (story 1148) on the site of `waiting-workspaces.ts`: made here in one step, and staged. */
import { type Workspace, WorkspaceRepository } from '@crombolo/data'
import type { Harness } from './harness.ts'
import type { Site } from './waiting-workspaces.ts'

export type Pages = ReadonlyArray<readonly [string, string]>

/** Done by `who` in one step: each page's text changed. Its key. */
export async function inOne(
  s: Site,
  name: string,
  pages: Pages,
  who: Harness = s.people.editor,
): Promise<string> {
  const { change } = await s.admin.server.inOneStep(
    { name, owner: { key: await s.keyOf(who), name: 'Editor' } },
    async (workspace: Workspace) => {
      for (const [page, text] of pages) await s.ok(await s.edit(page, text, workspace.key, who))
    },
  )
  if (!change) throw new Error('Nothing was changed.')
  return change.key
}

/** A change staged from another site, as a server of any release writes it. */
export async function staged(s: Site, name: string, pages: Pages, key = name): Promise<string> {
  const workspace = await s.workspace(
    name,
    pages.map(([page, text]) => [page, text]),
  )
  const repo = new WorkspaceRepository(s.db)
  const { id } = (await repo.byKey(workspace)) as Workspace
  await repo.setStaged(id, [{ key: `change-${key}`, name }])
  return workspace
}
