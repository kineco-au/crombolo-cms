import { UMB_MEMBER_TYPE_SEARCH_PROVIDER_ALIAS } from '../constants.js';
import { UMB_MEMBER_TYPE_GLOBAL_SEARCH_ALIAS } from './constants.js';
import { UMB_SECTION_USER_PERMISSION_CONDITION_ALIAS } from '@umbraco-cms/backoffice/section';
import { UMB_MEMBER_MANAGEMENT_SECTION_ALIAS } from '../../../section/constants.js';

export const manifests: Array<UmbExtensionManifest> = [
	{
		name: 'Member Type Global Search',
		alias: UMB_MEMBER_TYPE_GLOBAL_SEARCH_ALIAS,
		type: 'globalSearch',
		weight: 200,
		meta: {
			label: '#treeHeaders_memberTypes',
			searchProviderAlias: UMB_MEMBER_TYPE_SEARCH_PROVIDER_ALIAS,
			sectionAlias: UMB_MEMBER_MANAGEMENT_SECTION_ALIAS,
		},
		conditions: [
			{
				alias: UMB_SECTION_USER_PERMISSION_CONDITION_ALIAS,
				match: UMB_MEMBER_MANAGEMENT_SECTION_ALIAS,
			},
			// Crombolo (story 633): reading and changing them needs Structure.
			{
				alias: UMB_SECTION_USER_PERMISSION_CONDITION_ALIAS,
				match: 'Crombolo.Section.Structure',
			},
		],
	},
];
