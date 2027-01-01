/**
 * A hosted site's member types and workflows, changed there and nowhere here (story 1256): its
 * definitions are laid out in a temporary folder, a command makes its change to those as it would
 * to a site's own, and the files that differ are sent.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { isPathPart } from '@crombolo/core'
import { type AnswersLost, answersLostWords } from '@crombolo/data'
import {
  loadConfig,
  MEMBER_TYPE_EDITS,
  type SchemaEditResult,
  schemaFileHash,
  WORKFLOW_EDITS,
  type WorkflowsNow,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import { hostedOrHere } from '../profiles/choose.ts'
import { itemsAccepted } from './accept.ts'
import { refusal } from './hosted-schema.ts'
import { connectSite, needEnvironment } from './remote.ts'
import type { Io } from './site.ts'
import type { EditOutcome, FileEdit } from './type-edit.ts'
import type { InProgressRow } from './workflows.ts'
import type { TypesConfig } from './workspace-types.ts'

/** The flags that send a change to a hosted site, and those it takes none of. */
export interface ThereFlags {
  profile?: string
  env?: string
  to?: string
  workspace?: string
  new?: boolean
  force?: boolean
  all?: boolean
  yes?: boolean
  'no-apply'?: boolean
  'without-approval'?: boolean
}

interface CommitFlags {
  'dry-run'?: boolean
  retire?: boolean
  accept?: string | string[]
}

export interface DefinitionsThere {
  /** The profile that names the site. */
  site: string
  commit(
    io: Io,
    change: { alias: string; edits: readonly FileEdit[] },
    said: string[],
    flags: CommitFlags,
  ): Promise<EditOutcome>
  workflows(): Promise<WorkflowsNow>
  /** The workspaces in progress under a workflow, by its alias. */
  inProgress(workflow: string): Promise<InProgressRow[] | undefined>
}

const KINDS = {
  'member-type': { capability: MEMBER_TYPE_EDITS, words: 'member types' },
  workflow: { capability: WORKFLOW_EDITS, words: 'workflows' },
} as const

const NOT_WITH_PROFILE = [
  'to',
  'workspace',
  'new',
  'force',
  'all',
  'yes',
  'no-apply',
  'without-approval',
] as const

/** A change members would lose answers by, refused with what says that they may go. */
export const answersRefused = (lost: readonly AnswersLost[], hint?: string): CliError =>
  new CliError('refused', 'Nothing was changed: members have filled in what this takes away.', {
    hint: hint ?? `Add ${lost.map(({ id }) => `--accept ${id}`).join(' ')} to go ahead.`,
    details: lost.map(answersLostWords),
  })

/** Whether a key is a definition's, `schema/…` or `components/…`, and stays within those. Pure. */
export const isDefinition = (key: string): boolean => {
  const [area, ...rest] = key.split('/')
  return (
    (area === 'schema' || area === 'components') &&
    rest.length > 0 &&
    key.endsWith('.ts') &&
    rest.every((part) => isPathPart(part) && !part.startsWith('.'))
  )
}

/** The hosted site's definitions, where `--profile` names one; undefined to act here. */
export async function definitionsThere(
  flags: ThereFlags,
  kind: keyof typeof KINDS,
): Promise<{ root: string; config: TypesConfig } | undefined> {
  if (flags.profile === undefined) {
    if (flags.env !== undefined && flags.to === undefined)
      throw new CliError('usage', '--env is for a hosted site.', {
        hint: 'Name one with --profile.',
      })
    return undefined
  }
  const wrong = NOT_WITH_PROFILE.filter(
    (flag) => flags[flag] !== undefined && flags[flag] !== false,
  )
  if (wrong.length > 0)
    throw new CliError(
      'usage',
      `${wrong.map((flag) => `--${flag}`).join(', ')} can't be used with --profile. Nothing was changed.`,
      { hint: '--profile changes the hosted site alone, at once.' },
    )
  const choice = hostedOrHere({ profile: flags.profile, env: flags.env })
  if (!choice) return undefined
  const { discovery, client, environment } = await connectSite(choice)
  const { capability, words } = KINDS[kind]
  if (!discovery.capabilities?.includes(capability))
    throw new CliError(
      'refused',
      `The ${words} of ${choice.name} can't be changed from the command line.`,
      {
        hint: `${discovery.name} needs a newer crombolo, or a CROMBOLO_REMOTE_ACCESS of content or more.`,
      },
    )
  const at = `environments/${needEnvironment(environment, discovery)}`
  const { files } = await client.json<{ files: Record<string, string> }>(`${at}/definitions`)

  const root = mkdtempSync(join(tmpdir(), 'crombolo-there-'))
  try {
    for (const [key, text] of Object.entries(files)) {
      // The site is another machine: nothing but its definitions is written, and only in this folder.
      if (!isDefinition(key)) continue
      const file = join(root, ...key.split('/'))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
    }
    mkdirSync(join(root, 'schema'), { recursive: true })
  } catch (error) {
    rmSync(root, { recursive: true, force: true })
    throw error
  }
  const site = choice.name
  const there: DefinitionsThere = {
    site,
    workflows: () => client.json(`${at}/definitions/workflows`),
    inProgress: async (workflow) =>
      (
        await client.json<{ inProgress?: InProgressRow[] }>(
          `${at}/workflows/${encodeURIComponent(workflow)}`,
        )
      ).inProgress,
    async commit(io, { alias, edits }, said, given) {
      const sent = Object.fromEntries(
        edits.map(({ file, next }) => [relative(root, file).split(sep).join('/'), next]),
      )
      let done: SchemaEditResult
      try {
        done = await client.post<SchemaEditResult>(`${at}/definitions/edits`, {
          edits: sent,
          base: Object.fromEntries(
            Object.keys(sent).map((path) => [path, schemaFileHash(files[path])]),
          ),
          accept: itemsAccepted(given.accept),
          retire: given.retire === true,
          dryRun: given['dry-run'] === true,
        })
      } catch (error) {
        throw refusal(error, `Nothing was changed: ${site} would not take it`)
      }
      for (const line of said) io.say(`  ${line}`)
      for (const finding of done.findings) io.say(`  on ${site}  ${finding}`)
      for (const { name, requests } of done.withdraws)
        if (requests > 0)
          io.say(`  on ${site}  requests waiting on "${name}" that are withdrawn: ${requests}`)
      io.say(
        given['dry-run']
          ? '\nNothing was changed (--dry-run).'
          : `  on ${site}  ${done.changed ? `applied: schema ${done.version}` : 'already so'}`,
      )
      return {
        type: alias,
        changed: done.changed,
        applied: done.changed,
        findings: done.findings,
        schema: done.version,
        servers: [],
        hosted: {
          site,
          applied: done.changed,
          version: done.version,
          findings: done.findings,
        },
      }
    },
  }
  const base = loadConfig(
    {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      mediaDir: join(root, 'media'),
      dialect: 'sqlite',
      sqliteFile: join(root, 'none.sqlite'),
    },
    root,
  )
  return { root, config: { ...base, there } }
}
