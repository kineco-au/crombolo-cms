import type { UmbSectionContext } from '../section.context.js';
import type { UmbSectionElement } from './section-element.interface.js';
import type { ManifestElementAndApi, ManifestWithDynamicConditions } from '@umbraco-cms/backoffice/extension-api';

export interface ManifestSection
	extends
		ManifestElementAndApi<UmbSectionElement, UmbSectionContext>,
		ManifestWithDynamicConditions<UmbExtensionConditionConfig> {
	type: 'section';
	meta: MetaSection;
}

export interface MetaSection {
	label: string;
	pathname: string;
	preventUrlRetention?: boolean;
	/** Crombolo: the side the section is on, this site's (the default), the live site's, or both (story 545). */
	cromboloSide?: 'here' | 'live' | 'both';
}
