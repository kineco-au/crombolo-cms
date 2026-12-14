/**
 * A signed-in customer's addresses, as the shop keeps them.
 * Written by `crombolo commerce add`: yours to change.
 */
import type { Customer } from '@crombolo/crombolo'

export default function Addresses({ customer }: { customer: Customer }) {
  return (
    <ul class="addresses">
      {customer.addresses.map((address) => (
        <li class={address.isDefault ? 'address address-default' : 'address'}>
          <address>
            {[
              address.name,
              ...address.lines,
              address.city,
              address.region,
              address.postcode,
              address.country,
            ]
              .filter(Boolean)
              .join(', ')}
          </address>
        </li>
      ))}
    </ul>
  )
}
