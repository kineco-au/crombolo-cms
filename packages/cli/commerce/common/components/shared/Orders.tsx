/**
 * A signed-in customer's orders, newest first, each linking to the shop's own page for it.
 * Written by `crombolo commerce add`: yours to change.
 */
import type { Customer } from '@crombolo/crombolo'
import { usePage } from '@crombolo/crombolo'
import { money } from './Price.tsx'

export default function Orders({ customer }: { customer: Customer }) {
  const culture = usePage().culture ?? ''
  if (customer.orders.items.length === 0) return <p class="orders-none">No orders yet.</p>
  return (
    <ul class="orders">
      {customer.orders.items.map((order) => (
        <li>
          {order.url ? <a href={order.url}>{order.number}</a> : order.number}{' '}
          <time datetime={order.date}>
            {new Date(order.date).toLocaleDateString(culture || 'en')}
          </time>{' '}
          {money(order.total, culture)} <span class="order-status">{order.status}</span>
        </li>
      ))}
    </ul>
  )
}
