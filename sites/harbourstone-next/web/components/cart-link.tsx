'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'

/** The link to the cart, its count asked for in the browser so the header stays cached. */
export function CartLink({ href }: { href: string }) {
  const path = usePathname()
  const [count, setCount] = useState(0)
  useEffect(() => {
    void path
    fetch('/api/cart', { cache: 'no-store' })
      .then((r) => r.json() as Promise<{ quantity: number }>)
      .then((answer) => setCount(answer.quantity))
      .catch(() => {})
  }, [path])
  return (
    <Link className="caps text-ink hover:text-brass-deep" href={href}>
      Cart{count > 0 ? <span className="ml-1 text-brass-deep">{count}</span> : null}
    </Link>
  )
}
