import { UMB_MEMBER_TYPE_ENTITY_TYPE, UMB_MEMBER_TYPE_ROOT_ENTITY_TYPE } from './entity.js';
import { UMB_WORKSPACE_PATH_PATTERN } from '@umbraco-cms/backoffice/workspace';
// Crombolo (story 633): member types are in Members.
import { UMB_MEMBER_MANAGEMENT_SECTION_PATHNAME } from '../section/paths.js';
import { UmbPathPattern } from '@umbraco-cms/backoffice/router';
import type { UmbEntityModel } from '@umbraco-cms/backoffice/entity';

export const UMB_MEMBER_TYPE_WORKSPACE_PATH = UMB_WORKSPACE_PATH_PATTERN.generateAbsolute({
	sectionName: UMB_MEMBER_MANAGEMENT_SECTION_PATHNAME,
	entityType: UMB_MEMBER_TYPE_ENTITY_TYPE,
});

export const UMB_MEMBER_TYPE_ROOT_WORKSPACE_PATH = UMB_WORKSPACE_PATH_PATTERN.generateAbsolute({
	sectionName: UMB_MEMBER_MANAGEMENT_SECTION_PATHNAME,
	entityType: UMB_MEMBER_TYPE_ROOT_ENTITY_TYPE,
});

export const UMB_CREATE_MEMBER_TYPE_WORKSPACE_PATH_PATTERN = new UmbPathPattern<{
	parentEntityType: UmbEntityModel['entityType'];
	parentUnique: UmbEntityModel['unique'];
}>('create/parent/:parentEntityType/:parentUnique', UMB_MEMBER_TYPE_WORKSPACE_PATH);

export const UMB_EDIT_MEMBER_TYPE_WORKSPACE_PATH_PATTERN = new UmbPathPattern<{ unique: string }>(
	'edit/:unique',
	UMB_MEMBER_TYPE_WORKSPACE_PATH,
);
