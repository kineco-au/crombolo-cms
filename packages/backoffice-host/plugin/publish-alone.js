/**
 * Story 993: *Publish* in place of *Save and publish*, on a page or Library item open to somebody
 * who may publish it and not save it. It publishes what was last saved, as *Publish* in the
 * item's own menu does.
 */

export const PUBLISH_ALONE_CONDITION = 'Crombolo.Condition.PublishAlone'

const alias = (name) => `Crombolo.WorkspaceAction.${name}.PublishAlone`

/** Its button on a page and on a Library item. */
export const PUBLISH_ALONE_ACTIONS = ['Document', 'Element'].map(alias)

export const publishAloneManifests = () => [
  {
    type: 'condition',
    alias: PUBLISH_ALONE_CONDITION,
    name: 'Crombolo Publish Alone Condition',
    api: () =>
      import('./publish-alone-action.js').then((m) => ({ api: m.CromboloPublishAloneCondition })),
  },
  ...['Document', 'Element'].map((name) => ({
    type: 'workspaceAction',
    kind: 'default',
    alias: alias(name),
    name: `Crombolo ${name} Publish`,
    overwrites: [`Umb.WorkspaceAction.${name}.SaveAndPublish`],
    weight: 70,
    api: () =>
      import('./publish-alone-action.js').then((m) => ({ api: m.CromboloPublishAloneAction })),
    meta: {
      label: '#actions_publish',
      look: 'primary',
      color: 'positive',
      publishes: `Umb.EntityAction.${name}.Publish`,
    },
    conditions: [
      { alias: 'Umb.Condition.WorkspaceAlias', match: `Umb.Workspace.${name}` },
      { alias: 'Umb.Condition.EntityIsNotTrashed' },
      { alias: 'Umb.Condition.WorkspaceEntityIsNew', match: false },
      { alias: PUBLISH_ALONE_CONDITION, match: name },
    ],
  })),
]

export const onInit = (_host, extensionRegistry) =>
  extensionRegistry.registerMany(publishAloneManifests())
