/** <ProductFilters>'s browser part: a change sends the form, leaving out what is empty. */

export default function mount(element: HTMLElement) {
  const form = element.querySelector('form')
  if (!form) return
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')
  if (button) button.hidden = true
  const send = () => {
    for (const field of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      'input, select',
    ))
      field.disabled = field.value === ''
    form.submit()
  }
  form.addEventListener('change', send)
  return () => form.removeEventListener('change', send)
}
