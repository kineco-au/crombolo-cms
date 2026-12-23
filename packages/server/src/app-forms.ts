/**
 * The forms an app on another site draws and sends (story 748), through the Delivery API: each
 * as data, signed for the app, and its post run as a page's is. A form from before is answered
 * as data too, and is sent where it always was. `docs/delivery-api.md`, "Forms".
 */
import {
  apiForm,
  apiFormReference,
  apiSiteForm,
  type DeliveryApiPorts,
} from '@crombolo/api-delivery'
import {
  ACTION_FORM_FIELD,
  ACTION_PLACE_FIELD,
  ACTION_STEP_FIELD,
  ACTIONS_PATH,
  APP_FORM_INSTANCE,
  KEEP_ENTRIES_ACTION,
} from '@crombolo/common'
import {
  FIXED_DELIVERY_API_PREFIX,
  type FormTypes,
  formTokenSubject,
  type SchemaForm,
  type SiteForms,
  siteFormNamed,
  withFieldChoices,
  withFieldWords,
} from '@crombolo/core'
import { type ExtensionFieldsPort, formAction, type PublishedCache } from '@crombolo/render'
import { type ActionPlace, fromApp, postOf, RETURN_FIELD, readActionPlace } from './actions.ts'
import { askable } from './extension-fields.ts'
import { type FormRegistry, signFormToken } from './form-submit.ts'
import { signActionForm } from './site-forms.ts'
import { ACTION_FORGED, FORM_GONE } from './workspace-posts.ts'

export interface AppFormsDeps {
  /** The forms from before, and the field types they were read with. */
  older: Pick<FormRegistry, 'byKey' | 'all'>
  types(): FormTypes
  /** What Main's forms say, and those of the workspace's site a request is answered from. */
  main(): SiteForms
  here(): Promise<SiteForms>
  cache: PublishedCache
  /** What says whether a field an extension makes can be asked (story 750). */
  extensionFields: Pick<ExtensionFieldsPort, 'ready'>
  secret: string
  /** Where the site is, as a request reached it. */
  origin(request: Request): string
  /** The signed field that says where a request's forms are drawn; none on the live site. */
  placeField(request: Request): Promise<string | undefined>
  previews(request: Request): boolean
  /** Runs a post for an action as a page's is, where its form was drawn. */
  run(
    from: Request,
    post: { request: Request; url: URL; id: string; at: ActionPlace | 'none'; step: boolean },
  ): Promise<Response>
  refuse(request: Request, status: number, message: string): Promise<Response>
}

type Forms = NonNullable<DeliveryApiPorts['forms']>

export function createAppForms(deps: AppFormsDeps): Forms {
  const { cache, older, secret } = deps
  /** Read once a request, however many pickers its answer holds: a workspace's may be its process's to say. */
  const said = new WeakMap<Request, Promise<SiteForms>>()
  const here = (request: Request) => {
    const asked = said.get(request) ?? deps.here()
    said.set(request, asked)
    return asked
  }

  const olderNamed = (keyOrAlias: string) =>
    older.byKey(keyOrAlias) ?? older.all().find((form) => form.alias === keyOrAlias)

  async function drawOlder(form: SchemaForm, culture: string | null, request: Request) {
    const tools = await cache.formTools(culture)
    const now = Date.now()
    return apiForm(tools.resolve(form), {
      types: deps.types(),
      action: `${deps.origin(request)}${formAction(form)}`,
      token: signFormToken(
        secret,
        formTokenSubject(form.key ?? form.alias, form.library?.key),
        now,
      ),
      renderedAt: now,
      redirectUrl: form.redirectTo ? tools.urlOf(form.redirectTo) : undefined,
    })
  }

  return {
    async named(keyOrAlias, culture, request, only) {
      const form = siteFormNamed(await here(request), keyOrAlias)
      const fields = form && (await askable(deps.extensionFields, form.fields))
      // One whose extension is not here is offered to no app, as to no visitor.
      if (form && !fields) return undefined
      if (form && fields)
        return {
          reference: apiFormReference(form),
          async whole() {
            const [tools, place] = await Promise.all([
              cache.fieldTools(culture),
              deps.placeField(request),
            ])
            const signed = signActionForm(
              secret,
              { form: form.alias, instance: APP_FORM_INSTANCE, at: Date.now(), culture },
              place,
            )
            return apiSiteForm(
              form,
              withFieldWords(withFieldChoices(fields, tools.choices), tools.word),
              {
                action: `${deps.origin(request)}${FIXED_DELIVERY_API_PREFIX}/v2/forms/${encodeURIComponent(form.alias)}`,
                fields: {
                  [ACTION_FORM_FIELD]: signed,
                  ...(place === undefined ? {} : { [ACTION_PLACE_FIELD]: place }),
                },
                check: ACTION_STEP_FIELD,
              },
            )
          },
        }
      const before = only ? undefined : olderNamed(keyOrAlias)
      return (
        before && {
          reference: apiFormReference(before),
          whole: () => drawOlder(before, culture, request),
        }
      )
    },

    older: drawOlder,

    async post(keyOrAlias, request) {
      const shown = await here(request)
      if (!siteFormNamed(shown, keyOrAlias) && !siteFormNamed(deps.main(), keyOrAlias))
        // One from before is posted to the address its own `submit` names.
        return olderNamed(keyOrAlias)
          ? new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
          : deps.refuse(request, 404, FORM_GONE)
      const data = await request.formData().catch(() => undefined)
      if (!data) return deps.refuse(request, 400, 'A form is posted as form data.')
      const post = postOf(secret, data)
      if (!post || !fromApp(post)) return deps.refuse(request, 403, ACTION_FORGED)
      // Verified with the form it is signed beside; none for the live site's.
      const field = data.get(ACTION_PLACE_FIELD)
      const at = typeof field === 'string' ? readActionPlace(secret, field) : undefined
      const form = siteFormNamed(at?.workspace ? shown : deps.main(), keyOrAlias)
      if (!form) return deps.refuse(request, 404, FORM_GONE)
      if (post.form.form !== form.alias) return deps.refuse(request, 403, ACTION_FORGED)
      // An app's own pages are none of this site's.
      data.delete(RETURN_FIELD)

      const url = new URL(request.url)
      const id = form.action ?? KEEP_ENTRIES_ACTION
      url.pathname = `${ACTIONS_PATH}/${id}`
      const headers = new Headers(request.headers)
      // Who is asking is the member token: any website can have a browser send its cookies here.
      for (const name of ['cookie', 'content-type', 'content-length']) headers.delete(name)
      headers.set('accept', 'application/json')
      const preview = at?.preview === true || deps.previews(request)
      const answer = await deps.run(request, {
        request: new Request(url, { method: 'POST', headers, body: data, signal: request.signal }),
        url,
        id,
        at: at || preview ? { ...at, preview } : 'none',
        step: post.step !== undefined,
      })
      const sent = new Headers(answer.headers)
      sent.delete('set-cookie')
      return new Response(answer.body, { status: answer.status, headers: sent })
    },
  }
}
