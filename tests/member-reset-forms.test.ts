/** The member forms a site puts on its pages: signing in, asking for a link, setting a password (story 282). */
import { expect, test } from 'bun:test'
import {
  ForgotPasswordForm,
  MEMBER_FORGOT_PASSWORD_PATH,
  MEMBER_RESET_PASSWORD_PATH,
  MEMBER_SIGN_IN_PATH,
  MEMBER_TWO_FACTOR_SIGN_IN_PATH,
  type PageProps,
  ResetPasswordForm,
  renderScope,
  SignInForm,
} from '@crombolo/render'

/** Renders the sign-in form on a page asked for at `url`, and whether that made the page personal. */
function signInAt(url: string, props: Parameters<typeof SignInForm>[0] = {}) {
  const page = { request: { origin: 'http://localhost', url } } as PageProps
  const personal = { value: false }
  const scope = { personal } as never
  const html = renderScope(page, () => SignInForm(props).value, scope)
  return { html, personal: personal.value }
}

test('ask by e-mail address, and set a password with the link’s token', () => {
  const ask = ForgotPasswordForm({ returnUrl: '/account' }).value
  expect(ask).toContain(`action="${MEMBER_FORGOT_PASSWORD_PATH}"`)
  expect(ask).toContain('type="email" name="email"')
  expect(ask).toContain('name="returnUrl" value="/account"')
  const reset = ResetPasswordForm({ token: 'a&b', button: 'Save' }).value
  expect(reset).toContain(`action="${MEMBER_RESET_PASSWORD_PATH}"`)
  expect(reset).toContain('name="token" value="a&amp;b"')
  expect(reset).toContain('autocomplete="new-password"')
  expect(reset).toContain('>Save</button>')
  expect(ResetPasswordForm({ token: undefined }).value).not.toContain('name="token"')
})

test('sign in comes back to the address asked for, not the login page’s', () => {
  const { html, personal } = signInAt('http://localhost/members/secret?tab=2')
  expect(html).toContain(`action="${MEMBER_SIGN_IN_PATH}"`)
  expect(html).toContain('name="username"')
  expect(html).toContain('type="password" name="password"')
  expect(html).toContain('type="checkbox" name="rememberMe" value="true"')
  expect(html).toContain('name="returnUrl" value="/members/secret?tab=2"')
  expect(html).not.toContain('role="alert"')
  expect(personal).toBe(true)
})

test('a refused sign-in says so, and its flags are not carried on', () => {
  const { html } = signInAt('http://localhost/secret?memberLoginFailed=1&memberLoginError=x')
  expect(html).toContain('<p role="alert">The username or password is not right.</p>')
  expect(html).toContain('name="returnUrl" value="/secret"')
  const told = signInAt('http://localhost/secret?memberLoginFailed=1', { failed: 'No.' }).html
  expect(told).toContain('<p role="alert">No.</p>')
})

test('with 2FA on, it asks for the code from the app next', () => {
  const asked = signInAt('http://localhost/secret?memberTwoFactorRequired=1').html
  expect(asked).toContain(`action="${MEMBER_TWO_FACTOR_SIGN_IN_PATH}"`)
  expect(asked).toContain('name="code"')
  expect(asked).not.toContain('name="password"')
  expect(asked).toContain('name="returnUrl" value="/secret"')
  const wrong = signInAt('http://localhost/secret?memberTwoFactorRequired=1&memberLoginFailed=1')
  expect(wrong.html).toContain('That code is not right.')
})

test('sign in takes its own return address, labels and button, and can leave out remember me', () => {
  const { html } = signInAt('http://localhost/secret', {
    returnUrl: '/account',
    labels: { username: 'E-mail address' },
    button: 'Go',
    remember: false,
  })
  expect(html).toContain('name="returnUrl" value="/account"')
  expect(html).toContain('E-mail address<input')
  expect(html).toContain('>Go</button>')
  expect(html).not.toContain('rememberMe')
  expect(SignInForm().value).not.toContain('name="returnUrl"')
})
