/** A page or a Library item in English and Danish, its versions and the names each says (stories 917, 921). */
import { expect } from 'bun:test'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { BACKOFFICE, type Harness, V1 } from './harness.ts'
import { EN, languageSite } from './language-site.ts'

export const API = `${BACKOFFICE}/crombolo/api`
export type Names = Record<string, string>
export type Kind = 'document' | 'element'

export async function versionNamesSite(kind: Kind, varies = true) {
  const s = await languageSite({ varies: kind === 'document' && varies, workspaces: true })
  const typeKey = kind === 'document' ? s.typeKey : s.elementKey
  if (kind === 'element' && varies) await s.vary(true, true, typeKey)
  const call = (
    method: string,
    path: string,
    body?: unknown,
    workspace?: string,
    who: Harness = s.h,
  ) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const model = (names: Names | string) => {
    const each = typeof names === 'string' ? [[null, names] as const] : Object.entries(names)
    return {
      values: each.map(([culture]) => ({ alias: 'title', culture, segment: null, value: 'Same' })),
      variants: each.map(([culture, name]) => ({ culture, segment: null, name })),
    }
  }
  const made = await ok(
    await call('POST', `${V1}/${kind}`, {
      documentType: { id: typeKey },
      parent: null,
      ...model(varies ? { [EN]: 'Home' } : 'Home'),
    }),
    201,
  )
  const key = made.headers.get('umb-generated-resource') as string
  const save = async (names: Names | string, workspace?: string, who?: Harness) =>
    ok(await call('PUT', `${V1}/${kind}/${key}`, model(names), workspace, who))
  const repo = () => new DocumentRepository(s.db, { kind, nodeState: s.h.server.schema.nodeState })
  /** Its versions, oldest first: Main's, and a workspace's own. */
  const versions = async (workspace?: string) => {
    const opened = workspace && (await new WorkspaceRepository(s.db).byKey(workspace))
    const here = opened ? repo().inWorkspace(opened.id) : repo()
    return (await here.versionsHere(key))
      .map(({ id }) => String(id))
      .sort((a, b) => Number(a) - Number(b))
  }
  const namesIn = async (version: string, workspace?: string): Promise<Names> => {
    const { variants } = (await (
      await ok(await call('GET', `${V1}/${kind}-version/${version}`, undefined, workspace))
    ).json()) as { variants: Array<{ culture: string | null; name: string }> }
    return Object.fromEntries(variants.map((v) => [v.culture ?? 'all', v.name]))
  }
  const allNames = async (workspace?: string) => {
    const said: Names[] = []
    for (const version of await versions(workspace)) said.push(await namesIn(version, workspace))
    return said
  }
  const now = async (workspace?: string, who?: Harness) => {
    const { variants } = (await (
      await ok(await call('GET', `${V1}/${kind}/${key}`, undefined, workspace, who))
    ).json()) as { variants: Array<{ culture: string; name: string }> }
    return Object.fromEntries(variants.map((v) => [v.culture, v.name]))
  }
  const opened = async (name = 'Spring', who?: Harness) =>
    (
      (await (
        await ok(await call('POST', `${API}/workspaces`, { name }, undefined, who), 201)
      ).json()) as {
        key: string
      }
    ).key
  const publish = async (workspace: string, who?: Harness) =>
    (
      (await (
        await ok(await call('POST', `${API}/workspaces/${workspace}/publish`, {}, undefined, who))
      ).json()) as { changeId: string }
    ).changeId
  return {
    ...s,
    kind,
    key,
    call,
    ok,
    save,
    repo,
    versions,
    namesIn,
    allNames,
    now,
    opened,
    publish,
  }
}
