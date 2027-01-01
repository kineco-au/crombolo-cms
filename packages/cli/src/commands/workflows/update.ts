import {
  WORKFLOW_COMMENTS,
  WORKFLOW_KINDS,
  WORKFLOW_ON_CHANGE,
  WORKFLOW_SELF_APPROVAL,
  type WorkflowKind,
} from '@crombolo/core'
import { updateWorkflow } from '@crombolo/schema'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { keyIn } from '../../support/pages.ts'
import { resolveItem, withSite } from '../../support/tree.ts'
import { editSpec } from '../../support/type-edit.ts'
import {
  commitWorkflowEdit,
  findWorkflow,
  refuseUnknownApprovers,
  refuseWorkflowChange,
  workflowEditFlags,
  workflowTexts,
} from '../../support/workflows.ts'

const many = (summary: string, helpValue: string) =>
  Flags.string({ summary, helpValue, multiple: true })
const yesNo = (summary: string) => Flags.boolean({ summary, allowNo: true })

/** A branch is kept by its root page's key: a path is looked up in the site's database. */
async function branchKeys(
  refs: readonly string[] | undefined,
  there: boolean,
): Promise<string[] | undefined> {
  if (!refs) return undefined
  const paths = refs.filter((ref) => !keyIn(ref))
  if (there && paths.length > 0)
    throw new CliError('usage', 'With --profile a branch is named by its page’s id.', {
      details: paths,
    })
  const found =
    paths.length === 0
      ? new Map<string, string>()
      : await withSite(async (db) => {
          const out = new Map<string, string>()
          for (const ref of paths) out.set(ref, (await resolveItem(db, 'content', ref)).key)
          return out
        })
  return refs.map((ref) => keyIn(ref) ?? (found.get(ref) as string))
}

/** Story 692: why `--on-edit` is refused. */
const ON_EDIT_GONE =
  '--on-edit no longer does anything: a workspace waiting for approval is read only, so nothing is saved into it.'

/** An approval workflow's name, rules and what it covers (story 251). */
export default class WorkflowsUpdate extends BaseCommand {
  static override summary = "change an approval workflow's name, rules or what it covers"
  static override description =
    'Checked against the site first, then applied, unless --no-apply. What requests already waiting do follows its --on-change rule.'
  static override examples = [
    '<%= config.bin %> workflows update article-sign-off --content-type news --self-approval refused',
  ]
  static override args = {
    alias: Args.string({ required: true, description: "the workflow's alias" }),
  }
  static override flags = {
    name: Flags.string({ summary: 'its name', helpValue: '<name>' }),
    'content-type': many('cover this content type too', '<type>'),
    'remove-content-type': many('stop covering this content type', '<type>'),
    branch: many('cover the branch under this page too', '<path|uuid>'),
    'remove-branch': many('stop covering the branch under this page', '<path|uuid>'),
    kind: Flags.string({
      summary: 'cover everything of this kind too',
      options: [...WORKFLOW_KINDS],
      multiple: true,
    }),
    'remove-kind': Flags.string({
      summary: 'stop covering this kind',
      options: [...WORKFLOW_KINDS],
      multiple: true,
    }),
    'publishers-may-skip': yesNo('people who may publish skip it'),
    'on-edit': Flags.string({
      summary: 'no longer does anything (story 692)',
      hidden: true,
    }),
    'self-approval': Flags.string({
      summary: 'whether whoever sent it may approve it',
      options: [...WORKFLOW_SELF_APPROVAL],
    }),
    comments: Flags.string({
      summary: 'when a decision needs a comment',
      options: [...WORKFLOW_COMMENTS],
    }),
    unpublish: yesNo('taking a page down goes through it too'),
    'on-change': Flags.string({
      summary: 'what waiting requests do when it changes',
      options: [...WORKFLOW_ON_CHANGE],
    }),
    scheduling: yesNo('a request may say when to publish or take down'),
    ...workflowEditFlags,
  }
  static override workspaceUse = 'flag' as const
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = editSpec

  async run() {
    const { args, flags } = await this.parse(WorkflowsUpdate)
    if (flags['on-edit'] !== undefined) throw new CliError('usage', ON_EDIT_GONE)
    await refuseWorkflowChange(flags)
    const found = await findWorkflow(args.alias, flags)
    const result = updateWorkflow(found.workflow, {
      name: flags.name,
      addContentTypes: flags['content-type'],
      removeContentTypes: flags['remove-content-type'],
      addBranches: await branchKeys(flags.branch, found.config.there !== undefined),
      removeBranches: await branchKeys(flags['remove-branch'], found.config.there !== undefined),
      addKinds: flags.kind as WorkflowKind[] | undefined,
      removeKinds: flags['remove-kind'] as WorkflowKind[] | undefined,
      publishersMaySkip: flags['publishers-may-skip'],
      selfApproval: flags['self-approval'] as never,
      comments: flags.comments as never,
      unpublish: flags.unpublish,
      onChange: flags['on-change'] as never,
      scheduling: flags.scheduling,
    })
    if (!result.ok) throw new CliError('refused', `Nothing was changed: ${result.reason}.`)
    await refuseUnknownApprovers(found.config, result.workflow)
    const named = Object.entries(flags)
      .filter(
        ([flag, value]) =>
          value !== undefined &&
          !['dry-run', 'no-apply', 'json', 'output', 'profile', 'env'].includes(flag),
      )
      .map(
        ([flag, value]) => `  ${flag} ${Array.isArray(value) ? value.join(', ') : String(value)}`,
      )
    return commitWorkflowEdit(
      this,
      {
        config: found.config,
        alias: found.workflow.alias,
        file: found.file,
        ...workflowTexts(found, result.workflow),
      },
      [`The approval workflow "${found.workflow.name}" (${found.workflow.alias}):`, ...named],
      flags,
    )
  }
}
