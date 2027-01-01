import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { WORKFLOW_KINDS, type WorkflowKind } from '@crombolo/core'
import {
  DefinitionWriteError,
  isExportName,
  newWorkflow,
  setupPlacesOf,
  setupText,
  WORKFLOWS_DIR,
} from '@crombolo/schema'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { describeDefinition, describeSync, here } from '../../support/describe.ts'
import { siteConfig } from '../../support/site.ts'
import { thereFlags } from '../../support/site-flags.ts'
import {
  applySchema,
  loadTypes,
  needSchemaDir,
  refuseOwnProblems,
  serversField,
} from '../../support/types.ts'
import {
  refuseWorkflowChange,
  workflowsThere,
  workflowWorkspaceFlag,
} from '../../support/workflows.ts'
import type { TypesConfig } from '../../support/workspace-types.ts'

export default class WorkflowsNew extends BaseCommand {
  static override summary = 'write an approval workflow with one stage, then apply it'
  static override examples = [
    '<%= config.bin %> workflows new article-sign-off --content-type article --approver editor',
    '<%= config.bin %> workflows new media-review --kind media --approver media-team',
  ]
  static override args = {
    alias: Args.string({ required: true, description: "the workflow's alias" }),
  }
  static override flags = {
    name: Flags.string({ summary: "the workflow's name", helpValue: '<name>' }),
    'content-type': Flags.string({
      summary: 'a content type it covers',
      helpValue: '<alias>',
      multiple: true,
    }),
    kind: Flags.string({
      summary: 'a kind it covers everything of',
      options: [...WORKFLOW_KINDS],
      multiple: true,
    }),
    approver: Flags.string({
      summary: 'a user group who approve; editors when absent',
      helpValue: '<group>',
      multiple: true,
    }),
    ...thereFlags,
    ...workflowWorkspaceFlag,
  }
  static override workspaceUse = 'flag' as const
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'created', type: 'array', items: { type: 'string' } },
      { name: 'schema', type: 'string' },
      serversField,
    ],
    errors: ['not_found', 'conflict', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkflowsNew)
    await refuseWorkflowChange(flags)
    const config: TypesConfig = (await workflowsThere(flags)) ?? (await siteConfig())
    needSchemaDir(config)
    const loaded = loadTypes(config)
    if ((loaded.set.workflows ?? []).some((w) => w.alias === args.alias))
      this.fail('conflict', `There is already a workflow with the alias "${args.alias}".`)
    const workflow = newWorkflow({
      alias: args.alias,
      name: flags.name,
      contentTypes: flags['content-type'],
      kinds: flags.kind as WorkflowKind[] | undefined,
      approvers: flags.approver,
    })
    refuseOwnProblems(
      { ...loaded.set, workflows: [...(loaded.set.workflows ?? []), workflow] },
      `components/workflows/${args.alias}`,
      config.schemaDir,
    )
    if (!isExportName(args.alias))
      this.fail(
        'refused',
        `"${args.alias}" cannot name a workflow: use letters and digits, as in policySignOff.`,
      )
    const places = setupPlacesOf(loaded)
    const file = join(config.componentsDir, WORKFLOWS_DIR, `${args.alias}.ts`)
    let text = ''
    try {
      text = setupText(file, undefined, { kind: 'workflow', workflow }, places)
    } catch (error) {
      if (error instanceof DefinitionWriteError) this.fail('refused', error.message)
      throw error
    }
    if (config.there) {
      const sent = await config.there.commit(
        this,
        { alias: args.alias, edits: [{ file, next: text }] },
        [
          `added    ${describeDefinition({ kind: 'workflow', alias: args.alias, name: workflow.name })}`,
        ],
        {},
      )
      return {
        created: [`components/${WORKFLOWS_DIR}/${args.alias}.ts`],
        schema: sent.schema ?? '',
        servers: [],
      }
    }
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, text)
    this.say(
      `  added    ${describeDefinition({ kind: 'workflow', alias: args.alias, name: workflow.name })}`,
    )
    const report = await applySchema(this, config)
    return { created: [here(file)], schema: describeSync(report), servers: report.servers }
  }
}
