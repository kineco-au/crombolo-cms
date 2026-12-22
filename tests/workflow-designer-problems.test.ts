/** What the workflow designer says a refused save got wrong, in words that name the stages. */
import { expect, test } from 'bun:test'
import { type SchemaWorkflow, workflowGraphProblems } from '@crombolo/core'
import { describeProblem } from '../packages/backoffice-host/plugin/workflow-problems-model.js'

const stage = (alias: string, name: string, next: string[] = []) => ({
  alias,
  name,
  approvers: ['editor'],
  required: 'one',
  next,
  sendBack: 'editor',
})
const said = (...stages: Array<ReturnType<typeof stage>>) => {
  const workflow = { alias: 'signOff', name: 'Sign-off', stages } as unknown as SchemaWorkflow
  return workflowGraphProblems(workflow).map((problem) => describeProblem(problem, workflow))
}

test('stages not connected are named, and only a workflow of none is told to add one', () => {
  expect(said()).toEqual(['Add at least one stage.'])
  expect(said(stage('review', 'Review', ['legal']), stage('legal', 'Legal'))).toEqual([])
  expect(said(stage('review', 'Review'), stage('stage-2', 'Legal'))).toEqual([
    'Connect Review and Legal: only one stage can come first.',
  ])
  expect(
    said(stage('review', 'Review'), stage('stage-2', 'Legal'), stage('stage-3', 'Brand')),
  ).toEqual(['Connect Review, Legal and Brand: only one stage can come first.'])
})

test('stages that loop are said to', () => {
  expect(said(stage('a', 'Review', ['b']), stage('b', 'Legal', ['a']))).toEqual([
    'The stages lead back to each other: remove an arrow.',
  ])
})
