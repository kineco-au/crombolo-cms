/**
 * Story 750: the bundles that still add to forms as they did before 0.109, with `forms`. One the
 * site's config imports stops the site starting, so it blocks the upgrade; an installed extension
 * is left off until its author has written it again.
 */
import { createExtensionRegistry } from '@crombolo/backoffice-host/registry'
import {
  type CromboloConfig,
  formsRetired,
  type RetiredForms,
  retiredFormsIn,
  retiredFormsOf,
} from '@crombolo/server'

export interface BundleForms extends RetiredForms {
  /** Its id. */
  bundle: string
  /** Whether the site's config imports it, and so cannot start with it. */
  blocks: boolean
  message: string
}

export function planBundleForms(config: CromboloConfig): BundleForms[] {
  const wired = config.bundles.map(({ id }) => id)
  const found = (bundle: string, forms: RetiredForms | undefined, blocks: boolean) =>
    forms ? [{ bundle, blocks, ...forms, message: formsRetired(forms) }] : []
  return [
    ...config.bundles.flatMap((bundle) => found(bundle.id, retiredFormsOf(bundle), true)),
    ...createExtensionRegistry(config.siteDir, { cache: false })
      .bundles()
      .bundles.filter((pkg) => pkg.carries.server && !wired.includes(pkg.id))
      .flatMap((pkg) => found(pkg.id, retiredFormsIn(pkg.directory), false)),
  ]
}

/** As the command prints them, a line each. */
export const bundleFormsLines = (plan: readonly BundleForms[]): string[] =>
  plan.map(
    ({ bundle, blocks, message }) =>
      `  forms    ${bundle} ${blocks ? 'stops the site starting' : 'will not run'}: ${message}`,
  )
