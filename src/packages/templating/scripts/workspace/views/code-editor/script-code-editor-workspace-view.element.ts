import { UMB_SCRIPT_WORKSPACE_CONTEXT } from '../../script-workspace.context-token.js';
import { css, html, customElement, state, nothing } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import type { UmbCodeEditorElement } from '@umbraco-cms/backoffice/code-editor';
import type { UmbWorkspaceViewElement } from '@umbraco-cms/backoffice/workspace';

import '@umbraco-cms/backoffice/code-editor';

@customElement('umb-script-code-editor-workspace-view')
export class UmbScriptCodeEditorWorkspaceViewElement extends UmbLitElement implements UmbWorkspaceViewElement {
	@state()
	private _content?: string | null = '';

	@state()
	private _isReadOnly = false;

	#context?: typeof UMB_SCRIPT_WORKSPACE_CONTEXT.TYPE;

	constructor() {
		super();

		this.consumeContext(UMB_SCRIPT_WORKSPACE_CONTEXT, (context) => {
			this.#context = context;
			this.observe(this.#context?.content, (content) => (this._content = content));

			this.observe(
				context?.readOnlyGuard.permitted,
				(isReadOnly) => (this._isReadOnly = isReadOnly ?? false),
				'_observeIsReadOnly',
			);
		});
	}

	#onCodeEditorInput(event: Event) {
		const target = event.target as UmbCodeEditorElement;
		const value = target.code as string;
		this.#context?.setContent(value);
	}

	override render() {
		return this.#renderCodeEditor();
	}

	#renderCodeEditor() {
		if (this._content === undefined) {
			return nothing;
		}

		return html`
			<umb-code-editor
				id="content"
				language="javascript"
				.code=${this._content ?? ''}
				?readonly=${this._isReadOnly}
				@input=${this.#onCodeEditorInput}></umb-code-editor>
		`;
	}

	static override styles = [
		css`
			:host {
				display: flex;
				flex-direction: column;
				width: 100%;
				height: 100%;
			}

			umb-code-editor {
				flex: 1;
				min-height: 0;
				--editor-height: 100%;
			}
		`,
	];
}

export default UmbScriptCodeEditorWorkspaceViewElement;

declare global {
	interface HTMLElementTagNameMap {
		'umb-script-code-editor-workspace-view': UmbScriptCodeEditorWorkspaceViewElement;
	}
}
