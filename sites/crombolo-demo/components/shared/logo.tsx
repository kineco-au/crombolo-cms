/** The Crombolo mark: cream and gold layers on a terracotta disc. */
const MARK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="81.25 269.75 237.5 237.5" aria-hidden="true"><circle cx="200" cy="388.5" r="116.75" fill="#cb6f48"/><g transform="translate(200 388.5) scale(1.1675)" fill="none"><path d="M53.51 48.18A72 72 0 1 1 53.51 -48.18" stroke="#fdebd4" stroke-width="16"/><path d="M37.90 34.13A51 51 0 1 1 37.90 -34.13" stroke="#f7b765" stroke-width="16"/><path d="M22.29 20.07A30 30 0 1 1 22.29 -20.07" stroke="#fdebd4" stroke-width="16"/></g></svg>'

export function Logo() {
  return <span class="block *:block *:size-8" setInnerHTML={{ __html: MARK, dangerously: true }} />
}
