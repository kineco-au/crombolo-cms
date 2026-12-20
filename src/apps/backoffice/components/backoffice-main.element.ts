import { UMB_BACKOFFICE_CONTEXT } from '../backoffice.context.js';
import type { UmbBackofficeContext } from '../backoffice.context.js';
import { createExtensionApi, createExtensionElement } from '@umbraco-cms/backoffice/extension-api';
import type { ManifestElement } from '@umbraco-cms/backoffice/extension-api';
import { css, customElement, html, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbDefaultSectionContext, UMB_SECTION_PATH_PATTERN } from '@umbraco-cms/backoffice/section';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { umbCromboloHooks, umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry';
import type { UmbCromboloSide } from '@umbraco-cms/backoffice/extension-registry';
import type { ManifestSection, ManifestSectionLayout, UmbSectionElement } from '@umbraco-cms/backoffice/section';
import type { PageComponent, UmbRoute } from '@umbraco-cms/backoffice/router';

@customElement('umb-backoffice-main')
export class UmbBackofficeMainElement extends UmbLitElement {
	@state()
	private _routes?: Array<UmbRoute>;

	@state()
	private _sections: Array<ManifestSection> = [];

	#backofficeContext?: UmbBackofficeContext;

	constructor() {
		super();

		this.consumeContext(UMB_BACKOFFICE_CONTEXT, (_instance) => {
			this.#backofficeContext = _instance;
			this._observeBackoffice();
		});
	}

	private async _observeBackoffice() {
		if (this.#backofficeContext) {
			this.observe(
				this.#backofficeContext.allowedSections,
				(sections) => {
					this._sections = sections.map((section) => section.manifest).filter((section) => section !== undefined);
					this.#createRoutes();
				},
				'observeAllowedSections',
			);
		}
	}

	// Crombolo: a package's sectionLayout draws the section; packages are registered before any section is drawn.
	#layoutOf(section: ManifestSection): ManifestSection | ManifestSectionLayout {
		const layout = umbExtensionsRegistry
			.getAllExtensions()
			.find(
				(ext): ext is ManifestSectionLayout =>
					ext.type === 'sectionLayout' && (ext as ManifestSectionLayout).forSection === section.alias,
			);
		return layout ?? section;
	}

	// Crombolo: a package's homeView opens the back office for whoever has Content, outside any section
	#homeView(): ManifestElement | undefined {
		if (!this._sections.some((section) => section.alias === 'Umb.Section.Content')) return undefined;
		return umbExtensionsRegistry
			.getAllExtensions()
			.find((ext): ext is ManifestElement => (ext.type as string) === 'homeView');
	}

	#sectionRoute(manifest: ManifestSection, side: UmbCromboloSide): UmbRoute {
		const sides = umbCromboloHooks.sides;
		const section = () => createExtensionElement(this.#layoutOf(manifest), 'umb-section-default');
		return {
			path:
				sides?.pathOf(manifest, side) ??
				UMB_SECTION_PATH_PATTERN.generateLocal({ sectionName: manifest.meta.pathname }),
			// Crombolo: the plugin's page in place of a live-side section while the live site does not answer.
			component: side === 'live' ? async () => (await sides?.away(manifest)) ?? section() : section,
			setup: async (component: PageComponent) => {
				if (side === 'live') document.documentElement.dataset.cromboloSide = 'live';
				else delete document.documentElement.dataset.cromboloSide;
				if (component) {
					const element = component as UmbSectionElement;

					element.manifest = manifest;

					const api = await createExtensionApi(element, manifest, [], UmbDefaultSectionContext);
					if (api) {
						api.manifest = manifest;
					}
				}

				this.#backofficeContext?.setActiveSectionAlias(manifest.alias);
			},
		};
	}

	// Crombolo: a live-side section the plugin's page stood in for opens afresh once the live site answers.
	#reopen = async () => {
		this._routes = undefined;
		await this.updateComplete;
		this.#createRoutes();
	};

	override connectedCallback() {
		super.connectedCallback();
		window.addEventListener('crombolo:reopen-section', this.#reopen);
	}

	override disconnectedCallback() {
		super.disconnectedCallback();
		window.removeEventListener('crombolo:reopen-section', this.#reopen);
	}

	#createRoutes() {
		if (!this._sections) return;

		// Crombolo: where a site names its live site, a section opens on its side or on both (story 545).
		const sides = umbCromboloHooks.sides;
		const newRoutes: Array<UmbRoute> = this._sections.flatMap((manifest) =>
			(sides?.sidesOf(manifest) ?? ['here']).map((side) => this.#sectionRoute(manifest, side)),
		);

		// Crombolo: a section under another's address (`content/media`) is matched before it (story 385).
		newRoutes.sort((a, b) => b.path.split('/').length - a.path.split('/').length);
		// Crombolo: the back office opens on one of the person's own sections, on this site's side,
		// never on one of the moved addresses routed ahead of them below.
		let landing = newRoutes.find((route) => !route.path.startsWith('live/')) ?? newRoutes[0];
		// Crombolo: Approvals left Content (story 419); its old address, before Content takes it.
		newRoutes.unshift({
			path: 'section/content/approvals',
			component: async () => (await import('./moved-sections.js')).UmbMovedSectionElement,
		});
		// Crombolo: blueprints left Settings for the Library (story 277); before Settings takes them.
		for (const type of ['document-blueprint', 'document-blueprint-root', 'document-blueprint-folder'])
			newRoutes.unshift({
				path: `section/settings/workspace/${type}`,
				component: async () => (await import('./moved-sections.js')).UmbMovedSectionElement,
			});

		const home = this.#homeView();
		if (home) {
			newRoutes.unshift({
				path: 'home',
				component: () => createExtensionElement(home),
				setup: () => {
					delete document.documentElement.dataset.cromboloSide;
					this.#backofficeContext?.setActiveSectionAlias(undefined);
				},
			});
			landing = newRoutes[0];
		}

		if (newRoutes.length > 0) {
			newRoutes.push({
				path: '',
				pathMatch: 'full',
				awaitStability: true,
				redirectTo: landing.path,
			});

			// Crombolo: a section now on the live side alone keeps its address here (story 545).
			for (const manifest of this._sections)
				if (sides && !sides.sidesOf(manifest).includes('here'))
					newRoutes.push({
						path: UMB_SECTION_PATH_PATTERN.generateLocal({ sectionName: manifest.meta.pathname }),
						component: async () => (await import('./moved-sections.js')).UmbCromboloSideForwardElement,
					});

			// Crombolo: the addresses of a section that moved still open its screens.
			for (const moved of ['media', 'forms', 'workflow', 'approvals', 'library', 'translation', 'user-management'])
				newRoutes.push({
					path: `section/${moved}`,
					component: async () => (await import('./moved-sections.js')).UmbMovedSectionElement,
				});
			newRoutes.push({
				path: 'live/section/approvals',
				component: async () => (await import('./moved-sections.js')).UmbMovedSectionElement,
			});
			newRoutes.push({
				path: 'section/packages',
				component: async () => (await import('./moved-sections.js')).UmbMovedSectionElement,
			});

			newRoutes.push({
				path: `**`,
				component: async () => (await import('@umbraco-cms/backoffice/router')).UmbRouteNotFoundElement,
			});
		}

		this._routes = newRoutes;
	}

	override render() {
		if (!this._routes || !this._routes.length) {
			return html`<div id="loader"><uui-loader></uui-loader></div>`;
		}
		return html`<umb-router-slot .routes=${this._routes}></umb-router-slot>`;
	}

	static override styles = [
		css`
			:host {
				display: block;
				background-color: var(--uui-color-background);
				width: 100%;
				height: calc(
					100% - 60px - var(--crombolo-content-strip-height, 0px)
				); /* 60 => top header height, TODO: Make sure this comes from somewhere so it is maintainable and eventually responsive. */
			}

			#loader {
				display: flex;
				justify-content: center;
				align-items: center;
				opacity: 0;
				animation: fadeIn 240ms forwards;
			}
			@keyframes fadeIn {
				to {
					opacity: 1;
				}
			}
		`,
	];
}

declare global {
	interface HTMLElementTagNameMap {
		'umb-backoffice-main': UmbBackofficeMainElement;
	}
}
