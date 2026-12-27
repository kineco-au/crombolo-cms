/**
 * Story 923: the compositions offered to an open type are those its save takes. Umbraco's own
 * request doesn't say whether the type varies by language, nor that a new one is a form's.
 */
import { UMB_CONTENT_TYPE_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/content-type'
import { DocumentTypeService, MediaTypeService } from '@umbraco-cms/backoffice/external/backend-api'
import { tryExecute } from '@umbraco-cms/backoffice/resources'
import { compositionsAsked } from './form-field-model.js'

const offering = (ask) => (Base) =>
  class CromboloCompositionRepository extends Base {
    async availableCompositions(args) {
      const workspace = await this.getContext(UMB_CONTENT_TYPE_WORKSPACE_CONTEXT).catch(
        () => undefined,
      )
      const type = workspace?.structure.getOwnerContentType()
      if (!type) return super.availableCompositions(args)
      const body = compositionsAsked(args, type, window.location.pathname)
      const { data, error } = await tryExecute(this, ask(body))
      return { data: data?.map(({ id, ...one }) => ({ unique: id, ...one })), error }
    }
  }

export const typeCompositions = offering((body) =>
  DocumentTypeService.postDocumentTypeAvailableCompositions({ body }),
)

export const mediaTypeCompositions = offering(({ isElement, isForm, ...body }) =>
  MediaTypeService.postMediaTypeAvailableCompositions({ body }),
)
