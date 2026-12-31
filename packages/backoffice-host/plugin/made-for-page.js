/**
 * Story 1118: *Unpublish…* and *Publish…* on a page in Main (`made-for-page-model.js`): each makes a
 * change with no workspace, named after the page, and opens its page. Registered by `workspaces.js`.
 */
import {
  UMB_CONTENT_PUBLISH_MODAL,
  UMB_CONTENT_UNPUBLISH_MODAL,
} from '@umbraco-cms/backoffice/content'
import { UMB_ENTITY_CONTEXT } from '@umbraco-cms/backoffice/entity'
import { UmbEntityActionBase } from '@umbraco-cms/backoffice/entity-action'
import { UmbConditionBase, umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { UMB_WORKSPACE_CONTEXT, UmbWorkspaceActionBase } from '@umbraco-cms/backoffice/workspace'
import { callerAt, managementUrl } from './api.js'
import {
  dialogLabel,
  MADE_WORDS,
  madeForPageManifests,
  OFFERED_IN_MAIN,
  offers,
  toAsk,
  UNPUBLISHES_ONE,
} from './made-for-page-model.js'
import { standsInMain, watchMain } from './main-standing.js'
import { inAWorkspace, tellWorkspacesChanged, workspacesApi } from './workspace-client.js'
import { showChange } from './workspaces-state.js'

const read = callerAt(managementUrl)

/** Permitted on a page that has what `config.match` names in Main, to do or with `config.asks` to ask for (`offers`). */
export class CromboloOfferedInMainCondition extends UmbConditionBase {
  #unique
  #asked = 0
  #stop

  constructor(host, args) {
    super(host, args)
    this.permitted = false
    this.consumeContext(UMB_ENTITY_CONTEXT, (entity) => {
      this.observe(
        entity?.unique,
        (unique) => {
          this.#unique = unique
          this.#check()
        },
        'crombolo-in-main-unique',
      )
    })
    this.#stop = watchMain(() => this.#check())
  }

  async #check() {
    this.#asked += 1
    const asked = this.#asked
    const stands = this.#unique && !inAWorkspace() ? await standsInMain(this.#unique) : undefined
    if (asked !== this.#asked || !this.config) return
    this.permitted = offers(stands, this.config.match, this.config.asks)
  }

  destroy() {
    this.#asked += 1
    this.#stop?.()
    super.destroy()
  }
}

/**
 * Umbraco's dialog for the languages of a page, only those the action is for; undefined on Cancel.
 * Its *Unpublish* takes no other words, so asking for one is by the other.
 */
async function askLanguages(host, page, { action, asks }, cultures) {
  const [{ variants }, { items }] = await Promise.all([
    read(`/document/${page}`),
    read('/language?skip=0&take=1000'),
  ])
  const options = variants
    .filter(({ culture }) => cultures.includes(culture))
    .map((variant) => {
      const language = items.find(({ isoCode }) => isoCode === variant.culture)
      return {
        culture: variant.culture,
        segment: null,
        language: { ...language, entityType: 'language', unique: variant.culture },
        variant,
        unique: variant.culture,
      }
    })
  const { itemRepositoryAlias, referenceRepositoryAlias, configurationRepositoryAlias } =
    umbExtensionsRegistry.getByAlias(UNPUBLISHES_ONE)?.meta ?? {}
  const down = action === 'unpublish'
  const picked = await umbOpenModal(
    host,
    down && !asks ? UMB_CONTENT_UNPUBLISH_MODAL : UMB_CONTENT_PUBLISH_MODAL,
    {
      data: {
        options,
        pickableFilter: () => true,
        ...(down
          ? {
              unique: page,
              itemRepositoryAlias,
              referenceRepositoryAlias,
              configurationRepositoryAlias,
            }
          : {}),
        ...(down && !asks
          ? {}
          : {
              headline: dialogLabel(action, asks),
              description: MADE_WORDS.languages,
              confirmLabel: dialogLabel(action, asks),
            }),
      },
      value: { selection: down ? options.slice(0, 1).map(({ unique }) => unique) : cultures },
    },
  ).catch(() => undefined)
  return picked?.selection?.length ? picked.selection : undefined
}

/** The pages a change is being made for, so that a second press makes no second one. */
const making = new Set()

async function makeFor(host, page, does) {
  const { action } = does
  if (!page || making.has(page)) return
  making.add(page)
  try {
    const stands = await standsInMain(page)
    if (!stands) return
    const { ask, cultures } = toAsk(stands, action)
    const wanted = ask ? await askLanguages(host, page, does, cultures) : cultures
    if (ask && !wanted) return
    const answer = await workspacesApi.publishing(action, {
      page,
      asChange: true,
      ...(wanted ? { cultures: wanted } : {}),
    })
    if (!answer.change) throw new Error((answer.reasons ?? []).join(' '))
    tellWorkspacesChanged()
    showChange(answer.change.key, false, page)
  } catch (error) {
    const notifications = await host.getContext(UMB_NOTIFICATION_CONTEXT).catch(() => undefined)
    notifications?.peek('danger', { data: { message: error.message } })
  } finally {
    making.delete(page)
  }
}

export class CromboloMadeForPageBarAction extends UmbWorkspaceActionBase {
  async execute() {
    const context = await this.getContext(UMB_WORKSPACE_CONTEXT)
    this.disable()
    try {
      await makeFor(this, context?.getUnique?.(), this.args.meta)
    } finally {
      this.enable()
    }
  }
}

export class CromboloMadeForPageMenuAction extends UmbEntityActionBase {
  execute() {
    return makeFor(this, this.args.unique, this.args.meta)
  }
}

export function registerMadeForPage(extensionRegistry) {
  extensionRegistry.register({
    type: 'condition',
    alias: OFFERED_IN_MAIN,
    name: 'Crombolo Offered In Main',
    api: CromboloOfferedInMainCondition,
  })
  extensionRegistry.registerMany(
    madeForPageManifests({
      bar: CromboloMadeForPageBarAction,
      menu: CromboloMadeForPageMenuAction,
    }),
  )
}
