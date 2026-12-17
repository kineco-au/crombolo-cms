import { umbMovedSectionPath } from './moved-sections.js';
import { expect } from '@open-wc/testing';

describe('umbMovedSectionPath', () => {
	it('sends each Bundles view to its tab in Settings, with the rest and the query', () => {
		expect(umbMovedSectionPath('/crombolo/section/packages/view/installed', '?bundle=%40acme%2Fseo')).to.equal(
			'/crombolo/section/settings/dashboard/bundles/installed?bundle=%40acme%2Fseo',
		);
		expect(umbMovedSectionPath('/crombolo/section/packages/view/created/package-builder/edit/abc')).to.equal(
			'/crombolo/section/settings/dashboard/bundles/created/package-builder/edit/abc',
		);
	});

	it('names the marketplace by its tab, and the section alone by the tool', () => {
		expect(umbMovedSectionPath('/umbraco/section/packages/view/packages')).to.equal(
			'/umbraco/section/settings/dashboard/bundles/marketplace',
		);
		expect(umbMovedSectionPath('/umbraco/section/packages')).to.equal('/umbraco/section/settings/dashboard/bundles');
	});

	it('sends Library and Translation under Content, and Approvals out of it (story 419), to the Inbox (story 595)', () => {
		expect(umbMovedSectionPath('/crombolo/section/library/workspace/element/edit/abc')).to.equal(
			'/crombolo/section/content/library/workspace/element/edit/abc',
		);
		expect(umbMovedSectionPath('/crombolo/section/translation', '?q=1')).to.equal(
			'/crombolo/section/content/translation?q=1',
		);
		expect(umbMovedSectionPath('/crombolo/section/content/approvals/view/list')).to.equal(
			'/crombolo/section/inbox/view/list',
		);
		expect(umbMovedSectionPath('/crombolo/section/workflow')).to.equal('/crombolo/section/inbox');
		expect(umbMovedSectionPath('/crombolo/section/approvals/view/entries', '?form=contact')).to.equal(
			'/crombolo/section/inbox/view/entries?form=contact',
		);
		expect(umbMovedSectionPath('/crombolo/live/section/approvals/view/received')).to.equal(
			'/crombolo/live/section/inbox/view/received',
		);
	});

	it('sends Users into Settings (story 429)', () => {
		expect(umbMovedSectionPath('/crombolo/section/user-management/workspace/user/edit/abc', '?a=1')).to.equal(
			'/crombolo/section/settings/users/workspace/user/edit/abc?a=1',
		);
		expect(umbMovedSectionPath('/crombolo/section/user-management')).to.equal('/crombolo/section/settings/users');
	});

	it('sends blueprints from Settings to the Library (story 277)', () => {
		expect(umbMovedSectionPath('/crombolo/section/settings/workspace/document-blueprint/edit/abc', '?a=1')).to.equal(
			'/crombolo/section/content/library/workspace/document-blueprint/edit/abc?a=1',
		);
		expect(umbMovedSectionPath('/crombolo/section/settings/workspace/document-blueprint-root')).to.equal(
			'/crombolo/section/content/library/workspace/document-blueprint-root',
		);
		expect(umbMovedSectionPath('/crombolo/section/settings/workspace/document-type/edit/abc')).to.equal(undefined);
	});

	it('leaves every other address alone', () => {
		expect(umbMovedSectionPath('/umbraco/section/content')).to.equal(undefined);
		expect(umbMovedSectionPath('/umbraco/section/content/library')).to.equal(undefined);
		expect(umbMovedSectionPath('/umbraco/section/inbox')).to.equal(undefined);
		expect(umbMovedSectionPath('/umbraco/section/packagesish')).to.equal(undefined);
	});
});
