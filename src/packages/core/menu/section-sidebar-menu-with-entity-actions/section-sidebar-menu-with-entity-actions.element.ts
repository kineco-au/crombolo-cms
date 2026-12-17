import { UmbSectionSidebarMenuElement } from '../section-sidebar-menu/section-sidebar-menu.element.js';
import type { ManifestSectionSidebarAppMenuWithEntityActionsKind } from '../section-sidebar-menu/types.js';
import { css, html, customElement, property, type PropertyValues } from '@umbraco-cms/backoffice/external/lit';
import { UmbEntityContext, UmbParentEntityContext } from '@umbraco-cms/backoffice/entity';

@customElement('umb-section-sidebar-menu-with-entity-actions')
export class UmbSectionSidebarMenuWithEntityActionsElement extends UmbSectionSidebarMenuElement<ManifestSectionSidebarAppMenuWithEntityActionsKind> {
	// Crombolo: where the manifest is `collapsible`, a panel of the sidebar. Open, it takes the height there is;
	// folded by its heading, only the heading's.
	@property({ type: Boolean, reflect: true })
	panel = false;

	@property({ type: Boolean, reflect: true })
	collapsed = false;

	#entityContext = new UmbEntityContext(this);
	#parentContext = new UmbParentEntityContext(this);

	constructor() {
		super();
		this.#entityContext.setUnique(null);
	}

	protected override willUpdate(_changedProperties: PropertyValues<this>): void {
		super.willUpdate(_changedProperties);
		if (_changedProperties.has('manifest')) {
			this.panel = this.manifest?.meta.collapsible !== undefined;
			this.collapsed = this.manifest?.meta.collapsible === 'collapsed';
		}
	}

	protected override updated(_changedProperties: PropertyValues<this>): void {
		if (_changedProperties.has('manifest')) {
			if (this.panel) this.dispatchEvent(new Event('crombolo:sidebar-panels', { bubbles: true, composed: true }));
			const entityType = this.manifest?.meta.entityType;
			this.#entityContext.setEntityType(entityType);
			this.#parentContext.setParent(entityType ? { unique: null, entityType } : undefined);
		}
	}

	override renderHeader() {
		const label = this.localize.string(this.manifest?.meta?.label ?? '');
		return html`
			<div id="header" data-mark="section-sidebar-app:${this.manifest?.alias}">
				<h3>${this.manifest?.meta.collapsible ? this.#renderToggle(label) : label}</h3>
				<umb-entity-actions-bundle slot="actions" .label=${label}></umb-entity-actions-bundle>
			</div>
		`;
	}

	#renderToggle(label: string) {
		return html`<button
			id="toggle"
			type="button"
			aria-expanded=${this.collapsed ? 'false' : 'true'}
			@click=${() => (this.collapsed = !this.collapsed)}>
			<uui-symbol-expand aria-hidden="true" .open=${!this.collapsed}></uui-symbol-expand>${label}
		</button>`;
	}

	static override styles = [
		...UmbSectionSidebarMenuElement.styles,
		css`
			#header {
				display: flex;
				flex-direction: row;
				align-items: center;
			}
			#header > :first-child {
				flex-grow: 1;
			}
			:host([panel]) {
				display: flex;
				flex-direction: column;
				flex: 1 1 0;
				min-height: 160px;
			}
			:host([panel]:not(:first-child)) {
				border-top: 1px solid var(--uui-color-border);
			}
			:host([panel]) #header {
				flex: none;
			}
			:host([panel]) umb-extension-slot {
				display: block;
				flex: 1;
				min-height: 0;
				overflow-y: auto;
				scrollbar-width: thin;
			}
			:host([collapsed]) {
				flex: none;
				min-height: 0;
			}
			:host([collapsed]) h3 {
				height: var(--umb-footer-layout-height);
			}
			:host([collapsed]) umb-extension-slot {
				display: none;
			}
			#toggle {
				display: flex;
				align-items: center;
				gap: var(--uui-size-2);
				flex-grow: 1;
				height: 100%;
				margin-left: calc(-1 * var(--uui-size-5));
				padding: 0;
				border: 0;
				background: none;
				color: inherit;
				font: inherit;
				text-align: left;
				cursor: pointer;
			}
			#toggle:focus-visible {
				outline: 2px solid var(--uui-color-focus);
			}
		`,
	];
}

export default UmbSectionSidebarMenuWithEntityActionsElement;

declare global {
	interface HTMLElementTagNameMap {
		'umb-section-sidebar-menu-with-entity-actions': UmbSectionSidebarMenuElement;
	}
}
