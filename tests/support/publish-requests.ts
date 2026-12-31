/** Workspaces asked to be published (story 1138), on the site of `waiting-workspaces.ts`. */
import { UserGroupRepository } from '@crombolo/data'
import { type Harness, V1 } from './harness.ts'
import { API, type Site, WORKSPACES } from './waiting-workspaces.ts'

export interface Asked {
  by: { key: string; name: string }
  at: string
  note: string | null
  groups: string[]
  publishAt: string | null
  mayWithdraw: boolean
  mayPublish: boolean
  mayDecline: boolean
  refusals: string[]
}

export interface AskedView {
  name: string
  state: string
  sent: boolean
  mayAsk?: boolean
  asks?: Asked
  goLive?: { at: string; by: { key: string; name: string } }
  until?: string
}

export interface InboxItem {
  kind: string
  key: string
  state: string
  workspace?: { key: string; name: string }
  by?: { key: string; name: string }
  does?: string
  note?: string | null
  outcome?: string
  goLiveAt?: string | null
}

type Group = NonNullable<Awaited<ReturnType<UserGroupRepository['byAlias']>>>

/** A group as another is, but for its name and what `change` says. */
export async function groupLike(
  s: Site,
  like: string,
  name: string,
  change: Partial<Group> = {},
): Promise<Group> {
  const groups = new UserGroupRepository(s.db)
  const from = (await groups.byAlias(like)) as Group
  const alias = name.toLowerCase().replaceAll(' ', '')
  await groups.save({ ...from, key: crypto.randomUUID(), alias, name, ...change })
  return (await groups.byAlias(alias)) as Group
}

/** A workspace of `who`'s, the writer's by default, with each page changed in it. */
export async function theirs(
  s: Site,
  name: string,
  pages: ReadonlyArray<readonly [string, string]>,
  who: Harness = s.people.writer,
): Promise<string> {
  const made = await s.ok(await s.call(who, 'POST', WORKSPACES, { name }), 201)
  const { key } = (await made.json()) as { key: string }
  for (const [page, text] of pages) await s.ok(await s.edit(page, text, key, who))
  return key
}

export const askedView = (key: string, who: Harness) => who.json<AskedView>(`${WORKSPACES}/${key}`)

export const groupsFor = async (key: string, who: Harness) =>
  (
    await who.json<{ groups: Array<{ key: string; name: string; chosen: boolean }> }>(
      `${WORKSPACES}/${key}/request-publish`,
    )
  ).groups

export const askTo = (s: Site, key: string, who: Harness, body: Record<string, unknown> = {}) =>
  s.call(who, 'POST', `${WORKSPACES}/${key}/request-publish`, body)

export const withdrawAsk = (s: Site, key: string, who: Harness) =>
  s.call(who, 'POST', `${WORKSPACES}/${key}/withdraw`)

export const declineAsk = (s: Site, key: string, who: Harness, note?: string) =>
  s.call(who, 'POST', `${WORKSPACES}/${key}/decline`, note === undefined ? {} : { note })

export const requestsIn = async (who: Harness, show = 'you') =>
  (await who.json<{ items: InboxItem[] }>(`${API}/inbox?show=${show}`)).items.filter(
    (item) => item.kind === 'request',
  )

/** A page of no covered type made in a workspace. */
export async function madeIn(s: Site, workspace: string, name: string, who: Harness) {
  const type = await s.db.q
    .selectFrom('content_type as t')
    .innerJoin('node as n', 'n.id', 't.node_id')
    .select('n.unique_id')
    .where('t.alias', '=', 'note')
    .where('t.workspace_id', 'is', null)
    .executeTakeFirstOrThrow()
  const answer = await s.call(
    who,
    'POST',
    `${V1}/document`,
    {
      documentType: { id: type.unique_id },
      parent: null,
      values: [{ alias: 'body', culture: null, segment: null, value: `${name} first` }],
      variants: [{ culture: null, segment: null, name }],
    },
    workspace,
  )
  return (await s.ok(answer, 201)).headers.get('umb-generated-resource') as string
}
