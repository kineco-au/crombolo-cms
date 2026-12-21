/**
 * The workflows covering a page, on its Info tab (story 692): each one's stages drawn from
 * *Sent* to *Merged*, with the groups that approve each, and a link to the designer for
 * someone who may change workflows. Nothing shows where no workflow covers the page.
 */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { css, html, nothing, unsafeCSS } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { watchApprovals } from './approvals-active.js'
import { designerHref } from './approvals-words.js'
import { coveringPage } from './workflow-client.js'
import { drawGraph, GRAPH_STYLES } from './workflow-graph.js'
import {
  editWorkflowHref,
  stagesNamed,
  stagesSaid,
  workflowHeadline,
} from './workflow-info-model.js'

export default class CromboloWorkflowInfoElement extends UmbLitElement {
  static properties = {
    _covering: { state: true },
  }

  #unique
  #unwatch

  constructor() {
    super()
    this._covering = undefined
    this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (context) => {
      this.observe(context?.unique, (unique) => {
        if (!unique || unique === this.#unique) return
        this.#unique = unique
        this.#load()
      })
    })
  }

  connectedCallback() {
    super.connectedCallback()
    this.#unwatch = watchApprovals(() => this.#load())
  }

  disconnectedCallback() {
    this.#unwatch?.()
    super.disconnectedCallback()
  }

  async #load() {
    const key = this.#unique
    if (!key) return
    const answer = await coveringPage(key)
    if (key !== this.#unique) return
    this._covering = answer.ok ? answer : undefined
  }

  render() {
    const workflows = this._covering?.workflows ?? []
    if (workflows.length === 0) return nothing
    return workflows.map((workflow) => {
      const stages = stagesNamed(workflow)
      return html`<umb-workspace-info-app-layout headline=${workflowHeadline(workflow)}>
        ${
          this._covering.mayDesign
            ? html`<a slot="header-actions" href=${editWorkflowHref(designerHref(), workflow.alias)}
                >Edit this workflow</a
              >`
            : nothing
        }
        <div class="body">
          <div class="scroll" role="group" aria-label=${stagesSaid(workflow.stages)}>
            ${drawGraph(stages, { ends: true })}
          </div>
        </div>
      </umb-workspace-info-app-layout>`
    })
  }

  static styles = [
    unsafeCSS(GRAPH_STYLES),
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-5, 18px);
      }
      .body {
        padding: var(--uui-size-space-4, 12px) var(--uui-size-space-5, 18px);
      }
      .scroll {
        overflow-x: auto;
      }
      a[slot='header-actions'] {
        display: inline-flex;
        align-items: center;
        min-height: 44px;
        color: var(--uui-color-interactive, #1b264f);
      }
      .graph .stage,
      .graph .arrow {
        cursor: default;
      }
      .graph .arrow:hover {
        stroke: currentColor;
      }
    `,
  ]
}

customElements.define('crombolo-workflow-info', CromboloWorkflowInfoElement)

export { CromboloWorkflowInfoElement as element }
