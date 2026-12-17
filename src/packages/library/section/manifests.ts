import { UMB_LIBRARY_SECTION_ALIAS, UMB_LIBRARY_SECTION_PATHNAME } from './constants.js';
import { UMB_LIBRARY_SECTION_ACCESS_CONDITION_ALIAS } from './library-section-access.condition.constants.js';

export const manifests: Array<UmbExtensionManifest> = [
	{
		type: 'condition',
		alias: UMB_LIBRARY_SECTION_ACCESS_CONDITION_ALIAS,
		name: 'Library Section Access Condition',
		api: () => import('./library-section-access.condition.js'),
	},
	{
		type: 'section',
		alias: UMB_LIBRARY_SECTION_ALIAS,
		name: 'Library Section',
		weight: 850,
		meta: {
			label: '#sections_library',
			pathname: UMB_LIBRARY_SECTION_PATHNAME,
		},
		conditions: [
			{
				alias: UMB_LIBRARY_SECTION_ACCESS_CONDITION_ALIAS,
			},
		],
	},
];
