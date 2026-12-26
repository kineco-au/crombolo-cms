import { css, html, customElement, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbTextStyles } from '@umbraco-cms/backoffice/style';
import { UMB_THEME_CONTEXT, UMB_THEME_HIGH_CONTRAST_ALIAS } from '@umbraco-cms/backoffice/themes';

/**
 * The backoffice header logo element. Crombolo: a link home, which is the Home view for
 * whoever has it and a user's first section for anyone else.
 * @cssprop --umb-header-logo-display - The display property of the header logo.
 * @cssprop --umb-header-logo-margin - The margin of the header logo.
 * @cssprop --umb-header-logo-width - The width of the header logo.
 * @cssprop --umb-header-logo-height - The height of the header logo.
 */
@customElement('umb-backoffice-header-logo')
export class UmbBackofficeHeaderLogoElement extends UmbLitElement {
	// Crombolo: the live side's header is dark in every theme (story 545), so the lettering is cream there.
	@state()
	private _live = false;

	// Crombolo: High contrast has a dark header too.
	@state()
	private _highContrast = false;

	constructor() {
		super();
		this.consumeContext(UMB_THEME_CONTEXT, (context) => {
			this.observe(
				context?.theme,
				(theme) => (this._highContrast = theme === UMB_THEME_HIGH_CONTRAST_ALIAS),
				'_observeTheme',
			);
		});
	}

	#side = new MutationObserver(() => this.#readSide());

	#readSide() {
		this._live = document.documentElement.dataset.cromboloSide === 'live';
	}

	override connectedCallback() {
		super.connectedCallback();
		this.#readSide();
		this.#side.observe(document.documentElement, { attributes: true, attributeFilter: ['data-crombolo-side'] });
	}

	override disconnectedCallback() {
		super.disconnectedCallback();
		this.#side.disconnect();
	}

	override render() {
		return html`
			<uui-button id="header-logo-button" look="primary" label="Home" compact href=${document.baseURI}>
				<umb-app-logo
					id="header-logo"
					loading="eager"
					override-theme="umb-dark-theme"
					?on-dark=${this._live || this._highContrast}></umb-app-logo>
			</uui-button>
		`;
	}

	static override styles = [
		UmbTextStyles,
		css`
			#header-logo-button {
				--uui-button-padding-top-factor: 1;
				--uui-button-padding-bottom-factor: 0.5;
				--uui-button-background-color: transparent;
				/* Crombolo: the logo is a link home, and does not light up as a button would. */
				--uui-button-background-color-hover: transparent;
				display: var(--umb-header-logo-display, inline);
				margin: var(--umb-header-logo-margin, 0 var(--uui-size-space-2) 0 0);
			}

			#header-logo > img {
				width: var(--umb-header-logo-width, auto);
				height: var(--umb-header-logo-height, 30px);
			}
		`,
	];
}

declare global {
	interface HTMLElementTagNameMap {
		'umb-backoffice-header-logo': UmbBackofficeHeaderLogoElement;
	}
}
