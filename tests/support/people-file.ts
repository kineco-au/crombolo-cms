/**
 * Applying the people a members or users file carries, as `members import` and `users import`
 * do (stories 477, 479): planned, then applied in one transaction under a run of its kind.
 * For tests of the people rules themselves, which need a site's providers given directly.
 */
import { currentSchemaState, type Db, TransferRunRepository } from '@crombolo/data'
import {
  type AppliedPerson,
  applyPeople,
  type BundlePeople,
  type ContentSet,
  type NodeResolutions,
  type PeoplePlan,
  planPeople,
} from '@crombolo/transfer'

export interface PeopleApplied {
  runId: string | undefined
  check: PeoplePlan & { outstanding: PeoplePlan['findings'] }
  people: AppliedPerson[]
}

export async function applyPeopleFile(
  db: Db,
  set: ContentSet,
  options: {
    memberProviders?: readonly string[]
    resolutions?: Readonly<Record<string, NodeResolutions>>
    update?: boolean
  } = {},
): Promise<PeopleApplied> {
  const people = set.people as BundlePeople
  const state = await currentSchemaState(db)
  return db.transaction(async (tx) => {
    const planned = await planPeople(tx, people, {
      resolutions: options.resolutions ?? {},
      ...(options.memberProviders ? { memberProviders: options.memberProviders } : {}),
      createOnly: options.update === false,
    })
    const outstanding = planned.findings.filter((f) => f.kind === 'blocking' || f.kind === 'person')
    const check = { ...planned, outstanding }
    if (outstanding.length > 0) return { runId: undefined, check, people: [] }
    const runs = new TransferRunRepository(tx)
    const runId = crypto.randomUUID()
    const kind = people.users.length > 0 || people.userGroups.length > 0 ? 'users' : 'members'
    await runs.start({
      id: runId,
      bundleId: set.manifest.id,
      bundleLabel: null,
      packageName: null,
      packageVersion: null,
      bundleType: kind,
      changeKind: kind,
      direction: 'import',
      revertsRunId: null,
      schemaStateId: state.id,
      startedAt: new Date(),
      appliedBy: 'test',
      nodeCount: 0,
    })
    const applied = await applyPeople(tx, people, planned.plan, {
      id: runId,
      runs,
      nodeState: { version: state.version, revision: state.revision },
      nodeId: 'test',
    })
    await runs.finish(runId, applied.length)
    return { runId, check, people: applied }
  })
}
