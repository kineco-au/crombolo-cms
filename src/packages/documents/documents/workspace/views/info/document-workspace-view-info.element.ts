import { UmbDocumentVariantState } from '../../../variant-state.js';
import { UMB_DOCUMENT_PROPERTY_DATASET_CONTEXT, UMB_DOCUMENT_WORKSPACE_CONTEXT } from '../../../constants.js';
import type { UmbDocumentVariantModel } from '../../../types.js';
import { UMB_DOCUMENT_PUBLISHING_WORKSPACE_CONTEXT } from '../../../publishing/index.js';
import { UmbDocumentUrlRepository } from '../../../url/index.js';
import { css, customElement, html, ifDefined, nothing, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbModalRouteRegistrationController } from '@umbraco-cms/backoffice/router';
import { UMB_ITEM_PICKER_MODAL, umbOpenModal } from '@umbraco-cms/backoffice/modal';
import { UmbTemplateItemRepository } from '@umbraco-cms/backoffice/template';
import { createExtensionApiByAlias, umbCromboloHooks } from '@umbraco-cms/backoffice/extension-registry';
import { UMB_DATE_TIME_FORMAT_OPTIONS } from '@umbraco-cms/backoffice/utils';
import { UMB_IS_TRASHED_ENTITY_CONTEXT } from '@umbraco-cms/backoffice/recycle-bin';
import { UMB_SECTION_USER_PERMISSION_CONDITION_ALIAS } from '@umbraco-cms/backoffice/section';
import { UMB_SETTINGS_SECTION_ALIAS } from '@umbraco-cms/backoffice/settings';
import { UMB_WORKSPACE_MODAL } from '@umbraco-cms/backoffice/workspace';
import type { UmbDocumentTypeDetailModel } from '@umbraco-cms/backoffice/document-type';
import type { UmbModalRouteBuilder } from '@umbraco-cms/backoffice/router';

@customElement('umb-document-workspace-view-info')
export class UmbDocumentWorkspaceViewInfoElement extends UmbLitElement {
	@state()
	private _documentUnique = '';

	// Document Type
	@state()
	private _documentTypeUnique?: string = '';

	@state()
	private _documentTypeName?: string;

	@state()
	private _documentTypeIcon?: string;

	@state()
	private _allowedTemplates?: UmbDocumentTypeDetailModel['allowedTemplates'];

	// Template
	@state()
	private _templateUnique = '';

	@state()
	private _templateName?: string;

	@state()
	private _variant?: UmbDocumentVariantModel;

	@state()
	private _variantsWithPendingChanges: Array<any> = [];

	@state()
	private _hasSettingsAccess: boolean = false;

	@state()
	private _isTrashed: boolean = false;

	#workspaceContext?: typeof UMB_DOCUMENT_WORKSPACE_CONTEXT.TYPE;
	#templateRepository = new UmbTemplateItemRepository(this);
	#documentPublishingWorkspaceContext?: typeof UMB_DOCUMENT_PUBLISHING_WORKSPACE_CONTEXT.TYPE;

	@state()
	private _routeBuilder?: UmbModalRouteBuilder;

	/** Crombolo: where "Edit template" opens the page's type's template, for those who may. */
	@state()
	private _typeTemplateHref?: string;

	/** Crombolo: the page's link in the language shown, in General. */
	@state()
	private _link?: string;

	#urlRepository = new UmbDocumentUrlRepository(this);
	#linkAsked = '';

	constructor() {
		super();

		new UmbModalRouteRegistrationController(this, UMB_WORKSPACE_MODAL)
			.addAdditionalPath('general/:entityType')
			.onSetup((params) => {
				this.#workspaceContext?.contentTypeVarianceChangeRedirect.trackVarianceChange();
				return { data: { entityType: params.entityType, preset: {} } };
			})
			.observeRouteBuilder((routeBuilder) => {
				this._routeBuilder = routeBuilder;
			});

		this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (context) => {
			this.#workspaceContext = context;
			this._documentTypeUnique = this.#workspaceContext?.getContentTypeUnique();
			this.#observeContent();
			const type = this._documentTypeUnique;
			umbCromboloHooks.typeTemplateHref?.(type ?? '').then((href) => {
				if (type === this._documentTypeUnique) this._typeTemplateHref = href;
			});
		});

		this.consumeContext(UMB_DOCUMENT_PROPERTY_DATASET_CONTEXT, (context) => {
			this.observe(context?.currentVariant, (currentVariant) => {
				this._variant = currentVariant;
				this.#requestLink();
			});
		});

		this.consumeContext(UMB_DOCUMENT_PUBLISHING_WORKSPACE_CONTEXT, (instance) => {
			this.#documentPublishingWorkspaceContext = instance;
			this.#observePendingChanges();
		});

		this.consumeContext(UMB_IS_TRASHED_ENTITY_CONTEXT, (context) => {
			this.observe(
				context?.isTrashed,
				(isTrashed) => {
					this._isTrashed = isTrashed ?? false;
				},
				'_isTrashed',
			);
		});

		createExtensionApiByAlias(this, UMB_SECTION_USER_PERMISSION_CONDITION_ALIAS, [
			{
				config: {
					match: UMB_SETTINGS_SECTION_ALIAS,
				},
				onChange: (permitted: boolean) => {
					this._hasSettingsAccess = permitted;
				},
			},
		]);
	}

	#observeContent() {
		if (!this.#workspaceContext) return;

		this.observe(
			this.#workspaceContext.structure.ownerContentType,
			(documentType) => {
				this._documentTypeName = documentType?.name;
				this._documentTypeIcon = documentType?.icon;
				this._allowedTemplates = documentType?.allowedTemplates;
			},
			'_documentType',
		);

		this.observe(
			this.#workspaceContext.unique,
			(unique) => {
				this._documentUnique = unique!;
				this.#requestLink();
			},
			'_documentUnique',
		);

		this.observe(
			this.#workspaceContext.templateId,
			async (templateUnique) => {
				this._templateUnique = templateUnique!;
				if (!templateUnique) return;

				const { data } = await this.#templateRepository.requestItems([templateUnique]);
				if (!data?.length) return;
				this._templateName = data[0].name;
			},
			'_templateUnique',
		);
	}

	#observePendingChanges() {
		this.observe(
			this.#documentPublishingWorkspaceContext?.publishedPendingChanges.variantsWithChanges,
			(variants) => {
				this._variantsWithPendingChanges = variants || [];
			},
			'_observePendingChanges',
		);
	}

	// Crombolo: General names the page's link, asked again as the language or its state changes.
	async #requestLink() {
		const unique = this._documentUnique;
		const culture = this._variant?.culture ?? undefined;
		const asked = `${unique}|${culture ?? ''}|${this._variant?.state ?? ''}`;
		if (!unique || asked === this.#linkAsked) return;
		this.#linkAsked = asked;
		const { data } = await this.#urlRepository.requestUrls([unique], culture);
		if (asked !== this.#linkAsked) return;
		const urls = data?.[0]?.urls ?? [];
		this._link = (urls.find((u) => (u.culture ?? undefined) === culture) ?? urls[0])?.url ?? undefined;
	}

	#renderLink() {
		if (!this._link) return nothing;
		const href = this._link.includes('.') && !this._link.includes('//') ? `//${this._link}` : this._link;
		return html`<div class="general-item">
			<strong>Link</strong>
			<a href=${href} target="_blank" rel="noopener">${this._link}</a>
		</div>`;
	}

	#hasPendingChanges(variant: UmbDocumentVariantModel) {
		return this._variantsWithPendingChanges.some((x) => x.variantId.compare(variant));
	}

	#renderStateTag() {
		switch (this._variant?.state) {
			case UmbDocumentVariantState.DRAFT:
				return html`
					<uui-tag look="secondary" label=${this.localize.term('content_unpublished')}>
						${this.localize.term('content_unpublished')}
					</uui-tag>
				`;
			// TODO: The pending changes state can be removed once the management Api removes this state
			// We should also make our own state model for this
			case UmbDocumentVariantState.PUBLISHED:
			case UmbDocumentVariantState.PUBLISHED_PENDING_CHANGES: {
				const term = this.#hasPendingChanges(this._variant) ? 'content_publishedPendingChanges' : 'content_published';
				return html`
					<uui-tag color="positive" look="primary" label=${this.localize.term(term)}>
						${this.localize.term(term)}
					</uui-tag>
				`;
			}
			case UmbDocumentVariantState.TRASHED:
				return html`
					<uui-tag color="danger" look="primary" label=${this.localize.term('content_trashed')}>
						${this.localize.term('content_trashed')}
					</uui-tag>
				`;
			default:
				return html`
					<uui-tag look="primary" label=${this.localize.term('content_notCreated')}>
						${this.localize.term('content_notCreated')}
					</uui-tag>
				`;
		}
	}

	// Crombolo: General is a section at the top, its items side by side, and the info apps below it.
	override render() {
		return html`
			<uui-box headline=${this.localize.term('general_general')} id="general-section">
				<div class="general-items">${this.#renderGeneralSection()}</div>
			</uui-box>
			<div class="container">
				<umb-extension-slot id="workspace-info-apps" type="workspaceInfoApp"></umb-extension-slot>
			</div>
		`;
	}

	#renderGeneralSection() {
		const editDocumentTypePath = this._routeBuilder?.({ entityType: 'document-type' }) ?? '';

		return html`
			<div class="general-item"><span>${this.#renderStateTag()}</span></div>
			${this.#renderCreateDate()} ${this.#renderUpdateDate()} ${this.#renderPublishDate()}
			${this.#renderScheduledPublishDate()} ${this.#renderScheduledUnpublishDate()}

			<div class="general-item">
				<strong><umb-localize key="content_documentType">Document Type</umb-localize></strong>
				<uui-ref-node-document-type
					standalone
					href=${ifDefined(
						this._hasSettingsAccess ? editDocumentTypePath + 'edit/' + this._documentTypeUnique : undefined,
					)}
					?readonly=${!this._hasSettingsAccess || this._isTrashed}
					name=${ifDefined(this.localize.string(this._documentTypeName ?? ''))}>
					<umb-icon slot="icon" name=${ifDefined(this._documentTypeIcon)}></umb-icon>
				</uui-ref-node-document-type>
			</div>
			${this.#renderLink()} ${this.#renderTemplateInput()}
			<div class="general-item">
				<strong><umb-localize key="template_id">Id</umb-localize></strong>
				<span>${this._documentUnique}</span>
			</div>
		`;
	}

	#renderTypeTemplate() {
		if (!this._templateUnique && !this._typeTemplateHref) return nothing;
		return html`
			<div class="general-item">
				<strong><umb-localize key="template_template">Template</umb-localize></strong>
				${this._templateUnique ? html`<span>${this._templateName}</span>` : nothing}
				${this._typeTemplateHref && !this._isTrashed
					? html`<uui-button look="secondary" label="Edit template" href=${this._typeTemplateHref}></uui-button>`
					: nothing}
			</div>
		`;
	}

	#renderTemplateInput() {
		// Crombolo: a page's template is its type's, named here and edited on the type.
		if (umbCromboloHooks.typeTemplateHref) return this.#renderTypeTemplate();
		if (this._allowedTemplates?.length === 0 && !this._templateUnique) return nothing;

		const editTemplatePath = this._routeBuilder?.({ entityType: 'template' }) ?? '';

		return html`
			<div class="general-item">
				<strong><umb-localize key="template_template">Template</umb-localize></strong>
				${this._templateUnique
					? html`
							<uui-ref-node
								standalone
								name=${ifDefined(this._templateName)}
								href=${ifDefined(
									this._hasSettingsAccess ? editTemplatePath + 'edit/' + this._templateUnique : undefined,
								)}
								?readonly=${!this._hasSettingsAccess || this._isTrashed}
								style=${ifDefined(!this.#isTemplateAllowed ? 'color: var(--uui-color-danger)' : undefined)}
								title=${ifDefined(!this.#isTemplateAllowed ? this.localize.term('template_notAllowed') : undefined)}>
								<uui-icon slot="icon" name=${!this.#isTemplateAllowed ? 'icon-alert' : 'icon-document-html'}></uui-icon>
								${!this._isTrashed
									? html` <uui-action-bar slot="actions">
											${this._allowedTemplates?.length
												? html`<uui-button
														label=${this.localize.term('general_choose')}
														@click=${this.#openTemplatePicker}></uui-button>`
												: nothing}
											<uui-button
												label=${this.localize.term('general_remove')}
												@click=${this.#removeTemplate}></uui-button>
										</uui-action-bar>`
									: nothing}
							</uui-ref-node>
						`
					: html`
							<uui-button
								label=${this.localize.term('general_choose')}
								look="placeholder"
								@click=${this.#openTemplatePicker}></uui-button>
						`}
			</div>
		`;
	}

	#renderCreateDate() {
		if (!this._variant?.createDate) return nothing;
		return this.#renderDate(this._variant.createDate, 'content_createDate', 'Created');
	}

	#renderUpdateDate() {
		if (!this._variant?.updateDate) return nothing;
		return this.#renderDate(this._variant.updateDate, 'content_updateDate', 'Last edited');
	}

	#renderPublishDate() {
		if (!this._variant?.publishDate) return nothing;
		return this.#renderDate(this._variant.publishDate, 'content_lastPublished', 'Last published');
	}

	#renderScheduledPublishDate() {
		if (!this._variant?.scheduledPublishDate) return nothing;
		return this.#renderDate(this._variant.scheduledPublishDate, 'content_releaseDate', 'Publish at');
	}

	#renderScheduledUnpublishDate() {
		if (!this._variant?.scheduledUnpublishDate) return nothing;
		return this.#renderDate(this._variant.scheduledUnpublishDate, 'content_expireDate', 'Remove at');
	}

	#renderDate(date: string, labelKey: string, labelText: string) {
		return html`
			<div class="general-item">
				<strong><umb-localize .key=${labelKey}>${labelText}</umb-localize></strong>
				<span>
					<umb-localize-date .date=${date} .options=${UMB_DATE_TIME_FORMAT_OPTIONS}></umb-localize-date>
				</span>
			</div>
		`;
	}

	get #isTemplateAllowed(): boolean {
		if (!this._templateUnique) return true;
		if (!this._allowedTemplates || this._allowedTemplates.length === 0) return false;
		return this._allowedTemplates.some((t) => t.id === this._templateUnique);
	}

	#removeTemplate() {
		this.#workspaceContext?.setTemplate(null);
	}

	async #openTemplatePicker() {
		const allowedTemplateIds = this._allowedTemplates?.map((template) => template.id) ?? [];
		const allowedTemplates = allowedTemplateIds.length
			? ((await this.#templateRepository.requestItems(allowedTemplateIds)).data ?? [])
			: [];

		const currentLabel = this.localize.term('general_current');

		const result = await umbOpenModal(this, UMB_ITEM_PICKER_MODAL, {
			data: {
				headline: '#general_choose',
				items: allowedTemplates
					.sort((a, b) => a.name.localeCompare(b.name))
					.map((template) => ({
						label: template.name,
						value: template.unique,
						icon: 'icon-document-html',
						// The item picker cannot pre-select an item, so the current template is marked in its description.
						description:
							template.unique === this._templateUnique ? `${template.alias} (${currentLabel})` : template.alias,
					})),
			},
		}).catch(() => undefined);

		if (!result?.value) return;

		this.#workspaceContext?.setTemplate(result.value);
	}

	static override styles = [
		css`
			:host {
				display: flex;
				flex-direction: column;
				gap: var(--uui-size-layout-1);
				padding: var(--uui-size-layout-1);
			}

			.general-items {
				display: grid;
				grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
				gap: var(--uui-size-space-6) var(--uui-size-layout-1);
			}

			.general-items a {
				overflow-wrap: anywhere;
			}

			div.container {
				display: flex;
				flex-direction: column;
				gap: var(--uui-size-layout-1);
			}

			//General section

			#general-section {
				display: flex;
				flex-direction: column;
			}

			.general-item {
				display: flex;
				flex-direction: column;
				gap: var(--uui-size-space-1);
			}

			.variant-state {
				display: flex;
				gap: var(--uui-size-space-4);
			}

			.variant-state > span {
				color: var(--uui-color-divider-emphasis);
			}

			uui-ref-node-document-type[readonly] {
				padding-top: 7px;
				padding-bottom: 7px;
			}
		`,
	];
}

export default UmbDocumentWorkspaceViewInfoElement;

declare global {
	interface HTMLElementTagNameMap {
		'umb-document-workspace-view-info': UmbDocumentWorkspaceViewInfoElement;
	}
}
