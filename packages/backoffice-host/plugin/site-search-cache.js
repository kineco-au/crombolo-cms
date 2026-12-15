/**
 * Site search in Settings → Caching (story 588): the pages visitors can find, and
 * emptying it. The box is the fork's, which asks `umbCromboloHooks.siteSearch`.
 */
const address = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return `${href.replace(/\/$/, '')}/crombolo/api/site-search`
}

const call = (method) =>
  fetch(address(), {
    method,
    credentials: 'include',
    headers: { accept: 'application/json' },
  }).catch(() => undefined)

export const SITE_SEARCH_HOOK = {
  async state() {
    const response = await call('GET')
    return response?.ok ? response.json() : undefined
  },
  async clear() {
    return (await call('DELETE'))?.ok === true
  },
}

export const onInit = async () => {
  const { umbCromboloHooks } = await import('@umbraco-cms/backoffice/extension-registry')
  umbCromboloHooks.siteSearch = SITE_SEARCH_HOOK
}
