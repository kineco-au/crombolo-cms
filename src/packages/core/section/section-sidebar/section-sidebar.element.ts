import { UmbSectionSidebarContext } from './section-sidebar.context.js';
import { UMB_MARK_ATTRIBUTE_NAME } from '@umbraco-cms/backoffice/const';
import { css, html, customElement, property, type PropertyValueMap } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';

@customElement('umb-section-sidebar')
export class UmbSectionSidebarElement extends UmbLitElement {
	// Crombolo: lists that fold share its height, each scrolling by itself.
	@property({ type: Boolean, reflect: true })
	panels = false;

	constructor() {
		super();
		new UmbSectionSidebarContext(this);
		this.addEventListener('crombolo:sidebar-panels', () => (this.panels = true));
	}

	protected override firstUpdated(_changedProperties: PropertyValueMap<any> | Map<PropertyKey, unknown>): void {
		super.firstUpdated(_changedProperties);
		this.setAttribute(UMB_MARK_ATTRIBUTE_NAME, 'section-sidebar');
	}

	override render() {
		return html`
			<uui-scroll-container id="scroll-container">
				<slot></slot>
			</uui-scroll-container>
		`;
	}

	static override styles = [
		css`
			:host {
				flex: 0 0 var(--umb-section-sidebar-width);
				background-color: var(--crombolo-section-sidebar-background, var(--uui-color-surface));
				height: 100%;
				border-right: 1px solid var(--uui-color-border);
				font-weight: 500;
				display: flex;
				flex-direction: column;
				z-index: 10;
				position: relative;
				box-sizing: border-box;
			}

			#scroll-container {
				height: 100%;
			}
			:host([panels]) #scroll-container {
				display: flex;
				flex-direction: column;
			}
		`,
	];
}

declare global {
	interface HTMLElementTagNameMap {
		'umb-section-sidebar': UmbSectionSidebarElement;
	}
}
