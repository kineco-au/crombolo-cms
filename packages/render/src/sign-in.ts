/**
 * Links for signing in through a member identity provider (story 031), for a
 * site's login form: `<a href={externalSignInUrl('entra', returnUrl)}>`. The
 * provider is one the site's config lists in `memberIdentityProviders`, by id.
 * `flow` starts another of its flows, such as `signUp` (story 191).
 */

import { currentPageUrl, markPersonal } from './context.ts'
import type { RawHtml } from './html.ts'
import { element } from './jsx-runtime.ts'

/** Where member sign-ins through an identity provider start. */
export const MEMBER_EXTERNAL_SIGN_IN_PATH = '/umbraco/members/external'

/** The URL that signs a member in through a provider, coming back to `returnUrl` (a path on this site). */
export function externalSignInUrl(
  providerId: string,
  returnUrl?: string,
  options: { flow?: string } = {},
): string {
  const query = [
    ...(options.flow ? [`flow=${encodeURIComponent(options.flow)}`] : []),
    ...(returnUrl ? [`returnUrl=${encodeURIComponent(returnUrl)}`] : []),
  ].join('&')
  return `${MEMBER_EXTERNAL_SIGN_IN_PATH}/${encodeURIComponent(providerId)}${query ? `?${query}` : ''}`
}

/** Where a member signs in with a password, and gives the code from their app when 2FA is on. */
export const MEMBER_SIGN_IN_PATH = '/umbraco/members/login'
export const MEMBER_TWO_FACTOR_SIGN_IN_PATH = '/umbraco/members/login/2fa'

/** Story 282: where a member asks for a reset link, and sets the new password. */
export const MEMBER_FORGOT_PASSWORD_PATH = '/umbraco/members/forgot-password'
export const MEMBER_RESET_PASSWORD_PATH = '/umbraco/members/reset-password'

const hidden = (name: string, value: string | undefined) =>
  value ? element('input', { type: 'hidden', name, value }) : null

/**
 * A form asking for a member's reset link by their e-mail address (story 282). After it,
 * the page it returns to carries `memberResetSent=1`, `memberResetUnavailable=1` or
 * `memberTooMany=1`, for the site to say so.
 */
export function ForgotPasswordForm(
  props: { returnUrl?: string; label?: string; button?: string; className?: string } = {},
): RawHtml {
  return element('form', {
    method: 'post',
    action: MEMBER_FORGOT_PASSWORD_PATH,
    class: props.className,
    children: [
      element('label', {
        children: [
          props.label ?? 'E-mail address',
          element('input', { type: 'email', name: 'email', required: true, autocomplete: 'email' }),
        ],
      }),
      hidden('returnUrl', props.returnUrl),
      element('button', { type: 'submit', children: props.button ?? 'Send me a link' }),
    ],
  })
}

/**
 * The form on the site's reset page (`members.resetPasswordPage`, story 282), given the
 * link's token: `const { token } = await searchParams`. A refusal comes back to the page
 * with `memberResetFailed=password` (the token kept) or `memberResetFailed=expired`; a
 * reset goes on to `returnUrl` with `memberPasswordReset=1`.
 */
export function ResetPasswordForm(props: {
  token: string | undefined
  returnUrl?: string
  label?: string
  button?: string
  className?: string
}): RawHtml {
  return element('form', {
    method: 'post',
    action: MEMBER_RESET_PASSWORD_PATH,
    class: props.className,
    children: [
      hidden('token', props.token),
      element('label', {
        children: [
          props.label ?? 'New password',
          element('input', {
            type: 'password',
            name: 'password',
            required: true,
            autocomplete: 'new-password',
          }),
        ],
      }),
      hidden('returnUrl', props.returnUrl),
      element('button', { type: 'submit', children: props.button ?? 'Set my password' }),
    ],
  })
}

const SIGN_IN_FLAGS = ['memberLoginFailed', 'memberLoginError', 'memberTwoFactorRequired']

export interface SignInFormProps {
  /** Where to go once signed in; the address asked for by default, which is the protected page's. */
  returnUrl?: string
  labels?: { username?: string; password?: string; remember?: string; code?: string }
  button?: string
  /** Said when the sign-in is refused. */
  failed?: string
  /** Offer to keep the member signed in; on by default. */
  remember?: boolean
  className?: string
}

/**
 * A member's sign-in form, posting back to the address asked for. It says when the
 * sign-in was refused (`memberLoginFailed=1`), and asks for the code from the member's
 * app when 2FA is on (`memberTwoFactorRequired=1`). Reading the address makes the page
 * personal.
 */
export function SignInForm(props: SignInFormProps = {}): RawHtml {
  const asked = currentPageUrl()
  const url = asked ? new URL(asked) : undefined
  if (url) markPersonal()
  const failed = url?.searchParams.get('memberLoginFailed') === '1'
  const twoFactor = url?.searchParams.get('memberTwoFactorRequired') === '1'
  let returnUrl = props.returnUrl
  if (returnUrl === undefined && url) {
    for (const flag of SIGN_IN_FLAGS) url.searchParams.delete(flag)
    returnUrl = `${url.pathname}${url.search}`
  }
  const labels = props.labels ?? {}
  const message = failed
    ? element('p', {
        role: 'alert',
        children:
          props.failed ??
          (twoFactor ? 'That code is not right.' : 'The username or password is not right.'),
      })
    : null
  const field = (label: string, input: Record<string, unknown>) =>
    element('label', { children: [label, element('input', { required: true, ...input })] })
  const fields = twoFactor
    ? [
        field(labels.code ?? 'Code from your app', {
          name: 'code',
          autocomplete: 'one-time-code',
          inputmode: 'numeric',
        }),
      ]
    : [
        field(labels.username ?? 'Username', { name: 'username', autocomplete: 'username' }),
        field(labels.password ?? 'Password', {
          type: 'password',
          name: 'password',
          autocomplete: 'current-password',
        }),
        props.remember === false
          ? null
          : element('label', {
              children: [
                element('input', { type: 'checkbox', name: 'rememberMe', value: 'true' }),
                labels.remember ?? 'Keep me signed in',
              ],
            }),
      ]
  return element('form', {
    method: 'post',
    action: twoFactor ? MEMBER_TWO_FACTOR_SIGN_IN_PATH : MEMBER_SIGN_IN_PATH,
    class: props.className,
    children: [
      message,
      ...fields,
      hidden('returnUrl', returnUrl),
      element('button', { type: 'submit', children: props.button ?? 'Sign in' }),
    ],
  })
}
