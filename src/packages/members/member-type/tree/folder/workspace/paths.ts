import { UMB_MEMBER_TYPE_FOLDER_ENTITY_TYPE } from '../../../entity.js';
import { UmbPathPattern } from '@umbraco-cms/backoffice/router';
// Crombolo (story 633): member types are in Members.
import { UMB_MEMBER_MANAGEMENT_SECTION_PATHNAME } from '../../../../section/paths.js';
import { UMB_WORKSPACE_PATH_PATTERN } from '@umbraco-cms/backoffice/workspace';

export const UMB_MEMBER_TYPE_FOLDER_WORKSPACE_PATH = UMB_WORKSPACE_PATH_PATTERN.generateAbsolute({
	sectionName: UMB_MEMBER_MANAGEMENT_SECTION_PATHNAME,
	entityType: UMB_MEMBER_TYPE_FOLDER_ENTITY_TYPE,
});

export const UMB_EDIT_MEMBER_TYPE_FOLDER_WORKSPACE_PATH_PATTERN = new UmbPathPattern<{ unique: string }>(
	'edit/:unique',
	UMB_MEMBER_TYPE_FOLDER_WORKSPACE_PATH,
);
