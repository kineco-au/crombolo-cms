/**
 * Story 581: the media tree, grid and table in the language chosen under Site, an item missing
 * from it under its default language's name in brackets. Umbraco's own parts, each extended:
 * `media-languages.js` registers them in place of the ones they are given.
 */
import { MediaService } from '@umbraco-cms/backoffice/external/backend-api'
import { css, html, keyed } from '@umbraco-cms/backoffice/external/lit'
import { UMB_APP_LANGUAGE_CONTEXT } from '@umbraco-cms/backoffice/language'
import { tryExecute } from '@umbraco-cms/backoffice/resources'
import { callerAt, managementUrl } from './api.js'
import { notIn, shownName } from './language-model.js'
import { followLanguage } from './language-shown.js'

const MISSING = css`
  .missing {
    color: var(--umb-document-tree-item-draft-color);
  }
`

export const languageTreeItem = (Base) =>
  class CromboloMediaTreeItemElement extends Base {
    #shown

    constructor() {
      super()
      followLanguage(this, (shown) => {
        this.#shown = shown
        this.requestUpdate()
      })
    }

    renderLabel() {
      const { name, missing } = shownName(
        this._item?.variants,
        this.#shown?.culture,
        this.#shown?.defaultCulture,
      )
      return html`<span
        id="label"
        slot="label"
        class=${[missing ? 'missing' : '', this._noAccess ? 'noAccess' : ''].join(' ')}
        >${name}</span
      > `
    }

    static styles = [...[Base.styles].flat(), MISSING]
  }

/** A media item of the list, as Umbraco's own data source has it, in one language. */
export function listed(item, culture, defaultCulture) {
  const { name, missing } = shownName(item.variants, culture, defaultCulture)
  const variant =
    item.variants.find((each) => each.culture === (missing ? defaultCulture : culture)) ??
    item.variants[0]
  const { id: unique, icon, alias, collection } = item.mediaType
  return {
    unique: item.id,
    entityType: 'media',
    contentType: {
      unique,
      icon,
      alias,
      collection: collection ? { unique: collection.id } : null,
    },
    mediaType: { unique, icon, alias },
    icon,
    name,
    missing,
    culture,
    createDate: new Date(variant.createDate),
    updateDate: new Date(variant.updateDate),
    creator: item.creator,
    updater: item.creator,
    extension: item.extension ?? undefined,
    sortOrder: item.sortOrder,
    values: item.values
      .filter((value) => !value.culture || value.culture === (missing ? defaultCulture : culture))
      .map(({ alias: name, value }) => ({ alias: name, value })),
    flags: item.flags,
  }
}

const management = callerAt(managementUrl, { workspace: true })

export const languageListRepository = (Base) =>
  class CromboloMediaCollectionRepository extends Base {
    async requestCollection(filter) {
      const context = await this.getContext(UMB_APP_LANGUAGE_CONTEXT).catch(() => undefined)
      const culture = context?.getAppCulture()
      if (!culture) return super.requestCollection(filter)
      const defaultCulture = (await this.observe(context.appDefaultLanguage).asPromise())?.unique
      const query = new URLSearchParams({
        id: filter.unique ?? '',
        orderBy: filter.orderBy ?? 'updateDate',
        orderCulture: culture,
        orderDirection: filter.orderDirection === 'asc' ? 'Ascending' : 'Descending',
        skip: String(filter.skip ?? 0),
        take: String(filter.take ?? 100),
      })
      if (filter.dataTypeId) query.set('dataTypeId', filter.dataTypeId)
      if (filter.filter) query.set('filter', filter.filter)
      if (!filter.unique) query.delete('id')
      try {
        const { items, total } = await management(`/collection/media?${query}`)
        return {
          data: { items: items.map((item) => listed(item, culture, defaultCulture)), total },
        }
      } catch {
        // Umbraco's own request says why, as it does anywhere else.
        return super.requestCollection(filter)
      }
    }
  }

/** Story 915: sorted by the names shown, those of the language chosen. */
export const languageSortRepository = (Base) =>
  class CromboloMediaSortRepository extends Base {
    async sortChildrenOfByField(args) {
      const context = await this.getContext(UMB_APP_LANGUAGE_CONTEXT).catch(() => undefined)
      const culture = context?.getAppCulture()
      if (!culture || args.unique === undefined) return super.sortChildrenOfByField(args)
      const body = { field: args.field, direction: args.direction, culture }
      return tryExecute(
        this,
        args.unique
          ? MediaService.putMediaByIdSortChildren({ path: { id: args.unique }, body })
          : MediaService.putMediaRootSortChildren({ body }),
      )
    }
  }

export const languageList = (Base) =>
  class CromboloMediaCollectionContext extends Base {
    #culture

    constructor(host) {
      super(host)
      followLanguage(this, ({ culture }) => {
        const before = this.#culture
        this.#culture = culture
        if (before && before !== culture) this.loadCollection()
      })
    }
  }

export const languageCard = (Base) =>
  class CromboloMediaCardElement extends Base {
    #nameOf = (culture) => culture

    constructor() {
      super()
      followLanguage(this, ({ nameOf }) => {
        this.#nameOf = nameOf
        this.requestUpdate()
      })
    }

    render() {
      const { item } = this
      // Drawn again in another language, for the picture it has there.
      const card = keyed(item?.culture, super.render())
      return item?.missing
        ? html`${card}<uui-tag class="not-in" look="secondary"
              >${notIn(this.#nameOf(item.culture))}</uui-tag
            >`
        : card
    }

    static styles = [
      ...[Base.styles ?? []].flat(),
      css`
        :host {
          position: relative;
        }
        /* Above the name, which it would cover on a narrow card. */
        .not-in {
          position: absolute;
          right: var(--uui-size-space-4);
          bottom: 48px;
          pointer-events: none;
        }
      `,
    ]
  }
