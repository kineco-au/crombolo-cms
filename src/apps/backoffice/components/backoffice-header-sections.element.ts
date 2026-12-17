import { UMB_BACKOFFICE_CONTEXT } from '../backoffice.context.js';
import type { UmbBackofficeContext } from '../backoffice.context.js';
import { css, customElement, html, ifDefined, nothing, repeat, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import type { ManifestSection } from '@umbraco-cms/backoffice/section';
import { umbCromboloHooks } from '@umbraco-cms/backoffice/extension-registry';
import type { UmbCromboloSide } from '@umbraco-cms/backoffice/extension-registry';

/**
 * Crombolo: the places under Content (stories 385, 419), reached from the row under it,
 * with no tab of their own: what a workspace holds. Approvals has its own tab. On the live
 * side, Live Media is under Live Content in the same way (story 546).
 */
const CROMBOLO_NO_TAB = [
	'Umb.Section.Media',
	'Umb.Section.Library',
	'Umb.Section.Translation',
	'Crombolo.Section.Forms',
	'Crombolo.Section.Structure',
	'Crombolo.Section.Components',
	'Crombolo.Section.Workspaces',
	'Umb.Section.Users',
	'Crombolo.Section.LiveMedia',
];

@customElement('umb-backoffice-header-sections')
export class UmbBackofficeHeaderSectionsElement extends UmbLitElement {
	@state()
	private _sections: Array<ManifestSection> = [];

	@state()
	private _currentSectionAlias = '';

	private _backofficeContext?: UmbBackofficeContext;

	#sectionPathMap = new Map<string, string>();

	constructor() {
		super();

		this.consumeContext(UMB_BACKOFFICE_CONTEXT, (backofficeContext) => {
			this._backofficeContext = backofficeContext;
			this._observeSections();
			this._observeCurrentSection();
		});
	}

	// Crombolo: the menu under Content spans sections, and asks for Content's tab to stay marked.
	@state()
	private _markedSection?: string;

	#onMarkSection = (event: Event) => {
		this._markedSection = (event as CustomEvent<string | undefined>).detail;
	};

	// Crombolo: each side lists its own sections (story 545), the side read from the address.
	@state()
	private _side: UmbCromboloSide = 'here';

	#allowed: Array<ManifestSection> = [];

	#onNavigation = () => {
		this._side = umbCromboloHooks.sides?.sideOf(window.location.pathname) ?? 'here';
		this.#list();
	};

	// Crombolo: a section's count of what waits in it (story 595).
	#onCounts = () => this.requestUpdate();

	#renderCount(alias: string, label: string | undefined) {
		const count = umbCromboloHooks.sectionCount?.(alias, this._side) ?? 0;
		if (count < 1) return nothing;
		return html`<span class="with-count"
			>${label}<uui-badge class="count" aria-label="${count} waiting">${count > 99 ? '99+' : count}</uui-badge></span
		>`;
	}

	override connectedCallback() {
		super.connectedCallback();
		window.addEventListener('crombolo:mark-section', this.#onMarkSection);
		window.addEventListener('crombolo:section-counts', this.#onCounts);
		window.addEventListener('navigationend', this.#onNavigation);
		window.addEventListener('popstate', this.#onNavigation);
	}

	override disconnectedCallback() {
		super.disconnectedCallback();
		window.removeEventListener('crombolo:mark-section', this.#onMarkSection);
		window.removeEventListener('crombolo:section-counts', this.#onCounts);
		window.removeEventListener('navigationend', this.#onNavigation);
		window.removeEventListener('popstate', this.#onNavigation);
	}

	#list() {
		const oldValue = this._sections;
		const sides = umbCromboloHooks.sides;
		this._sections = this.#allowed.filter((section) => (sides?.sidesOf(section) ?? ['here']).includes(this._side));
		this.requestUpdate('_sections', oldValue);
	}

	private _observeSections() {
		if (!this._backofficeContext) return;

		this.observe(
			this._backofficeContext.allowedSections,
			(allowedSections) => {
				this.#allowed = allowedSections
					.map((section) => section.manifest)
					// Settings opens from the header's gear (`Crombolo.HeaderApp.Settings`), and
					// the places under Content from the row beneath it.
					.filter(
						(section): section is ManifestSection =>
							section !== undefined &&
							section.alias !== 'Umb.Section.Settings' &&
							!CROMBOLO_NO_TAB.includes(section.alias),
					);
				this.#list();
			},
			'observeSections',
		);
	}

	private _observeCurrentSection() {
		if (!this._backofficeContext) return;

		this.observe(
			this._backofficeContext.activeSectionAlias,
			(currentSectionAlias) => {
				this._currentSectionAlias = currentSectionAlias || '';
			},
			'observeCurrentSection',
		);
	}

	#getSectionPath(manifest: ManifestSection | undefined) {
		const sides = umbCromboloHooks.sides;
		if (sides && manifest) return sides.pathOf(manifest, this._side);
		return `section/${manifest?.meta.pathname}`;
	}

	// Crombolo: a section on both sides keeps where it was on each.
	#retained(alias: string) {
		return `${this._side}:${alias}`;
	}

	#onSectionClick(event: PointerEvent, manifest: ManifestSection | undefined) {
		// Let the browser handle the click if the Ctrl or Meta key is pressed
		if (event.ctrlKey || event.metaKey) {
			return;
		}

		event.stopPropagation();
		event.preventDefault();

		// Store the current path for the section so we can redirect to it next time the section is visited
		if (this._currentSectionAlias) {
			const currentPath = window.location.pathname;
			this.#sectionPathMap.set(this.#retained(this._currentSectionAlias), currentPath);
		}

		if (!manifest) {
			throw new Error('Section manifest is missing');
		}

		const clickedSectionAlias = manifest.alias;

		// If preventUrlRetention is set to true then go to the section root.
		// Or if the clicked section is the current active one, then navigate to the section root
		if (manifest?.meta.preventUrlRetention === true || this._currentSectionAlias === clickedSectionAlias) {
			const sectionPath = this.#getSectionPath(manifest);
			history.pushState(null, '', sectionPath);
			return;
		}

		// Check if we have a stored path for the clicked section
		if (this.#sectionPathMap.has(this.#retained(clickedSectionAlias))) {
			const storedPath = this.#sectionPathMap.get(this.#retained(clickedSectionAlias));
			history.pushState(null, '', storedPath);
		} else {
			// Nothing stored, so we navigate to the regular section path
			const sectionPath = this.#getSectionPath(manifest);
			history.pushState(null, '', sectionPath);
		}
	}

	override render() {
		return html`
			<uui-tab-group id="tabs" data-mark="section-links">
				${repeat(
					this._sections,
					(section) => section.alias,
					(section) => this.#renderItem(section),
				)}
			</uui-tab-group>
		`;
	}

	#renderItem(manifest: ManifestSection) {
		const label = this.localize.string(manifest?.meta.label || manifest?.name);
		return html`<uui-tab
			data-mark="section-link:${manifest.alias}"
			href=${this.#getSectionPath(manifest)}
			label=${ifDefined(label)}
			?active=${(this._markedSection ?? this._currentSectionAlias) === manifest.alias}
			@click=${(event: PointerEvent) => this.#onSectionClick(event, manifest)}
			>${this.#renderCount(manifest.alias, label)}</uui-tab
		>`;
	}

	static override readonly styles = [
		css`
			:host {
				display: contents;
			}
			.with-count {
				display: inline-flex;
				align-items: center;
			}
			.count {
				position: static;
				margin-left: var(--uui-size-space-2);
				background-color: var(--crombolo-header-current, var(--uui-palette-spanish-pink));
				color: var(--uui-color-header-surface);
			}
			#tabs {
				height: 60px;
				flex-basis: 100%;
				font-size: 16px; /* specific for the header */
				--uui-tab-text: var(--uui-color-header-contrast);
				--uui-tab-text-hover: var(--uui-color-header-contrast-emphasis);
				--uui-tab-text-active: var(--crombolo-header-current-text, var(--uui-color-header-contrast-emphasis));
				--uui-tab-group-dropdown-background: var(--uui-color-header-surface);
				--uui-color-current: var(--crombolo-header-current, var(--uui-palette-spanish-pink));
				--uui-color-current-emphasis: var(--crombolo-header-current, var(--uui-palette-spanish-pink-light));
			}
		`,
	];
}

declare global {
	interface HTMLElementTagNameMap {
		'umb-backoffice-header-sections': UmbBackofficeHeaderSectionsElement;
	}
}
