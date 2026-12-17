import { UMB_SEARCH_SERVER_EVENT_TYPE } from '../constants.js';

import { UmbContextBase } from '@umbraco-cms/backoffice/class-api';
import { UMB_MANAGEMENT_API_SERVER_EVENT_CONTEXT } from '@umbraco-cms/backoffice/management-api';
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api';
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification';
import { SearchService } from '@umbraco-cms/backoffice/external/backend-api';
import { tryExecute } from '@umbraco-cms/backoffice/resources';
import { UmbContextToken } from '@umbraco-cms/backoffice/context-api';
import { UmbBasicState } from '@umbraco-cms/backoffice/observable-api';
import type { UmbControllerHost } from '@umbraco-cms/backoffice/controller-api';

const WATCH_MS = 2000;

export class UmbSearchContext extends UmbContextBase {
	#serverEventContext?: typeof UMB_MANAGEMENT_API_SERVER_EVENT_CONTEXT.TYPE;
	#notificationContext?: typeof UMB_NOTIFICATION_CONTEXT.TYPE;
	#userWaitingForIndexUpdate = new Set<string>();
	#localize = new UmbLocalizationController(this);

	/**
	 * Observable that emits the index alias when an index rebuild completes.
	 * Subscribe to this instead of directly observing server events.
	 */
	#indexRebuilt = new UmbBasicState<string | undefined>(undefined);
	public readonly indexRebuilt = this.#indexRebuilt.asObservable();

	/** Crombolo: the indexes asked about until they are filled, however many screens show them. */
	#watched = new Set<string>();

	constructor(host: UmbControllerHost) {
		super(host, UMB_SEARCH_CONTEXT);

		this.consumeContext(UMB_NOTIFICATION_CONTEXT, (instance) => {
			this.#notificationContext = instance;
		});

		this.consumeContext(UMB_MANAGEMENT_API_SERVER_EVENT_CONTEXT, (instance) => {
			this.#serverEventContext = instance;
			this.#observeSearchIndexChanges();
		});
	}

	/**
	 * Crombolo: asks about an index being filled until it is done, then says so as a server event would.
	 * Any server of a site may fill it, so the one this back office is connected to may not know.
	 * @param {string} indexAlias The alias of the index being filled.
	 */
	async watch(indexAlias: string) {
		if (this.#watched.has(indexAlias)) return;
		this.#watched.add(indexAlias);
		let failures = 0;
		while (failures < 3) {
			await new Promise((resolve) => setTimeout(resolve, WATCH_MS));
			const { data } = await tryExecute(this, SearchService.getSearchIndexesByIndexAlias({ path: { indexAlias } }), {
				disableNotifications: true,
			});
			if (!data) failures++;
			else if (data.healthStatus !== 'Rebuilding') break;
			else failures = 0;
		}
		this.#watched.delete(indexAlias);
		if (failures < 3) this.#onIndexRebuilt(indexAlias);
	}

	setUserWaitingForIndexUpdate(indexAlias: string, isWaiting: boolean) {
		if (isWaiting) {
			this.#userWaitingForIndexUpdate.add(indexAlias);
		} else {
			this.#userWaitingForIndexUpdate.delete(indexAlias);
		}
	}

	#isUserWaitingForIndexUpdate(indexAlias: string): boolean {
		return this.#userWaitingForIndexUpdate.has(indexAlias);
	}

	#observeSearchIndexChanges() {
		this.observe(
			this.#serverEventContext?.byEventSource(UMB_SEARCH_SERVER_EVENT_TYPE),
			(args) => {
				if (!args?.eventSource) return;

				this.#onIndexRebuilt(String(args.eventSource));
			},
			'index-rebuild-notification-observer',
		);
	}

	#onIndexRebuilt(indexAlias: string) {
		// Emit on the public observable for subscribers, then clear it. The value marks a
		// rebuild that just completed, not a lasting fact, and a retained value would be
		// replayed to anything subscribing later as though the rebuild had just happened.
		this.#indexRebuilt.setValue(indexAlias);
		this.#indexRebuilt.setValue(undefined);

		// Handle user notification if they were waiting
		if (this.#isUserWaitingForIndexUpdate(indexAlias)) {
			this.setUserWaitingForIndexUpdate(indexAlias, false);

			this.#notificationContext?.peek('positive', {
				data: {
					title: this.#localize.term('searchManagement_rebuildCompletedTitle'),
					message: this.#localize.term('searchManagement_rebuildCompletedMessage', indexAlias),
				},
			});
		}
	}
}

export const UMB_SEARCH_CONTEXT = new UmbContextToken<UmbSearchContext>('UmbSearchContext');

export default UmbSearchContext;
