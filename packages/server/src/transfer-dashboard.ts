/**
 * Answering a content import's conflicts, and running it, from the Changes
 * dashboard. docs/content-transfer.md, "In the backoffice".
 *
 * The answers are stored, not written beside the bundle: an installed bundle
 * lives in `node_modules`, which a redeploy replaces and other nodes do not
 * share. They are laid over the bundle's own `resolutions.json` at import, and
 * can be downloaded as that file to commit with it.
 */
import {
  type Db,
  type PendingTransfer,
  type TransferAnswer,
  TransferAnswerRepository,
} from '@crombolo/data'
import { isResolution, nodeResolutionProblems, type Resolution } from '@crombolo/transfer'
import { BackupRequiredError } from './backup.ts'
import {
  CommandError,
  checkBundleContent,
  installBundleContent,
  PassphraseError,
  pendingResolutionsFile,
} from './bundle-install.ts'
import type { CromboloConfig } from './config.ts'
import { extensionLeftOutSaid } from './extension-left-out.ts'
import {
  type ImportAsked,
  type ImportStageOutcome,
  ImportStagingRefused,
  type ImportToStage,
} from './import-staging.ts'
import { any, type Gate, type Params, routeTable } from './route-table.ts'
import { restartField, StagingUnavailable } from './staging-unavailable.ts'

export interface PendingTransferView {
  bundleId: string
  label: string | null
  /**
   * A site package, applied from a file or a directory, rather than an
   * extension's content, installed with it (story 306).
   */
  sitePackage: boolean
  checkedAt: string
  publish: boolean
  allowMissingBlobs: boolean
  answers: Array<Pick<TransferAnswer, 'nodeKey' | 'handle' | 'resolution' | 'answeredBy'>>
}

/** The imports waiting on the dashboard, with the answers given so far. */
export async function pendingTransfers(db: Db): Promise<PendingTransferView[]> {
  const repo = new TransferAnswerRepository(db)
  const out: PendingTransferView[] = []
  for (const pending of await repo.allPending())
    out.push({
      bundleId: pending.bundleId,
      label: pending.label,
      sitePackage: pending.targetKind === 'directory',
      checkedAt: pending.checkedAt.toISOString(),
      publish: pending.publish,
      allowMissingBlobs: pending.allowMissingBlobs,
      answers: (await repo.answers(pending.bundleId)).map(
        ({ nodeKey, handle, resolution, answeredBy }) => ({
          nodeKey,
          handle,
          resolution,
          answeredBy,
        }),
      ),
    })
  return out
}

const HANDLE = /^(\*|[A-Za-z][A-Za-z0-9_]*(@[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*)?)$/
const NODE_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** What is wrong with an answer as sent, if anything. Pure. */
export function answerProblems(body: Record<string, unknown>): string[] {
  const nodeKey = typeof body.nodeKey === 'string' ? body.nodeKey : ''
  const handle = typeof body.handle === 'string' ? body.handle : ''
  if (!NODE_KEY.test(nodeKey)) return ['The answer names no item.']
  if (!HANDLE.test(handle)) return ['The answer names no field.']
  if (body.resolution === null) return []
  if (typeof body.resolution !== 'string' || !isResolution(body.resolution))
    return ['That is not one of the answers on offer.']
  return nodeResolutionProblems(nodeKey, { [handle]: body.resolution }).length > 0
    ? ['Only a whole item can be left out.']
    : []
}

export interface TransferActionContext {
  db: Db
  config: CromboloConfig
  /** Who is acting, recorded with each answer. */
  user: string
  /** They were given "Install code on this site", so a bundle's templates may come in (story 336). */
  mayInstallCode?: boolean
  /** Story 669: an administrator, who may write the pages a workflow covers to Main too. */
  isAdmin?: boolean
  /** Whether they may open an item, so that a refusal may name it (story 937). */
  mayOpen?: (db: Db, key: string) => Promise<boolean>
  /** After an import lands: the published cache was built before it. */
  onApplied(): void
  /** Story 543: asked before each write; refuses a content write on a locked site. */
  gate?: Gate
  /** Story 695: stages an import carrying what a workflow covers, and sends it. */
  stager?: (asked: ImportAsked) => (input: ImportToStage) => Promise<ImportStageOutcome>
}

const unreadable = (error: CommandError) =>
  Response.json(
    {
      ok: false,
      message: 'This bundle can no longer be read on this server.',
      detail: error.problems,
    },
    { status: 409 },
  )

async function recheck(
  ctx: TransferActionContext,
  pending: PendingTransfer,
  passphrase: string | undefined,
) {
  const result = await checkBundleContent(ctx.db, ctx.config, {
    bundle: pending.target,
    under: pending.under ?? undefined,
    publish: pending.publish,
    allowMissingBlobs: pending.allowMissingBlobs,
    by: ctx.user,
    mayOpen: ctx.mayOpen,
    passphrase,
  })
  return {
    ok: true,
    outstanding: result.check.outstanding.length,
    blocking: result.check.outstanding.filter((f) => f.kind === 'blocking').length,
    publishRefusals: result.publishRefusals.length,
  }
}

/**
 * `<bundleId>/answer`, `/missing-files`, `/check`, `/import` and
 * `/resolutions`. Undefined for anything else.
 */
export function handleTransferAction(
  request: Request,
  action: string,
  ctx: TransferActionContext,
): Promise<Response | undefined> {
  return transferRoutes.handle(request, action, { request, ctx }, ctx.gate)
}

interface Call {
  request: Request
  ctx: TransferActionContext
}

type Verb = 'answer' | 'missing-files' | 'check' | 'import' | 'resolutions'

const verb =
  (name: Verb) =>
  ({ request, ctx }: Call, { bundleId }: Params) =>
    transferAction(request, bundleId as string, name, ctx)

/** The transfer actions' routes, below `transfers/`. */
export const transferRoutes = routeTable<Call>([
  any(':bundleId/answer', 'content', verb('answer')),
  any(':bundleId/missing-files', 'content', verb('missing-files')),
  any(':bundleId/check', 'allowed', verb('check')),
  any(':bundleId/import', 'content', verb('import')),
  // A POST here imports, as `import` does.
  any(':bundleId/resolutions', 'content', verb('resolutions')),
])

async function transferAction(
  request: Request,
  bundleId: string,
  verb: Verb,
  ctx: TransferActionContext,
): Promise<Response | undefined> {
  const repo = new TransferAnswerRepository(ctx.db)
  const pending = await repo.pending(bundleId)
  if (!pending)
    return Response.json(
      { ok: false, message: 'Nothing is waiting to be imported from this bundle.' },
      { status: 404 },
    )

  try {
    if (verb === 'resolutions' && request.method === 'GET') {
      const file = (await pendingResolutionsFile(ctx.db, ctx.config, bundleId)) as string
      return new Response(file, {
        headers: {
          'content-type': 'application/json',
          'content-disposition': 'attachment; filename="resolutions.json"',
        },
      })
    }
    if (request.method !== 'POST') return undefined
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    // For this request only: an encrypted bundle's passphrase is never stored.
    const passphrase =
      typeof body.passphrase === 'string' && body.passphrase !== '' ? body.passphrase : undefined

    if (verb === 'answer') {
      const problems = answerProblems(body)
      if (problems.length > 0)
        return Response.json({ ok: false, message: problems[0] }, { status: 400 })
      await repo.answer(bundleId, {
        nodeKey: body.nodeKey as string,
        handle: body.handle as string,
        resolution: (body.resolution as Resolution | null) ?? null,
        by: ctx.user,
      })
      return Response.json(await recheck(ctx, pending, passphrase))
    }
    if (verb === 'missing-files') {
      await repo.setAllowMissingBlobs(bundleId, body.allow === true)
      return Response.json(
        await recheck(ctx, { ...pending, allowMissingBlobs: body.allow === true }, passphrase),
      )
    }
    if (verb === 'check') return Response.json(await recheck(ctx, pending, passphrase))

    const result = await installBundleContent(ctx.db, ctx.config, {
      bundle: pending.target,
      under: pending.under ?? undefined,
      publish: pending.publish,
      allowMissingBlobs: pending.allowMissingBlobs,
      backupTaken: body.backupTaken === true,
      label: pending.label ?? undefined,
      by: ctx.user,
      mayOpen: ctx.mayOpen,
      passphrase,
      installTemplates: ctx.mayInstallCode === true,
      skipWorkflows: body.skipWorkflows === true && ctx.isAdmin === true,
      ...(ctx.stager
        ? {
            stage: ctx.stager({
              ...(typeof body.workspace === 'string' && body.workspace.trim()
                ? { workspace: body.workspace.trim().slice(0, 255) }
                : {}),
              editable: body.editable === true,
            }),
          }
        : {}),
    })
    const leftOut = extensionLeftOutSaid(result.extensionLeftOut)
    const leftOutNotes = leftOut ? [leftOut] : []
    // Story 695: staged and sent for approval; Main is unchanged.
    if (result.staged !== undefined)
      return Response.json({
        ok: true,
        staged: true,
        workspace: result.staged?.workspace ?? null,
        request: result.staged?.request ?? null,
        notSent: result.staged?.notSent ?? null,
        notStaged: result.staged?.notStaged ?? [],
        notes: [...(result.staged?.notes ?? result.notes ?? []), ...leftOutNotes],
        ...(result.staged
          ? {}
          : {
              message: [
                result.notes?.length
                  ? 'Nothing else to import.'
                  : 'Nothing to import: this site has it already.',
                ...leftOutNotes,
              ].join(' '),
            }),
      })
    if (result.runId) ctx.onApplied()
    const names = new Map(result.check.plan.map((entry) => [entry.key, entry.name] as const))
    return Response.json(
      {
        ok: Boolean(result.runId),
        runId: result.runId ?? null,
        counts: result.check.counts,
        published: result.published,
        publishFailures: result.publishFailures.map((failure) => ({
          name: names.get(failure.key) ?? failure.key,
          reason: failure.reason,
        })),
        timesLeft: result.timesLeft ?? [],
        notes: leftOutNotes,
        outstanding: result.check.outstanding.length,
        problems: result.problems,
        withoutApproval: result.withoutApproval ?? [],
      },
      { status: result.runId ? 200 : 409 },
    )
  } catch (error) {
    if (error instanceof PassphraseError)
      return Response.json(
        { ok: false, needsPassphrase: true, message: error.message },
        { status: 409 },
      )
    if (error instanceof CommandError) return unreadable(error)
    if (error instanceof StagingUnavailable)
      return Response.json(
        { ok: false, code: error.code, message: error.message, ...restartField(error.restart) },
        { status: error.status },
      )
    if (error instanceof ImportStagingRefused)
      return Response.json(
        { ok: false, message: error.message, detail: error.items },
        { status: error.status },
      )
    if (error instanceof BackupRequiredError)
      return Response.json(
        {
          ok: false,
          needsBackup: true,
          message:
            'This site takes no backup by itself before an import. Take one, then confirm it to go ahead.',
        },
        { status: 409 },
      )
    throw error
  }
}
