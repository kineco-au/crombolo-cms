/**
 * Story 581: the file of a media item that varies by language, one for each: its name, kind and
 * size, *Replace* and *Clear file*, or *Download* for whoever may only read the language. Any
 * other upload field is Umbraco's own. Registered by `media-languages.js` in its place.
 * Story 1355: it tells the item's workspace while a file is on its way, so that *Save* waits.
 */

import { UmbChangeEvent } from '@umbraco-cms/backoffice/event'
import { css, html, ifDefined, nothing } from '@umbraco-cms/backoffice/external/lit'
import { ensureMediaNameFromFile, UMB_MEDIA_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/media'
import {
  UMB_PROPERTY_CONTEXT,
  UMB_PROPERTY_DATASET_CONTEXT,
} from '@umbraco-cms/backoffice/property'
import { fileFacts, fileNameOf } from './language-model.js'

export const languageFile = (Base) =>
  class CromboloUploadFieldElement extends Base {
    static properties = {
      readonly: { type: Boolean, reflect: true },
      _byLanguage: { state: true },
      _bytes: { state: true },
      _uploaded: { state: true },
    }

    #controlled = false
    #uploads

    constructor() {
      super()
      this.readonly = false
      this.consumeContext(UMB_MEDIA_WORKSPACE_CONTEXT, (workspace) => {
        this.#uploads = workspace?.uploads
      })
      this.consumeContext(UMB_PROPERTY_DATASET_CONTEXT, (dataset) => {
        void this.#readBytes(dataset)
        this.consumeContext(UMB_PROPERTY_CONTEXT, (property) => {
          this.observe(
            property?.variantId,
            (variant) => {
              if (variant)
                this._byLanguage =
                  dataset?.getEntityType?.() === 'media' && Boolean(variant.culture)
            },
            'crombolo-file-language',
          )
        })
      })
    }

    async #readBytes(dataset) {
      if (dataset?.getEntityType?.() !== 'media') return
      this.observe(
        await dataset.propertyValueByAlias('umbracoBytes'),
        (bytes) => {
          this._bytes = bytes
        },
        'crombolo-file-bytes',
      )
    }

    disconnectedCallback() {
      super.disconnectedCallback()
      this.#uploads?.tell(this, false)
    }

    #onProgress = ({ loaded, total }) => this.#uploads?.tell(this, loaded < total)

    firstUpdated() {}

    updated(changed) {
      super.updated?.(changed)
      if (this.#controlled || !this.renderRoot.querySelector('umb-input-upload-field')) return
      this.#controlled = true
      super.firstUpdated(changed)
    }

    #set(value) {
      if (this._uploaded) URL.revokeObjectURL(this._uploaded.address)
      this._uploaded = undefined
      this.value = value
    }

    #onUpload = (event) => {
      event.stopImmediatePropagation()
      const [item] = event.target.value ?? []
      if (item?.status !== 'complete' || !item.temporaryFile?.file) return
      const { file, temporaryUnique } = item.temporaryFile
      const address = URL.createObjectURL(file)
      this.#set({ src: address, temporaryFileId: temporaryUnique })
      this._uploaded = { address, name: file.name, size: file.size }
      void ensureMediaNameFromFile(this, file)
      this.dispatchEvent(new UmbChangeEvent())
    }

    #clear() {
      this.#set(undefined)
      this.dispatchEvent(new UmbChangeEvent())
    }

    #dropzone(id) {
      return html`<umb-input-dropzone
        id=${id}
        standalone
        disable-folder-upload
        accept=${ifDefined(this._fileExtensions?.join(',') || undefined)}
        @change=${this.#onUpload}
        @progress=${this.#onProgress}
      >
        <div class="drop">
          <span>Drop a file here</span>
          <uui-button look="outline" label="Choose a file"></uui-button>
        </div>
      </umb-input-dropzone>`
    }

    #file(src) {
      const uploaded = this._uploaded?.address === src ? this._uploaded : undefined
      const name = uploaded?.name ?? fileNameOf(src)
      return html`<div class="file">
        <umb-icon name="icon-document" aria-hidden="true"></umb-icon>
        <div class="about">
          <strong>${name}</strong>
          <small>${fileFacts(name, uploaded?.size ?? this._bytes)}</small>
        </div>
        ${
          this.readonly
            ? html`<uui-button
                look="outline"
                label=${`Download ${name}`}
                href=${src}
                target="_blank"
                >Download</uui-button
              >`
            : html`<uui-button
                  look="outline"
                  label="Replace"
                  @click=${() => this.renderRoot.querySelector('#replacing').browse()}
                ></uui-button>
                <uui-button look="outline" label="Clear file" @click=${this.#clear}></uui-button>
                <div class="hidden" aria-hidden="true" inert>${this.#dropzone('replacing')}</div>`
        }
      </div>`
    }

    render() {
      if (this._byLanguage === undefined) return nothing
      if (!this._byLanguage)
        return this.readonly ? html`<div inert>${super.render()}</div>` : super.render()
      if (this.value?.src) return this.#file(this.value.src)
      return this.readonly ? nothing : this.#dropzone('first')
    }

    static styles = [
      ...[Base.styles ?? []].flat(),
      css`
        .file {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: var(--uui-size-space-4);
        }
        .file umb-icon {
          font-size: 34px;
          color: var(--uui-color-selected);
        }
        .about {
          flex: 1 1 12em;
          min-width: 0;
          overflow-wrap: anywhere;
        }
        .about strong,
        .about small {
          display: block;
        }
        .about small {
          color: var(--uui-color-text-alt);
        }
        .drop {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: var(--uui-size-space-3);
        }
        .hidden {
          position: absolute;
          width: 0;
          height: 0;
          overflow: hidden;
        }
      `,
    ]
  }
