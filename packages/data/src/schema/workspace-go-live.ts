/**
 * Migration 166 — a workspace is scheduled (story 788): when it goes live, who set the time, what
 * it held then, and how it stands. A request keeps what was approved; one that `stands_in` is no
 * request, but what a server on 0.110.0 beside this one reads as a workspace not to touch.
 * docs/workspaces.md, "Scheduled".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_PUBLISHED_NAMES } from './published-names.ts'

export const STATE_WORKSPACE_GO_LIVE = '{5d9b2c64-0166-4e7a-8f1d-3c6a0b5e0166}'

export const workspaceGoLiveMigration: Migration = {
  from: STATE_PUBLISHED_NAMES,
  to: STATE_WORKSPACE_GO_LIVE,
  name: 'AddWorkspaceGoLive',
  kind: 'expand',
  release: '0.111.0',
  async up(db: Db) {
    const t = db.dialect.types
    const ops = schemaOps(db)
    await ops.addColumn('workspace', 'go_live_at', t.timestamp)
    await ops.addColumn('workspace', 'go_live_state', t.varchar(16))
    await ops.addColumn('workspace', 'go_live_by', t.varchar(64))
    await ops.addColumn('workspace', 'go_live_set_at', t.timestamp)
    await ops.addColumn('workspace', 'go_live_token', t.varchar(64))
    await ops.addColumn('workspace', 'go_live_holds', t.varchar(64))
    await ops.addColumn('workspace', 'go_live_accepted', t.text)
    await ops.addColumn('workspace', 'go_live_reason', t.text)
    await ops.addColumn('workspace', 'go_live_told', t.text)
    await ops.addColumn('workspace', 'go_live_trial', t.varchar(16))
    await ops.addColumn('workspace', 'go_live_checked_at', t.timestamp)
    await ops.addColumn('workspace', 'go_live_claim', t.varchar(64))
    await ops.addColumn('workspace', 'go_live_claimed_at', t.timestamp)
    await ops.addColumn('workspace_request', 'approved_holds', t.varchar(64))
    await ops.addColumn('workspace_request', 'stands_in', t.varchar(16))
    await ops.addColumn('approval_notice', 'go_live_at', t.timestamp)
    // A request sent with a time before the upgrade, which the release before would publish at
    // its last approval: as `ApprovalRepository.holdForItsTime` adds to one sent after it.
    await db.q
      .insertInto('approval_request')
      .columns([
        'key',
        'workspace_request_id',
        'action',
        'workflow_key',
        'workflow_version',
        'workflow',
        'state',
        'requested_by',
        'requested_at',
      ])
      .expression((eb) =>
        eb
          .selectFrom('workspace_request as r')
          .select([
            'r.key',
            'r.id',
            sql.lit('publish').as('action'),
            sql.lit('crombolo:timed').as('workflow_key'),
            sql.lit('').as('workflow_version'),
            sql
              .lit('{"alias":"crombolo-timed","name":"Scheduled","appliesTo":{},"stages":[]}')
              .as('workflow'),
            sql.lit('scheduled').as('state'),
            'r.sent_by',
            'r.sent_at',
          ])
          .where('r.state', '=', 'waiting')
          .where('r.publish_at', 'is not', null),
      )
      .execute()
  },
}
