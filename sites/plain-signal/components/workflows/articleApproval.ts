import { workflow } from '@crombolo/crombolo/schema'
import { editors } from '../../schema/user-groups/editors.ts'
import { subEditors } from '../../schema/user-groups/subEditors.ts'
import { article } from '../content-types/article.type.ts'

// Every article goes through the desk before it is published: a sub-editor
// checks it, then an editor gives the final yes. The groups are declared in
// schema/user-groups/, so a new site has them (docs/workflows.md).
export const articleApproval = workflow({
  name: 'Article approval',
  appliesTo: { contentTypes: [article] },
  publishersMaySkip: false,
  onEdit: 'approve-latest',
  comments: 'on-send-back',
  unpublish: true,
  onChange: 'restart',
  scheduling: true,
  stages: [
    {
      alias: 'subEdit',
      name: 'Sub-edit',
      approvers: [subEditors],
      next: ['edit'],
      position: { x: 0, y: 0 },
    },
    {
      alias: 'edit',
      name: "Editor's sign-off",
      approvers: [editors],
      sendBack: 'subEdit',
      position: { x: 280, y: 0 },
    },
  ],
})
