/**
 * Story 692: what a page's Info tab says of the workflow covering it.
 */
import { describe, expect, test } from 'bun:test'
import {
  editWorkflowHref,
  stagesNamed,
  stagesSaid,
  workflowHeadline,
} from '../packages/backoffice-host/plugin/workflow-info-model.js'

const PAGE_REVIEW = {
  alias: 'pageReview',
  name: 'Page review',
  stages: [
    {
      alias: 'editors',
      name: 'Editors',
      next: ['legal', 'brand'],
      approvers: [{ alias: 'editor', name: 'Editors' }],
    },
    {
      alias: 'legal',
      name: 'Legal',
      next: ['marketing'],
      approvers: [{ alias: 'legal', name: 'Legal' }],
    },
    {
      alias: 'brand',
      name: 'Brand',
      next: ['marketing'],
      approvers: [{ alias: 'brand', name: 'Brand team' }],
    },
    {
      alias: 'marketing',
      name: 'Marketing',
      next: [],
      approvers: [{ alias: 'marketing', name: '' }],
    },
  ],
}

describe("a page's workflow on its Info tab", () => {
  test('is headed with its name, and links to the designer at it', () => {
    expect(workflowHeadline(PAGE_REVIEW)).toBe('Workflow: Page review')
    expect(editWorkflowHref('/umbraco/section/settings/dashboard/workflows', 'page review')).toBe(
      '/umbraco/section/settings/dashboard/workflows?workflow=page%20review',
    )
  })

  test("names each stage's groups, by alias where a group has no name", () => {
    expect(stagesNamed(PAGE_REVIEW).map((s: { approvers: string[] }) => s.approvers)).toEqual([
      ['Editors'],
      ['Legal'],
      ['Brand team'],
      ['marketing'],
    ])
  })

  test('says its stages in order, those side by side together', () => {
    expect(stagesSaid(PAGE_REVIEW.stages)).toBe(
      'Stages: Editors, then Legal and Brand together, then Marketing',
    )
    expect(stagesSaid([])).toBe('No stages')
  })
})
