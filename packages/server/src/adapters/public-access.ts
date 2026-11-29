/**
 * Public access: protecting a branch by member group or by named member.
 *
 * The stored rules are names, not keys, because that is what a signed-in member
 * carries and what the render path compares against. Reading an entry back
 * therefore resolves each name to the member or group the editor should show —
 * and a name that no longer resolves simply drops out, which is exactly what a
 * renamed group means for the rule.
 */
import type {
  MemberGroupItem,
  MemberItem,
  PublicAccessInput,
  PublicAccessPort,
  PublicAccessResponse,
  PublicAccessStatus,
} from '@crombolo/api-management/domain'
import { ObjectTypes } from '@crombolo/core'
import {
  appendCacheInstruction,
  type Db,
  MemberRepository,
  NodeRepository,
  type PublicAccessEntry,
  PublicAccessRepository,
} from '@crombolo/data'

export interface PublicAccessOptions {
  nodeId?: string
  /** Story 460: the workspace the request is in, whose rules it reads. */
  workspace?: () => number | undefined
  onChange?: () => void | Promise<void>
  /** Story 444: how the names in a rule are found, when another site holds the members. */
  named?: {
    groups(names: readonly string[]): Promise<MemberGroupItem[]>
    members(usernames: readonly string[]): Promise<MemberItem[]>
  }
}

export function createPublicAccessPort(
  db: Db,
  options: PublicAccessOptions = {},
): PublicAccessPort {
  const access = new PublicAccessRepository(db)
  // A page that leaves out what a visitor may not open changes with the rules,
  // so they move the checkpoint, and with it every page's ETag (story 258).
  const changed = async () => {
    await appendCacheInstruction(db, {
      kind: 'content',
      payload: { publicAccess: true },
      by: options.nodeId,
    })
    await options.onChange?.()
  }
  const members = new MemberRepository(db)
  const nodes = new NodeRepository(db)

  const isDocument = async (key: string) => {
    const workspace = options.workspace?.()
    const node = await (workspace === undefined
      ? nodes
      : new NodeRepository(db, { workspace })
    ).byKey(key)
    return (
      node?.objectType === ObjectTypes.Document ||
      (workspace !== undefined &&
        node?.objectType === ObjectTypes.WorkspaceDocument &&
        node.workspaceId === workspace)
    )
  }

  const groupsNamed = async (names: readonly string[]): Promise<MemberGroupItem[]> => {
    const found: MemberGroupItem[] = []
    for (const name of names) {
      const rows = await db.q
        .selectFrom('node')
        .select(['unique_id', 'text'])
        .where('node_object_type', '=', ObjectTypes.MemberGroup)
        .where('text', '=', name)
        .execute()
      const row = rows[0]
      if (row) found.push({ id: String(row.unique_id), name: String(row.text ?? ''), flags: [] })
    }
    return found
  }

  const membersNamed = async (usernames: readonly string[]): Promise<MemberItem[]> => {
    const found: MemberItem[] = []
    for (const username of usernames) {
      const member = await members.byUsername(username)
      if (member)
        found.push({
          id: member.key,
          memberType: {
            id: member.contentTypeKey,
            icon: member.contentTypeIcon ?? 'icon-user',
          },
          variants: [{ name: member.name, culture: null }],
          kind: 'Default',
          flags: [],
        })
    }
    return found
  }

  const toResponse = async (
    entry: PublicAccessEntry,
    requestedKey: string,
  ): Promise<PublicAccessResponse> => ({
    loginDocument: { id: entry.loginNodeKey },
    errorDocument: { id: entry.errorNodeKey },
    members: await (options.named?.members ?? membersNamed)(entry.memberUserNames),
    groups: await (options.named?.groups ?? groupsNamed)(entry.memberGroupNames),
    isProtectedByAncestor: entry.nodeKey !== requestedKey.toLowerCase(),
  })

  return {
    async entry(documentKey, includeAncestors) {
      if (!(await isDocument(documentKey))) return { status: 'content-not-found' }
      const workspace = options.workspace?.()
      const found = includeAncestors
        ? await access.entryFor(documentKey, workspace)
        : await access.byNodeKey(documentKey, workspace)
      if (!found) return { status: 'entry-not-found' }
      return { status: 'ok', entry: await toResponse(found, documentKey) }
    },

    async save(documentKey, input: PublicAccessInput): Promise<PublicAccessStatus> {
      if (!(await isDocument(documentKey))) return 'content-not-found'
      if (!(await isDocument(input.loginDocumentKey))) return 'login-node-not-found'
      if (!(await isDocument(input.errorDocumentKey))) return 'error-node-not-found'
      const saved = await access.save({
        nodeKey: documentKey,
        loginNodeKey: input.loginDocumentKey,
        errorNodeKey: input.errorDocumentKey,
        memberGroupNames: input.memberGroupNames,
        memberUserNames: input.memberUserNames,
      })
      if (!saved) return 'content-not-found'
      await changed()
      return 'ok'
    },

    async remove(documentKey): Promise<PublicAccessStatus> {
      if (!(await isDocument(documentKey))) return 'content-not-found'
      if (!(await access.remove(documentKey))) return 'entry-not-found'
      await changed()
      return 'ok'
    },
  }
}
