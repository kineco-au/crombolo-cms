import { UMB_USER_WORKSPACE_CONTEXT } from '../../user-workspace.context-token.js';
import { css, customElement, html, nothing, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user';
import { UmbUserGroupCollectionRepository, type UmbUserGroupInputElement } from '@umbraco-cms/backoffice/user-group';
import type { UmbReferenceByUnique } from '@umbraco-cms/backoffice/models';

// Crombolo (story 339): where a user works is their groups'; the Access box shows it
@customElement('umb-user-workspace-assign-access')
export class UmbUserWorkspaceAssignAccessElement extends UmbLitElement {
	#workspaceContext?: typeof UMB_USER_WORKSPACE_CONTEXT.TYPE;

	@state()
	private _userGroupUniques: Array<UmbReferenceByUnique> = [];

	// Crombolo (story 302): anyone but an administrator may add or take away only the groups they own
	@state()
	private _ownedGroupUniques?: Array<string>;

	constructor() {
		super();

		this.consumeContext(UMB_CURRENT_USER_CONTEXT, (currentUser) => {
			this.observe(
				currentUser?.isAdmin,
				async (isAdmin) => {
					if (isAdmin !== false) {
						this._ownedGroupUniques = undefined;
						return;
					}
					const { data } = await new UmbUserGroupCollectionRepository(this).requestCollection({ skip: 0, take: 1000 });
					this._ownedGroupUniques = data?.items.map((group) => group.unique) ?? [];
				},
				'_observeIsAdmin',
			);
		});

		this.consumeContext(UMB_USER_WORKSPACE_CONTEXT, (instance) => {
			this.#workspaceContext = instance;
			this.observe(
				instance?.userGroupUniques,
				(value) => (this._userGroupUniques = value ?? []),
				'_observeUserGroupAccess',
			);
		});
	}

	#onUserGroupsChange(event: Event & { target: UmbUserGroupInputElement }) {
		event.stopPropagation();
		this.#workspaceContext?.setUserGroups(event.target.selection.map((unique) => ({ unique })));
	}

	override render() {
		return html`
			<uui-box .headline=${this.localize.term('user_assignAccess')}>
				<umb-property-layout
					label=${this.localize.term('general_groups')}
					description=${this.localize.term('user_groupsHelp')}>
					<div slot="editor">
						<umb-user-group-input
							.removable=${this._ownedGroupUniques}
							.selection=${this._userGroupUniques.map((reference) => reference.unique)}
							@change=${this.#onUserGroupsChange}></umb-user-group-input>
						${this._ownedGroupUniques
							? html`<p class="owned-help">You can add people to the groups you own, or take them out of them.</p>`
							: nothing}
					</div>
				</umb-property-layout>
			</uui-box>
		`;
	}

	static override readonly styles = [
		css`
			:host {
				display: block;
			}

			.owned-help {
				margin: var(--uui-size-space-3) 0 0;
				color: var(--uui-color-text-alt);
			}
		`,
	];
}

declare global {
	interface HTMLElementTagNameMap {
		'umb-user-workspace-assign-access': UmbUserWorkspaceAssignAccessElement;
	}
}
