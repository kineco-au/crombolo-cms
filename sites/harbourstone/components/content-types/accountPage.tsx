import { externalSignInUrl, type PageProps } from '@crombolo/crombolo'
import { site } from '@crombolo/crombolo/server'
import Account from '../shared/Account.tsx'
import { customerAccounts } from '../shared/customer-accounts.ts'
import { Layout } from '../shared/layout.tsx'
import type { accountPage } from './accountPage.type.ts'

export default async function AccountPage({ model, nav }: PageProps<typeof accountPage>) {
  const offered = customerAccounts()
  const customer = offered ? await site().commerce.customer() : null
  return (
    <Layout model={model} nav={nav}>
      <div class="page-column pt-16 pb-16 md:pt-24">
        <h1 class="heading-display text-5xl leading-none">{model.name}</h1>
        {offered ? <Account signIn={externalSignInUrl('shop', model.url)} /> : null}
        {customer ? (
          <form class="account-sign-out" action="/umbraco/members/logout" method="post">
            <input type="hidden" name="returnUrl" value={model.url} />
            <button type="submit">Sign out</button>
          </form>
        ) : null}
      </div>
    </Layout>
  )
}
