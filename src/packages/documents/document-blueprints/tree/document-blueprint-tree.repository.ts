import { UMB_DOCUMENT_BLUEPRINT_ROOT_ENTITY_TYPE } from '../entity.js';
import { UmbDocumentBlueprintTreeServerDataSource } from './server-data-source/document-blueprint-tree.server.data-source.js';
import type { UmbDocumentBlueprintTreeItemModel, UmbDocumentBlueprintTreeRootModel } from './types.js';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import { UmbTreeRepositoryBase } from '@umbraco-cms/backoffice/tree';
import type { UmbApi } from '@umbraco-cms/backoffice/extension-api';
import type { UmbControllerHost } from '@umbraco-cms/backoffice/controller-api';

export class UmbDocumentBlueprintTreeRepository
	extends UmbTreeRepositoryBase<UmbDocumentBlueprintTreeItemModel, UmbDocumentBlueprintTreeRootModel>
	implements UmbApi
{
	#localize = new UmbLocalizationController(this);

	constructor(host: UmbControllerHost) {
		super(host, UmbDocumentBlueprintTreeServerDataSource);
	}

	async requestTreeRoot() {
		const { data: treeRootData } = await this._treeSource.getRootItems({ paging: { skip: 0, take: 0 } });
		const hasChildren = treeRootData ? treeRootData.total > 0 : false;
		// Crombolo: its own icon, and the number of blueprints in every folder when the server gives it.
		const count = (treeRootData as { count?: unknown } | undefined)?.count;

		const data: UmbDocumentBlueprintTreeRootModel = {
			unique: null,
			entityType: UMB_DOCUMENT_BLUEPRINT_ROOT_ENTITY_TYPE,
			name: this.#localize.term('treeHeaders_contentBlueprints'),
			hasChildren,
			isFolder: true,
			icon: 'icon-blueprint',
			...(typeof count === 'number' ? { count } : {}),
		};

		return { data };
	}
}

export { UmbDocumentBlueprintTreeRepository as api };
