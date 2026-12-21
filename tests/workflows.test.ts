/**
 * Story 028: an approval workflow is an acyclic graph of stages, kept as a
 * file. The graph rules and what the file is held to, without a database.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  approvalsNeeded,
  descendantStages,
  type SchemaWorkflow,
  stagesNowWaiting,
  startStages,
  workflowComplete,
  workflowFor,
  workflowGraphProblems,
  wouldLoop,
} from '@crombolo/core'
import { loadSchemaDirectory, validateWorkflows, workflowVersion } from '@crombolo/schema'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

/** `components/workflows/check.ts` holding `workflow(<definition>)`, read as a site reads it. */
function readWorkflow(definition: string) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'workflows-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/workflows/check.ts': `import { workflow } from '@crombolo/crombolo/schema'

export const check = workflow(${definition})
`,
  })
  const loaded = loadSchemaDirectory(join(root, 'schema'))
  return {
    problems: loaded.problems.map((p) => `${p.path}: ${p.message}`),
    value: loaded.set.workflows?.find((w) => w.alias === 'check'),
  }
}

const STAGES = `[
    { alias: 'legal', approvers: ['editor'], next: ['final'] },
    { alias: 'final', approvers: ['editor'], next: [] },
  ]`

const SIGN_OFF: SchemaWorkflow = {
  key: '4f0c2a7e-0000-4000-8000-000000000001',
  alias: 'policy-sign-off',
  name: 'Policy sign-off',
  appliesTo: { branches: ['8a1e0000-0000-4000-8000-000000000001'], contentTypes: ['policy'] },
  publishersMaySkip: false,
  selfApproval: 'refused',
  comments: 'on-send-back',
  unpublish: true,
  onChange: 'keep',
  stages: [
    {
      alias: 'legal',
      name: 'Legal',
      approvers: ['legal'],
      required: 'one',
      next: ['brand', 'compliance'],
      sendBack: 'editor',
      position: { x: 0, y: 0 },
    },
    {
      alias: 'brand',
      approvers: ['marketing'],
      required: 'majority',
      next: ['final'],
      sendBack: 'legal',
    },
    {
      alias: 'compliance',
      approvers: ['compliance'],
      required: 'all',
      next: ['final'],
      sendBack: 'editor',
    },
    {
      alias: 'final',
      approvers: ['directors'],
      required: 2,
      next: [],
      sendBack: 'legal',
      position: { x: 480, y: 0 },
    },
  ],
}

const stage = (alias: string, next: string[], sendBack = 'editor') => ({
  alias,
  approvers: ['g'],
  required: 'one' as const,
  next,
  sendBack,
})
const graph = (stages: SchemaWorkflow['stages']): SchemaWorkflow => ({ ...SIGN_OFF, stages })

describe('the graph', () => {
  test('a sound graph has no problems, and one start', () => {
    expect(workflowGraphProblems(SIGN_OFF)).toEqual([])
    expect(startStages(SIGN_OFF)).toEqual(['legal'])
    expect([...descendantStages(SIGN_OFF, 'legal')].sort()).toEqual([
      'brand',
      'compliance',
      'final',
    ])
  })

  test('a loop is refused, and an arrow that would make one is caught before it is drawn', () => {
    const looped = graph([stage('a', ['b']), stage('b', ['c']), stage('c', ['a'])])
    expect(workflowGraphProblems(looped)[0]?.message).toContain('loop')
    expect(wouldLoop(SIGN_OFF, 'final', 'legal')).toBe(true)
    expect(wouldLoop(SIGN_OFF, 'legal', 'final')).toBe(false)
    expect(wouldLoop(SIGN_OFF, 'brand', 'brand')).toBe(true)
  })

  test('two starts, an unknown stage, a stage with no approvers', () => {
    expect(workflowGraphProblems(graph([stage('a', []), stage('b', [])]))[0]?.message).toContain(
      'starts at one stage',
    )
    expect(workflowGraphProblems(graph([stage('a', ['nope'])]))[0]?.message).toContain(
      'no stage "nope"',
    )
    expect(
      workflowGraphProblems(graph([{ ...stage('a', []), approvers: [] }]))[0]?.message,
    ).toContain('approver group')
  })

  test('a send-back goes to the editor or to a stage before this one, never after or beside it', () => {
    const sideways = graph([stage('a', ['b', 'c']), stage('b', [], 'c'), stage('c', [])])
    expect(workflowGraphProblems(sideways)[0]?.message).toContain('"b" can send back only')
  })

  test('parallel stages, then a join that waits for all of them', () => {
    expect(stagesNowWaiting(SIGN_OFF, new Set(['legal']), new Set(['legal'])).sort()).toEqual([
      'brand',
      'compliance',
    ])
    const reached = new Set(['legal', 'brand', 'compliance'])
    expect(stagesNowWaiting(SIGN_OFF, new Set(['legal', 'brand']), reached)).toEqual([])
    expect(stagesNowWaiting(SIGN_OFF, new Set(['legal', 'brand', 'compliance']), reached)).toEqual([
      'final',
    ])
    expect(workflowComplete(SIGN_OFF, new Set(['legal', 'brand', 'compliance']))).toBe(false)
    expect(workflowComplete(SIGN_OFF, new Set(['legal', 'brand', 'compliance', 'final']))).toBe(
      true,
    )
  })

  test('two end stages and no join: complete only once both have approved (story 705)', () => {
    const ends = graph([stage('a', ['b', 'c']), stage('b', []), stage('c', [])])
    expect(workflowGraphProblems(ends)).toEqual([])
    expect(workflowComplete(ends, new Set(['a', 'b']))).toBe(false)
    expect(workflowComplete(ends, new Set(['a', 'b', 'c']))).toBe(true)
  })

  test('branches of different lengths, and a split inside a split, join once every way in has approved (story 705)', () => {
    const lengths = graph([
      stage('a', ['b', 'd']),
      stage('b', ['c']),
      stage('c', ['e']),
      stage('d', ['e']),
      stage('e', []),
    ])
    expect(workflowGraphProblems(lengths)).toEqual([])
    const reached = new Set(['a', 'b', 'd'])
    expect(stagesNowWaiting(lengths, new Set(['a', 'd']), reached)).toEqual([])
    expect(stagesNowWaiting(lengths, new Set(['a', 'b', 'd']), reached)).toEqual(['c'])
    expect(
      stagesNowWaiting(lengths, new Set(['a', 'b', 'c', 'd']), new Set([...reached, 'c'])),
    ).toEqual(['e'])

    const nested = graph([
      stage('a', ['b', 'c']),
      stage('b', ['d', 'e']),
      stage('c', ['g']),
      stage('d', ['f']),
      stage('e', ['f']),
      stage('f', ['g']),
      stage('g', []),
    ])
    expect(workflowGraphProblems(nested)).toEqual([])
    const all = new Set(['a', 'b', 'c', 'd', 'e'])
    expect(stagesNowWaiting(nested, new Set(['a', 'b', 'c', 'd']), all)).toEqual([])
    expect(stagesNowWaiting(nested, all, all)).toEqual(['f'])
    expect(stagesNowWaiting(nested, new Set([...all, 'f']), new Set([...all, 'f']))).toEqual(['g'])
    // Sent back to the inner split's stage, both its branches and every join after run again.
    expect([...descendantStages(nested, 'b')].sort()).toEqual(['d', 'e', 'f', 'g'])
    expect([...descendantStages(nested, 'c')]).toEqual(['g'])
  })

  test('how many must approve, against how many the groups hold', () => {
    expect(approvalsNeeded('one', 5)).toBe(1)
    expect(approvalsNeeded('majority', 5)).toBe(3)
    expect(approvalsNeeded('majority', 4)).toBe(3)
    expect(approvalsNeeded('all', 4)).toBe(4)
    expect(approvalsNeeded(2, 5)).toBe(2)
    // More than the groups hold could never be met: the groups are the ceiling.
    expect(approvalsNeeded(3, 2)).toBe(2)
    expect(approvalsNeeded('all', 0)).toBe(1)
  })

  test('the nearest branch wins, then the content type', () => {
    const near = { ...SIGN_OFF, alias: 'near', appliesTo: { branches: ['b'], contentTypes: [] } }
    const far = { ...SIGN_OFF, alias: 'far', appliesTo: { branches: ['a'], contentTypes: [] } }
    const typed = {
      ...SIGN_OFF,
      alias: 'typed',
      appliesTo: { branches: [], contentTypes: ['policy'] },
    }
    const all = [typed, far, near]
    expect(workflowFor(all, ['a', 'b', 'c'], 'policy')?.alias).toBe('near')
    expect(workflowFor(all, ['a', 'x'], 'policy')?.alias).toBe('far')
    expect(workflowFor(all, ['z'], 'policy')?.alias).toBe('typed')
    expect(workflowFor(all, ['z'], 'article')).toBeUndefined()
  })
})

describe('the file', () => {
  test('is strict: an unknown key, a bad choice and a loop are each named', () => {
    const problems = (rest: string, stages = STAGES) =>
      readWorkflow(`{\n  name: 'Check',\n  ${rest}stages: ${stages},\n}`).problems
    expect(problems('')).toEqual([])
    expect(problems('skip: 1,\n  ').join(' ')).toContain('skip')
    expect(problems("comments: 'sometimes',\n  ").join(' ')).toContain('comments')
    expect(problems('', STAGES.replace('next: [] }', "next: ['legal'] }")).join(' ')).toContain(
      'loop',
    )
  })

  test('defaults are the cautious ones', () => {
    const parsed = readWorkflow("{ name: 'X', stages: [{ alias: 'a', approvers: ['editor'] }] }")
    expect(parsed.problems).toEqual([])
    expect(parsed.value).toMatchObject({
      publishersMaySkip: false,
      selfApproval: 'refused',
      comments: 'optional',
      unpublish: false,
      onChange: 'keep',
      stages: [{ required: 'one', next: [], sendBack: 'editor' }],
    })
  })

  test('moving a box on the canvas is not a new version; changing a rule is', () => {
    const moved = {
      ...SIGN_OFF,
      stages: SIGN_OFF.stages.map((s) => ({ ...s, position: { x: 9, y: 9 } })),
    }
    expect(workflowVersion(moved)).toBe(workflowVersion(SIGN_OFF))
    expect(workflowVersion({ ...SIGN_OFF, selfApproval: 'allowed' })).not.toBe(
      workflowVersion(SIGN_OFF),
    )
  })

  test('onEdit (story 692) is accepted, does nothing, and changes no version', () => {
    const parsed = readWorkflow(
      `{ name: 'X', onEdit: 'lock', stages: [{ alias: 'a', approvers: ['editor'] }] }`,
    )
    expect(parsed.problems).toEqual([])
    expect(parsed.value).not.toHaveProperty('onEdit')
    const plain = readWorkflow("{ name: 'X', stages: [{ alias: 'a', approvers: ['editor'] }] }")
    expect(workflowVersion(parsed.value as SchemaWorkflow)).toBe(
      workflowVersion(plain.value as SchemaWorkflow),
    )
  })

  test('scheduling (story 029) off is no new version, so earlier files keep theirs', () => {
    expect(workflowVersion({ ...SIGN_OFF, scheduling: false })).toBe(workflowVersion(SIGN_OFF))
    expect(workflowVersion({ ...SIGN_OFF, scheduling: true })).not.toBe(workflowVersion(SIGN_OFF))
  })

  test('two workflows may not claim the same branch or content type, or a type that is not there', () => {
    const other = { ...SIGN_OFF, alias: 'other', key: undefined }
    const messages = validateWorkflows([SIGN_OFF, other], new Set(['article'])).map(
      (p) => p.message,
    )
    expect(messages).toContain(
      'the branch 8a1e0000-0000-4000-8000-000000000001 is covered by "policy-sign-off" already',
    )
    expect(messages).toContain('the content type "policy" is covered by "policy-sign-off" already')
    expect(messages).toContain('there is no content type "policy"')
  })
})
