import type { UmbWorkspaceSplitViewVariantSelectorElement } from './workspace-split-view-variant-selector.element.js';
import './workspace-split-view-variant-selector.element.js';
import { expect, fixture, html, nextFrame } from '@open-wc/testing';
import { UmbVariantId } from '@umbraco-cms/backoffice/variant';

const option = (culture: string, name: string) => ({
	culture,
	segment: null,
	unique: culture,
	language: {
		unique: culture,
		name,
		entityType: 'language',
		isDefault: false,
		isMandatory: false,
		fallbackIsoCode: null,
	},
	variant: { culture, segment: null, name: `A page in ${name}` },
});

const DANISH = option('da-DK', 'Danish');
const ENGLISH = option('en-US', 'English');

/** What is drawn in an element, through its slots and shadow roots, with nothing put between two parts of it. */
function drawnIn(node: Node): string {
	if (node instanceof Text) return node.data;
	if (node instanceof HTMLStyleElement) return '';
	const children =
		node instanceof HTMLSlotElement && node.assignedNodes().length > 0
			? node.assignedNodes()
			: [...((node instanceof Element && node.shadowRoot) || node).childNodes];
	return children.map(drawnIn).join('');
}

const words = (text: string) => text.toLowerCase().match(/[a-z]+/g) ?? [];

describe('UmbWorkspaceSplitViewVariantSelectorElement', () => {
	for (const sideBySide of [false, true])
		for (const readOnly of [false, true])
			for (const open of [false, true])
				it(`names its button by what the button shows: ${[
					sideBySide ? 'two languages side by side' : 'one language',
					readOnly ? 'read-only' : 'editable',
					open ? 'open' : 'closed',
				].join(', ')}`, async () => {
					const element = await fixture<UmbWorkspaceSplitViewVariantSelectorElement>(
						html`<umb-workspace-split-view-variant-selector></umb-workspace-split-view-variant-selector>`,
					);
					const shown = sideBySide ? [DANISH, ENGLISH] : [DANISH];
					Object.assign(element, {
						_variantOptions: [DANISH, ENGLISH],
						_cultureVariantOptions: [DANISH, ENGLISH],
						_variesByCulture: true,
						_variantId: UmbVariantId.Create(DANISH),
						_activeVariant: DANISH,
						_activeVariants: shown.map((one) => UmbVariantId.Create(one)),
						_readOnlyCultures: readOnly ? ['da-DK'] : [],
						_variantSelectorOpen: open,
					});
					await element.updateComplete;
					const toggle = element.shadowRoot!.querySelector('#toggle') as HTMLElement & {
						updateComplete: Promise<unknown>;
					};
					// The button draws its label until it has seen that its slot is filled.
					await nextFrame();
					await toggle.updateComplete;
					const button = toggle.shadowRoot!.querySelector('button')!;
					const drawn = words(drawnIn(button));
					const name = words(button.getAttribute('aria-label') ?? '');
					expect(drawn.length).to.be.greaterThan(0);
					expect(name.slice(0, drawn.length)).to.deep.equal(drawn);
					expect(name.includes('readonly')).to.equal(readOnly);
				});
});
