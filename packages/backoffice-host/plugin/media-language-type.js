/**
 * Story 581: whether a media type varies by language, and what stands in where a language has no
 * file: a section of its *Settings*. Umbraco's own request leaves the second out both ways, so
 * its repository is extended to carry it.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { umbHttpClient } from '@umbraco-cms/backoffice/http-client'
import { UMB_MEDIA_TYPE_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/media-type'
import { answered, FIELD, keepField, sending, withField } from './media-language-type-model.js'

umbHttpClient.interceptors.request.use((request) => withField(request))
umbHttpClient.interceptors.response.use((response) => keepField(response))

const carried = (answer) =>
  answer?.data
    ? { ...answer, data: { ...answer.data, [FIELD]: answered.get(answer.data.unique) ?? false } }
    : answer

export const languageTypeRepository = (Base) =>
  class CromboloMediaTypeRepository extends Base {
    constructor(host) {
      super(host)
      const source = this.detailDataSource
      const { read, create, update } = source
      const sent = (write) => async (model, parent) => {
        if (typeof model[FIELD] === 'boolean') sending.set(model.unique, model[FIELD])
        try {
          return carried(await write.call(source, model, parent))
        } finally {
          sending.delete(model.unique)
        }
      }
      source.read = async (unique) => carried(await read.call(source, unique))
      source.create = sent(create)
      source.update = sent(update)
    }
  }

export const languageTypeSettings = (Base) =>
  class CromboloMediaTypeSettingsElement extends Base {
    static properties = {
      _varies: { state: true },
      _leavesOut: { state: true },
      _locked: { state: true },
    }

    #workspace

    constructor() {
      super()
      this.consumeContext(UMB_MEDIA_TYPE_WORKSPACE_CONTEXT, (workspace) => {
        this.#workspace = workspace
        this.observe(
          workspace?.structure.ownerContentType,
          (type) => {
            this._varies = Boolean(type?.variesByCulture)
            this._leavesOut = Boolean(type?.[FIELD])
          },
          'crombolo-type-languages',
        )
        this.observe(
          workspace?.readOnlyGuard.permitted,
          (locked) => {
            this._locked = Boolean(locked)
          },
          'crombolo-type-locked',
        )
      })
    }

    render() {
      return html`${super.render()}
        <uui-box headline="Languages" data-mark="media-type-languages">
          <umb-property-layout alias="varyByLanguage" label="Vary by language">
            <div slot="editor">
              <uui-toggle
                label="Vary by language"
                ?checked=${this._varies}
                ?readonly=${this._locked}
                @change=${(event) => this.#workspace?.setVariesByCulture(event.target.checked)}
              ></uui-toggle>
            </div>
          </umb-property-layout>
          ${this._varies ? this.#missing() : nothing}
        </uui-box>`
    }

    #missing() {
      return html`<umb-property-layout alias="missingLanguage" label="When a language has no file">
        <div slot="editor">
          <uui-radio-group
            label="When a language has no file"
            .value=${this._leavesOut ? 'out' : 'default'}
            ?readonly=${this._locked}
            @change=${(event) =>
              this.#workspace?.structure.updateOwnerContentType({
                [FIELD]: event.target.value === 'out',
              })}
          >
            <uui-radio value="default" label="Use the default language’s"></uui-radio>
            <uui-radio value="out" label="Leave it out"></uui-radio>
          </uui-radio-group>
        </div>
      </umb-property-layout>`
    }

    static styles = [
      ...[Base.styles].flat(),
      css`
        uui-radio {
          display: flex;
        }
      `,
    ]
  }
