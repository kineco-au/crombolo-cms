/** A hosted site's user groups, as `crombolo users groups` changes them there (story 1255). */
import type { SchemaUserGroup, UserGroupChanges } from '@crombolo/schema'
import type {
  GroupEdited,
  GroupListed,
  GroupPlaceChange,
  GroupRemoved,
  GroupShown,
} from '@crombolo/server'
import type { Io } from './site.ts'
import type { EditOutcome } from './type-edit.ts'

export interface HostedGroupAsk {
  dryRun: boolean
  newOwner?: string
}

export interface HostedGroups {
  list(): Promise<GroupListed[]>
  show(alias: string): Promise<GroupShown>
  make(group: SchemaUserGroup, place: GroupPlaceChange, ask: HostedGroupAsk): Promise<GroupEdited>
  change(
    alias: string,
    changes: UserGroupChanges,
    place: GroupPlaceChange,
    ask: HostedGroupAsk,
  ): Promise<GroupEdited>
  export(alias: string, ask: HostedGroupAsk): Promise<GroupEdited>
  remove(alias: string, ask: HostedGroupAsk & { moveUsersTo?: string }): Promise<GroupRemoved>
}

/** `send` answers a request to the site's environment; `needs` refuses a site without a capability. */
export function hostedGroups(
  send: <R>(path: string, method: string, body?: unknown) => Promise<R>,
  needs: (capability: string, what: string) => void,
): HostedGroups {
  const at = (alias: string) => `user-groups/${encodeURIComponent(alias)}`
  const reading = () => needs('user-group-edits', 'show its user groups')
  const changing = () => needs('user-group-edits', 'change user groups from the command line')
  return {
    async list() {
      reading()
      return (await send<{ items: GroupListed[] }>('user-groups', 'GET')).items
    },
    async show(alias) {
      reading()
      return send(at(alias), 'GET')
    },
    async make(group, place, ask) {
      changing()
      return send('user-groups', 'POST', { ...group, ...place, ...ask })
    },
    async change(alias, changes, place, ask) {
      changing()
      return send(at(alias), 'PATCH', { ...changes, ...place, ...ask })
    },
    async export(alias, ask) {
      changing()
      return send(`${at(alias)}/export`, 'POST', ask)
    },
    async remove(alias, ask) {
      changing()
      return send(at(alias), 'DELETE', ask)
    },
  }
}

/** Says what a hosted site did with a group, and answers it as an edit in a folder does. */
export function sayEdited(
  io: Pick<Io, 'say'>,
  edited: GroupEdited,
  change: readonly string[],
  dryRun: boolean,
): EditOutcome {
  for (const line of change) io.say(line)
  for (const finding of edited.findings) io.say(`  ${finding}`)
  const differs = edited.changed.length > 0
  if (!differs) io.say('  It is already so: nothing changed.')
  else if (dryRun) io.say('\nNothing was changed (--dry-run).')
  return {
    type: edited.alias,
    changed: differs && !dryRun,
    applied: differs && !dryRun,
    findings: edited.findings,
    schema: null,
    servers: [],
    hosted: null,
  }
}
