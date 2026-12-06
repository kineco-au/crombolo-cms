import { UMB_CONTENT_TYPE_WORKSPACE_CONTEXT } from '../workspace/content-type-workspace.context-token.js';
import type { UmbInputWithAliasElement } from '@umbraco-cms/backoffice/components';
import { umbFocus, UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { css, html, customElement, state, ifDefined, nothing } from '@umbraco-cms/backoffice/external/lit';
import { UMB_MODAL_MANAGER_CONTEXT } from '@umbraco-cms/backoffice/modal';
import { UMB_ICON_PICKER_MODAL } from '@umbraco-cms/backoffice/icon';
import type { UUITextareaElement } from '@umbraco-cms/backoffice/external/uui';
import { umbBindToValidation } from '@umbraco-cms/backoffice/validation';

@customElement('umb-content-type-workspace-editor-header')
export class UmbContentTypeWorkspaceEditorHeaderElement extends UmbLitElement {
	@state()
	private _name?: string;

	@state()
	private _alias?: string;

	@state()
	private _description?: string;

	@state()
	private _icon?: string;

	@state()
	private _isNew?: boolean;

	@state()
	private _isReadOnly = false;

	#workspaceContext?: typeof UMB_CONTENT_TYPE_WORKSPACE_CONTEXT.TYPE;

	constructor() {
		super();

		this.consumeContext(UMB_CONTENT_TYPE_WORKSPACE_CONTEXT, (instance) => {
			this.#workspaceContext = instance;
			this.#observeContentType();
			this.#observeReadOnly();
		});
	}

	#observeReadOnly() {
		this.observe(
			this.#workspaceContext?.readOnlyGuard?.permitted,
			(isReadOnly) => (this._isReadOnly = isReadOnly ?? false),
			'_observeIsReadOnly',
		);
	}

	#observeContentType() {
		if (!this.#workspaceContext) return;
		this.observe(this.#workspaceContext.name, (name) => (this._name = name), '_observeName');
		this.observe(this.#workspaceContext.alias, (alias) => (this._alias = alias), '_observeAlias');
		this.observe(
			this.#workspaceContext.description,
			(description) => (this._description = description),
			'_observeDescription',
		);
		this.observe(this.#workspaceContext.icon, (icon) => (this._icon = icon), '_observeIcon');
		this.observe(this.#workspaceContext.isNew, (isNew) => (this._isNew = isNew), '_observeIsNew');
	}

	private async _handleIconClick() {
		const [alias, color] = this._icon?.replace('color-', '')?.split(' ') ?? [];
		const modalManager = await this.getContext(UMB_MODAL_MANAGER_CONTEXT);
		if (!modalManager) {
			throw new Error('Modal manager not found.');
		}
		const modalContext = modalManager.open(this, UMB_ICON_PICKER_MODAL, {
			value: {
				icon: alias,
				color: color,
			},
		});

		modalContext?.onSubmit().then((saved) => {
			if (saved.icon && saved.color) {
				this.#workspaceContext?.setIcon(`${saved.icon} color-${saved.color}`);
			} else if (saved.icon) {
				this.#workspaceContext?.setIcon(saved.icon);
			}
		});
	}
	get #iconAlias(): string | undefined {
		return this._icon?.replace('icon-', '').replace('color-', '')?.split(' ')[0];
	}
	get #iconTitle(): string | undefined {
		const alias = this.#iconAlias;
		return alias ? this.localize.term('settings_changeIcon') + ': ' + alias : undefined;
	}

	#onNameAndAliasChange(event: InputEvent & { target: UmbInputWithAliasElement }) {
		this.#workspaceContext?.setName(event.target.value ?? '');
		this.#workspaceContext?.setAlias(event.target.alias ?? '');
	}

	#onDescriptionChange(event: InputEvent & { target: UUITextareaElement }) {
		this.#workspaceContext?.setDescription(event.target.value.toString() ?? '');
	}

	override render() {
		return html`
			<div id="header">
				<uui-button
					id="icon"
					compact
					label=${this.#iconTitle ?? 'icon'}
					look="outline"
					title=${ifDefined(this.#iconTitle)}
					?disabled=${this._isReadOnly}
					@click=${this._handleIconClick}>
					<umb-icon aria-hidden="true" name=${ifDefined(this._icon)}></umb-icon>
				</uui-button>

				<div id="editors">
					<div id="name-row">
						<umb-input-with-alias
							id="name"
							label=${this.localize.term('placeholders_entername')}
							.value=${this._name}
							.alias=${this._alias}
							?auto-generate-alias=${this._isNew}
							?readonly=${this._isReadOnly}
							?alias-readonly=${this._isReadOnly}
							.autocomplete=${'off'}
							@change=${this.#onNameAndAliasChange}
							required
							${umbBindToValidation(this, '$.name', this._name)}
							${umbFocus()}>
							${this._isReadOnly
								? html`<uui-tag id="read-only-tag" slot="append" look="secondary">
										${this.localize.term('general_readOnly')}
									</uui-tag>`
								: nothing}
						</umb-input-with-alias>
						<!-- Crombolo: a page type, block type or composition says its kind (story 522). -->
						<crombolo-type-kind></crombolo-type-kind>
					</div>

					<uui-input
						id="description"
						.label=${this.localize.term('placeholders_enterDescription')}
						.value=${this._description}
						.placeholder=${this.localize.term('placeholders_enterDescription')}
						?readonly=${this._isReadOnly}
						@input=${this.#onDescriptionChange}></uui-input>
				</div>
			</div>
		`;
	}

	static override styles = [
		css`
			:host {
				display: contents;
			}

			/* Crombolo: the row fits the header's height, whatever the section sets it to. */
			#header {
				display: flex;
				flex: 1 1 auto;
				align-items: center;
				gap: var(--uui-size-space-2);
				height: 100%;
				min-height: 0;
			}

			#editors {
				display: flex;
				flex: 1 1 auto;
				flex-direction: column;
				justify-content: center;
				gap: var(--uui-size-space-1);
				min-height: 0;
			}

			#name-row {
				display: flex;
				align-items: center;
				gap: var(--uui-size-space-3);
			}

			#name {
				flex: 1 1 auto;
				min-width: 0;
				z-index: 1;
			}

			#description {
				width: 100%;
				--uui-input-height: 28px;
				--uui-input-border-color: transparent;
			}

			#description:hover {
				--uui-input-border-color: var(--uui-color-border);
			}

			#read-only-tag {
				align-self: center;
				margin: 0 var(--uui-size-space-2);
				white-space: nowrap;
			}

			#icon {
				font-size: var(--uui-size-8);
				flex: none;
				height: 52px;
				width: 52px;
				--uui-button-border-color: transparent;
				--uui-button-border-color-hover: var(--uui-color-border);
			}
		`,
	];
}

declare global {
	interface HTMLElementTagNameMap {
		'umb-content-type-workspace-editor-header': UmbContentTypeWorkspaceEditorHeaderElement;
	}
}
