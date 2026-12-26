/**
 * How the person signs in, in *Your profile* (story 870): their password, two-factor sign-in and
 * the services linked to their account, each where the client offers its action.
 */
import { UMB_AUTH_CONTEXT } from '@umbraco-cms/backoffice/auth'
import { UmbCurrentUserRepository } from '@umbraco-cms/backoffice/current-user'
import {
  createExtensionApi,
  UmbExtensionsManifestInitializer,
} from '@umbraco-cms/backoffice/extension-api'
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { ask } from './ask.js'
import { ACTIONS, services } from './profile-model.js'
import { profileStyles } from './profile-styles.js'

export default class CromboloProfileSigningInElement extends UmbLitElement {
  static properties = {
    _actions: { state: true },
    _twoFactor: { state: true },
    _known: { state: true },
    _providers: { state: true },
  }

  #repository = new UmbCurrentUserRepository(this)
  #asked = new Set()

  constructor() {
    super()
    this._actions = new Map()
    this._known = []
    this._providers = []
    new UmbExtensionsManifestInitializer(
      this,
      umbExtensionsRegistry,
      'currentUserAction',
      null,
      (permitted) => {
        this._actions = new Map(permitted.map(({ manifest }) => [manifest.alias, manifest]))
        this.#read(ACTIONS.twoFactor, 'requestMfaLoginProviders', (providers) => {
          this._twoFactor = providers.some((provider) => provider.isEnabledOnUser)
        })
        this.#read(ACTIONS.services, 'requestExternalLoginProviders', (providers) => {
          this._known = providers
        })
      },
    )
    this.observe(umbExtensionsRegistry.byType('authProvider'), (manifests) => {
      this._providers = manifests
    })
  }

  /** Reads what an action is about, once the person is offered it, and follows it. */
  async #read(alias, request, show) {
    if (!this._actions.has(alias) || this.#asked.has(alias)) return
    this.#asked.add(alias)
    const answer = await this.#repository[request]()
    if (!answer.error) this.observe(answer.asObservable(), (items) => show(items ?? []), alias)
  }

  async #run(manifest) {
    const action = await createExtensionApi(this, manifest, [{ meta: manifest.meta }])
    // Closing its dialog rejects.
    await action?.execute().catch(() => undefined)
  }

  async #link(service) {
    const term = service.linked ? 'unLinkYour' : 'linkYour'
    const name = this.localize.string(service.label)
    const headline = this.localize.term(`defaultdialogs_${term}`, name)
    const sure = await ask(this, {
      headline,
      content: html`${this.localize.term(`defaultdialogs_${term}Confirm`, name)}`,
      confirmLabel: '#general_continue',
      color: service.linked ? 'danger' : 'positive',
    })
    if (!sure) return
    try {
      const auth = await this.getContext(UMB_AUTH_CONTEXT)
      await (service.linked
        ? auth.unlinkLogin(service.scheme, service.key)
        : auth.linkLogin(service.scheme))
    } catch (error) {
      const notifications = await this.getContext(UMB_NOTIFICATION_CONTEXT)
      notifications?.peek('danger', { data: { headline, message: error.message } })
    }
  }

  #line(name, says, label, onClick, disabled = false) {
    return html`<div class="line">
      <div><strong>${name}</strong>${says ? html`<span>${says}</span>` : nothing}</div>
      <uui-button
        look="secondary"
        label=${`${label} ${name}`}
        ?disabled=${disabled}
        @click=${onClick}
        >${label}</uui-button
      >
    </div>`
  }

  updated() {
    this.hidden = !this.renderRoot.querySelector('uui-box')
  }

  render() {
    const password = this._actions.get(ACTIONS.password)
    const twoFactor = this._actions.get(ACTIONS.twoFactor)
    const linked = this._actions.has(ACTIONS.services) ? services(this._known, this._providers) : []
    if (!password && !twoFactor && linked.length === 0) return nothing
    return html`<uui-box headline="Signing in">
      ${password ? this.#line('Password', '', 'Change', () => this.#run(password)) : nothing}
      ${
        twoFactor
          ? this.#line(
              'Two-factor sign-in',
              this._twoFactor === undefined ? '' : this._twoFactor ? 'On' : 'Off',
              'Change',
              () => this.#run(twoFactor),
            )
          : nothing
      }
      ${linked.map((service) =>
        this.#line(
          this.localize.string(service.label),
          service.linked ? 'Linked' : '',
          service.linked ? 'Unlink' : 'Link',
          () => this.#link(service),
          service.linked ? !service.key : !service.mayLink,
        ),
      )}
    </uui-box>`
  }

  static styles = profileStyles
}

customElements.define('crombolo-profile-signing-in', CromboloProfileSigningInElement)
