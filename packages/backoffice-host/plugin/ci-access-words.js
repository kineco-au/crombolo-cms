/** CI access's words and its one API call (story 160). Pure but for `trustApi`. */
import { callerOf } from './api.js'

/** What a rule may hold, in the order a person reads them. */
export const CI_PERMISSIONS = [
  {
    verb: 'Crombolo.Remote.Pull',
    label: 'Pull',
    explain: "Download the site's content, encrypted. Members and users never come with it.",
  },
  { verb: 'Crombolo.Remote.Push', label: 'Push', explain: 'Replace this site from a file.' },
  {
    verb: 'Crombolo.Remote.PushProtected',
    label: 'Push to a protected site',
    explain: 'Change a site people rely on, such as production, with nobody approving it.',
  },
  {
    verb: 'Crombolo.Remote.ApplyTypes',
    label: 'Change structure',
    explain: 'Apply a bundle that changes its types, stylesheets or scripts.',
  },
  {
    verb: 'Crombolo.Remote.InstallCode',
    label: 'Install code',
    explain:
      'Install extensions, the code and templates a site package carries, and push a whole site: all of these run on the server.',
  },
  {
    verb: 'Crombolo.Remote.ApplyChanges',
    label: 'Apply changes',
    explain: 'Stage and apply a change made on another copy of the site.',
  },
]

/** A provider by the address its tokens come from. */
export function providerName(issuer) {
  if (issuer === 'https://token.actions.githubusercontent.com') return 'GitHub Actions'
  if (issuer === 'https://gitlab.com') return 'GitLab'
  return `GitLab at ${issuer.replace(/^https?:\/\//, '')}`
}

const ask = callerOf('remote-trust', {
  reads: ['title'],
  otherwise: (status) => `Deployment pipelines responded ${status}`,
})

/** Calls the trust rules; a refusal throws with the server's reasons as `items`. */
export const trustApi = (method, path = '', body = undefined) =>
  ask(path, { method, body }).catch((error) => {
    throw Object.assign(error, { items: error.body?.items })
  })
