import type { UmbUserGroupDetailModel } from '../../../types.js';
import { UMB_USER_GROUP_WORKSPACE_CONTEXT } from '../user-group-workspace.context-token.js';
import { css, html, nothing, customElement, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import type { UmbChangeEvent } from '@umbraco-cms/backoffice/event';
import type { UmbWorkspaceViewElement } from '@umbraco-cms/backoffice/workspace';
import { UmbTextStyles } from '@umbraco-cms/backoffice/style';

import '../components/user-group-workspace-assign-access.element.js';
import '../components/user-group-entity-type-permission-groups.element.js';
import '../components/user-group-workspace-users.element.js';
import '../../../components/input-user-group/user-group-input.element.js';

@customElement('umb-user-group-details-workspace-view')
export class UmbUserGroupDetailsWorkspaceViewElement extends UmbLitElement implements UmbWorkspaceViewElement {
	@state()
	private _unique?: UmbUserGroupDetailModel['unique'];

	@state()
	private _owners: UmbUserGroupDetailModel['owners'] = [];

	@state()
	private _canManageMembers = false;

	@state()
	private _readOnly = true;

	@state()
	private _unownable = false;

	#alias = '';
	#fallbackPermissions: Array<string> = [];

	#checkOwnable() {
		this._unownable =
			this.#alias.toLowerCase() === 'admin' ||
			this.#fallbackPermissions.some((verb) => verb.startsWith('Crombolo.Remote.'));
	}

	#workspaceContext?: typeof UMB_USER_GROUP_WORKSPACE_CONTEXT.TYPE;

	constructor() {
		super();

		this.consumeContext(UMB_USER_GROUP_WORKSPACE_CONTEXT, (instance) => {
			this.#workspaceContext = instance;
			this.observe(this.#workspaceContext?.unique, (value) => (this._unique = value ?? undefined), '_observeUnique');
			this.observe(this.#workspaceContext?.owners, (value) => (this._owners = value ?? []), '_observeOwners');
			this.observe(
				this.#workspaceContext?.canManageMembers,
				(value) => (this._canManageMembers = value ?? false),
				'_observeCanManageMembers',
			);
			this.observe(this.#workspaceContext?.readOnly, (value) => (this._readOnly = value ?? true), '_observeReadOnly');
			this.observe(
				this.#workspaceContext?.alias,
				(value) => {
					this.#alias = value ?? '';
					this.#checkOwnable();
				},
				'_observeAliasForOwners',
			);
			this.observe(
				this.#workspaceContext?.fallbackPermissions,
				(value) => {
					this.#fallbackPermissions = value ?? [];
					this.#checkOwnable();
				},
				'_observeFallbackPermissionsForOwners',
			);
		});
	}

	#onOwnersChange(event: UmbChangeEvent) {
		event.stopPropagation();
		const target = event.target as HTMLElement & { selection: Array<string> };
		this.#workspaceContext?.updateProperty(
			'owners',
			target.selection.map((unique) => ({ unique })),
		);
	}

	override render() {
		if (!this._unique) return nothing;

		return html`
			<div id="main">
				<umb-stack>
					${this.#renderReadOnlyNotice()}
					<umb-user-group-workspace-assign-access></umb-user-group-workspace-assign-access>
					${this.#renderPermissionGroups()}
				</umb-stack>
				<umb-stack>
					${this.#renderOwners()}
					<umb-user-group-workspace-users ?readonly=${!this._canManageMembers}></umb-user-group-workspace-users>
				</umb-stack>
			</div>
		`;
	}

	// Crombolo (story 302): what a group grants is an administrator's; its owners choose who is in it.
	#renderReadOnlyNotice() {
		if (!this._readOnly) return nothing;
		return html`<div id="read-only" role="status">
			<umb-icon name="icon-lock"></umb-icon>
			<span>
				${this._canManageMembers
					? "Only an administrator can change what this group allows. You can choose who's in it."
					: 'Only an administrator can change this group.'}
			</span>
		</div>`;
	}

	#renderOwners() {
		if (this._readOnly && this._owners.length === 0) return nothing;
		if (this._unownable && this._owners.length === 0)
			return html`<uui-box headline="Owners">
				<p id="owners-help">
					${this.#alias.toLowerCase() === 'admin'
						? 'The administrators group never has owners: only an administrator can make someone an administrator.'
						: "This group can't have owners, because it can move sites or install code. Only an administrator can add people to it."}
				</p>
			</uui-box>`;
		return html`<uui-box headline="Owners">
			<p id="owners-help">Owners can manage group members</p>
			<umb-user-group-input
				?readonly=${this._readOnly}
				.selection=${this._owners.map((owner) => owner.unique)}
				@change=${this.#onOwnersChange}></umb-user-group-input>
		</uui-box>`;
	}

	#renderPermissionGroups() {
		// Crombolo: the permission editors have no read-only state of their own, so they are shown but not usable
		return html`<umb-user-group-entity-type-permission-groups
			?inert=${this._readOnly}
			class=${this._readOnly ? 'read-only' : ''}></umb-user-group-entity-type-permission-groups>`;
	}

	static override styles = [
		UmbTextStyles,
		css`
			:host {
				display: block;
				height: 100%;
			}

			#main {
				display: grid;
				grid-template-columns: 1fr 350px;
				gap: var(--uui-size-layout-1);
				padding: var(--uui-size-layout-1);
			}

			uui-input {
				width: 100%;
			}

			#read-only {
				display: flex;
				gap: var(--uui-size-space-3);
				align-items: center;
				padding: var(--uui-size-space-4) var(--uui-size-space-5);
				border: 1px solid var(--uui-color-border);
				border-radius: var(--uui-border-radius);
				background: var(--uui-color-surface-alt);
			}

			#owners-help {
				margin: 0 0 var(--uui-size-space-4);
				color: var(--uui-color-text-alt);
			}

			.read-only {
				opacity: 0.85;
			}
		`,
	];
}

export { UmbUserGroupDetailsWorkspaceViewElement as element };

declare global {
	interface HTMLElementTagNameMap {
		'umb-user-group-details-workspace-view': UmbUserGroupDetailsWorkspaceViewElement;
	}
}
