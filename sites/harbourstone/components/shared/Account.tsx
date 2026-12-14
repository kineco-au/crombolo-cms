/**
 * The signed-in customer's account, from the shop: their orders and addresses. Put it on
 * the page customers come to; a visitor not signed in through the shop sees the link to.
 * Reading the customer makes the page the visitor's own, so it is never kept.
 * Written by `crombolo commerce add`: yours to change.
 */
import { site } from '@crombolo/crombolo/server'
import Addresses from './Addresses.tsx'
import Orders from './Orders.tsx'

export default async function Account({ signIn }: { signIn: string }) {
  const customer = await site().commerce.customer()
  if (!customer)
    return (
      <p class="account-sign-in">
        <a href={signIn}>Sign in</a> to see your orders.
      </p>
    )
  return (
    <section class="account">
      <h2>{customer.name}</h2>
      <h3>Orders</h3>
      <Orders customer={customer} />
      <h3>Addresses</h3>
      <Addresses customer={customer} />
    </section>
  )
}
