/**
 * Story 581: a media item's workspace, saving each language on its own: only the languages
 * edited are sent, and one whose name is cleared is taken away. Umbraco's own workspace, extended;
 * `media-languages.js` registers it in its place.
 */
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import { combineLatest, of, switchMap } from '@umbraco-cms/backoffice/external/rxjs'
import { UMB_APP_LANGUAGE_CONTEXT } from '@umbraco-cms/backoffice/language'
import { UmbVariantId } from '@umbraco-cms/backoffice/variant'
import { UMB_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/workspace'
import { editedOnly, takenAway } from './language-model.js'
import { languageEditor } from './media-language-split-view.js'
import { UploadsUnderWay } from './uploads-under-way.js'

export const languageWorkspace = (Base) =>
  class CromboloMediaWorkspaceContext extends Base {
    #leaving = []
    uploads = new UploadsUnderWay()

    constructor(host) {
      super(host)
      const routes = this.routes.getRoutes().filter((route) => route.path !== '**')
      // Emptied first: the same paths over again are taken for no change.
      this.routes.setRoutes([])
      this.routes.setRoutes(
        routes.map((route) => ({
          ...route,
          component: async () => languageEditor((await route.component()).default),
        })),
      )
    }

    async _processIncomingData(data) {
      const read = await super._processIncomingData(data)
      // A new item of a type that varies starts with no name for no language.
      return this.structure.getVariesByCulture()
        ? { ...read, variants: read.variants.filter((variant) => variant.culture) }
        : read
    }

    _handleSave(options) {
      const unique = this.getUnique()
      let waited = false
      const saved = this.uploads.save(() => {
        // Left while it waited: another item is open here by now, or none is.
        if (waited && !(this.getUnique() === unique && this.getHostElement().isConnected))
          return Promise.reject('The item was left before its file had arrived.')
        return super._handleSave(options)
      })
      waited = true
      return saved
    }

    async _determineVariantOptions() {
      const found = await super._determineVariantOptions()
      if (!this.getVariesByCulture() || this.getIsNew()) return found
      const changed = this.getChangedVariants().map((variant) => variant.culture)
      const selected = found.selected.filter((id) =>
        changed.includes(UmbVariantId.FromString(id).culture),
      )
      return {
        ...found,
        selected: selected.length > 0 ? selected : [UmbVariantId.CreateInvariant().toString()],
      }
    }

    async runMandatoryValidationForSaveData(saveData, variantIds = []) {
      this.#leaving = []
      if (!this.getVariesByCulture())
        return super.runMandatoryValidationForSaveData(saveData, variantIds)
      const languages = await this.getContext(UMB_APP_LANGUAGE_CONTEXT)
      const mandatory = (await languages?.getMandatoryLanguages()) ?? []
      this.#leaving = takenAway(
        this._data.getPersisted()?.variants,
        saveData.variants,
        mandatory.map((language) => language.unique),
      )
      const stays = (variant) => !this.#leaving.includes(variant.culture)
      return super.runMandatoryValidationForSaveData(
        { ...saveData, variants: saveData.variants.filter(stays) },
        variantIds.filter(stays),
      )
    }

    async _validateVariantsAndLog(variantIds) {
      const staying = variantIds?.filter((variant) => !this.#leaving.includes(variant.culture))
      return super._validateVariantsAndLog(staying)
    }

    async performCreateOrUpdate(variantIds, saveData) {
      if (!this.getVariesByCulture()) return super.performCreateOrUpdate(variantIds, saveData)
      return super.performCreateOrUpdate(variantIds, saveData, {
        update: async (media, saved) => {
          const cultures = saved.flatMap((variant) => (variant.culture ? [variant.culture] : []))
          const { data, error } = await this._detailRepository.save(editedOnly(media, cultures))
          if (!data || error) throw new Error('Error saving media', { cause: error })
          return data
        },
      })
    }
  }

/** Permitted while something open in the workspace may be saved: a language, or what all share. */
export class CromboloMediaWritableCondition extends UmbConditionBase {
  constructor(host, args) {
    super(host, args)
    this.permitted = true
    this.consumeContext(UMB_WORKSPACE_CONTEXT, (workspace) => {
      const sides = workspace?.splitView?.activeVariantsInfo
      if (!sides || !workspace.isWritableVariant) return
      const shared = UmbVariantId.CreateInvariant()
      this.observe(
        sides.pipe(
          switchMap((open) =>
            open.length === 0
              ? of([true])
              : combineLatest(
                  [shared, ...open.map((side) => UmbVariantId.Create(side))].map((variant) =>
                    workspace.isWritableVariant(variant),
                  ),
                ),
          ),
        ),
        (writable) => {
          if (this.config) this.permitted = writable.some(Boolean)
        },
        'crombolo-media-writable',
      )
    })
  }
}

export { CromboloMediaWritableCondition as api }
