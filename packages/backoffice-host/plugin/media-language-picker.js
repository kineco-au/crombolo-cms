/**
 * Story 581: the media picker on a page. Where something picked varies by language, each is a
 * row saying its file in the page's language or what the page does without one; otherwise the
 * pictures are Umbraco's own. Its choosing, removing and dropping are Umbraco's either way.
 */
import { UmbChangeEvent } from '@umbraco-cms/backoffice/event'
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbInputRichMediaElement } from '@umbraco-cms/backoffice/media'
import { UMB_PROPERTY_DATASET_CONTEXT } from '@umbraco-cms/backoffice/property'
import { UmbPropertyEditorUiInteractionMemoryManager } from '@umbraco-cms/backoffice/property-editor'
import { UmbSorterController } from '@umbraco-cms/backoffice/sorter'
import { callerAt, managementUrl } from './api.js'
import { notIn, pickedRow, varies } from './language-model.js'
import { followLanguage } from './language-shown.js'

const management = callerAt(managementUrl, { workspace: true })

const idsOf = (keys) => keys.map((key) => `id=${encodeURIComponent(key)}`).join('&')

const byId = (list) => new Map(list.map((each) => [each.id, each]))

class CromboloRichMediaElement extends UmbInputRichMediaElement {
  static properties = {
    _items: { state: true },
    _urls: { state: true },
    _leavesOut: { state: true },
    _shown: { state: true },
    _pageCulture: { state: true },
  }

  #asked = ''

  #sorter = new UmbSorterController(this, {
    getUniqueOfElement: (element) => element.dataset.key,
    getUniqueOfModel: (entry) => entry.key,
    identifier: 'Crombolo.SorterIdentifier.MediaRows',
    itemSelector: '.row',
    containerSelector: '.rows',
    onChange: ({ model }) => {
      this.value = model
      this.dispatchEvent(new UmbChangeEvent())
    },
  })

  constructor() {
    super()
    this._items = new Map()
    this._urls = new Map()
    this._leavesOut = new Map()
    followLanguage(this, (shown) => {
      this._shown = shown
    })
    this.consumeContext(UMB_PROPERTY_DATASET_CONTEXT, (dataset) => {
      this._pageCulture = dataset?.getVariantId?.()?.culture ?? undefined
    })
  }

  willUpdate(changed) {
    super.willUpdate(changed)
    const keys = [...new Set((this.value ?? []).map((entry) => entry.mediaKey))].sort()
    if (keys.join() !== this.#asked) {
      this.#asked = keys.join()
      void this.#read(keys)
    }
    this.toggleAttribute('rows', this.#inRows())
    this.#sorter.setModel(this.value ?? [])
    if (this.readonly || this.max === 1) this.#sorter.disable()
    else this.#sorter.enable()
  }

  #inRows() {
    return (this.value ?? []).some((entry) => varies(this._items.get(entry.mediaKey)?.variants))
  }

  async #read(keys) {
    if (keys.length === 0) return
    const asked = this.#asked
    try {
      const items = await management(`/item/media?${idsOf(keys)}`)
      if (!items.some((item) => varies(item.variants))) {
        if (asked === this.#asked) this._items = byId(items)
        return
      }
      const types = [...new Set(items.map((item) => item.mediaType.id))]
      const [urls, ...read] = await Promise.all([
        management(`/media/urls?${idsOf(keys)}`),
        ...types.map((type) => management(`/media-type/${type}`).catch(() => undefined)),
      ])
      if (asked !== this.#asked) return
      this._urls = byId(urls)
      this._leavesOut = new Map(
        types.map((type, index) => [type, read[index]?.leaveOutWhereMissing === true]),
      )
      this._items = byId(items)
    } catch {
      // Umbraco's own pictures, which say what became of each themselves.
      if (asked === this.#asked) this._items = new Map()
    }
  }

  /** Umbraco's own button, hidden while the rows show, which asks before it removes. */
  #remove(key) {
    this.renderRoot.querySelector(`uui-card-media[id="${key}"] uui-action-bar uui-button`)?.click()
  }

  render() {
    const rows = this.#inRows()
    return html`${super.render()}
      <div class="all">
        <div class="rows" role=${rows ? 'list' : nothing}>
          ${
            rows
              ? repeat(
                  this._cards,
                  (card) => card.unique,
                  (card) => this.#row(card),
                )
              : nothing
          }
        </div>
        ${
          rows && !this.readonly && !(this.max === 1)
            ? html`<uui-button
                class="choose"
                look="outline"
                label=${this.localize.term('general_choose')}
                @click=${() => this.renderRoot.querySelector('#btn-add')?.click()}
              ></uui-button>`
            : nothing
        }
      </div>`
  }

  #row(card) {
    const item = this._items.get(card.media)
    const culture = this._pageCulture ?? this._shown?.culture
    const nameOf = this._shown?.nameOf ?? ((wanted) => wanted ?? '')
    const row = item
      ? pickedRow({
          variants: item.variants,
          urls: this._urls.get(card.media)?.urlInfos,
          leavesOut: this._leavesOut.get(item.mediaType.id) ?? false,
          culture,
          defaultCulture: this._shown?.defaultCulture,
          nameOf,
        })
      : { name: card.isNotFound ? this.localize.term('general_notFound') : card.name }
    const href = this.readonly || !item ? undefined : this._routeBuilder?.({ key: card.unique })
    return html`<div class="row" role="listitem" data-key=${card.unique} data-mark="media:${card.media}">
      <umb-icon name=${item?.mediaType.icon ?? card.icon ?? 'icon-picture'} aria-hidden="true"></umb-icon>
      <div class="about">
        <strong>${href ? html`<a href=${href} draggable="false">${row.name}</a>` : row.name}</strong>
        ${row.line ? html`<small>${row.line}</small>` : nothing}
      </div>
      ${
        card.isTrashed
          ? html`<uui-tag look="secondary" color="danger"
              >${this.localize.term('mediaPicker_trashed')}</uui-tag
            >`
          : nothing
      }
      ${row.missing ? html`<uui-tag look="secondary">${notIn(nameOf(culture))}</uui-tag>` : nothing}
      ${
        this.readonly
          ? nothing
          : html`<uui-button
              look="outline"
              label=${`${this.localize.term('general_remove')} ${row.name}`}
              @click=${() => this.#remove(card.unique)}
              >${this.localize.term('general_remove')}</uui-button
            >`
      }
    </div>`
  }

  static styles = [
    ...[UmbInputRichMediaElement.styles].flat(),
    css`
      :host([rows]) .container {
        display: none;
      }
      .rows {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-3);
      }
      .choose {
        margin-top: var(--uui-size-space-3);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--uui-size-space-3) var(--uui-size-space-4);
        padding: var(--uui-size-space-3) var(--uui-size-space-4);
        border: 1px solid var(--uui-color-border);
        border-radius: var(--uui-border-radius);
        background: var(--uui-color-surface);
      }
      .row[drag-placeholder] {
        opacity: 0.2;
      }
      .row umb-icon {
        font-size: 24px;
        color: var(--uui-color-selected);
      }
      .about {
        flex: 1 1 10em;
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
      .about a {
        color: inherit;
        text-decoration: none;
      }
      .about a:hover,
      .about a:focus-visible {
        text-decoration: underline;
      }
    `,
  ]
}

customElements.define('crombolo-rich-media', CromboloRichMediaElement)

export const languageMediaPicker = (Base) =>
  class CromboloMediaPickerElement extends Base {
    #memories = new UmbPropertyEditorUiInteractionMemoryManager(this, {
      memoryUniquePrefix: 'UmbMediaPicker',
    })

    set config(config) {
      super.config = config
      this.#memories.setPropertyEditorConfig(config)
    }

    get #input() {
      return this.renderRoot?.querySelector('crombolo-rich-media')
    }

    firstUpdated() {
      this.addFormControlElement(this.#input)
    }

    focus() {
      this.#input?.focus()
    }

    #changed(event) {
      const { value } = event.target
      this.value = value?.length ? value : undefined
      this.dispatchEvent(new UmbChangeEvent())
    }

    async #remember(event) {
      const memories = event.target.interactionMemories
      if (memories?.length) await this.#memories.saveMemoriesForPropertyEditor(memories)
      else await this.#memories.deleteMemoriesForPropertyEditor()
    }

    render() {
      return html`<crombolo-rich-media
        .allowedContentTypeIds=${this._allowedMediaTypes}
        .focalPointEnabled=${this._focalPointEnabled}
        .value=${this.value ?? []}
        .max=${this._max}
        .min=${this._min}
        .preselectedCrops=${this._preselectedCrops}
        .startNode=${this._startNode}
        .required=${this.mandatory}
        .requiredMessage=${this.mandatoryMessage}
        ?multiple=${this.multiple}
        ?readonly=${this.readonly}
        .interactionMemories=${this._interactionMemories}
        @change=${this.#changed}
        @interaction-memories-change=${this.#remember}
      ></crombolo-rich-media>`
    }
  }
