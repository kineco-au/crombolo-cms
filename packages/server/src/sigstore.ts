/**
 * Checking a Sigstore signature: its certificate, its entry in the public log and who it
 * says signed. `provenance.ts` loads this at the first bundle signed in CI (story 821), so
 * nothing else imports it.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { bundleFromJSON, type SerializedBundle } from '@sigstore/bundle'
import { X509Certificate } from '@sigstore/core'
import { TrustedRoot } from '@sigstore/protobuf-specs'
import { toSignedEntity, toTrustMaterial, Verifier } from '@sigstore/verify'
import type { ProvenanceSource } from './provenance.ts'

const GITHUB_ISSUER = 'https://token.actions.githubusercontent.com'

/** Loaded by name, as `sigstore` is in `provenance.ts`. */
const SIGSTORE_TUF = '@sigstore/tuf'
interface TufModule {
  getTrustedRoot(options: { cachePath: string; forceCache?: boolean }): Promise<TrustedRoot>
}

/** Fulcio's certificate extensions: what GitHub said about the job that signed. */
const OID = {
  issuer: '1.3.6.1.4.1.57264.1.8',
  workflow: '1.3.6.1.4.1.57264.1.9',
  repository: '1.3.6.1.4.1.57264.1.12',
  commit: '1.3.6.1.4.1.57264.1.13',
  ref: '1.3.6.1.4.1.57264.1.14',
  run: '1.3.6.1.4.1.57264.1.21',
} as const

function extensionText(cert: X509Certificate, oid: string): string | undefined {
  const extension = cert.extension(oid)
  return extension?.valueObj.subs?.[0]?.value.toString('utf8')
}

const leafOf = (bundle: SerializedBundle): X509Certificate | undefined => {
  const material = bundle.verificationMaterial as Record<string, unknown>
  const raw =
    (material.certificate as { rawBytes?: string } | undefined)?.rawBytes ??
    (material.x509CertificateChain as { certificates?: Array<{ rawBytes: string }> } | undefined)
      ?.certificates?.[0]?.rawBytes
  return raw ? X509Certificate.parse(Buffer.from(raw, 'base64')) : undefined
}

/** What the certificate says about the job that signed; undefined when it is not one. */
export function sourceOf(bundle: SerializedBundle): ProvenanceSource | undefined {
  const cert = leafOf(bundle)
  if (!cert) return undefined
  const repositoryUri = extensionText(cert, OID.repository)
  const commit = extensionText(cert, OID.commit)
  const ref = extensionText(cert, OID.ref)
  if (!repositoryUri || !commit || !ref) return undefined
  return {
    issuer: extensionText(cert, OID.issuer) ?? '',
    repository: repositoryUri.replace(/^https:\/\/github\.com\//, ''),
    ref,
    commit,
    workflow: extensionText(cert, OID.workflow) ?? '',
    run: extensionText(cert, OID.run) ?? null,
  }
}

/** A trusted root from its JSON. */
export const trustedRootFrom = (json: unknown): TrustedRoot => TrustedRoot.fromJSON(json)

let publicRoot: { at: number; root: Promise<TrustedRoot> } | undefined
const ROOT_FOR_MS = 60 * 60_000

/** Sigstore's public trusted root, fetched through TUF at most hourly, falling back to its cache. */
export function publicTrustedRoot(): Promise<TrustedRoot> {
  if (!publicRoot || Date.now() - publicRoot.at > ROOT_FOR_MS) {
    const cachePath = join(
      Bun.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'),
      'crombolo',
      'sigstore',
    )
    const root = (import(SIGSTORE_TUF) as Promise<TufModule>).then(({ getTrustedRoot }) =>
      getTrustedRoot({ cachePath }).catch(() => getTrustedRoot({ cachePath, forceCache: true })),
    )
    publicRoot = { at: Date.now(), root }
    root.catch(() => {
      publicRoot = undefined
    })
  }
  return publicRoot.root
}

/** Checks a signature made in GitHub Actions against a trusted root; throws when it does not verify. */
export function checkSignature(signature: SerializedBundle, root: TrustedRoot): void {
  new Verifier(toTrustMaterial(root)).verify(toSignedEntity(bundleFromJSON(signature)), {
    extensions: { issuer: GITHUB_ISSUER },
  })
}
