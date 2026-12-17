import { UMB_LIBRARY_SECTION_ALIAS } from './constants.js';
import type { UmbControllerHost } from '@umbraco-cms/backoffice/controller-api';
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user';
import type {
	UmbConditionConfigBase,
	UmbConditionControllerArguments,
	UmbExtensionCondition,
} from '@umbraco-cms/backoffice/extension-api';
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry';

const STRUCTURE_SECTION_ALIAS = 'Crombolo.Section.Structure';

/**
 * Crombolo (story 277): the Library is for whoever has it, and for whoever looks after the types pages are made
 * of and has blueprints, which are in it.
 */
export class UmbLibrarySectionAccessCondition
	extends UmbConditionBase<UmbConditionConfigBase>
	implements UmbExtensionCondition
{
	constructor(host: UmbControllerHost, args: UmbConditionControllerArguments<UmbConditionConfigBase>) {
		super(host, args);

		this.consumeContext(UMB_CURRENT_USER_CONTEXT, (context) => {
			this.observe(
				context?.currentUser,
				(user) => {
					const sections = user?.allowedSections ?? [];
					const hasBlueprints =
						user?.hasDocumentBlueprintRootAccess === true || (user?.documentBlueprintStartNodeUniques ?? []).length > 0;
					this.permitted =
						sections.includes(UMB_LIBRARY_SECTION_ALIAS) ||
						(sections.includes(STRUCTURE_SECTION_ALIAS) && hasBlueprints);
				},
				'_observeCurrentUser',
			);
		});
	}
}

export { UmbLibrarySectionAccessCondition as api };
