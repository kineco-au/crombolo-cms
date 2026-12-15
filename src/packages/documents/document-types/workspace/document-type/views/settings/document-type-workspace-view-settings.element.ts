import { UMB_DOCUMENT_TYPE_WORKSPACE_CONTEXT } from '../../document-type-workspace.context-token.js';
import { UmbDocumentTypeConfigurationRepository } from '../../../../configuration/configuration.repository.js';
import type { UmbInputDocumentTypeElement } from '../../../../components/input-document-type/input-document-type.element.js';
import {
	css,
	html,
	customElement,
	state,
	when,
	nothing,
	type PropertyValues,
} from '@umbraco-cms/backoffice/external/lit';
import { UmbTextStyles } from '@umbraco-cms/backoffice/style';
import type { UUIBooleanInputEvent, UUIToggleElement } from '@umbraco-cms/backoffice/external/uui';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import type { UmbWorkspaceViewElement } from '@umbraco-cms/backoffice/workspace';
import type {
	UmbContentTypeSortModel,
	UmbInputContentTypeCollectionConfigurationElement,
} from '@umbraco-cms/backoffice/content-type';
import { umbCromboloHooks, type UmbCromboloTypeKind } from '@umbraco-cms/backoffice/extension-registry';

/**
 * Crombolo: a type's Settings, with what was its Structure tab (story 526). Each box shows
 * only what the type's kind can hold, and a box with nothing for it is not shown.
 */
@customElement('umb-document-type-workspace-view-settings')
export class UmbDocumentTypeWorkspaceViewSettingsElement extends UmbLitElement implements UmbWorkspaceViewElement {
	#workspaceContext?: typeof UMB_DOCUMENT_TYPE_WORKSPACE_CONTEXT.TYPE;

	@state()
	private _variesByCulture?: boolean;

	@state()
	private _variesBySegment?: boolean;

	@state()
	private _isElement?: boolean;

	@state()
	private _kind?: UmbCromboloTypeKind;

	@state()
	private _keepAllVersionsNewerThanDays?: number | null;

	@state()
	private _keepLatestVersionPerDayForDays?: number | null;

	@state()
	private _preventCleanup?: boolean;

	@state()
	private _useSegments?: boolean;

	@state()
	private _allowedAtRoot?: boolean;

	@state()
	private _allowedInLibrary?: boolean;

	@state()
	private _siteSearch?: boolean;

	@state()
	private _allowedContentTypeUniques?: Array<string>;

	@state()
	private _collection?: string | null;

	@state()
	private _isReadOnly = false;

	#configurationRepository = new UmbDocumentTypeConfigurationRepository(this);

	constructor() {
		super();

		this.consumeContext(UMB_DOCUMENT_TYPE_WORKSPACE_CONTEXT, (documentTypeContext) => {
			this.#workspaceContext = documentTypeContext;
			this.#observeDocumentType();
		});
	}

	protected override async firstUpdated(_changedProperties: PropertyValues): Promise<void> {
		super.firstUpdated(_changedProperties);
		// TODO: cache this request
		const { data } = await this.#configurationRepository.requestConfiguration();

		if (data) {
			this._useSegments = data.useSegments;
		}
	}

	#observeDocumentType() {
		if (!this.#workspaceContext) return;

		this.observe(
			this.#workspaceContext.readOnlyGuard.permitted,
			(isReadOnly) => (this._isReadOnly = isReadOnly ?? false),
			'_observeIsReadOnly',
		);
		this.observe(
			this.#workspaceContext.variesByCulture,
			(variesByCulture) => (this._variesByCulture = variesByCulture),
		);
		this.observe(
			this.#workspaceContext.variesBySegment,
			(variesBySegment) => (this._variesBySegment = variesBySegment),
		);
		this.observe(this.#workspaceContext.isElement, (isElement) => (this._isElement = isElement));
		this.observe(this.#workspaceContext.unique, async (unique) => {
			this._kind = unique ? await umbCromboloHooks.typeKind?.(unique) : undefined;
		});

		this.observe(
			this.#workspaceContext.allowedAtRoot,
			(allowedAtRoot) => (this._allowedAtRoot = allowedAtRoot),
		);

		this.observe(
			this.#workspaceContext.allowedInLibrary,
			(allowedInLibrary) => (this._allowedInLibrary = allowedInLibrary),
		);

		this.observe(this.#workspaceContext.siteSearch, (siteSearch) => (this._siteSearch = siteSearch));

		this.observe(this.#workspaceContext.allowedContentTypes, (allowedContentTypes) => {
			const oldValue = this._allowedContentTypeUniques;
			this._allowedContentTypeUniques = allowedContentTypes
				?.map((x) => x.contentType.unique)
				.filter((x) => x !== undefined) as Array<string>;
			this.requestUpdate('_allowedContentTypeUniques', oldValue);
		});

		this.observe(this.#workspaceContext.collection, (collection) => (this._collection = collection?.unique));

		this.observe(this.#workspaceContext.cleanup, (cleanup) => {
			this._preventCleanup = cleanup?.preventCleanup;
			this._keepAllVersionsNewerThanDays = cleanup?.keepAllVersionsNewerThanDays;
			this._keepLatestVersionPerDayForDays = cleanup?.keepLatestVersionPerDayForDays;
		});
	}

	/** The type's kind: as Crombolo says it, else from whether it is an element type. */
	get #kindShown(): UmbCromboloTypeKind {
		return this._kind ?? (this._isElement ? 'block' : 'page');
	}

	#setCleanup() {
		this.#workspaceContext?.setCleanup({
			preventCleanup: this._preventCleanup ?? false,
			keepAllVersionsNewerThanDays: this._keepAllVersionsNewerThanDays,
			keepLatestVersionPerDayForDays: this._keepLatestVersionPerDayForDays,
		});
	}

	#onChangeCleanUp(event: UUIBooleanInputEvent) {
		this._preventCleanup = !event.target.checked;
		if (this._preventCleanup) {
			this._keepAllVersionsNewerThanDays = null;
			this._keepLatestVersionPerDayForDays = null;
		}
		this.#setCleanup();
	}

	#onChangeKeepAllVersionsNewerThanDays(event: Event & { target: HTMLInputElement }) {
		this._keepAllVersionsNewerThanDays = parseInt(event.target.value);
		this.#setCleanup();
	}

	#onChangeKeepLatestVersionPerDayForDays(event: Event & { target: HTMLInputElement }) {
		this._keepLatestVersionPerDayForDays = parseInt(event.target.value);
		this.#setCleanup();
	}

	override render() {
		const kind = this.#kindShown;
		return html`
			${this.#renderStructure(kind)} ${kind === 'page' ? this.#renderPresentation() : nothing}
			${this.#renderVariations(kind)}
			${kind === 'page' || (kind === 'block' && this._allowedInLibrary) ? this.#renderHistoryCleanup() : nothing}
		`;
	}

	#renderStructure(kind: UmbCromboloTypeKind) {
		if (kind === 'composition') return nothing;
		return html`
			<uui-box headline=${this.localize.term('contentTypeEditor_structure')}>
				${kind === 'block'
					? html`
							<umb-property-layout
								alias="library"
								label=${this.localize.term('contentTypeEditor_allowInLibraryHeading')}>
								<div slot="description">${this.localize.term('contentTypeEditor_allowInLibraryDescription')}</div>
								<div slot="editor">
									<uui-toggle
										label=${this.localize.term('contentTypeEditor_allowInLibraryHeading')}
										?checked=${this._allowedInLibrary}
										?readonly=${this._isReadOnly}
										@change=${(e: CustomEvent) => {
											this.#workspaceContext?.setAllowedInLibrary((e.target as UUIToggleElement).checked);
										}}></uui-toggle>
								</div>
							</umb-property-layout>
						`
					: html`
							<umb-property-layout alias="Root" label=${this.localize.term('contentTypeEditor_allowAtRootHeading')}>
								<div slot="description">${this.localize.term('contentTypeEditor_allowAtRootDescription')}</div>
								<div slot="editor">
									<uui-toggle
										label=${this.localize.term('contentTypeEditor_allowAtRootHeading')}
										?checked=${this._allowedAtRoot}
										?readonly=${this._isReadOnly}
										@change=${(e: CustomEvent) => {
											this.#workspaceContext?.setAllowedAtRoot((e.target as UUIToggleElement).checked);
										}}></uui-toggle>
								</div>
							</umb-property-layout>
							<umb-property-layout
								alias="ChildNodeType"
								label=${this.localize.term('contentTypeEditor_childNodesHeading')}>
								<div slot="description">${this.localize.term('contentTypeEditor_childNodesDescription')}</div>
								<div slot="editor">
									<umb-input-document-type
										.documentTypesOnly=${true}
										.selection=${this._allowedContentTypeUniques ?? []}
										?readonly=${this._isReadOnly}
										@change="${(e: CustomEvent & { target: UmbInputDocumentTypeElement }) => {
											const sorted: Array<UmbContentTypeSortModel> = e.target.selection.map((id, index) => ({
												contentType: { unique: id },
												sortOrder: index,
											}));
											this.#workspaceContext?.setAllowedContentTypes(sorted);
										}}">
									</umb-input-document-type>
								</div>
							</umb-property-layout>
						`}
			</uui-box>
		`;
	}

	#renderPresentation() {
		return html`
			<uui-box headline=${this.localize.term('contentTypeEditor_presentation')}>
				<umb-property-layout alias="collection" label="${this.localize.term('contentTypeEditor_collection')}">
					<div slot="description">${this.localize.term('contentTypeEditor_collectionDescription')}</div>
					<div slot="editor">
						<umb-input-content-type-collection-configuration
							default-value="c0808dd3-8133-4e4b-8ce8-e2bea84a96a4"
							.value=${this._collection ?? undefined}
							?readonly=${this._isReadOnly}
							@change=${(e: CustomEvent) => {
								const unique = (e.target as UmbInputContentTypeCollectionConfigurationElement).value as string;
								this.#workspaceContext?.setCollection({ unique });
							}}>
						</umb-input-content-type-collection-configuration>
					</div>
				</umb-property-layout>
				<umb-property-layout alias="siteSearch" label=${this.localize.term('contentTypeEditor_siteSearchHeading')}>
					<div slot="description">${this.localize.term('contentTypeEditor_siteSearchDescription')}</div>
					<div slot="editor">
						<uui-toggle
							label=${this.localize.term('contentTypeEditor_siteSearchHeading')}
							?checked=${this._siteSearch !== false}
							@change=${(e: CustomEvent) => {
								this.#workspaceContext?.setSiteSearch((e.target as UUIToggleElement).checked);
							}}></uui-toggle>
					</div>
				</umb-property-layout>
			</uui-box>
		`;
	}

	#renderVariations(kind: UmbCromboloTypeKind) {
		return html`
			<uui-box headline="Data variations">
				<umb-property-layout
					alias="VaryByCulture"
					label=${this.localize.term('contentTypeEditor_cultureVariantHeading')}>
					<div slot="description">
						<umb-localize key="contentTypeEditor_cultureVariantDescription"
							>Allow editors to create content of different languages.</umb-localize
						>
					</div>
					<div slot="editor">
						<uui-toggle
							?checked=${this._variesByCulture}
							?readonly=${this._isReadOnly}
							@change=${(e: CustomEvent) => {
								this.#workspaceContext?.setVariesByCulture((e.target as UUIToggleElement).checked);
							}}
							label=${this.localize.term('contentTypeEditor_cultureVariantLabel')}></uui-toggle>
					</div>
				</umb-property-layout>
				${kind === 'page' ? this.#renderVaryBySegmentProperty() : nothing}
			</uui-box>
		`;
	}

	#renderHistoryCleanup() {
		const cleanUp = !(this._preventCleanup ?? false);
		return html`
			<uui-box headline=${this.localize.term('contentTypeEditor_historyCleanupHeading')}>
				<umb-property-layout
					alias="HistoryCleanup"
					label=${this.localize.term('contentTypeEditor_historyCleanupCleanUp')}>
					<div slot="editor">
						<uui-form-layout-item>
							<uui-toggle
								id="clean-up"
								label=${this.localize.term('contentTypeEditor_historyCleanupCleanUp')}
								.checked=${cleanUp}
								?readonly=${this._isReadOnly}
								@change=${this.#onChangeCleanUp}></uui-toggle>
						</uui-form-layout-item>
						${when(
							cleanUp,
							() => html`
								<uui-form-layout-item>
									<uui-label slot="label" for="versions-newer-than-days">
										<umb-localize key="contentTypeEditor_historyCleanupKeepAllVersionsNewerThanDays"
											>Keep all versions for … days</umb-localize
										>
									</uui-label>
									<uui-input
										type="number"
										id="versions-newer-than-days"
										min="0"
										label=${this.localize.term('contentTypeEditor_historyCleanupKeepAllVersionsNewerThanDays')}
										placeholder="7"
										.value=${this._keepAllVersionsNewerThanDays?.toString() ?? ''}
										?readonly=${this._isReadOnly}
										@change=${this.#onChangeKeepAllVersionsNewerThanDays}></uui-input>
								</uui-form-layout-item>
								<uui-form-layout-item>
									<uui-label slot="label" for="latest-version-per-day-days">
										<umb-localize key="contentTypeEditor_historyCleanupKeepLatestVersionPerDayForDays"
											>Then keep one a day for … days</umb-localize
										>
									</uui-label>
									<uui-input
										type="number"
										id="latest-version-per-day-days"
										min="0"
										label=${this.localize.term('contentTypeEditor_historyCleanupKeepLatestVersionPerDayForDays')}
										placeholder="90"
										.value=${this._keepLatestVersionPerDayForDays?.toString() ?? ''}
										?readonly=${this._isReadOnly}
										@change=${this.#onChangeKeepLatestVersionPerDayForDays}></uui-input>
								</uui-form-layout-item>
							`,
						)}
					</div>
				</umb-property-layout>
			</uui-box>
		`;
	}

	#renderVaryBySegmentProperty() {
		if (!this._useSegments) return nothing;

		return html`
			<umb-property-layout
				alias="VaryBySegments"
				label=${this.localize.term('contentTypeEditor_segmentVariantHeading')}>
				<div slot="description">
					<umb-localize key="contentTypeEditor_segmentVariantDescription"
						>Allow editors to segment their content.</umb-localize
					>
				</div>
				<div slot="editor">
					<uui-toggle
						?checked=${this._variesBySegment}
						?readonly=${this._isReadOnly}
						@change=${(e: CustomEvent) => {
							this.#workspaceContext?.setVariesBySegment((e.target as UUIToggleElement).checked);
						}}
						label=${this.localize.term('contentTypeEditor_segmentVariantLabel')}></uui-toggle>
				</div>
			</umb-property-layout>
		`;
	}

	static override styles = [
		UmbTextStyles,
		css`
			:host {
				display: block;
				margin: var(--uui-size-layout-1);
				padding-bottom: var(--uui-size-layout-1); // To enforce some distance to the bottom of the scroll-container.
			}
			uui-box {
				margin-top: var(--uui-size-layout-1);
			}

			uui-label,
			umb-property-editor-ui-number {
				display: block;
			}

			// TODO: is this necessary?
			uui-toggle {
				display: flex;
			}
		`,
	];
}

export default UmbDocumentTypeWorkspaceViewSettingsElement;

declare global {
	interface HTMLElementTagNameMap {
		'umb-document-type-workspace-view-settings': UmbDocumentTypeWorkspaceViewSettingsElement;
	}
}
