/**
 * What a site's config and components take from the server, without loading it: a template that
 * names anything of `@crombolo/crombolo` loads this, in a workspace's process as well (story 822).
 */
export { defineConfig, loadConfig } from './config.ts'
export { logEmail } from './email.ts'
export { customEmail } from './email-http.ts'
export { postmarkEmail } from './email-postmark.ts'
export { resendEmail } from './email-resend.ts'
export { sesEmail } from './email-ses.ts'
export { gitHub } from './git-github.ts'
export { awsIdentityCenter, b2c, entra, oidc, shopCustomers } from './identity-providers.ts'
export { assertPortAvailable } from './listen.ts'
export { mediaStoreFor } from './media-files.ts'
export { fileSystemMediaStore } from './media-store.ts'
export { azureMediaStore } from './media-store-azure.ts'
export { s3MediaStore } from './media-store-s3.ts'
export { REMOTE_API_PATH, REMOTE_DISCOVERY_PATH } from './remote-paths.ts'
export { azureSchemaStore, s3SchemaStore } from './schema-store.ts'
export { VERSION } from './version.ts'
