/**
 * A member type's sensitive fields, as someone outside the Sensitive data group sees them on
 * its Design tab (story 854): read only, saying who may change them. The server refuses the
 * change whatever this shows. The client offers no hook on a field there, so its own
 * element's `render` is wrapped.
 */
import { UMB_CONTENT_TYPE_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/content-type'
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { html } from '@umbraco-cms/backoffice/external/lit'
import { keptFields } from './sensitive-fields-model.js'

const FIELD = 'umb-content-type-design-editor-property'

/** What each field element has learnt: who is looking, the type as it is saved, and what is kept from them. */
const known = new WeakMap()

function watch(field) {
  const seen = { user: undefined, type: undefined, kept: new Set() }
  known.set(field, seen)
  const learn = (what) => {
    Object.assign(seen, what)
    seen.kept = keptFields(seen.type, seen.user)
    field.requestUpdate()
  }
  field.consumeContext(UMB_CURRENT_USER_CONTEXT, (context) => {
    field.observe(context?.currentUser, (user) => learn({ user }), 'cromboloSensitiveUser')
  })
  field.consumeContext(UMB_CONTENT_TYPE_WORKSPACE_CONTEXT, (workspace) => {
    field.observe(workspace?.persistedData, (type) => learn({ type }), 'cromboloSensitiveType')
  })
  return seen
}

const drawKept = (field) => html`
  <div id="header" class="read-only">
    <p>${field.localize.string(field.property.name)}<i>${field.property.alias}</i></p>
    <p>${field.property.description ?? ''}</p>
  </div>
  <div id="editor">
    <div id="editor-name">${field._dataTypeName}</div>
    <div class="types">
      <uui-tag look="default"><uui-icon name="icon-lock"></uui-icon> Sensitive</uui-tag>
    </div>
    <p>Only the Sensitive data group can change this field</p>
  </div>
`

function wrapRender() {
  const { prototype } = customElements.get(FIELD)
  const { render } = prototype
  prototype.render = function () {
    const { kept } = known.get(this) ?? watch(this)
    return !this.sortModeActive && kept.has(this.property?.unique)
      ? drawKept(this)
      : render.call(this)
  }
}

let waiting = false

/** Not awaited: the element comes with the first type opened, and the back office starts without it. */
export const onInit = () => {
  if (waiting) return
  waiting = true
  customElements.whenDefined(FIELD).then(wrapRender)
}
