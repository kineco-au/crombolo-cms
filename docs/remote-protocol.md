# The remote protocol, version 1

A **remote** is a running site that hands out, and accepts, whole-site files
([`content-transfer.md`](content-transfer.md), "A whole site in one file") over
HTTPS, to a person allowed to ask. A developer's `crombolo` CLI pulls a copy of
it and pushes work back (story `108`). The CMS's own server is the reference
implementation (story `107`). Any host may implement the protocol, and
`@crombolo/remote-conformance` checks one against it.

The CMS's rule holds. A transfer produces a file, and no environment keeps
credentials for another. The CLI carries the file, under the developer's own
sign-in.

Everything here is required unless marked optional. All bodies are JSON unless
stated otherwise. Errors are `application/problem+json` with a stable `code`
(see Errors).

## Where it is

The protocol is at `/crombolo/remote/v1` (`REMOTE_API_PATH`, exported from
`@crombolo/crombolo`), wherever the back office is mounted. Before 0.68.0 it was
at `/umbraco/remote/v1`; nothing answers there now, not even a redirect. A
client finds it through discovery's `api`, so only one that wrote the old path
down notices (story 365).

## Discovery

`GET /.well-known/crombolo-remote`, unauthenticated:

```json
{
  "protocol": "crombolo-remote",
  "versions": ["1"],
  "bundleFormats": [10, 10],
  "name": "Harbourstone Distillery",
  "api": "https://example.com/crombolo/remote/v1",
  "auth": {
    "deviceAuthorization": "https://example.com/…/security/back-office/device",
    "token": "https://example.com/…/security/back-office/token",
    "clientId": "crombolo-cli",
    "grantType": "urn:ietf:params:oauth:grant-type:device_code"
  },
  "capabilities": ["media-fetch", "approvals"],
  "environments": [{ "id": "production", "name": "production", "protected": true }]
}
```

- **`versions`:** the protocol versions served. A client refuses a remote that
  serves none it speaks.
- **`bundleFormats`:** the oldest and newest bundle formats the remote reads
  (story 306). Before `push`, `site apply --profile` or `site deploy` builds
  anything, the CLI checks that the remote reads the format it writes. Before
  `pull`, it checks that it reads what the remote writes. Either way it says
  which side to upgrade. A remote that names none is a release from before site
  packages, and is refused the same way. The newest is 11 only where a media type
  varies by language (story 581), as only that site can write it; a site that
  reads it says so with the capability `media-languages` either way. A package
  holding media in languages is not sent to a remote with neither.
- **What each endpoint takes:** the apply endpoint (`environments/<env>/bundles`)
  and a push take only site packages. `bundle-manage` installs and removes only
  extensions. Each refuses the other kind, naming the command to use.
- **`api`:** the base for everything below.
- **Every address is the remote's own (story 484).** `api`, `auth.deviceAuthorization`,
  `auth.token` and the `tokenExchange` of `auth.ci` and `auth.people` are all on the
  discovery document's origin, and `auth.ci.audience` is that origin. A sign-in or a token
  is sent to each of them, so a client believes them for that one host only: the CLI
  refuses an answer that names another host for any part of itself
  (`remote-mixed-hosts`), does not follow a redirect to another origin, and asks a CI
  provider for a token whose audience is the origin, never a value the answer gives. An
  answer wholly on one other host, or an address that redirects to one, is the site
  under another name: see "Which site a command reaches". The conformance suite checks
  the addresses.
- **`agents`** (optional, story 370): `{ "guide": "<https address>" }`, a
  Markdown guide for coding agents working on a site from this remote: where
  work goes, how to publish, anything the host asks. A pull into an empty folder
  writes it into the site's `AGENTS.md` between `<!-- remote:<origin> -->` and
  `<!-- /remote:<origin> -->`, and `crombolo agents refresh` fetches it again for
  each profile the site names (`agents link`). It is fetched over https, with
  no redirect followed, at most 64 KB, as text; its block markers are escaped
  so it can't leave its block, and nothing in it is run. A guide that can't be
  fetched is a line in the output, never a failed pull. The reference server
  names one from `remote.agentsGuide` (`CROMBOLO_REMOTE_AGENTS_GUIDE`). Its text
  can be a File in the content tree at that address, such as `/agents-guide.md`
  (story 450): its editor says that agents read it as instructions, page
  permissions apply to it, and a site that cares puts it under a workflow
  (`docs/rendering.md`, "Files in the content tree").
- **`environments`:** what the remote offers.
  - `id` is lower case letters, digits and dashes.
  - `protected: true` means a push there replaces something people rely on.
- **`capabilities`:** optional features.
  - `media-fetch` means media by reference is offered (see below).
  - `push-check` means a push can be checked before it is sent (see Pushing).
  - `approvals` means a push may wait for approval.
  - `audit` means the audit log can be read (see below).
  - `content-query` means pages can be found by their facts (see below).
  - `site-search` means the published site can be searched as a visitor (see below).
  - `site-searches` means what visitors search for can be listed and cleared (see below).
  - `analytics` means the analytics setup can be read and changed, and a page's figures and the top
    pages read (see below).
  - `synonyms` means the words that mean the same in site search can be listed and changed, and
    `search-indexes` that the search indexes can be read and rebuilt (see below).
  - `language-deletion` means a language can be deleted with all it holds (see below).
  - `webhooks` means the environment's own webhooks can be listed and changed (story 708, see
    below).
  - `seo-settings` means the search and sharing settings can be read and changed (story 852, see
    below).
  - `content-history` and `recycle-bin` mean a page's history can be read and
    rolled back, and the recycle bin listed and restored from (see below).
  - `members` and `public-access` mean members and their groups can be looked
    after, and who may see a page set (see below); `public-access-workspaces` that a
    page's access is read and set in the workspace `Crombolo-Workspace` names (story 683).
  - `users` means back-office users can be changed and removed, their sign-ins
    listed and ended, and where a group starts set (see below).
  - `background-jobs` means the site's background jobs can be listed, and a
    failed one run again (see below); `background-job-drops` that one waiting can be taken out of
    the queue (story 751).
  - `extension-activity` means what an extension did can be read and exported
    (see below).
  - `media-library` and `media-access` mean media can be listed, found, shown
    with what uses it, changed and given folders, and who may see an item read
    and set; `media-history` that an item's versions can be read, restored and deleted, and
    what earlier files take asked for (story 846); `content-show` means a page can be read as `content show` gives it
    (see below).
  - `media-transfer` means files can be imported into the media library and exported from it
    (story 845, see below).
  - `content-changes`, `content-publish`, `content-blocks`, `content-menus`,
    `content-blueprints`, `media-changes`, `dictionary`, `content-check` and
    `recycle-bin-empty` mean content can be changed as the commands of those names change it
    (story 831, see "Changing content" below); `content-repair` that `content-check` answers `findings` and can repair (story 940); `content-one-language` that `publish` with `culture`
    publishes that language alone (story 862); `library-folder-delete` that `content-changes/delete` with
    `foldersOnly` deletes Library folders in no workspace, and refuses anything else (story 1273).
  - `content-inspect` means what drew a page can be asked for (story 799, see below).
  - `schema-files` and `schema-edit` mean the site's schema files can be read,
    and changed by the definition (see below).
  - `member-type-edits` and `workflow-edits` mean an administrator can read the site's definitions and
    change its member types and workflows (story 1256, see "Member types and workflows" below).
    `host-definitions` means the code that runs the site can set member types and languages while it
    is in use ([api](api.md)).
  - `workspace-publish` means a workspace can be published into what the site serves
    (see below).
  - `changes` means the site's changes can be listed, taken as change bundles, and
    another site's staged or applied here (see below); `change-states` that changes not published yet are listed by `state` (story `1147`); `change-actions` that `GET workspaces` marks a change with no workspace `changeOnly` and `workspaces/{key}/editable` makes one a workspace (story `1148`); `changes-named` that a change is
    staged under its own name, a name an open workspace has refused, and `editable=true`
    lands it open to work in (story 729). A client that needs the name kept says so before
    sending anything to a site without it; `workspace-links` that a workspace's change updates
    the workspace it is linked to (story 730); `staging-keeps-edits` that a site staged again can
    keep the edits made in its workspace (story 834); `import-deletes-files` that a bundle applied into a workspace
    can delete files it names (story 837); `import-keeps-edits` that one can update a workspace and keep what people
    changed there (story 877); `import-into-change` that a bundle can go into a workspace or a change of its own whatever covers
    it, and that a deploy is published there (story 1120); `change-public-files` that a change may hold public files, and that the routes
    for their bytes are there (story 1221); `change-jobs` that making, publishing and reverting a change can be waited for as
    jobs (story 1257, "Jobs for changes" below).
  - `workspace-new` means a request that changes content, media, synonyms, the menus or the blueprints takes `new`, and that what
    could not be done in a workspace before 0.118.0 can be (story 1120, see below).
  - `workspace-holds` means a workspace can be held once approved, and published or opened
    afterwards (story 787, see below).
  - `workspace-schedules` means a workspace can be given a time to go live at (story 788, see
    below).
  - `releases` means workspaces can be put together in a release and published as one (story 790, see
    below).
  - `restart` means the site can be restarted (see below).
  - `live-site` means another site may ask whether this one answers its account
    (see below).
  - A client ignores capabilities it doesn't know.

A site that isn't a remote answers 404.

## Signing in

The OAuth 2.0 device authorization grant ([RFC 8628]). The client never sees
the person's password, and the remote's own sign-in (password, two-factor,
identity provider) is whatever it already is.

1. `POST <auth.deviceAuthorization>`, form-encoded, with `client_id=<auth.clientId>`
   and optionally `client_name`, which the approval page shows. The answer:
   `device_code`, `user_code`, `verification_uri`, `verification_uri_complete`,
   `expires_in`, `interval`.
2. The client shows `user_code` and opens `verification_uri_complete`. The
   person approves or declines there, in a browser where they are signed in.
3. The client polls `POST <auth.token>` with `grant_type=<auth.grantType>`,
   `device_code` and `client_id`, no faster than `interval`. Until a decision
   the answer is 400 with `error` set to one of:
   - `authorization_pending`;
   - `slow_down` (add 5 seconds to the interval);
   - `expired_token`;
   - `access_denied`.
4. Approved, the answer is `access_token`, `refresh_token`, `token_type: Bearer`
   and `expires_in`. A device code yields tokens once.
5. The client refreshes with `grant_type=refresh_token`, `refresh_token` and
   `client_id`. The tokens act as the person who approved, with that person's
   permissions, until revoked.

Every request below sends `Authorization: Bearer <access_token>`. Without one,
or with one that has lapsed, the answer is 401 `sign-in-required`.

In the reference server, the person approves at `<backoffice>/device`. Each
sign-in becomes a session listed under **Signed in as you** in their profile,
where they can sign it out.

### Signing in an agent (story 643)

A site that takes the remote also takes a person's own agent at `/crombolo/mcp`, signed in by
OAuth 2.1's authorization code with PKCE: it finds the site's metadata (RFC 9728, RFC 8414),
registers itself (RFC 7591), and the person allows it at `<backoffice>/agent`, choosing what it may
do, no more than this site's `CROMBOLO_REMOTE_ACCESS` takes. Its tokens act as that person at the MCP
endpoint only; this protocol refuses them. It is listed with the person's terminals under **Signed
in as you**. [`mcp.md`](mcp.md) has the whole of it.

### Signing in from CI (`ci-sign-in`, optional)

A CI job has no person to approve a device code. A remote that offers this
(story 160) takes the job's OIDC identity token, which its CI provider signs,
and exchanges it for a short-lived token by OAuth 2.0 token exchange
([RFC 8693]). No secret is set up or stored anywhere. Discovery adds:

```json
"auth": {
  "ci": {
    "tokenExchange": "https://example.com/crombolo/remote/v1/token",
    "grantType": "urn:ietf:params:oauth:grant-type:token-exchange",
    "subjectTokenType": "urn:ietf:params:oauth:token-type:jwt",
    "audience": "https://example.com",
    "issuers": ["https://token.actions.githubusercontent.com", "https://gitlab.com"]
  }
}
```

1. **The identity token.** The job asks its provider for one with `aud` set to
   `auth.ci.audience`.
   - **GitHub Actions:** the job has `permissions: id-token: write`.
   - **GitLab:** the job declares it in `id_tokens`.
2. **The exchange.** `POST <auth.ci.tokenExchange>`, form-encoded, with
   `grant_type`, `subject_token` (the identity token) and `subject_token_type`.
3. **The remote verifies the token:**
   - its signature, against the keys at its issuer's OIDC discovery;
   - `iss`, which must be one of `auth.ci.issuers`;
   - `aud`, which must be the audience;
   - `exp`, `nbf` and `iat`, and a lifetime of an hour at most;
   - `jti`, accepted once.
4. **The rule.** The token must then match a **trust rule** that an
   administrator made on the remote: its issuer, its repository (`repository`
   on GitHub, `project_path` on GitLab), and its branch, tag or environment,
   exactly and with no wildcards.
5. **The answer.** Accepted: `access_token`, `issued_token_type`,
   `token_type: Bearer` and `expires_in`, at most 15 minutes, with no refresh
   token; the job exchanges again. Refused, for any reason: 400 with `error:
   invalid_grant` and nothing that says why. Too many refusals: 429. Over
   plain HTTP: 400.

**What the token may do.** It acts as the rule, not a person: it holds the
rule's remote permissions, and the areas, start places, languages and other
permissions of the user groups the rule names (`groups`, story 655), never
Administrators; it is accepted on these routes only. A change it applies asks
what the same change published by a person in those groups asks, so a rule naming
no group may apply none. It never approves a push (403 `ci-cannot-approve`). `GET me` says who a
token acts as: `{ name, kind: "person" | "ci", permissions }`, and for CI the
rule and the run it came from.

**Disabling or deleting a rule** ends its tokens at once. **Every exchange is
audited,** accepted or refused, and so is everything a CI token does, with the
repository, ref and run it came from.

**Trust rules** are managed by an administrator, never by CI, at `GET|POST
trust` and `PUT|DELETE trust/{key}` and `POST trust/{key}/disable|enable`.
A rule's `groups` are user groups by alias or key, shown by alias; a `PUT`
without them keeps the rule's own. `crombolo remote trust add --group`
names them, and `crombolo remote trust groups` changes them.
A rule's `trusted` lists which of its groups hold what is for trusted people only, as
`{ group, areas }` (`permissions.md`); a site before 0.114.0 sends none.
The reference server's Settings screen is **CI access**.

[RFC 8693]: https://www.rfc-editor.org/rfc/rfc8693

### Signing in as a person through a provider (`auth.people`, optional)

A host that signs people in to the back office through its own OpenID Connect
provider can let its own tools reach the remote as them (story 364). The tool
exchanges a token the same provider issued, for the remote and for that
person, at the endpoint and with the grant CI uses. Discovery adds:

```json
"auth": {
  "people": {
    "tokenExchange": "https://example.com/crombolo/remote/v1/token",
    "grantType": "urn:ietf:params:oauth:grant-type:token-exchange",
    "subjectTokenType": "urn:ietf:params:oauth:token-type:jwt",
    "audience": "https://example.com",
    "providers": [
      { "id": "entra", "name": "Microsoft", "issuer": "https://login.microsoftonline.com/<tenant>/v2.0", "audience": "<the API app's client id>" }
    ]
  }
}
```

It is there only when a provider opts in: `remoteExchange` on a back-office
provider in the config, or its id in `CROMBOLO_REMOTE_EXCHANGE_PROVIDERS`.
Nothing stored in the back office turns it on or off.

1. **The token.** The tool asks the provider for a token whose `aud` is that
   provider's `audience`: the site's origin, unless the config names another.
   It is never a client id the back office signs in with; the site refuses to
   start if it is, so a sign-in ID token can never be exchanged.
2. **The exchange.** As for CI. The token's `iss` says which exchange it is.
3. **The remote verifies the token:**
   - its signature, against the provider's published keys, with an asymmetric
     algorithm;
   - `iss`, the provider's issuer as sign-in uses it, with an administrator's
     changes (story 033) unless the provider is locked;
   - `aud`, the provider's audience, or its `applyAudience` for a sign-in that
     applies changes (story 394), never both;
   - `exp`, `nbf` and `iat`, and a lifetime of 90 minutes at most;
   - no `nonce`, which only a sign-in ID token carries;
   - `jti`, or Entra's `uti`, accepted once.
4. **The person** is found by the claim that names them across the provider's
   apps, `oid` for Entra and `sub` for the others, as their last back-office
   sign-in through the provider recorded it, from the same issuer. Where the
   provider links by verified email, someone not yet linked is found by it.
   **An exchange never makes an account**, whatever `autoCreate` says: someone
   with none signs in to the back office once first. Their groups follow the
   token's groups claim, as at sign-in. A person locked out, disabled or with
   no section of the back office is refused.
5. **The actor** (story 366), the host's tool acting for the person: the
   token's `act` (RFC 8693), `{ sub, name? }`, or else the client it was
   issued to, `azp` (Entra's v1 `appid`). `sub` is kept to 200 characters and
   `name` to 100, with control characters removed; anything else in `act` is
   ignored. An `act` that isn't an object with a string `sub` is refused. The
   provider's `remoteExchange.actors` names a client id; nothing in the token
   does.
6. **The answer.** As for CI: a 15-minute bearer token and no refresh token,
   or 400 `invalid_grant` and nothing more.

**Entra's v1 tokens are refused.** An API app issues them unless its manifest
sets `requestedAccessTokenVersion` to `2`; their issuer is
`https://sts.windows.net/<tenant>/`. The exchange recognises that issuer for an
exchanging Entra provider's tenant only to refuse it, and the audit log names
the setting.

**What the token may do.** It is the person, with their own permissions, and
works wherever a device sign-in does, the back office's API included. It is one
of their **signed-in devices**, "Signed in through Microsoft", and signing it
out there ends it at once, as locking or disabling them does. It never decides
an approval (403 `exchange-cannot-approve`), never skips a workflow, and pushes
no whole site, and applies no bundle with `publish`, while any workflow exists
(403 `workflow-covers-pages`; stories 367, 488), and it makes nothing that would
outlast it: no command-line token, API key, password, password reset or
two-factor change, and no viewing as other groups. **Every exchange is
audited,** accepted or refused, with the reason, and so is everything the token
does, as the person, "signed in through Microsoft, by Acme console", with the
actor in the entry's `actor` too. The signed-in device reads "Signed in through
Microsoft, by Acme console".

**With the remote off** (story 365). A host can keep `CROMBOLO_REMOTE_ACCESS`
`off` and still let its tools sign people in. `POST …/token` then answers an
opted-in provider's token exactly as above, and anything else, a CI token
included, with 404 `not-enabled`, as it does with no provider exchanging.
Every other route of the remote answers 404 `not-enabled`, so the token is a
back-office sign-in and nothing more, and discovery answers nothing: a host
that offers the exchange says so in its own discovery, naming
`REMOTE_API_PATH`.

## Environments

`GET <api>/environments` lists the environments, each with what this person
may do:

```json
[{ "id": "production", "name": "production", "protected": true,
   "access": "all",
   "may": { "pull": true, "push": true, "apply": true,
            "applyStructure": true, "audit": false, "backgroundJobs": true,
            "extensionActivity": true, "mediaLibrary": true,
            "contentShow": true } }]
```

`audit` is there when the remote offers the capability. `backgroundJobs` is
whether this person may see and retry the site's background jobs: the Settings
section, and never CI. `extensionActivity` is whether this person may read what an
extension did, on the same terms. `mediaLibrary` is whether this person may use the
media routes, which need the Media section, and `contentShow` whether they may show
pages, which needs Content; neither is ever CI's. `access` is the site's
`CROMBOLO_REMOTE_ACCESS`, and every `may` is already bounded by it: `apply` needs
`content`, and `push` and `applyStructure` need `all`.

`push` is already false where the environment is protected and the person
lacks the permission for that.

### In the way of a scheduled workspace

From 0.111.0 (story 789), any request that would change in Main what a scheduled workspace changes is refused
and writes nothing: applying a bundle, publishing a workspace, a revert, a rollback, media and the
schema files among them. It answers 409 as `application/problem+json`, with `operationStatus: 'ScheduledChange'` and `scheduled`,
each `{ at, by, workspace?, items: [{ kind, key, name, field?, what? }], published? }`; `workspace` is there only for
someone who may open it. The same request with the header `Crombolo-Accept: scheduled` goes ahead, and whoever scheduled it is
told. An earlier site ignores the header.

A push, which answers with a job, sends the header too: without it the job ends `refused`, its `problem` the same `409`. As
others read the site's jobs, a job names no workspace.

### On a site whose content is locked

A request that would change content is refused and writes nothing: 409, with the `title` "This site takes its content by
change", a `detail` that says where it is edited, and that address as `editedAt` where the site knows it. From 0.118.0
(story 1277) its `code` is `content-locked`, for opening or publishing a workspace too.

## Jobs

Pulls and pushes are **jobs**. Starting one answers `202` with the job.
`GET <api>/jobs/{id}` answers it again until it settles:

| Field | |
| --- | --- |
| `id`, `kind` (`pull` or `push`), `environment` | |
| `state` | `queued`, `running`, `approval-required`, `done`, `failed`, `refused` |
| `stage`, `progress` | where it has got to, and a percentage, both optional |
| `pollAfter` | seconds until it is worth asking again, while it is still moving |
| `download` | a finished pull: `url`, `expiresAt`, `size`, `sha256` |
| `approvalUrl`, `approvalExpiresAt` | while `approval-required` |
| `problem` | a failed or refused job: `code`, `title`, `detail`, `items` |
| `runId` | a finished push: the import's run, which `site revert` takes back |

A job is visible to the person who started it. On a remote with approvals,
it's also visible to whoever may approve it. Anyone else gets 404.

- **`failed`** means something went wrong, and asking again may work.
- **`refused`** means the remote declined: an import's checks, a decline, or
  an approval that expired.

A job whose worker stopped is reported `failed` with `interrupted`; it never
stays running forever. A server says every 10 seconds that a job is alive, and one
not heard of for 60 seconds has stopped. A job begun by a server before 0.118.0 keeps
10 minutes, as that server says nothing between two steps.

### Jobs for changes

Capability `change-jobs`, story 1257. Making, publishing and reverting a change can take longer
than a proxy keeps a silent connection. Asked with `Prefer: respond-async`, each of these is
answered with a job, and without it as it always was:

| Request | `kind` |
| --- | --- |
| `PUT changes/from-site`, `PUT changes?stage=true` or `?check=true` | `stage` |
| `PUT changes` | `publish` |
| `POST workspaces/{key}/publish`, `workspaces/publish`, `workspaces/{key}/without-approval`, `releases/{key}/publish` | `publish` |
| `POST workspaces/{key}/send`, `approvals/workspaces/{ref}/approve` (story 1262) | `publish` |
| `POST changes/{id}/revert` | `undo` |

- **What can be refused at once is,** with the status it always had: rights, a wrong name, a file cut
  short. So is a publish for a later time. A job begins once a file is received and its hash is right.
- **Then 202** with the job, `Preference-Applied: respond-async`, and `Location`, the path of the job.
- **A send or an approval publishes only where nothing is left to approve.** One that is over within a second is answered
  as it would be without the header. It has a job all the same, so that sent again with its key it approves nothing more.
- **`Crombolo-Job: <key>`** is the client's own name for the job: 8 to 64 letters, digits, `-` or `_`. The same
  request sent again with it, by the same person, is answered with the job there is and starts nothing. So a client
  whose connection closed before the 202 sends it again. Another request with a key that is taken answers
  409 `job-key-used`.

`GET <api>/environments/{id}/changes/jobs/{job}` answers it, and `changes/jobs` lists the caller's as `{ items }`,
without `answer`:

| Field | |
| --- | --- |
| `id`, `kind`, `requestedBy`, `createdAt`, `key` | |
| `state` | `running`, `done`, `refused`, `failed` |
| `stage` | `staging`, `publishing`, `undoing`; `finishing` with `done`, where the change is in Main and its server stopped before what follows was finished; else `null` |
| `pollAfter` | seconds until it is worth asking again, while it runs |
| `change`, `workspace` | the change it published or made, the workspace it staged or reverted into |
| `answer` | once it has ended, `{ status, body }`: what the request would have been answered. A refusal or a question is here, with `refused` |
| `problem` | a failed one: `code`, `title` |

- **`failed` changed nothing.** The last write of the work's own transaction marks the job, only while it is still
  called running. A server that was only slow, and whose job was called failed meanwhile, rolls its work back.
- **A content lock is held for at most two minutes** by a job too, as by any request
  ([`architecture.md`](architecture.md), "Bounded holds and waits"). Past that nothing is changed, and the job ends
  `refused` with a 503 in its `answer`.
- **`done` with no `answer`** is one whose server stopped after its commit. Read the change, or the workspace, instead.
- **A send or an approval whose server stopped** is `finishing` until the next server has published the workspace. Then its
  `answer` is the request as it stands: `published`, or `sent-back` with why.
- **Only whoever started it reads it.** Anyone else, an administrator too, is answered 404.
- **It is kept for a day** after it ended.
- **While servers of two versions run,** an older one answers 404 for a job. A client asks on for a minute before it
  believes that.
- **A host that passes requests on** lets `Prefer`, `Crombolo-Job`, `Location`, `Preference-Applied` and
  `changes/jobs/*` through.

The Management API takes the same headers for the same requests, and answers `changes/jobs` and
`changes/jobs/{id}` under `/umbraco/management/api/v1/crombolo/api`.

## Pulling

`POST <api>/environments/{id}/pulls`:

```json
{ "passphrase": "at least twelve characters", "anonymised": false, "media": "included" }
```

- **`passphrase`** (required, 12+ characters) seals the file.
  - Metadata stays readable: structure, names, schema, files.
  - Content data is sealed: property values, media files, and any people.
- **`anonymised`:** with `false` (the default) the content, dictionary and site data are as
  the site holds them; `true` anonymises them, every e-mail address replaced and site data
  only as its owners' rules allow. Either needs only `Crombolo.Remote.Pull`. A pull never
  carries members or users (story 478): the `members-file` and `users-file` routes take them.
  An older client sends `full`; its `false` meant the anonymised copy, and still does.
- **`media`** is one of:
  - `included` (the default): the media files are in the file;
  - `omitted`: they aren't;
  - `referenced`: they aren't, and they are fetched one at a time (below).

The finished job's `download.url` serves the file for as long as
`download.expiresAt` allows. A client checks it against `download.sha256`. The
reference server serves downloads only through the API with the bearer token,
never from the media store's public address.

## Pushing

`PUT <api>/environments/{id}/pushes`:
- **Body:** the whole-site file (`application/gzip`).
- **`Content-Length`:** the file's size.
- **`Crombolo-Sha256`:** the file's SHA-256, in hex.
- **`Crombolo-Passphrase`:** the passphrase it was sealed with.

The remote refuses a file whose hash doesn't match (400 `hash-mismatch`)
before anything is replaced. Accepted, the push is a job that:
1. backs up where the remote can;
2. replaces the environment with the file, as `crombolo site import --replace` does;
3. refreshes the published content of the node that took it, so visitors see the
   push at once. The import also tells every other node, through a cache
   instruction; a node skips its own instructions, so this step is what reaches the
   one it ran on.

A push to a protected environment needs the protected-push permission (403
`forbidden-protected` otherwise).

**Checking a push first** (`push-check`, optional). `POST
<api>/environments/{id}/pushes/check` takes `{ "nodes": [keys], "files":
[paths], "live": { key: [languages] }, "saysNoRule": { key: kind },
"sitesOwn": { path: text } }`: the file's node keys, the bundle paths
of the sections it carries, and the languages each of its pages and Library
items is live in: `[null]` for one that has no languages, `[]` for one that is
unpublished. `saysNoRule` has the pages (`document`) and media items (`media`) the file
carries without saying who may see them. `sitesOwn` has the text of the file's member types, user groups and
workflows. Nothing is uploaded, and nothing is written. The answer says what
the push would do here:

```json
{ "environment": "production", "recycles": { "document": 3, "media": 1 },
  "removesFiles": ["styles/old.css"], "keepsPeople": true,
  "takesDown": [{ "key": "…", "kind": "document", "name": "News", "cultures": ["fr-FR"] }],
  "rulesLeft": [{ "key": "…", "kind": "document", "name": "Club" }],
  "left": [{ "kind": "member-type", "name": "customer", "how": "differs" }] }
```

`takesDown` names what is live here and unpublished in the file, which the push
takes down (story 836): whole where `cultures` is null, else in those languages.
The name is the key for one the caller may not open. It is left out where the
request has no `live`, and by a remote from before 0.117.0, which leaves such
pages live; a client says so before it sends.

`rulesLeft` names what the push leaves for the people it is for here, as the file doesn't
say who may see it (story 978). It is left out where the request has no `saysNoRule`, and by a
remote from before 0.117.0. The name is the key here too for one the caller may not open.

`left` names the member types, user groups and workflows (`member-type`, `user-group`, `workflow`) that
stay as they are here and that the file has otherwise (story 1222): `differs`, `only-here` or `only-in-file`.
It is empty for a site nobody has used, which takes them from the file. It is left out where the request has
no `sitesOwn`, and by a remote from before 0.118.0, whose member types and user groups a push replaces.

`removesFiles` is named by section, never by the remote's own paths. It needs
the same permissions as the push. A client without it can only describe what
it is sending.

## Applying a bundle (`bundle-apply`, optional)

`PUT <api>/environments/{id}/bundles` applies a bundle to the environment, as
`crombolo site apply` does on its own machine (story 167):
- **Body:** the bundle as an npm tarball (`application/gzip`).
- **`Crombolo-Sha256`:** its SHA-256, in hex (400 `hash-mismatch` when it differs).
- **`Crombolo-Options`:** JSON, every field optional: `dryRun`, `publish`,
  `label`, `resolutions`, `resolveAll` and `replaceFiles` (allow replacing
  files the remote has; `site deploy` sends it); story 695's `skipWorkflows`
  (an administrator's, or a CI deploy's), `workspace` and `editable`;
  story 1120's `aside`, `new` and `deploys`, where `import-into-change` is offered; story 837's `deleteFiles`, `[{ path, text?, hash? }]`, the files to
  delete with it, where `import-deletes-files` is offered; story 877's `keepEdits`, with `workspace`, where
  `import-keeps-edits` is offered. Options that aren't a JSON object are refused with 400 `bad-options`, and
  nothing is written: a check is never carried out as an import (story 1210). So is one of these whose value is of
  the wrong kind, the title naming it, as `"dryRun": "true"` or `null` (story 1253); `keepEdits` and `deleteFiles` keep
  their own codes, `bad-keep-edits` and `files-to-delete`. An option the site doesn't know is ignored, so a newer client goes on working
  with an older site: what must not be lost has a capability to look for first.

A bundle of content alone needs the `content` level and the push permission. One
that carries content types, views, styles or code needs the `all` level (403
`access-level`) and `Crombolo.Remote.ApplyTypes` (403 `forbidden-structure`).

A bundle whose code, value migrations or templates would change the remote's
files (stories 241, 300, 336) is installed there, and also needs
`Crombolo.Remote.InstallCode`, which administrators hold only when a group gives
it to them (403 `forbidden-code`, listing the files in `items`), and runtime
installs on (409 `installs-elsewhere`: installing code while the site runs is
turned off). Templates a bundle carries unchanged need nothing more. Reverting a
run that installed code or changed templates needs `InstallCode` too. The answer's `code` lists the files a dry run would change; after an
apply it is `{ written, installed, live: false }`: the code runs after a
restart (`restart`).

The answer carries `dryRun`, `structural`, `bundle`, `counts` (`create`,
`update`, `unchanged`, `skip`), `findings` and `outstanding`. A dry run writes
nothing and adds `clean` and `covered`, what a workflow covers there. With `deploys: true` and no `workspace`, `outstanding` counts what would keep it from being published too. An apply adds `runId` and
`published`. An apply with findings outstanding is refused with 409 and the same body, with no
`runId`. Any bundle to a site with content is staged
whole into a workspace, and sent for approval where a workflow covers it (story 695, [workflows](workflows.md#imports-go-through-the-workflows-story-695)):
200 with `staged: true`, `runId: null`, `workspace` (`{ key, name }`), `request` (`{ key,
workflows }`, null when left for its owner or not sent), `notSent` (`{ message, items }` when
sending was refused, or the publish `deploys` asked for was, or what it brings is not all there: why it is left) and `notStaged` (what no
change carries). `codeLeftOut` is `{ files, says }` where the site's own code was left out, and null otherwise; a dry
run and a direct apply give it too. A staging refused is
`not-staged`, its reasons in `items`. `leftOut` is gone.

**Where it goes** (story 1120). With `aside: true` a bundle is always staged: into `workspace`, or as a change with no workspace,
then `change` is `{ id, name }`. An unknown `workspace` is a 404 unless `new` is true. `staysDown` lists what the bundle has live
that is down here, as `{ key, name }`. With `deploys: true` and no `workspace`, one nothing covers is published at once as the
caller, on the import's rights, and `publishedToMain` is `{ changeId }` (null otherwise). A CI job whose rule has push (and
push-protected, where the site is protected), apply-types and install-code needs no *Apply changes* for that. It does for any
other change, `POST workspaces/{key}/publish` included. What an import puts in no change is then written, and
`rest` is `{ runId, code, problems }`, left out where there is none. `toMain` is refused with a 400, `publishes-at-once`, and nothing
is written.

A bundle with `deleteFiles` is always staged into a workspace, needs what one that carries code needs, and
answers `deletes` (`{ deleted, kept, gone }`), as its dry run does. `workspace` and `request` are null where every
file was kept or gone and the bundle changes nothing. A list that can't be read is a 400
([content transfer](content-transfer.md#files-an-import-deletes-story-837)).

A bundle with `keepEdits: true` is always staged into the workspace named, updating the one that is there or refused as
`not-staged` with each conflict in `items`. The answer adds `edits`: `{ opened, replaced, kept, backToMain }`, `opened` false where it
updated one, which is then never sent for approval, and `kept` and `backToMain` lists of `{ kind, key, name }`. A dry run answers the
same as `staging`, with `into`, the workspace's name (null where it would leave none), and `notes`. Any `keepEdits` but true or false
is a 400 `bad-keep-edits` ([content transfer](content-transfer.md#an-import-into-the-same-workspace-again-story-877)).

`GET <api>/environments/{id}/runs?limit=&offset=` lists the applies, newest
first. `POST <api>/environments/{id}/runs/{run}/revert` with `{ "force": true }`
reverts one; a run that replaced files needs what a structural apply needs, and
one that installed code needs `InstallCode` as well. The answer's `asDrafts` lists the pages back as drafts, as who could see
them can't be put back ([changes](changes.md#who-may-see-what-comes-back)); a site before 0.116.0 doesn't send it. Its `rulesLeft` lists the pages and media whose access was changed since and stays as it is; a site before 0.117.0 doesn't send it. A change made on the site itself is refused here to
anyone but an administrator, 409 `change-run`: it is reverted with `changes/{id}/revert`
([changes](changes.md#who-may-revert-story-833)).

## Approvals (optional)

A remote may answer a push with a job in `approval-required`, with an
`approvalUrl` where a person decides that one push. The client waits on the
job as on any other. The protocol says nothing about how the decision is
made.

In the reference server, with `remote.approvals` on, a push to a protected
environment waits:
- **Who decides:** someone else with the protected-push permission, through
  `POST <api>/jobs/{id}/approve` or `…/decline`, or the page at
  `<backoffice>/remote-approval?job=<id>`.
- **Self-approval:** a person can't approve their own push (403 `own-push`).
- **A comment** (story 240): either route takes `{ comment }`. It is kept on the job and
  answered as `decisionComment`. A decline's `problem.detail` says it, and the audit entry
  carries it. `crombolo remote approve|decline <job> --comment` sends it.
- **Expiry:** an approval expires after a day (`approval-expired`).
- **The passphrase:** kept meanwhile, sealed with `CROMBOLO_SECRET_KEY`, so
  approvals need that key.

## Media by reference (`media-fetch`, optional)

For a site whose media would make a file too big to move comfortably, the
file carries media metadata only. The manifest says `media: "referenced"`, and
`media.json` names every file with its key, size and etag, and no URI: a file
with no URI is not in the package, and the client fetches it from the remote by
key (bundle format 5, story 195).

| | |
| --- | --- |
| `POST <api>/environments/{id}/media/links` `{ "keys": [...] }` | up to 500 keys at a time; `{ "links": { key: { url, size, etag } \| null } }`, where a link may be the store's own presigned URL or `GET <api>/environments/{id}/media/{key}` |
| `POST <api>/environments/{id}/media/have` `{ "blobs": [{ key, etag? }] }` | `{ "have": [keys] }`: those the remote holds, with the same etag when given |
| `PUT <api>/environments/{id}/media/{key}` | one media file, with `Crombolo-Sha256`; 204 |

People's pictures (`people/…`, story 868) are not media: `links` answers null for one, `have` leaves
it out, and a `GET` or `PUT` of one is a 400.

**Which links a client fetches** (story 491). A link under `<api>` is asked with the
sign-in. Any other link is asked without it, and only where the remote may send a client:

- a remote on a public address gives `https` links to public addresses only;
- a remote on a loopback or private address (a site on the person's own machine or
  network) may also give links to loopback and private addresses, over `http` too;
- a link-local address (`169.254.0.0/16`, `fe80::/10`), where a cloud's metadata lives,
  is never asked, whatever the remote, and neither is a `file:` or other scheme;
- a name is looked up first, and every address it gives must pass;
- a redirect is not followed.

A refused link fails that one file, with its reason, and the rest of the pull goes on.
The name is looked up again when it is fetched, so a name that changes its answer in
between is not caught: closing that would mean connecting by address.

**What a client opens.** `verification_uri_complete` and `approvalUrl` are opened in a
browser only when they are on the remote's own origin, written out again as a web
address. Anything else is printed for the person and not opened.

**An environment's `id`** is a plain name: letters, digits, `-`, `_` and `.`, not
starting with a dot, at most 64 characters. A client refuses a remote that names any
other (`remote-bad-environment`), as the id goes into addresses and file names.

- **Pull:** pull with `media: "referenced"`, then fetch each file the client
  doesn't already hold with the same etag.
- **Push:** ask `have`, upload what is missing, then push a file whose media is
  referenced. The import refuses while any referenced file isn't in the store,
  and names them.
- **Permissions:** the same as pulling and pushing.

## The audit log (`audit`, optional)

`GET <api>/environments/{id}/audit` answers a page of who did what:

```json
{ "items": [{ "id": 41812, "occurredAt": "2026-10-24T09:12:03.000Z",
    "category": "content", "action": "Publish", "source": "request",
    "user": { "key": "…", "name": "Ada" },
    "item": { "type": "Document", "key": "…", "name": "About" },
    "ipAddress": "203.0.113.7", "forwardedFor": null, "detail": null }],
  "next": 41812, "truncated": false }
```

| Parameter | |
| --- | --- |
| `before` / `after` | an entry id: newest first below it, or oldest first above it (not both); neither is newest first |
| `limit` | 1 to 500, default 100 |
| `since`, `until` | times |
| `user` | an e-mail address, login or key |
| `category`, `action`, `entity` | as the entries name them |

- **`next`:** the cursor to pass back. Reading forward, it is the last id
  read, or the cursor itself when there was nothing newer. Reading backward,
  it is null at the end.
- **`truncated`:** the `after` entry has been deleted by retention, and so
  have the ones before it, so some entries were never seen.
- **Errors:** a bad query answers 400 `bad-query`. A person who may not read
  the log answers 403 `forbidden`.
- **The reference server** asks for the Settings section, as its audit
  dashboard does, and does not record the read.

## Finding content (`content-query`, optional)

`POST <api>/environments/{id}/content/query` takes the same body as the back
office's `content-query` endpoint and answers the same way, as the signed-in
person, who needs the Pages section (story 894; Content before 0.116.0): their
start nodes, their Browse permission and the properties they may read ([`search.md`](search.md), "Finding content by its properties").
`Crombolo-Workspace` names a workspace to find them in (story 1120, `workspace-new`).

```json
{ "entity": "document", "contentTypes": ["newsPage"],
  "updated": { "from": "2026-10-01" },
  "properties": [{ "alias": "summary", "op": "empty" }], "take": 25 }
```

```json
{ "total": 3, "exact": true,
  "items": [{ "id": "…", "name": "Harbour lights", "path": [{ "id": "…", "name": "News" }],
    "contentType": { "id": "…", "alias": "newsPage" }, "state": "changed",
    "createDate": "…", "updateDate": "…" }] }
```

- **Errors:** a query that cannot be run answers 400 with `problems`, each
  named. A person without the Content section answers 403 `forbidden`. An `under` or `parent` they may
  not open answers 404 `not-found`, as one that is not there (story 863).
- **The reference server** does not record the read.

## Site search (`site-search`, optional)

Story 588. `GET <api>/environments/{id}/site-search?term=…` answers what a visitor who is not
signed in would find, whoever asks: `{ total, items, counts? }`, each item with `id`, `name`,
`url`, `contentType` and `excerpt`.

- `type`, `tag` (`<property>=<value>`) and `count` repeat; `from`, `to`, `culture`, `skip` (0)
  and `take` (1–100, 10) are given once.
- **Errors:** 400 `bad-query` for no term, a tag property not in site search, a date that
  cannot be read, or a filter or counts the site's search provider does not give; 403
  `forbidden` without the Content section; 503 `search-unavailable` while what answers it is down.

## Site searches (`site-searches`, optional)

What visitors search for (story `603`).

- `GET <api>/environments/{id}/site-searches?from=&to=&culture=&nothingFound=true&text=&skip=&take=` →
  `{ from, to, counting, total, searches, others, cultures, items }`, most searched for first. An
  item is `{ phrase, culture, times, results, filtered }`: `results` is how many pages it last
  found, and `filtered` that it found nothing only with a filter on. Days are UTC dates, the last
  30 when not given; `take` is 1 to 500, 50 by default. Needs the Insights section.
- `DELETE <api>/environments/{id}/site-searches` → `{ searches }`, how many the deleted counts came to.
- `GET` and `PUT <api>/environments/{id}/site-searches/settings` →
  `{ effective: { countSearches, keepSearchesMonths }, sources }`. A `PUT` gives those to change;
  `null` goes back to the site's configuration.
- Clearing and the settings need the Settings section, and are in the audit log.
- **Errors:** 400 `bad-query`, 403 `forbidden`.

## Deleting a language (`language-deletion`, optional)

A language and everything in it (story `839`, `docs/data-model.md`, "Deleting a language"). Both are for administrators.

- `GET <api>/environments/{id}/languages/{iso}/deletion` → `{ isoCode, name, inUse, use, seen, heldBy }`. `use` is
  `{ pages, pagesLive, libraryItems, libraryItemsLive, media, files, words, hostNames, groups, takenDown,
  leftWithout }`: the last three are names. `heldBy` is the workspaces that keep it, `{ key, name, state }` each, `state`
  being `waiting`, `approved` or `scheduled`.
- `DELETE <api>/environments/{id}/languages/{iso}?seen=` → `{ inFiles }`, true where the site's files still name it and the
  site may not write them. `seen` is the one read above.
- **Errors:** 400 `default` and `fallback` for the default language and one another falls back to, 403 `forbidden`, 404
  `not-found`; 409 `refused` without `seen` where it is in use, 409 `held` with `heldBy`, and 409 `changed` with `deletion`,
  what the first call would answer now, where what is in it is no longer what was seen.

## Analytics (`analytics`, optional)

The site's analytics tools and their figures (story `602`, [`analytics.md`](analytics.md)). A
`website` is a top-level page with a domain of its own, by its key, host or name.

- `GET <api>/environments/{id}/analytics/status` → `{ setUp, searches }`; `setUp` while a tool counts.
- `GET <api>/environments/{id}/analytics/setup` → `{ tools, consent, counting, websites }`. Each of
  `tools` is `{ id, name, fields, secret, values, setUp, connected, refused, reads }`: `values` its
  IDs, `secret` its key as `{ label, variable, set }` (only the environment gives it, so no answer
  holds it), `refused` why the tool last refused it, as `{ failure, message }`. `counting` is the
  tool that counts, `{ id, name }`, or null. `websites`, with more than one, each as
  `{ key, name, hosts, counted }`.
- `PUT <api>/environments/{id}/analytics/connections/{tool}` with `{ values }` → the setup. Values
  the tool does not ask for, a key among them, are not kept; none given disconnects it. The first
  tool connected counts.
- `DELETE <api>/environments/{id}/analytics/connections/{tool}` → the setup.
- `PUT <api>/environments/{id}/analytics/counting` with `{ tool?, websites? }`, `websites` a map of
  website to whether it is counted → the setup. The tool must be connected; a website can be left
  out only where there are several.
- `POST <api>/environments/{id}/analytics/check?tool=` → `{ tool, ok, counts, reads, failure?,
  message }`; the tool counting when `tool` is left out. A refused key or site is kept, and shown
  until the tool answers again.
- The setup, its changes and the check need the Settings section, and a change is in the audit log.
- `GET <api>/environments/{id}/analytics/page?page=&days=&culture=` → `{ tool, days, period,
  before, page, published, reads, cultures, culture, addresses, figures, askedAt, problem }`. `page`
  is a key or an address; `days` is 7, 30 or 90, 30 when left out. Needs a page the caller may open.
- `GET <api>/environments/{id}/analytics/top?days=&take=&website=` → `{ days, period, before, pages,
  others, reads, tools, websites, website, askedAt, problem }`; `others`, addresses that are no page, only for a caller who starts at
  the root. Needs the Insights section.
- **Errors:** 400 `bad-request`, 403 `forbidden`, 404 `not-found`, 409 `conflict` where no tool
  counts, a website is left out, or a tool is not connected.

## Synonyms (`synonyms`, optional)

The words that mean the same in site search (story `596`). Each needs the Settings section, and takes
the workspace header.

- `GET <api>/environments/{id}/synonyms` → `{ takes: false }` where site search takes none, else
  `{ takes, answering, locked, languages, items }`, an item being `{ id, words, culture }` with a
  `culture` of `null` for every language. `languages` are the workspace's with its header, and the only ones taken (story `910`).
- `POST` adds a group from `{ words, culture }`; `PUT …/synonyms/{id}` changes one; `DELETE` removes it.
  Each answers the group, and is in the audit log.
- `GET …/synonyms/check` → `{ provider, same, missing, extra }`: the groups the search service does not
  hold as they are, and how many it has besides.
- **Errors:** 400 `bad-query` or `no-synonyms`; 409 `word-taken`, saying which group has the word, or
  `content-locked`; 503 `search-unavailable` from `check`.

## Webhooks (`webhooks`, optional)

The environment's own webhooks (story 708, [`webhooks.md`](webhooks.md)), for
`crombolo webhooks`. Each needs the Settings section. A webhook is never held by a workspace
or covered by a workflow, so these take no workspace header and are made in Main.

- `GET <api>/environments/{id}/webhooks` → `{ items }`, a webhook being `{ key, name,
  description, url, enabled, events, contentTypes, workflows, headers, payload }`: content
  types by alias, a typed-in header as `********`, an `env:` one as written.
- `GET …/webhooks/{key}` → one.
- `POST` makes one from the same shape (`url` and `events` required); `PUT …/webhooks/{key}`
  changes what it is given, `********` keeping a stored secret; `DELETE` removes it. Each is in
  the audit log.
- **Errors:** 400 `bad-query` or `refused`, with `problems` where the webhook is not valid and
  naming `CROMBOLO_SECRET_KEY` for a typed-in header the server cannot seal; 403 `forbidden`;
  404 `not-found`; 409 `conflict`.

## Search settings (`seo-settings`, optional)

The search and sharing settings (story 852, [`seo.md`](seo.md)), for `crombolo seo`. Each needs
the Settings section, of a person or a CI job's group.

- `GET <api>/environments/{id}/seo-settings` → `{ effective, saved, sources, names,
  notFoundConfigured }`: the values in use, those saved here, where each comes from (`saved`,
  `config` or `default`), and the names of the pages and images they hold.
- `PUT …/seo-settings/{field}` `{ value, workspace? }` → `{ changed, workspace, notes, settings }`.
  `value` is the text the command line takes, a page or media item by its path or key, or `null` to
  remove the saved one. `workspace` is a name or key: `siteName`, `titleSuffix`, `defaultImage`,
  `notFoundPage` and `holdingPage` go into it, opened if there is none, which needs the Content
  section. `indexable`, `sitemap` and `robotsTxt` are the site's own and are saved at once.
  `settings` is as `GET` has it, in the workspace where one took the change.
- `crombolo-without-approval`, with its reason, and `crombolo-accept: scheduled` do as elsewhere.
- One field a request, checked before a workspace is opened: it is made whole or not at all. It
  is in the audit log.
- **Errors:** 400 `usage`; 403 `needs-section`, or `access-level` for a change below `content`; 404
  `not-found`; 409 `refused` or `covered`, which a locked site and a Main that takes changes only
  from a workspace answer too. A `hint` says what to do about it.

## Changing content (optional)

What the commands that make, change and publish content do (story 831), one request for each. The
site runs the code the command runs in a site's own folder, so both answer and refuse alike. Every
path is below `<api>/environments/{id}/`. A client looks for the capability before it sends
anything.

A page, a media item or a Library item is named by its path or key, a Library item's path as
`library:/…`. `workspace` is a name or key; Main without it. Where no open workspace has that name, one is opened by the first change
that passes its checks if `new` is true, and the request is refused if not (story 1120, `workspace-new`); a site without that capability opens it either
way. The command line always names one, and `publish`, `at` and `until` are for the releases before 0.118.0. A read takes
`?workspace=`. With `dryRun: true` nothing is written and no workspace is opened. `sets` and `settings`
are `[[property, value], …]` in the command line's shorthand, `cultures` and `unset` lists of text.

| Capability | Request | What it takes, and answers |
| --- | --- | --- |
| `content-changes` | `POST content-changes/new` | `{ key?, path, type?, blueprint?, sets, culture?, publish?, dryRun?, workspace? }` → `{ key, name, path, changed, published, workspace, … }` |
| | `POST content-changes/update` | `{ ref, sets, unset?, name?, culture?, publish?, dryRun?, workspace? }` → `{ key, path, changed, published, cultures, workspace, … }` |
| | `POST content-changes/plan-update` | the same → `{ key, path, values, variants, publishes }`, what `publishing/{action}` takes; writes nothing |
| | `POST content-changes/copy` | `{ key?, ref, to, descendants?, dryRun?, workspace? }` |
| | `POST content-changes/move`, `/delete` | `{ refs, to, dryRun?, workspace? }`; `/delete` without `to` |
| | `POST content-changes/sort` | `{ parent, children, dryRun?, workspace? }` |
| `content-publish` | `POST content-changes/publish`, `/unpublish` | `{ ref, descendants?, cultures?, workspace? }` → `{ pages, cultures, workspace, … }`. `at` or `until` is refused with 409: a page has no time of its own (story 1122). `dryRun` is for a Library item: a page's is `publishing/{action}`'s |
| | `POST content-changes/bring-back` | `{ ref, cultures?, workspace }` |
| | `POST content-changes/unschedule` | refused with 409 from 0.118.0 (story 1122), saying to schedule the workspace |
| `content-blocks` | `POST content-blocks/add` | `{ key?, page, property, type, alias?, sets, settings, place, culture?, publish?, dryRun?, workspace? }` → `{ key, path, changed, published, cultures, workspace, … }` |
| | `POST content-blocks/move`, `/remove`, `/update` | the same page and property, with `block`, an alias or key, and `place`, nothing, or `alias`, `sets`, `unset` and `settings` |
| `content-menus` | `GET menus/{alias}` | the menu and its items |
| | `POST menus/{alias}/add`, `/move`, `/remove` | `{ key?, link?, label?, target?, place, publish?, dryRun? }`; `{ item, place }`; `{ item }` |
| `content-blueprints` | `GET content-blueprints[?type=]` | `{ items }`; with `name`, the one of that name or key |
| | `POST content-blueprints`, `DELETE content-blueprints/{key}` | `{ key?, name, from }`; nothing |
| `media-changes` | `POST media-changes/move`, `/delete` | `{ refs, to, dryRun?, workspace? }`; `/delete` without `to` |
| `dictionary` | `GET dictionary-items[?missing=]`, `GET dictionary-items/export[?item=]` | `{ items }` |
| | `POST dictionary-items/set`, `/rename`, `/move`, `/remove` | `{ name, culture, value, parent? }`; `{ name, to }`; `{ name, parent? }`; `{ name, children? }`; each `dryRun?`. Each answers `change`, the change it is recorded in, and null where nothing changed (story 864), as `/import` does |
| | `POST dictionary-items/import` | `{ file, text, dryRun? }`: a `.ts` or `.udt` file's name and what is in it, read and never run |
| `content-check` | `GET content-check` | `{ findings, items }`: everything found, each with its `kind`, `item`, `culture`, `workspace`, `problem`, `todo` and the `repair` that puts it right; and of those, the pages and Library items whose next save would be refused, with each problem's path. A site of before 0.117 answers `items` alone |
| `content-repair` | `POST content-check/repair` | `{ repair, changes, backup, changed }`. The body has `repair`, `place` or `recycle-bin`, `dryRun` to be told what it would change, and `shown`, the keys that were shown: it is refused where it would change any other. An administrator's alone, and refused where the site can't take a backup first |
| `recycle-bin-empty` | `POST recycle-bin/plan-empty` | `{ kinds, olderThan? }` → `{ items, kept }`; writes nothing |
| | `POST recycle-bin/empty` | `{ items: [{ key, kind }] }` → `{ deleted }`, the keys |

`place` is one of `{ first: true }`, `{ last: true }`, `{ before }`, `{ after }`, and for a menu
`{ under }` or `{ top: true }` with it.

- **A person's.** CI is refused every change, with `needs-person`; it may read what its groups may.
  Each asks for the section its command does, and answers within the person's start folders, their
  permissions and their languages. A page they may not open is answered as one that is not there.
- **One language** (story 862). `culture` with `publish` publishes that language alone, and
  `cultures` in the answer lists those published. A site without `content-one-language` publishes
  every one, so a client that names a language sends it no publish.
- **A key the client chose.** `key` on what makes something is a random (version 4) UUID, or for a
  new page the key a dry run answered. A request sent again with it answers what the first made, and
  makes nothing. A key taken by anything else is one refusal, whatever has it and whether or not
  they may open it.
- **Sent again.** What is not made twice, moved from where it no longer is, or renamed may be sent
  again after a lost connection. One that names an item by a path or label the change itself takes
  away may not: look first. A slow one sends nothing until it is done, and goes on at
  the site if its connection closes.
- **`publishing/{action}`** is the request the back office publishes with, by the page's key from `content-items/{page}`. CI is
  refused each but `workspace`.
- `crombolo-without-approval`, with its reason, and `crombolo-accept: scheduled` do as elsewhere. A
  locked site refuses every change. Each change is in the audit log as the person's.
- **Errors:** 400 `usage`; 403 `needs-section`, `needs-person`, or `access-level` below `content`;
  404 `not-found`; 409 `refused`, `covered` or `needs-approval`; 413 for a body larger than
  the site takes (`maxRequestBodyBytes`). `hint` says what to do about it, `details` the rest, and
  `done` what was changed before one of several was refused.

## Search indexes (`search-indexes`, optional)

- `GET <api>/environments/{id}/search-indexes` → `{ items, siteSearch }`, as `crombolo index list` has it:
  each index with the provider behind it and whether it answers, and the state of site search.
- `POST …/search-indexes/rebuild?index=` → `{ indexes }`: one, or both, queued to be indexed again by
  the running site. It is in the audit log.
- **Errors:** 403 `forbidden` without the Settings section, 404 `not-found`.

## Approvals (`approval-requests`, optional)

Story 240. The Inbox's approvals, decided as the signed-in person, under the same rules. A
workspace is sent for approval (story 664); a page is not sent on its own, and since story 692
nothing here takes a page: `approvals/pages/…` answers as any path nothing serves does.

| | |
| --- | --- |
| `GET <api>/environments/{id}/approvals[?mine=true\|history=true][&skip&take]` | `{ total, workspaces }`: the workspaces waiting for approval, oldest first; `mine`, those on a stage the reader may decide; `history`, the decided ones, newest first. Before story 692 it also had `items`, the pages' own requests |

### A workspace sent for approval (`workspace-approvals`, story 664)

An approver decides one by the workspace's key or name, without being in it:

| | |
| --- | --- |
| `POST <api>/environments/{id}/approvals/workspaces/{workspace}/approve` `{ workflow?, stage?, note?, hold? }` | approves the workspace for one workflow covering it, at a stage the reader may approve; the last approval publishes it, or, held, leaves it `approved` |
| `POST <api>/environments/{id}/approvals/workspaces/{workspace}/send-back` `{ workflow?, stage?, note? }` | sends it back, to the stage the workflow names or, whole, to whoever sent it |
| `POST <api>/environments/{id}/approvals/workspaces/{workspace}/withdraw` | takes it back, by its sender, as `workspaces/{key}/withdraw` does (story 676) |

`workflow` (alias, name or key) chooses where the reader may decide several (400 without it).
A workspace's request comes back as `{ key, workspace { key, name }, state, sentBy, sentAt,
note, publishAt, outcome, changeKey, finishedAt, heldBy, approvedAt, passedAt, workflows, can }`:
`state` is `waiting`, `approved` (story 787), `published`, `sent-back` or `withdrawn`; each of `workflows` is one workflow's part, with
`workflow`, `state`, `stages` (each with its `name`, `groups`, `state`, `approvals` and
`needed`), `waitingOn`, `history` (each step with `kind`, `stage`, `by { key, name }`,
`comment` and `at`) and `can`.
404 `no-such-workspace` names none waiting by that key or name; 403 `forbidden` a stage that
isn't the reader's.

A site offering `workspace-schedules` (story 788) takes `at`, an ISO time to come, on
`workspaces/{key}/publish`, with `rehearse: true` to only ask: the workspace is published whole then, as the
caller, and the answer is `200` with `goLive`, or 409 with `blockers`, 403 or 400 with nothing scheduled. `POST
…/workspaces/{key}/unschedule` takes the time off. A workspace carries `goLive`, `{ at, by, state, reason,
mayUnschedule }`. A client asked for a time sends nothing to a site without the capability, which
would publish at once or schedule only its pages; `at` on `workspaces/{key}/send` needs it too.

From 0.111.0 (story 789), one that changes what a workspace scheduled before it changes is 409 with
`conflicts`, each `{ id, kind, key, name, field, what, with: { at, by, workspace? }, mine, theirs? }`; the
same request with `answers`, `{ <id>: 'mine' | 'theirs' }`, settles them. `workspace` and `theirs` are there only
for someone who may open the other. An approved one settled answers `reopened: true`, and is sent for approval again.

A site offering `workspace-holds` (story 787) takes `hold: true` on an approval and on
`workspaces/{key}/send`, which holds the workspace once approved: its last approval leaves it
`approved`, with `approvedAt`, instead of publishing it. A client asked to hold one sends nothing to a
site without the capability, which would publish it. `heldBy` is `{ key, name }` or null; `passedAt`
the time it was to go live at, where that passed. The list of waiting requests has the approved
ones after those waiting (not with `mine`). `POST …/workspaces/{key}/publish` publishes it, 409 with
`blockers` where something is in the way and 403 where the person may not; `POST
…/workspaces/{key}/reopen` opens it to change, its approvals taken away. A workspace's `approvedAt`
says since when.

A site offering `workspace-marks` (story 666) also answers:

| | |
| --- | --- |
| `GET <api>/environments/{id}/approvals/workspaces/{workspace}` | the waiting request with `groups` (each covering workflow's `items`, `mine` where the reader decides it), `uncovered` and `rejected` |
| `POST <api>/environments/{id}/approvals/workspaces/{workspace}/mark` `{ item, mark, note?, workflow?, accept? }` | marks one item, by its key or name, `accepted`, `rejected` or `null` (taken away), at each stage of its workflow the reader decides; answers the request as above. `note` is the first comment of the rejection's thread (story 849). `accept` is that of something to accept, as it was shown: `409` where more goes with it now (story 920) |

`choices`, which a site of 0.110.0 or before may send with a publish, a send or an import, is ignored
(story 786). Such a site also offers `merge-choices`.

An item is `{ kind, key, name, does, version, where, mark }`, `mark` being the reader's
stage's `{ mark, note, by, at, changedSince }` or null. A mark is the stage's, the latest
standing. While any item is rejected at a stage, approving it is refused, 409 `conflict`,
*N rejected: the whole workspace goes back*. Each request also carries `marks`, every mark
standing on the workspace. 403 `forbidden` an item under no workflow the reader decides; 404
`not-found` an item the workspace does not change; 400 `invalid` a mark that is none of those.

A site offering `workspace-losses` (story 842, [workflows](workflows.md#what-a-workspace-takes-away-story-842)) has an
approver accept what a workspace takes away:

- `GET <api>/environments/{id}/approvals/workspaces/{workspace}` also answers `toAccept`, each `{ id, kind, title, says,
  loses?, pages, media, members, libraryItems, does?, undo?, accepted, rejected, mine, was }`, and `stillToAccept`.
  `accepted` and `rejected` are `{ by, at, note }` or null, `was` what it came to when accepted, where it has grown.
- `GET …/approvals/workspaces/{workspace}/losing?item=<id>&skip=&take=` answers the pages: `{ total, hidden, items }`, 100
  at a time unless `take` asks for up to 1,000. `GET …/workspaces/{key}/losing` answers the same for one not sent.
- An item deleted under a workflow has `goes`: `{ id, title, loses?, accept, … }`, as in `toAccept` (story 925).
- `POST …/approve` takes `accept`, ids or kinds, or an `accept` as it was shown: 409 where more goes with that now. While any is left it is 409 `conflict`, *N still to accept*, each in `items`.
  `mark` takes an `id` as its `item`.
- `POST …/workspaces/{key}/send` no longer refuses what was not accepted, except where nobody else is asked. Its
  refusals, and the check, have `toAccept` and `asksSender`.

- `GET …/workspaces/{key}/publish` answers `toAccept` too. Wherever it is answered each has `accept`: what to send to accept it as it is
  now, asked again once more goes with it (story `913`). A site without it is sent the `id`.

An older command line approving such a workspace gets that 409. The command line given `--accept` for a site without
the capability sends nothing and says the site needs a newer crombolo.

A site offering `workflows-switch` (story 687) also answers, needing Settings to read:

| | |
| --- | --- |
| `GET <api>/environments/{id}/workflows-switch[/{workflow}]` | `{ on, toggle, fixed, waiting }`: whether workflows (or that one) are on, and each workspace waiting or sent back on them, `{ key, name, state, sentBy, alsoWaitingOn }` |
| `POST <api>/environments/{id}/workflows-switch[/{workflow}]` `{ on: true }` or `{ on: false, accept, reject, configuration? }` | turns them on, or off, each listed workspace named in `accept` or `reject` by key or name; `configuration` (`keep` or `remove`) only, and always, for all of them |

Turning all of them off or on is for administrators; one workflow needs Settings and Code. 409
`conflict` a workspace left undecided, a publish that cannot go ahead (nothing changed), or a
switch the site's configuration fixes; 400 `invalid` a missing configuration.

## Inbox (`inbox`, optional)

Story 595. What waits on the signed-in person, newest first.

| | |
| --- | --- |
| `GET <api>/environments/{id}/inbox[?skip&take]` | `{ total, items }`; `take` 0–100, 25 when left out, 0 to count alone |

An item is one of:
- `kind: "approval"`: `key`, `page { key, name, variant }`, `action`, `schedule`,
  `workflow { alias, name }`, `stages` (the names it waits at), `sentBy { key, name }` and `at`;
- `kind: "workspace"` (story 666): a workspace sent for approval, one item however many of its
  workflows wait on the reader: `key` (the request's), `workspace { key, name }`, `workflows`
  (`alias`, `name`, `state` and the names of the `stages` waiting), `state`, `sentBy`, `note`
  and `at`; `kind=approval` lists and counts it;
- `kind: "entry"`: `key`, `form { key, name }` and `at`;
- `kind: "comment"` (story 583): `key`, `thread`, `reason` (`mention` or `reply`),
  `page { key, name }`, `workspace { key, name }` or null, `property`, `culture`,
  `by { key, name }`, `text` (its start) and `at`.

A site offering `inbox-filters` (story 632) also takes these, and then answers `counts`, how many of
each kind the reader may open, beside `total` and `items`:
- `show`: `you` (the default), `everything` or `done`;
- `kind`: `approval`, `entry` or `comment`;
- for entries alone, `form` (its key), `state`, `language`, `library`, `search` and `includeSpam=true`.

Each item then has its `state`, and an entry `reviewed` (its form is reviewed), `spam`, `culture` and
`says`, the start of its answers without the sensitive ones.

400 `bad-query` for a `skip` or `take` out of range, or a choice there is not.

## Comments (`comments`, optional)

Story 583. Comments on pages, as the signed-in person, under the rules of
[`comments.md`](comments.md). CI is refused (403 `needs-person`). `Crombolo-Workspace` names
the workspace a page's threads are read or started in; a thread is found by its id wherever
it is. Writes need access level `content`.

| | |
| --- | --- |
| `GET <api>/environments/{id}/comments?page=<key or path>` | `{ page, workspace, open, threads }`, oldest first |
| `POST <api>/environments/{id}/comments` `{ page, text, property?, culture?, mentions? }` | starts a thread and answers it; `culture` for a property with a value in each language; `mentions` by key, handle, sign-in name or e-mail |
| `GET <api>/environments/{id}/comments/people?page&q` | `{ items: [{ key, name, handle }] }`: up to ten people who can be mentioned there, by handle or any part of their name |
| `GET <api>/environments/{id}/comments/counts` | `{ pages: { <page key>: n } }`: each page's comments in the workspace `Crombolo-Workspace` names, resolved too (story 675) |
| `GET <api>/environments/{id}/comments/published?page=<key or path>[&skip&take]` | `{ page, total, threads }`: the threads publishes kept with the page, read only, newest publish first, each with its `workspace: { id, name, at, by }` (story 675) |
| `GET <api>/environments/{id}/comments/threads/{thread}` | `{ page, workspace, thread }` |
| `POST <api>/environments/{id}/comments/threads/{thread}/reply` `{ text, mentions? }` | answers it |
| `POST <api>/environments/{id}/comments/threads/{thread}/resolve\|reopen` | the thread as it is now |
| `PUT <api>/environments/{id}/comments/{comment}` `{ text, mentions? }` | its author's alone |
| `DELETE <api>/environments/{id}/comments/{comment or thread}` | 204 |
| `POST <api>/environments/{id}/comments/read` `{ thread? }` | `{ read }`: how many were marked read |
| `GET <api>/environments/{id}/comments/workspace?workspace=<key or name>` | `{ workspace, mayReply, open, threads, rejected }`: every thread in the workspace, published or not, oldest first, and `rejected`, the items rejected with none, each `{ kind, key, name }` (`workspace-comments`, story 849) |
| `POST <api>/environments/{id}/comments/workspace?workspace=<key or name>` `{ item, kind?, text, mentions? }` | answers a rejected item's thread, or starts it, and answers the thread; `item` by key, name or, for something it takes away, its id; 404 for one not rejected |
| `GET`, `PUT <api>/environments/{id}/comments/email` `{ on }` | whether mentions and replies are e-mailed to them |

A thread is `{ id, item { kind, key, name }, rejection, property { alias, name } | null, culture,
resolved { by, at } | null, comments }`, each comment `{ id, author { key, name }, text, at, editedAt,
mentions, unread, mayEdit, mayDelete }`.

With `comment-handles` (story 869) a handle in `text` mentions its person, picked in `mentions` or not, and each of `mentions` is
`{ key, name, handle }`, `handle` null in a comment from before. A text naming someone who can't open the item is a 400 `invalid`
and nothing is posted.

Refusals: 400 `invalid`, 403 `forbidden`, 404 `not-found`, which is
also the answer for a page, item or workspace the person may not open.

A site offering `workspace-comments` (story 849) has a thread for each rejection
([`comments.md`](comments.md#a-rejections-thread-story-849)): `rejection` is true, `item` is what was rejected, and
`resolve` and `reopen` are refused, 409 `conflict`. `comments/workspace` also takes the workspace by its
`Crombolo-Workspace` header, and `comments/people` an `item` in place of `page`. `comments/threads/{thread}` says where it
`opens`: `page`, `request` (with its key), `workspace` or `published` (with its `change`). A comment in the Inbox has its
`item`, null for one on a page; its `page` is the item's key and name, so a command line from before lists it. A site from
before has none of these fields.

## Translation (`translation`, optional)

Story 585. Pages and dictionary items sent for translation, as the signed-in person, under the
rules of [`translation.md`](translation.md). CI is refused (403 `needs-person`). Writes need
access level `content`.

| | |
| --- | --- |
| `GET <api>/environments/{id}/translation/page?page=<key or path>` | `{ page, source, maySend, mayMark, languages }`, each language with its `state` (`current`, `behind`, `none`), what it is behind by, and the job it is out with |
| `POST <api>/environments/{id}/translation/page/mark` `{ page, language }` | marks it up to date, and answers the page as above |
| `GET <api>/environments/{id}/translation/jobs` | `{ source, maySend, languages, items }`: the jobs this person may open, newest first |
| `POST <api>/environments/{id}/translation/jobs` `{ pages, descendants?, dictionary?, allDictionary?, to, from?, all?, name? }` | `{ jobs, skipped }`: a job for each language, and what was not sent, with why |
| `GET <api>/environments/{id}/translation/jobs/{job}` | the job, with each item's `texts`, `returned`, `sourceChanged` and `problems` |
| `GET <api>/environments/{id}/translation/jobs/{job}/file` | the job as XLIFF 2.0 |
| `POST <api>/environments/{id}/translation/jobs/{job}/file` `{ file }` | takes the translated file back into a workspace, and answers the job |
| `POST <api>/environments/{id}/translation/jobs/{job}/cancel` | cancels a job that has not come back |

A job's `state` is `sent`, `review`, `done` or `cancelled`. Refusals: 400 `invalid`, 403
`forbidden`, 404 `not-found`, which is also the answer for what the person may not open, and
409 `conflict` with the reason.

## Form entries (`form-entries`, optional)

Story 243. Form entries, read and deleted as the signed-in person, under the form
permissions: reading entries, managing them, and seeing their sensitive values. CI is
refused (403 `needs-person`). `{form}` is a form's alias or key, or the name its entries are listed
under where one form alone has it: a form of either kind, a type whose entries no form sent, or one since
deleted (story 744, [`forms.md`](forms.md#which-form-an-entry-is-of-story-744)). No form is called `add`, `all`, `delete`,
`entry`, `forms`, `retry` or `state` (story 780), so each of those is always the address below and never a form. No list holds a sensitive
answer: its value is `redacted`, whoever asks.

| | |
| --- | --- |
| `GET <api>/environments/{id}/form-entries/forms` | `{ items }`: each form's `alias`, `name`, `key`, `entries` (spam left out) and `libraryForms`, with `deleted` for one that is |
| `GET <api>/environments/{id}/form-entries/all/list[?form&state&language&library&search&since&until&includeSpam&skip&take]` (`form-entry-reads`, story 744) | `{ form?, total, items }`: every form's entries, or one's, newest first; each has its `formName`, what it `says`, and `values` with a `label` |
| `GET <api>/environments/{id}/form-entries/entry/{entry}` (`form-entry-reads`) | one entry in full, `values` in its form's order; a sensitive one `redacted` without the permission; `failed` where what was to happen once it was decided has, `{ reason }` for someone with Review and else `{}`, as each has in a list (story 745); 404 `not-found` |
| `GET <api>/environments/{id}/form-entries/{form}[?library&since&until&state&skip&take]` | `{ form, total, items }`, newest first, sensitive values `redacted`; `library` a Library form's key or name, or `none` |
| `GET <api>/environments/{id}/form-entries/{form}/csv[?library&since&until]` | every matching entry as the back office's CSV; 403 `needs-sensitive` where an answer would be left out; 404 for a deleted form |
| `POST <api>/environments/{id}/form-entries/delete` `{ ids } \| { form \| allForms, where: [{ field, value }] }, dryRun?` | `{ dryRun, deleted: [{ id, form, at }] }`; one audit entry per deletion; 403 `needs-sensitive` where `where` names a field a form marks sensitive or no longer has, or one an entry holds a sensitive answer to, without the permission |
| `POST <api>/environments/{id}/form-entries/state` `{ ids, state }` (`form-entry-decisions`, story 542) | `{ decided: [{ id, state }], missing }`; `state` `approved` or `rejected`; approving runs what the type has `onApproved` for; each audited; needs Review and access level `content` |
| `POST <api>/environments/{id}/form-entries/retry` `{ id }` (`form-entry-retries`, story 745) | `{ id }`: what failed once the entry was decided is tried again; audited; needs Review and access `content`; 404 `not-found`, 409 `conflict` where nothing has failed |
| `POST <api>/environments/{id}/form-entries/add` `{ type, answers: [[field, text \| { name, type?, data }]], fields?, name?, language? }` (`form-entry-add`, story 743) | 201 `{ entry: { id, form: { key, alias }, state, culture, values }, ignored }`; `type` an alias, `data` a file in base64, a field again for each of several choices; 422 `invalid` with `errors` by field, 404 `not-found` for no such type, 400 `bad-request` for one that needs `fields` and `name`; audited; needs Review and access level `content` |

## Form entries for another site (`form-entries-held`, optional)

Story 542. A site whose entries another site shows in its Inbox (the live site that
site names in `liveSite`, story 545) answers it here, under the Form entries permissions of the account it
signs in as, and acting for the person in `Crombolo-Acting-For` where it trusts that account
(`forms.actorsFrom`, `members.actorsFrom`). CI is refused (403 `needs-person`); changes need
access level `content`. Not offered by a site whose own entries another site holds. The paths
below `form-entries-held/` are the back office's, docs/forms.md, "Entries in the Inbox":

| | |
| --- | --- |
| `GET …/form-entries-held` | the forms with their counts, and how many wait for review; `deleted` for a form that is |
| `GET …/form-entries-held/entries[?show&form&state&language&library&search&includeSpam&skip&take]` | `{ total, count, languages, columns?, items }`: every form's, or one's with its `columns`, each `{ field, label, shows }` |
| `GET …/form-entries-held/review[?skip&take]` | `{ total, items }`: submitted entries of forms that need approval |
| `GET …/form-entries-held/forms/{key}[?library&state&language&from&to&search&includeSpam&skip&take]` | `{ total, languages, items }` |
| `GET …/form-entries-held/forms/{key}/csv` | the CSV |
| `GET`, `DELETE …/form-entries-held/entries/{id}` | one entry; deleting it |
| `POST …/form-entries-held/entries/{id}/state` `{ state }` | `{ id, state }`; approving runs what the type has `onApproved` for |
| `POST …/form-entries-held/entries/{id}/retry` | `{ id }`: what failed is tried again (story 745); 409 where nothing has failed |
| `GET …/form-entries-held/entries/{id}/file?src=` | a file sent with that entry, and no other |

A site of 0.109.0 offers `form-entries-worded` beside it (story 744): each entry has its `formName`, whether
it is `reviewed`, and `values` in its form's order with a `label` and how it `shows`. A working copy of that
release asks for it, and says for the whole section that a live site without it needs a newer release; one
from before reads the same routes as it did. A sensitive answer is `redacted` in every list, and given in
`entries/{id}` alone.

`?sensitive=false` on any of them withholds sensitive answers whatever the account may see,
so a person sees no more there than their own site allows them; `search` then passes over them,
and over answers whose form or field is gone (story `758`).

## Members for another site (`members-held`, optional)

Story 542. A site whose members another site works on (the live site that site names in
`liveSite`, stories 444, 545) answers it here, for an account with Members, as the back office's member ports would:
`members-held/members` (filter, create), `members/items`, `members/search`, `members/link`,
`members/{key}` (read, save, delete), `members/{key}/sign-ins`, `members/{key}/reset-link`,
and `members-held/member-groups` (list, `tree`, `items`, create, `{key}` read, rename,
delete). Bodies and answers are the Management API's member and member group shapes; writes
need access level `content`, are audited, and name the person in `Crombolo-Acting-For` as
above (`members.actorsFrom`). Not offered by a site whose own members another site holds.
`member-types-held` beside it (story 1282) says that `GET members-held/member-types` answers
`{ items: [{ key, properties }] }`: each member type here by its key, and the aliases of its
fields, its compositions' included.
`member-groups-followed` beside it (story 850) says that a group renamed here is renamed in
this site's own rules too.

## Live site (`live-site`, optional)

Story 545. A site that names this one as its live site (`liveSite`) asks whether it answers,
for its back office's switcher, with the account it signs in as:

| | |
| --- | --- |
| `GET <api>/environments/{id}/status` | `{ status: 'answering', name, environment, toReview }`, uncached; `toReview` counts the entries waiting for review that the account may read, 0 where it may read none (story 547) |

It is a read, and any signed-in account may make it: it tests the address and the account
together, so a refused account is told apart from a site that isn't answering. A site whose
discovery doesn't list `live-site`, on an earlier release, is checked by its discovery alone,
answering if that does. The asking site makes the call only when a person opens the live
side or presses Try again, never by itself (docs/configuration.md, "The live site").

## What the live site has published (`published-items`, optional)

Story 546. A working copy that names this site as its live site (`liveSite`) shows its pages
and media as published here, read-only, behind its back office's switcher. Every route is a
GET; any other method answers 405. For a person with the Content section (`content` routes)
or Media (`media` routes), never CI (403 `ci-cannot-read-pages`, or "Reading media needs a
person"); without the section, 403 `forbidden`. The asking site's account normally has both
from the root; one with start nodes sees only what lies within them. A `Crombolo-Acting-For`
header naming the person may come with each read; reads are not audited.

| | |
| --- | --- |
| `GET <api>/environments/{id}/published/content[?parent&skip&take]` | `{ total, chain, items }`: the pages below `parent` (a key), or at the top; `chain` is the keys of `parent`'s ancestors then `parent`, the top first (`[]` at the top) |
| `GET <api>/environments/{id}/published/content/items?keys=k1,k2` | `{ items }`: those of the pages named that are here, in the order asked, each with its own `chain` |
| `GET <api>/environments/{id}/published/content/{key}` | `{ key, name, type: { alias, name, icon }, chain, published, variants: [{ culture, name, publishedAt }], values: [{ alias, label, culture, text }], change, history: [{ at, by, change, live }] }` |
| `GET <api>/environments/{id}/published/media[?parent&name&made=there&skip&take]` | `{ total, chain, items }`: the items in `parent`, or at the top; with `name`, those whose names hold it anywhere below; with `made=there`, those a member made here |
| `GET <api>/environments/{id}/published/media/items?keys=k1,k2` | `{ items }`, as for pages |
| `GET <api>/environments/{id}/published/media/{key}` | `{ key, name, type, chain, madeThere, file: { name, url, bytes, mime, width?, height? } \| null, languages: [{ culture, name, file }], values, change, history }`; `file` is the default language's, and `languages` is empty where the item is the same in every one (story 581) |
| `GET <api>/environments/{id}/published/media/{key}/file[?width&culture]` | the file's bytes, `culture`'s own where the item has one there, the default's when not given; an image resized to `width` as `/media/` resizes it; never cached |

An item in a list is `{ key, name, type: { alias, icon }, hasChildren, published, cultures,
updatedAt, change, chain, madeThere? }`:

- **`chain`** is its ancestors' keys, the top first, not its own: the asking site decides
  who may see it by its own start nodes and permissions.
- **`change`** is `{ key, name, appliedAt }`, the change that last applied it here (its
  travelling key, as `changes` names it), or null when none did. Where that change's run
  applied others with it (a staged workspace holding several, published as one), `includes`
  lists their keys (story 560): the asking site counts an item the same when it holds any
  of them and has changed the item no later than it took them.
- **`published`** is false for a page with no published version; it is listed, and shown
  with no values. Media is always published. `cultures` are the published languages.
- **`values`** are the published version's, as text: as `content show` gives them, and
  anything structured as JSON. A media item's file facts are in `file`, not its values.
- **`madeThere`**: made here by a member (an extension's media capability, a form).
- **`history`** is its versions here, newest first: when, by whom, the change that made it,
  and whether it is the one live.
- **Paging:** `take` is 1 to 100, 50 by default. An unknown key, a page in the recycle bin,
  or one outside the account's start nodes answers 404 `not-found`.
- **Finding a page** uses `content/query` (above), then `published/content/items`.

## What the live site received (`received-files`, optional)

Story 548. The files this site received, for the working copy that names it its live site to
list and, by hand, copy into its own media: files sent with form entries (kept in the media
store with no media item, linked from the entry) and media a member made here. GET only, for
a person, never CI (403 `needs-person`): Form entries Read lists entry files, without the
sensitive toggle a sensitive field's are left out, and the Media section lists media within
the account's start nodes. Without either, 403 `forbidden`.

| | |
| --- | --- |
| `GET <api>/environments/{id}/received/files[?from=forms\|media&form&skip&take&sensitive=false]` | `{ total, items }`, newest first, both kinds paged together; `form` (a form's key) lists that form's alone; `sensitive=false` leaves out a sensitive field's files |
| `GET <api>/environments/{id}/received/files/{fileId}` | one file, as listed; 404 for one the account may not see |
| `GET <api>/environments/{id}/received/files/{fileId}/file[?for=library&site]` | its bytes, as an attachment, never cached |

An item is `{ id, name, bytes, mime, at, from, sensitive, mediaKey?, chain? }`:

- **`id`** is `e-<entry id>-<n>` for an entry's nth file (in its form's field order), or
  `m-<media key>`.
- **`from`** is `{ kind: 'form', form: { key, name }, entry: { id } }`, `{ kind: 'member',
  name }`, or `{ kind: 'extension', name, member? }` where the media item's Create entry in the
  audit says which extension's media capability made it.
- **`mediaKey`** and **`chain`** (its ancestors' keys, the top first) are a media item's, so
  the asking site keeps what its person may browse, as with `published-items`.
- **`for=library`** says the file is read to make a copy on the asking site: the read records
  an audit entry, "Received file added to Media", on the entry or media item, detailed
  "<person> on <site> added <file> to their Media", the person from `Crombolo-Acting-For`
  where the account is trusted to name them (`forms.actorsFrom`, `members.actorsFrom`) and
  `site` the asking site's name; an entry's file is "a file" there, or "a sensitive file", never
  named (stories `758`, `764`). Nothing else is written: a site whose content is locked
  answers it as any read.

## The site's own tables (`site-tables`, optional)

Story 549. The site's own tables and its extensions', read only, for the working copy that
names it its live site to show in its *Custom tables*. GET only, under the Custom tables grant
(403 `forbidden` without it).

| | |
| --- | --- |
| `GET <api>/environments/{id}/tables` | `{ owners: [{ id, name, tables: [{ name, madeHere, shows, total, columns }] }] }`, owners and tables in the order they are declared |
| `GET <api>/environments/{id}/tables/{owner}/{table}/rows[?skip&take&sort&dir&filter&value&site]` | `{ total, shows, columns, sort, items }`, newest first unless `sort` (a column) and `dir` (`asc` or `desc`) say otherwise; `take` 50 by default, 100 at most; `filter` names one column and `value` what it holds (text contains, others equal) |

- **`columns`** are `{ name, type, primaryKey, hidden? }`. A column the owner's `anonymise`
  rules name is `hidden`, and each row carries `{ "hidden": true }` in its place. A hidden column
  cannot be sorted or filtered by (400 `invalid`, as for a column the table does not declare,
  or a value its column cannot hold).
- **`shows`** is `count` for a table its owner's rules do not name: `total` alone, no rows. A
  table the rules `keep` hides nothing.
- **`Crombolo-Sensitive: true`** says the person the working copy acts for may see hidden
  columns there. It is honoured only where this site's account holds that right too
  (`Crombolo.Tables.Personal`, the Sensitive data group, or an administrator); then a read that
  shows rows of a table with hidden columns records an audit entry, "Personal details shown", on
  the table (`Table`, `<owner>.<table>`), detailed "<person> on <site> saw <columns> of
  <table> (<n> rows)", the person from `Crombolo-Acting-For` where the account is trusted to
  name them and `site` the asking site's name.
- A table whose owner is not set up here answers 409 `not-ready`; one that is not declared, 404.

## Undoing a change (`content-history`, `recycle-bin`, optional)

Story 353. A page's history and the recycle bin, as the back office's History tab
and recycle bin give them, answered as the signed-in person. Story 592 added each
version's changes by language, a compare and a restore of part of a version, for
Library items as well as pages.

| | |
| --- | --- |
| `GET <api>/environments/{id}/content/{key}/history[?show=all\|shared\|<culture>][&skip&take]` | `{ page: { key, name, kind }, varies, languages, versions, workspaces, removed, events, total }`, each newest first |
| `GET <api>/environments/{id}/content/{key}/compare?from={version}[&to={version}][&show]` | `{ page, from, to, rows: [{ property, name, culture, from, to, same, removed? }] }`; `to` left out is the draft; `from=none` compares with nothing, as for a first version |
| `GET <api>/environments/{id}/content/{key}/changes[?skip&take]` | `{ total, items: [{ id, kind, name, at, by, changes, comments }] }`: each publish (`workspace-<run>`) and each save or publish in Main (`version-<id>`), newest first, five unless `take` says (story 675) |
| `GET <api>/environments/{id}/content/{key}/changes/{change}` | `{ change, compared, live, fromAt, toAt }`: every field before and after it; `live` `{ at }` where it published, `at` set for a scheduled publish |
| `GET <api>/environments/{id}/content/{key}/changes/{change}/comments` | `{ threads }`: the threads that publish kept |
| `GET <api>/environments/{id}/content/versions/{version}[?diff=true]` | `{ id, page, name, names?, values, diff? }`; `names` is its name in each language it had, on a page in several (0.116.0 on) |
| `POST <api>/environments/{id}/content/versions/{version}/rollback` `{ publish?, skipApproval?, cultures?, properties? }` | makes it the draft, whole, in `cultures`, or `properties` (`[{ alias, culture }]`, culture null for a shared one); then with `publish` publishes it; `{ page, version, published, cultures?, properties? }` |
| `POST <api>/environments/{id}/content/versions/{version}/plan` `{ cultures?, properties? }` | what that rollback would do, writing nothing: `{ key, cultures, shared, kept, emptied, replaced, notRestored, refused }` |
| `PUT <api>/environments/{id}/content/versions/{version}/keep` `{ keep }` | keeps it from cleanup, or with `keep: false` stops; `{ version, kept }` |
| `GET <api>/environments/{id}/recycle-bin[?kind=content\|media\|library][&olderThan=<days>]` | `{ items, hidden }`, newest first. From 0.118.0 on each item has `goesAt`, when it is deleted by itself, null where nothing is, and `hidden` counts those the person may not open |
| `POST <api>/environments/{id}/recycle-bin/{key}/restore` `{ target? }` | puts it back with what was below it; `target` a key, or null for the top level. Answers `{ item, restored, warnings?, change? }`, `change` the `{ id, key, name }` of the change it made (0.118.0 on). `409` naming what to restore for one that was deleted with it (0.118.0 on) |
| `GET <api>/environments/{id}/recycle-bin/jobs/{job}` | a restore handed to the background: `{ state, progress, error }` |

```json
{ "page": { "key": "…", "name": "Home" },
  "versions": [{ "id": "1043", "date": "2026-11-15T09:12:03.000Z", "kind": "save",
    "by": { "key": "…", "name": "Ana" }, "draft": true, "live": false, "kept": false }] }
```

- **Where a person may work (story 489):** a page outside the caller's start nodes,
  and each of its versions, answers `404` as one that does not exist, for history,
  a version, `keep` and `rollback` alike, and so does a Library item outside their
  Library start folder (story 863). The recycle bin belongs to whoever starts
  at the root, pages and media each by their own start nodes: the list leaves the
  other kind out (`403` when that kind is asked for by name), and a restore of it is
  a `404`.
- **History (story 592):** `changes` lists the `{ property, name, culture }` a version
  changed from the one before, `@name` being the name; `liveIn` the languages it is served
  in; `cultures` the languages it published or brought back. `show` follows one language:
  only the versions that touched it and its changes; `shared`, the shared properties; the
  draft is always listed. `removed` are the saves cleanup took away, `restorable: false`;
  `events` are what was done without a version (unpublished, scheduled, an approval's
  steps), listed under every language. `skip` and `take` page all three together; `total`
  counts them. A key names a page or a Library item.
- **Workspaces (story 714, from 0.108.0; `merges` and `merge` until 0.111.0):** `workspaces` is every workspace published into the page,
  `{ id, name, date, by, sentBy, goesLiveAt, versions, cleaned, before, draft, live, liveIn, changes,
  cultures }`, whatever `skip` and `take` say, and not counted in `total`. `by` published it, or gave
  the last approval; `sentBy` is null where nobody sent it; `versions` are the ids it wrote that are
  kept, `cleaned` that cleanup removed them all. With `show` one language, those that changed it or
  what all share, and those with no change known. A version or removed save a publish wrote has its
  id as `workspace`; each version has `before`, `{ id, date }` of the one before it, or null. A Library
  item's `workspaces` is empty. A site from before sends none of these, and a client reads it as naming
  no publishes.
- **What a rollback would do (story 599):** each list holds `{ alias, name, culture }`.
  `kept` were added to the type since the version; `emptied` were empty in it and hold
  something now; `replaced` is one language's text giving way to what every language shared
  then; `notRestored` carries a `reason`, `stored-differently` or `shared-now`; `refused`
  carries the `problems` the next save would find in its blocks. It is refused as the
  rollback itself would be, and needs no `content` level. A site from before it answers 404.
  In a compare, `removed` marks a property no longer on the type.
- **A partial rollback** refuses, 403 `forbidden`, a language the person may not edit,
  naming it.
- **A version** is the whole page, in every language. `kind` is `save`,
  `publish`, `rollback` or `migrate`; `by` is null for a version no person
  made. `values` are as the command line's `content show` gives them, and
  `diff` lists each property `added` (only in the version), `removed` (only in
  the draft) or `changed`, with its `draft` and `version` values.
- **A bin item** is `{ key, name, kind, trashedAt, goesAt, by, from }`. `goesAt` is when it
  is deleted by itself (story `1152`): null where nothing is, absent before 0.118.0. `kind` is
  `content` or `media`, and `from` `{ key, path, gone }`: a null key and `/`
  for the top level, and `gone` when that place has been deleted or is in the
  bin itself. Only what was put in the bin is listed, not what went with it.
- **Who:** a person, never CI (403 `needs-person`), with the Content section
  for history, and the Content or Media section for the bin's items of that
  kind (403 `forbidden`). Rolling back, publishing and restoring are checked as
  the back office checks them; `skipApproval` is an administrator's.
- **The level:** a rollback, a keep and a restore need `content` (403
  `access-level`).
- **Errors:** a restore with no `target` whose place is gone answers 409
  `place-gone`. A publish that needs an approval answers 409 `needs-approval`;
  the rollback has been made by then, as a draft. An unknown page, version or
  item answers 404 `not-found`.
- **A large media branch** is restored in the background, answered 202
  `{ item, queued }`; poll the job until `succeeded` or `failed`.
- **The audit log** records `Rollback` and `Restore`, as the back office does.

## Members files (`members-file`, `users-file`, optional)

Stories 477 and 479. A site's members, or its users, in a file of their own
([`content-transfer.md`](content-transfer.md), "A members file", "A users file"), answered in
the request rather than as a job, since such a file is small beside a whole site. The
`users-file` routes are the `members-file` ones with `users-file` in the path, and differ
only where said below.

| Request | Needs | Answers |
|---|---|---|
| `POST <api>/environments/{id}/members-file/export`, `{ passphrase, groups?, withPasswords?, anonymise? }` | `Crombolo.Remote.Pull`, remote access `read` (a users file: an administrator) | the sealed file, `application/gzip` |
| `POST <api>/environments/{id}/members-file/import`, the file as the body, `Crombolo-Passphrase`, `Crombolo-Options: { update?, dryRun?, sendReset?, resolutions?, resolveAll? }` | `Crombolo.Remote.ImportMembers`, remote access `all`, a person | `{ runId, dryRun, findings, outstanding, counts, withoutPassword, resets? }` |
| `GET <api>/environments/{id}/members-file/runs[?limit=&offset=]` | as import | `{ items, total }`, newest first |
| `POST <api>/environments/{id}/members-file/runs/{run}/revert` | as import | what `members revert` reports |

- **A users file** is exported, imported, listed and reverted by an administrator alone (403
  otherwise), since it can create administrators; *Import members* does not reach it. The
  administrator importing is never changed by it, and its result has `signedOut` in place
  of `resets`.
- **`Crombolo-Options`** that aren't a JSON object, or hold one of these of the wrong kind, are refused as a bundle's are (stories 1210,
  1253); one the site doesn't know is ignored. `resolveAll` is `skip` or `take-bundle`.
- **Only a person imports.** A CI or API-client token is refused (403 `person-required`),
  so a pipeline's token cannot plant people; *Import members* cannot be given to a CI trust
  rule. Administrators hold it, as they hold every remote verb not given by name.
- **A protected environment asks nothing more:** no protected-push permission and no
  approval, which guard pushes of content.
- A passphrase shorter than 12 characters is `passphrase-required`; a file that is not a
  members file, or that this site refuses, is `409 refused` with the reason.
- The site's own revert of a run refuses a members run (`409 members-run`): it is undone
  here.

## Members (`members`, `public-access`, optional)

Story 354. Members and member groups as the Members section has them, and who
may see a page as its public access dialog sets it, answered as the signed-in
person.

| | |
| --- | --- |
| `GET <api>/environments/{id}/members[?group=&type=&find=&skip=&take=]` | `{ items, total }`, by login |
| `GET <api>/environments/{id}/members/{member}` | one member, named by key, e-mail address or login |
| `POST <api>/environments/{id}/members` `{ email, type, login?, name?, groups?, sets?, password? }` | a new member, approved; 201 with the member |
| `PATCH <api>/environments/{id}/members/{key}` | a change, below; `{ member, changed, password }` |
| `DELETE <api>/environments/{id}/members/{key}` | removes them; the member as they were |
| `GET <api>/environments/{id}/member-groups` | `{ groups }`: each `{ key, name, members, pages }` |
| `POST <api>/environments/{id}/member-groups` `{ name }` | a new group; 201 `{ key, name }` |
| `PATCH <api>/environments/{id}/member-groups/{name}` `{ name, dryRun?, confirmed? }` | renames it, with `member-groups-rename` (story 166); `{ key, name, was, members, pages, changed, leftAt }` |
| `DELETE <api>/environments/{id}/member-groups/{name}[?confirmed=true]` | removes it; its members stay |
| `GET <api>/environments/{id}/content/{key}/access` | who may see the page; 404 for one the person may not open |
| `PUT <api>/environments/{id}/content/{key}/access` `{ groups?, members?, loginPage?, noAccessPage? }` | makes it for those groups or members; the access as it is then |
| `DELETE <api>/environments/{id}/content/{key}/access` | removes its own rule; `{ access, changed }` |

```json
{ "key": "…", "login": "ana@example.com", "email": "ana@example.com", "name": "Ana Lee",
  "type": "member", "groups": ["Subscribers"], "approved": true, "locked": false,
  "signsIn": "password", "lastSignIn": null, "twoFactor": false, "failedSignIns": 0,
  "values": [{ "property": "phone", "culture": null, "value": "0400 111 222" }] }
```

- **A member** is the summary in a list, and with `twoFactor`, `failedSignIns`,
  the lockout, password and save dates, and `values` alone. `signsIn` is
  `password`, `provider` (only through an identity provider) or `api` (a Delivery
  API client). A sensitive value is left out for a person outside Sensitive data.
- **A change** names only what changes: `email`, `login`, `name`, `sets` (pairs of
  property and value in the shorthand content files use, which the server
  converts), `unset`, `addGroups`, `removeGroups`, `approved`, `locked`, `password`,
  `generatePassword` (answered once as `password`) and `twoFactor: false`. What it
  leaves out is kept; a change to nothing saves nothing, with `changed: false`.
- **A page's access** is `{ page, rule, protectedBy, groups, members, loginPage,
  noAccessPage }`: `rule` is `own`, `ancestor` (the nearest protected ancestor's,
  `protectedBy`) or `none`, open to everyone; each page is `{ key, path }`. A rule
  names groups or members, never both, at least one, and only ones there are, with both pages; a page
  that has its own rule keeps the pages a `PUT` leaves out.
- **Who:** a person, never CI (403 `ci-cannot-change-people`), with the Members
  section for members and groups and the Content section for a page's access (403
  `forbidden`), which also needs the Public access permission on the page.
- **The level:** a write needs `content` (403 `access-level`).
- **In a workspace** (`public-access-workspaces`, story 683): a page's access routes take
  `Crombolo-Workspace`, the workspace's key, and read and write the rule in its copy of
  the page, as the content routes do; without it, or with `main`, they are Main's, where a
  page a workflow covers is refused (409, story 669). A key naming no workspace the person
  may use answers 404 `no-such-workspace`; one
  published, waiting for approval or holding a staged change refuses a write, 409 `conflict`.
- **Errors:** an unknown member, group or page answers 404 `not-found`; an e-mail
  or login another member has, or a group name taken, 409 `conflict`; a sensitive
  value set by a person outside Sensitive data, 403 `forbidden`; a save that does
  not validate, 400 `invalid` with `items`. Removing a group a page's access names
  answers 409 `conflict`, listing those pages in `items`, unless `confirmed=true`.
- **The audit log** records each write to a member or a group by its key, with the
  person and their address, and never the member's name, e-mail or values. A
  page's access is recorded as the back office's is.

## Users (`users`, optional)

Story 356. Back-office users as the Users section has them, the browsers and
terminals signed in, and where a user group starts and who owns it, answered as
the signed-in person through the same rules.

| | |
| --- | --- |
| `GET <api>/environments/{id}/users?find=<who>` or `users/{who}` | one user, named by key, e-mail address or username |
| `GET <api>/environments/{id}/users[?group=&search=&state=&skip=&take=]` | `{ items, total }`: users by name, with `users-list` (story 577) |
| `PATCH <api>/environments/{id}/users/{key}` `{ name?, email?, addGroups?, removeGroups?, uiLanguage?, newOwner? }` | a change; `{ user, changed }`; 409 `needs-new-owner` or `new-owner-refused` (story 682) |
| `DELETE <api>/environments/{id}/users/{key}` | removes someone who has never signed in; the user as they were |
| `GET <api>/environments/{id}/sign-ins[?user={key}]` | `{ items }`: the caller's open sign-ins, or that user's |
| `DELETE <api>/environments/{id}/sign-ins/{id}` | ends one, by its id or at least its first eight characters; the sign-in |
| `PATCH <api>/environments/{id}/user-groups/{alias}[?dryRun=true]` `{ content?, media?, library?, addOwners?, removeOwners?, newOwner? }` | where it starts and who owns it; `{ group, changed }`; 409 as for a user (story 682) |

```json
{ "key": "…", "name": "Ada King", "email": "ada@example.com", "userName": "ada@example.com",
  "kind": "Default", "state": "Active", "groups": ["editor"], "uiLanguage": null,
  "lastSignIn": "2026-11-15T09:12:00.000Z", "failedLoginAttempts": 0 }
```

With `user-group-edits` (story 1255), a group's definition with its file in `schema/user-groups/`, at once:

| | |
| --- | --- |
| `GET <api>/environments/{id}/user-groups` | `{ items }`: `{ alias, name, source, users }`, `source` `site` for one with a file and `back office` for one without |
| `GET <api>/environments/{id}/user-groups/{alias}` | the group: its file's fields, `source`, `users`, `startsAt`, and `ownersKeptIn` `file` or `database` |
| `POST <api>/environments/{id}/user-groups` `{ alias, name, description?, icon?, sections?, permissions?, languages?, dryRun? }` and where it starts | a new group; 201 |
| `PATCH <api>/environments/{id}/user-groups/{alias}` as above with any of `{ name, description, icon, addSections, removeSections, addPermissions, removePermissions, allLanguages, addLanguages, removeLanguages }` | a change to its file and to where it starts, together |
| `POST <api>/environments/{id}/user-groups/{alias}/export` `{ dryRun? }` | a file for a group made in the back office |
| `DELETE <api>/environments/{id}/user-groups/{alias}` `{ moveUsersTo?, newOwner?, dryRun? }` | removes the group and its file; refused while people are in it and `moveUsersTo` names no group |

- Each write answers `{ alias, name, key, changed, findings, group }`: what differs, what the
  site's check said, and where the group starts now. A removal adds `users` and `movedTo`.
- **Only an administrator signed in as themselves** writes one: anybody else, an API client and an
  exchanged sign-in get 403 `groups-need-administrator`, and CI 403 `ci-cannot-change-people`.
- **Everything that can refuse is asked first:** the languages, pages, folders and groups it names,
  the check a schema edit gets, and the open workspaces of its people (409 as for a user). Where
  somebody else changed the definitions meanwhile, the change is made on what they left.
- A group with no file is refused a change to its definition and its removal, naming `export`. A
  site whose groups are defined outside it refuses each.

With `users-picture` (story 868):

| | |
| --- | --- |
| `PUT <api>/environments/{id}/users/{key}/picture` the image, at most 5 MB | sets their picture, kept as a plain square; `{ changed: true }`; 400 `bad-request` for what can't be read, 413 `too-large` |
| `DELETE` the same | takes it away; `{ changed }`, false where they had none |

With `users-handle` (story 869) a user has `handle`, what they are mentioned by, null for a service account; `POST` and `PATCH` take
`handle`, `users/{who}` and `find` take one after an `@`, and one that is held is a 409, one that isn't 2 to 30 letters a 400.

With `users-new`, `user-groups-access` and `api-clients` (story 166):

| | |
| --- | --- |
| `POST <api>/environments/{id}/users` `{ email, name?, groups, password? \| invite?, dryRun? }` | a new user; 201 `{ user, link }`, `link` an invitation's, at the site's own address: `localhost` where it was not told it, which the CLI makes the profile's |
| `GET <api>/environments/{id}/user-groups/{alias}/access?page=<path or key>` | what the group may do there: `{ group, page, rule, setOn, permissions, elsewhere, below, hidden }`; `below` holds those the person may open and `hidden` counts the rest, absent before 0.116.0 |
| `PUT` the same `{ page, permissions, newOwner?, dryRun? }` | the whole list, `["none"]` for nothing; `{ access, was, changed }` |
| `DELETE` the same `{ page, newOwner?, dryRun? }` | takes it off the page; as `PUT` |
| `GET <api>/environments/{id}/api-clients` | `{ items }`: each client, never its secret |
| `POST <api>/environments/{id}/api-clients` `{ id, groups, dryRun? }` | a new one; 201 `{ client, secret }` |
| `POST <api>/environments/{id}/api-clients/{id}/secret` `{ oldStops?, dryRun? }` | a new secret; `{ client, secret }` |
| `DELETE <api>/environments/{id}/api-clients/{id}` `{ dryRun? }` | removes it; `{ client, accountDisabled }` |

- **What is shown once** (a link, a secret) is answered `cache-control: no-store`, and is in no log.
  A password sent is never answered.
- **Who may:** the rules of the Users section. A password or a link also needs everything the new
  person would have (story 857), and is refused with nobody made. Pages and API clients are an
  administrator's.
- **A sign-in exchanged from another service** (story 364) makes no user, client or secret: 403
  `exchange-cannot-make-sign-in`.

- **The list** (capability `users-list`, story 577) is the Users section's own search:
  `group` a group's alias or name (an unknown one 404 `not-found`), `search` text in a
  name or username, `state` one of `Active`, `Disabled`, `LockedOut`, `Invited` and
  `Inactive`, repeated for more than one (any other 400 `bad-request`), `take` at most
  500 (100 when left out). `find` keeps naming one user, so a list's text is `search`. It
  answers whom the caller may see, as the Users section does, and reads at any level.
  `kind` and `failedLoginAttempts` are in every user, found or listed; a site from before
  577 leaves them out.

- **A change** names only what changes; groups by alias. `changed` lists what did
  (`name`, `email`, `userName`, `groups`, `uiLanguage`), empty for a change to
  nothing, which saves nothing. A username that was the e-mail follows a new one
  where usernames are e-mail addresses.
- **A sign-in** is `{ id, user: { key, name }, kind, device, signedIn, lastUsed,
  address, current }`: `kind` is `browser` or `terminal`, a device sign-in, which
  `device` names; `current` marks the one the request's own token belongs to. An
  open one has not ended and still has a refresh token to renew.
- **A group's place** is `{ key, alias, name, content, media, library, owners }`:
  each tree is `{ at, key, path }`, with `at` one of `root`, `none` or `node`, and
  owners by alias. A change names a place by path or key, `root` or `none`; owners are
  added and removed by alias. Owners the group's file names are the file's, so a site
  whose files are not written refuses them (403 `forbidden`). `dryRun=true` says what
  would change and changes nothing.
- **Who:** a person, never CI (403 `ci-cannot-change-people`), with the Users
  section for users and groups (403 `forbidden`). A sign-in needs no section: your
  own are yours, and someone else's are an administrator's. Only an administrator
  changes an administrator's account, or a group; anyone else adds people to and
  takes them out of only the groups they own.
- **The level:** a write needs `content` (403 `access-level`); a read, the list
  included, needs none.
- **Errors:** an unknown user, group, place or sign-in answers 404 `not-found`; an
  e-mail or username another user has, 409 `conflict`; a refusal, 403 `forbidden`
  with the reason in `title`: someone who has signed in, yourself, the built-in
  administrator, and a change that would leave the site with no administrator.
- **The audit log** records each write as the Management API records the same change:
  a user's `Save`, `SetAvatar`, `RemoveAvatar` and `Delete`, a group's `Save` (category `permission`), and
  `EndSession` keyed by whose sign-in it was, with the person and their address, by key.

## Background jobs (`background-jobs`, optional)

Story 359. The site's and its bundles' background jobs as Settings → Background
jobs lists them, and a failed one run again as its button does. They are named
`background-jobs` so they are never confused with `jobs/{id}`, a pull's or a
push's.

| | |
| --- | --- |
| `GET <api>/environments/{id}/background-jobs[?state&owner&skip&take]` | `{ total, waitingSince, items }`, the newest first |
| `GET <api>/environments/{id}/background-jobs/{job}` | one job, by its id or at least its first eight characters |
| `POST <api>/environments/{id}/background-jobs/{job}/retry` | runs a failed job again from its first attempt; `{ ok, job, message }` |
| `POST <api>/environments/{id}/background-jobs/{job}/drop` | takes one that waits out of the queue, a form's handler of before too; `{ id, owner, name }`, where a site offers `background-job-drops` |

```json
{ "id": "…", "owner": "site", "name": "imports.runBatch", "state": "failed",
  "attempts": 5, "maxAttempts": 5, "nextAttemptAt": "2026-11-15T09:12:00.000Z",
  "progress": { "done": 40, "total": 100, "note": "species checked" },
  "error": "the registry is down", "queuedBy": "Ada King",
  "createdAt": "2026-11-15T09:00:00.000Z", "finishedAt": "2026-11-15T09:12:00.000Z" }
```

- **The list** narrows by `state` (`queued`, `running`, `succeeded`, `failed`) and
  `owner` (`site`, or a bundle's id); `take` is 1 to 200, 50 by default.
  `waitingSince` is set while the node answering leaves its jobs to a worker and
  none is running. A job's payload is its owner's, and is not shown.
- **A prefix** naming two jobs answers 409 `conflict`, naming both; one shorter
  than eight characters, 400 `bad-request`.
- **A retry** is for a failed job only: any other answers 409 `conflict`, with its
  state in `detail`. A node running jobs takes it up within five seconds.
- **A drop** (story 751) is for a job that waits: one running, or that has run, answers 409 `conflict`. It is
  audited (`Drop`, entity type `Job`), naming the job and nothing it carried.
- **Who:** a person with the Settings section, never CI (403
  `ci-cannot-manage-jobs`); without the section, 403 `forbidden`.
- **The level:** a retry needs `content` (403 `access-level`).
- **The audit log** records a retry as the dashboard does: category `system`,
  `Retry` of a `Job` named `owner/name`, with the error it failed with, as the
  person, with their address.

## What an extension did (`extension-activity`, optional)

Story 362. An extension's activity as Installed → "See what it did" reads it, and
the same as its CSV export. They are answered before `bundle-manage`'s
`installed/…` routes, under their own capability, so a site from before them is
told apart by discovery rather than by a 405.

| | |
| --- | --- |
| `GET <api>/environments/{id}/installed/{ext}/activity[?kind&person&since&until&before&limit]` | `{ items, next }`, the newest first |
| `GET <api>/environments/{id}/installed/{ext}/activity/summary` | `{ counts, people, days }`: each kind's count over the window the site keeps, and everyone it acted for |
| `GET <api>/environments/{id}/installed/{ext}/activity.csv[?kind&person&since&until]` | every row the filters match, as `text/csv`: `when,person,kind,area,verb,item,count,outcome,ms` |

```json
{ "id": 812, "extensionId": "crm", "personKey": "…", "personName": "Ada King",
  "kind": "write", "area": "content", "verb": "save", "entityKey": "…", "count": 1,
  "outcome": "ok", "ms": 12, "occurredAt": "2026-11-15T09:12:00.000Z" }
```

- **`{ext}`** is the extension's id, not its package name; a removed extension's rows
  are found by it until they are pruned.
- **The filters:** `kind` is one of `read`, `write`, `request`, `rows`, `call`,
  `screen` and `refused`; `person` is a user's key, e-mail or login, or `itself`,
  and one that is nobody answers 404 `not-found`; `since` and `until` are times.
  `limit` is 1 to 500, 100 by default, and `next` passed back as `before` gives the
  page after. A query that is not one answers 400 `bad-request`.
- **Fresh:** what the extension did in the last second is written before answering.
- **Who:** a person with the Settings section, never CI (403
  `ci-cannot-read-activity`); without the section, 403 `forbidden`. Reading it is
  not itself audited.

## The media library (`media-library`, `media-history`, `media-access`, `content-show`, optional)

Story 355. Media already in the library as the Media section shows and changes it,
who may see an item as its Permissions dialog sets it, and a page as `content show`
gives it. They are named `media-items` and `content-items` so they are never
confused with `media/{key}`, a push's or a pull's file.

| | |
| --- | --- |
| `GET <api>/environments/{id}/media-items[?under&type&name&culture&skip&take]` | `{ total, items }`, each with the `languages` it is in, and its name and size in `culture` where given (story 581): with `name`, the items whose names hold it anywhere below `under`; without, the items in `under`, or at the top. In the workspace `Crombolo-Workspace` names (story 1120, `workspace-new`) |
| `GET <api>/environments/{id}/media-items/{item}[?culture&references=true&skip&take]` | one item, in `culture` or the default language, with `languages: [{ culture, name, file }]`: type, folder, file and its address, size, width, height, alternative text, focal point, and `access`, the dialog's summary; with `references`, what uses it |
| `PATCH <api>/environments/{id}/media-items/{item}` | `{ culture?, name?, alt?, focal?: "x,y", set?: { property: value }, remove?: true, dryRun? }`; answers `{ key, name, path, culture, changed }`. `culture` is the language changed, added where the item is not in it; `remove` takes that language away. A site without the capability `media-languages` knows neither, nor `set`: the command line does not send them there |
| `PUT <api>/environments/{id}/media-items/{item}/file[?culture&dryRun=true]` | a new file, for `culture` where given, streamed as a push's media is, its name in `Crombolo-File-Name` (URI-encoded); the key is kept, and the old file stays with its version. Answers as `PATCH` does, with `references` |
| `GET <api>/environments/{id}/media-items/{item}/history[?show=<culture>&skip&take]` | its versions, newest first, as `history` gives a page's, each with `files: [{ culture, src, name, kept }]`; and `may: { restore, delete }` (story 846) |
| `GET <api>/environments/{id}/media-items/{item}/compare?from=<version>[&to=<version>&show=<culture>]` | the two side by side, or `from` and the current: `{ rows: [{ property, name, culture, from, to, same }] }`, a file as `{ src, name, kept }` |
| `GET <api>/environments/{id}/media-items/{item}/versions/{version}` | `{ version, files: [{ src, goes }] }`: the files it shows, and which would go with it |
| `DELETE <api>/environments/{id}/media-items/{item}/versions/{version}` | deletes it for good: `{ version, removed }`, the files that went |
| `GET <api>/environments/{id}/media-items/{item}/versions/{version}/plan[?culture=<code>…]` | what restoring it would do, as a page's plan; `notRestored` gives `file-gone` for a file no longer held |
| `POST <api>/environments/{id}/media-items/{item}/versions/{version}/rollback` | `{ cultures?: [code] }`: restores it, every language without; answers the plan |
| `GET <api>/environments/{id}/media-storage` | `{ earlier: { files, bytes } }`: what files kept for earlier versions alone take |
| `POST <api>/environments/{id}/media-items/folders` | `{ path }`: makes the folders along it that are missing; `{ key, path, made }` |
| `GET <api>/environments/{id}/media-items/{item}/access` | `{ key, name, path, summary, form, state }`: the dialog's summary and form, and everything it reads |
| `PUT <api>/environments/{id}/media-items/{item}/access` | `{ see?: "anyone" \| "back-office", groups?: [name], level?: "read" \| "change" \| "none", inherit?: boolean }`; answers as `GET` does |
| `GET <api>/environments/{id}/content-items/{page}[?references=true&skip&take]` | `{ key, path, type, typeName, variants, values }`, and `references` when asked |

```json
{ "total": 3, "items": [{ "key": "…", "name": "hero.jpg", "path": "/Gallery/hero.jpg",
  "type": "Image", "folder": false, "size": 81234 }] }
```

- **`references`** is `{ total, hidden, items }`: `total` all that use it, `hidden` how many of those the person may not
  open, and `items` a page of the rest (story 863). A site from before 0.116.0 gives no `hidden`, and names them all.
- **`{item}` and `{page}`** are a key, or a path (`/Gallery/hero.jpg`) encoded as one
  segment; the route resolves it.
- **Paging:** `take` is 1 to 100, 25 by default.
- **References** are `{ total, items }`, each `{ key, name, kind, path, type }`, `kind`
  one of `page`, `media`, `library`, `member` and `other`: what names the item in its
  values now, as the back office's "Used by" finds it.
- **Refusals:** an item not found, in the recycle bin or outside the person's start nodes
  (403 before 0.116.0) answers 404 `not-found`, suggesting only names they may be told; a
  change their permissions do not allow, 403 `forbidden`; alternative text or a focal point its type cannot hold, a file it does
  not take, or a file where a folder is asked for, 422 `refused`, with the types that
  would take the file in `detail`; an unknown member group, 404 with the site's groups
  in `detail`; a body that is not one, 400 `bad-request`. A file past the site's upload
  limit answers 413 `too-large`.
- **Who:** a person with the Media section for `media-items`, or Pages for
  `content-items` (Content before 0.116.0), within their start nodes; never CI (403
  `ci-cannot-change-media`, "Reading media needs a person" or "Changing media needs a
  person"; `ci-cannot-read-pages` for a page); without the section, 403 `forbidden`.
- **The level:** a change needs `content` (403 `access-level`).
- **The audit log** records a change to an item or a folder made as the back office's
  are, `Save` and `Create` of `Media`, and a change to who may see it as
  `SetPermissions` of `MediaAccess`, with the summary it came to; a version restored is
  `Rollback`, and one deleted `DeleteVersion`; each as the person, with their address.

## Files in and out of the media library (`media-transfer`, optional)

Story 845. What `media import` and `media export` ask, a folder or a file at a time. They are not
`media/{key}`, a push's or a pull's file, which keeps keys and writes whatever the push may.

| | |
| --- | --- |
| `POST <api>/environments/{id}/media-import` | `{ name, under?, culture? }`: where an import of `name` goes; answers `{ parent, culture, languages }`, `parent` null for the top. Refused here where the person may make nothing there, or Main takes none |
| `POST <api>/environments/{id}/media-import/folder` | `{ parent, name, shown?, dryRun?, below? }`: the folder of that name in `parent`, made where there is none; `{ key, made }`, `key` null on a dry run |
| `POST <api>/environments/{id}/media-import/owner` | `{ parent, name, beside, below? }`: `{ of: { owner, culture } }` where `name` is a language's file of the item `owner`, one of the names `beside` it or already there; else `{ of: null }` |
| `POST <api>/environments/{id}/media-import/file` | `{ parent, name, fileName, size, sha256, culture?, alt?, focal?: "x,y", shown?, dryRun?, below? }`; answers `{ action, type?, typeKey?, send? }`, the last two for a file that is to be made |
| `PUT <api>/environments/{id}/media-import/file` | the bytes of a file the site has asked for, with the same JSON in `Crombolo-Media-Item` (URI-encoded); answers as `POST` does |
| `GET <api>/environments/{id}/media-files[?item\|under&culture&skip&take]` | `{ total, culture, items: [{ key, name, main, files: [{ culture, extension }] }] }`: one item, what is directly in a folder, or the top as the person sees it. A folder has no `files`; `main` is the language its plain name is for |
| `GET <api>/environments/{id}/media-files/{key}[?culture&size&sha256]` | the file, its size in `Crombolo-File-Size`; 204 where `size` and `sha256` are those of the same bytes |

- **An import** asks about each file before sending it. `action` is `created` or `updated`, with `send: true` where
  nothing is written until the bytes come; `skipped`, where the item has them; `differs`, where it has others, which
  stay; `unsupported`, where the site takes no such file; or `too-large`. So an import run again sends only what is
  missing.
- **The hash is a claim.** The site hashes what arrives and refuses bytes that are not the ones described, 400
  `hash-mismatch`. It compares a hash only with the file of the item named, in a folder the person may open: any other is
  403 `forbidden`, whatever is there.
- **Limits:** a file over the upload limit is `too-large` before it is sent, and 413 `too-large` where more comes than was
  said. Files are streamed on both sides, never held whole.
- **Names** are one part of a path: no `/`, `\`, control character or leading dot (400 `bad-request`).
- **Main or a workspace:** `Crombolo-Workspace` names the workspace an import goes into, by its key. Without it, where a workflow covers
  media or Main takes changes only from a workspace, `media-import` answers 409 `covered`.
- **An item goes where the back office would let it:** its type allowed in that folder, and the person's permissions and start
  folder. `below`, on a dry run only, is a folder not made yet.
- **Types saved while it runs** (story 1074): each file is made as the types are by then. The command refuses, by name, a new file
  that would be made as another media type than one like it (the same ending, in the same folder) was earlier in the import, or as none: `typeKey` tells
  it. What went in before stays, and the import run again goes on.
- **An export** gives a file from the site itself, never a redirect to where it is stored. A client does not follow one, as
  its sign-in goes with every request. 404 `file-missing` is a file the store has lost.
- **What a site calls its files is not a path.** `media export` makes each name plain, keeps two that differ only in case
  apart, and writes under a name of its own until the file is whole.
- **Who:** a person with the Media section, as for `media-items`; never CI (403 `ci-cannot-change-media`).
- **The level:** an import needs `content` (403 `access-level`) and a site whose content is not locked; an export needs `read`.
- **The audit log** records each folder and item an import makes or changes, `Create` or `Save` of `Media`, as the person, with their address.

## What drew a page (`content-inspect`, optional)

Story 799. The components that drew a page's draft, as `content inspect` prints them.

| | |
| --- | --- |
| `POST <api>/environments/{id}/inspect/{page}[?culture=<code>][&types=settled]` | draws the page and answers its report: `version`, `id`, `made`, `page`, `workspace`, `status`, `ms`, `components`, `data`, `route`, `problems`, what is wrong with its code, and `head`, what its head says, where a page was drawn. `types=settled` waits for a type check that is running ([`rendering.md`](rendering.md#what-drew-a-page)) |

- **`{page}`** is a key, or a path encoded as one segment. `Crombolo-Workspace` names a workspace by its key.
- **Who:** a person, or CI whose rule's groups give it the area, with Code and Read on the page; else 403 `forbidden`. A
  page or workspace not found is 404.
- **Turned off** on the site: 403 `turned-off`, its `title` naming `CROMBOLO_DEVELOPER_TOOLS`.
- It changes nothing the site serves, so a locked site answers it too. The report is kept five minutes for who asked.

## Installed bundles (`bundle-manage`, optional)

The bundles the environment depends on, managed as its Settings → Extensions does
(story 241).

| | |
| --- | --- |
| `GET <api>/environments/{id}/installed` | `{ installs, installsElsewhere, restartPending, items }`: each bundle's `packageName`, `version`, `carries`, `wired`, `on`, `permissions` and `granted`; `restartPending` is `{ since, reasons }` or null |
| `POST <api>/environments/{id}/installed` `{ name, version?, grant: [...], applyContent? }` | installs it; the answer carries `dependency`, `message` and `restartPending` |
| `DELETE <api>/environments/{id}/installed/{name}` | removes it |
| `POST <api>/environments/{id}/installed/{id}/disable` or `/enable` | turns its server features off or on, at once; `{ ok, on, message }` |
| `PUT <api>/environments/{id}/installed/{name}/settings` `{ values: { key: value } }` | sets its settings, as the account, with the push permission and `Crombolo.Remote.InstallCode`; a locked site takes secret ones only, refusing any other with 409 naming where content is edited (story 544). Every server of the site starts it again with them; `couldNotStart` says why where it could not |

- **The level:** listing needs `read`, everything else `all` (403
  `access-level`).
- **Installing and removing** need the push permission, ApplyTypes (403
  `forbidden-structure`) and `Crombolo.Remote.InstallCode` (403
  `forbidden-code`), which an administrator holds only when a group gives it
  to them. A site that does not install while it runs answers 409
  `installs-elsewhere`, with what to do instead in `detail`.
- **The grant is the consent.** `grant` must name every permission a bundle
  with server code asks for, and nothing else: otherwise 409 `grant-mismatch`,
  with `not granted: …` and `not asked for: …` in `items`. Nothing is
  installed.
- **Never wired here.** Installing adds the dependency; the site's
  `crombolo.config.ts` turns its server code on, and that arrives by an apply
  of the site's structure.
- **Turning one off or on** needs an administrator, or a CI rule holding
  ApplyTypes (403 `forbidden`); a name the site has no bundle with a server
  half for answers 404.
- **Installed code runs after a restart** ([Restarting](#restarting-restart-optional)).
- **The audit log** records `Install`, `Uninstall`, `Disable` and `Enable`
  against the bundle, as the back office does.

### Which version it would install (`extension-offer`)

`GET <api>/environments/{id}/extension-offer?name=&version=` answers what an install of that name, at that
version, range or none, would take (story 871): `{ ok: true, version, permissions, server, content, extensions,
provenance, newer? }`, or `{ ok: false, message }`. `newer` is `{ version, needs }`, a newer one that needs a later
Crombolo. It installs nothing, and needs what installing needs. Send its `version` with the install, so
that what was shown is what is installed.

### Extension jobs (`extension-jobs`)

Where the site installs through its host (story 824, [`bundles.md`](bundles.md#the-marketplace-through-the-host)), an
install and a removal start a job: their answer is `{ ok, message, job }`, with no
`dependency`. The rights, the consent and the refusals are the ones above, checked before the host is asked.

| | |
| --- | --- |
| `GET <api>/environments/{id}/extension-jobs` | `{ items }`, the latest job of each extension |
| `POST <api>/environments/{id}/extension-jobs/{name}/give-up` | ends one its host no longer answers about, by the extension's id or package; needs what installing needs |

- **A job** is `{ job, kind, id, packageName, name, version, from, state, restarting, message, reasons,
  askedBy, askedAt, silentSince, endedAt, endedBy }`. `kind` is `install`, `upgrade` or `remove`. `state` is
  `working`, `done`, `refused`, `failed`, `not-started` or `given-up`. `message` and `reasons` are the
  host's text, to be shown as text.
- **Refusals:** the host's own is 409 `host-refused`, its reasons in `items`; a second job for the same
  extension is 409; giving up while the host answers is 409 `still-answering`, and on nothing 404 `not-found`.
- **An older command line** prints `message`, *The host is installing Shop 2.0.0.*, and does not wait.

## The schema files (`schema-files`, `schema-edit`, optional)

The site's `schema/` as the files it holds, read and changed by the definition
from a checkout (story 374), so a hosted site's schema and its code can be kept
the same.

| | |
| --- | --- |
| `GET <api>/environments/{id}/schema` | `{ version, files }`: every file in the schema folder's layout (story 505), by its `/`-separated path |
| `POST <api>/environments/{id}/schema/edits` `{ edits, base?, retire?, accept?, force?, dryRun? }` | writes each file `edits` gives text for and removes each it gives `null` for; answers `{ changed, action?, version, findings }` |

- **The level and permissions:** reading needs `read` and the pull permission;
  changing needs `content`, the push permission (and PushProtected on a
  protected environment) and ApplyTypes (403 `forbidden-structure`).
- **Only schema files:** a path outside the layout, such as `migrations/`, is
  400; the settings file, `schema.ts`, can be changed, never
  removed, and brings only its settings, never its version.
- **`base`** names what each file is expected to hold now, by the SHA-256 of its
  text, or `null` for no file. One that has moved on is 409 `changed-here`,
  naming it in `items`, and nothing is written. It is checked again under the
  schema lock before the write.
- **Checked as a deploy would check it:** files that don't load are 400
  `problems`; a change that would alter the site's content is 409 `blocked`, or
  `removed-with-content` for a type with items, which `retire: true` retires
  anyway, keeping them.
- **What members have filled in** (story 1256): an edit that takes away a member type's field that
  members have an answer in is 409 `loses-answers`. `lost` names each: `{ id, type, typeName, field,
  fieldName, fieldType, members }`. `accept` takes those `id`s. Each holds its count, so more by then is
  refused again.
- **A definition an open workspace changed** is not removed: 409 `in-workspace`,
  naming the file in `items` and no workspace, as a delete of it in the back office
  is refused. `force: true` from an administrator removes it anyway; from anyone
  else it is ignored.
- **Applied at once,** as a type saved in the back office is, not held for
  approval as a Settings upload is. The version is raised as far as the change
  needs, and `version` is the one after it. A sync that refuses puts the files
  back. A site whose schema changes only with a deploy answers 409
  `not-writable`.
- **`dryRun`** checks it and answers the version it would have, changing
  nothing.
- **The audit log** records a `Save` of the schema, naming each file written and
  removed.

## Member types and workflows (`member-type-edits`, `workflow-edits`, optional)

They belong to the whole site, so no push, pull or change brings them (story 1222). An administrator sets
them here (story 1256); `crombolo types … --profile` and `crombolo workflows … --profile` do.

| | |
| --- | --- |
| `GET <api>/environments/{id}/definitions` | `{ version, files }`: every definition by its path in the site, `schema/…` and `components/…`, for one of them to be read and edited with what it names |
| `GET <api>/environments/{id}/definitions/workflows` | `{ waiting, stages }`: how many requests wait on each workflow by its alias, and each stage nobody could approve |
| `POST <api>/environments/{id}/definitions/edits` `{ edits, base?, accept?, retire?, dryRun? }` | writes and removes those named; answers `{ changed, action?, version, findings, lost, withdraws }` |

- **An administrator, signed in as themselves:** anyone else, CI, an API client and a tool acting for a
  person included, is 403 `needs-administrator`. Reading needs `read`, changing `content`.
- **Only `schema/member-types/…` and `components/workflows/…`:** another path is 400, named in `items`.
- **`base`, `accept`, `retire` and `dryRun`** are those of `schema/edits`, by the paths above.
- **A workflow that names a user group the site lacks** is 409 `unknown-group`.
- **`withdraws`** names each workflow that goes, with how many requests waiting on it are withdrawn.
- **At once,** and in the audit log. A site where `schemaWritable` is false is 409 `not-writable`; one whose files are
  behind its definitions, 409 `files-behind` or `server-behind`.

## Workspaces (`workspace-publish`, optional)

A host publishes a workspace for a person (story 380), where workspaces are on and the
level is `content`:

| | |
| --- | --- |
| `GET <api>/environments/{id}/workspaces/{key}/publish` | what the publish would do: `{ pages, pending, conflicts, findings, files, mayPublish, refusals }`; each page says `publish`, `unpublish`, `stays` or `scheduled` (story 793). `files.items` is each change to the types and files, `{ id, kind, class, subject, accept, says }`; one that takes something from items has `pages`, `livePages`, `media`, `members`, `libraryItems` and `liveLibraryItems` as well, absent where not counted (story 832). One that renames or removes a field of a form with entries, or its type, has `entries` (story 1244) |
| `POST <api>/environments/{id}/workspaces/{key}/publish` `{ accept?, rehearse? }` | publishes it, all or nothing: `{ published, forApproval, done, rehearsed, nothingToDo? }` |

- **By the same rules as the back office's** (story 650): the person must own or be a
  member of the workspace, or be an administrator (otherwise 404); a staged change needs
  *Apply changes* as well; and they must hold what making each change directly needs
  (403 `forbidden`, naming each in `items`), as [permissions](permissions.md) lists it.
- **A conflict, a pending change that cannot go, or a finding not accepted** is 409
  `conflict`, each named in `items`; nothing is written. `accept` names findings by id.
- **A publish that changed nothing** (story 782, from 0.110.0) is 200 with `nothingToDo: true`, there
  only then. `published` counts pages alone, so it is empty for a workspace of files alone too.
- **One change put back** (story 677): `DELETE <api>/environments/{id}/workspaces/{key}/changes`
  `{ page | path }`, the back office's route ([workspaces](workspaces.md#putting-one-change-back-story-677)),
  at level `content`; `crombolo workspace undo` sends it. A refusal is `forbidden` (403),
  `conflict` (409) or `refused`, with the site's sentence as its title.
- **Temporary records** (story 734): `GET <api>/environments/{id}/workspaces/{key}/records`
  (`?kind=member|page`) and `DELETE` there, the back office's routes
  ([workspaces](workspaces.md#temporary-records-story-734)), at level `content`, for the
  person the profile signs in as; `crombolo workspace records` sends them.
- **One change copied to another workspace** (story 678):
  `POST <api>/environments/{id}/workspaces/{key}/changes/copy` `{ to, page | path, move,
  check, confirm }`, the back office's route ([workspaces](workspaces.md#copying-a-change-to-another-workspace-story-678)),
  at level `content`; `crombolo workspace copy` sends it, first with `check`. One that would
  bring something along or replace a change there, sent without `confirm`, is `conflict` (409),
  its title the question and each thing in `items`.
- **Main's changes brought into one item** (story 679): `GET <api>/environments/{id}/workspaces/{key}/changes/diff?page=|path=`
  says what differs and what both changed (`clashes`), and
  `POST <api>/environments/{id}/workspaces/{key}/changes/update` `{ page | path, answers?, keep?, against? }`
  brings them in, the back office's routes ([workspaces](workspaces.md#bringing-mains-changes-into-one-item-story-679)),
  at level `content`; `crombolo workspace update` sends them. A clash left unanswered is
  `conflict` (409), its title saying so and each clash in `items`.
- **Sent for approval** (story 664): `POST <api>/environments/{id}/workspaces/{key}/send`
  `{ note?, at?, hold?, accept?, check? }` sends it as one request, 201 with the request (as
  [page approvals](#a-workspace-sent-for-approval-workspace-approvals-story-664) answer it);
  with `check: true` (story 665) nothing is sent: every check sending makes is made, refused
  the same way, and 200 answers `{ workflows: [{ alias, name }], toAccept, asksSender }`, the workflows it would go to and what it takes away;
  `POST …/workspaces/{key}/withdraw` takes it back, its sender only; `GET …/workspaces/{key}/request`
  is `{ request, past }`. Only someone working in it sends it. The publish is rehearsed first,
  as at the last approval, needing no Publish or Unpublish where a covering workflow approves
  them ([permissions](permissions.md#sending-a-workspace-for-approval-story-665)): what the person may not change is 403,
  a conflict 409, each in `items` (story 842: what it takes away only where the sender is asked);
  one no workflow covers is 409, to
  publish instead. `at` (ISO) is when what it publishes goes live. While it waits every route
  changing the workspace is 409 `conflict`, *Waiting for approval, so it can't be changed.*; the
  workspace's `sent` is `true`. `crombolo workspace send|withdraw` send them.
- **A workspace a workflow covers is not published** (story 664): `POST …/workspaces/{key}/publish`
  and `POST …/workspaces/publish` are 409, *A workflow covers this workspace: send it for
  approval.*; the preview's and the view's `covered` is `true` and `mayPublish` `false`.
- **A workspace, as the remote's `workspaces` routes answer it,** is the back office's
  view ([workspaces](workspaces.md#over-http)), with `conflicted` and
  `conflicts`, what it was last found in conflict over (story 407). An administrator reads
  one they are not in with `includePrivate=true`, as in the back office (story 401).

## Releases (`releases`, optional)

A host puts workspaces together and publishes them as one (story 790), at level `content`:
`<api>/environments/{id}/releases` and what is below it are the back office's own routes, for the person
([workspaces](workspaces.md#releases-story-790) lists them), and answer the same.

- **Making, renaming, deleting, publishing, scheduling and unscheduling one** needs *Releases* there, or is `forbidden`
  (403, story 856). `mayMake` in the list says whether the person has it; a site before 0.114.0 leaves it out, and asks for
  *Site* alone.
- **A refusal** is `forbidden` (403), `conflict` (409) or `refused`, each thing in the way in `items`. A conflict between
  its workspaces is under `conflicts`, and a workspace's own time that would go under `times`.
- **A release that is not ready** is 409 `conflict`, saying what it waits for; nothing is written.
- **Someone who may not open a workspace in it** is given its `owner`, `changes` and `state`, with no `key` or `name`.
- `Crombolo-Accept: scheduled`, or `accept`, goes ahead with a release in the way of a scheduled workspace.
- **What is scheduled** (story 791): `GET coming-up` answers `{ items }`, releases and the workspaces scheduled on their own in one order,
  `GET stuck` `{ total }`, and `GET published?skip=&take=` `{ total, items }`. Each item has a `kind`, `release` or `workspace`. A
  workspace the person may not open has its `owner` and no `key` or `name`, and a `reason` of null.

## Names from before 0.111

Publishing a workspace was called merging it until 0.111.0 (story `794`). A site that lists
`workspace-publish` among its capabilities answers the names in this document; one that lists
`workspace-merge`, or neither, answers the ones before. A client tells from discovery, before it
writes. A renamed route answers `410` at its old path, to everyone who may ask the new one, with the
new path in `message`, and does nothing. `?merge=true` or `merge` on an import is `400`, code
`renamed`.

**A change still passes between a site on 0.110.0 and one on 0.111.0,** both ways, as nothing in it
was renamed: a bundle's `change.json` says `kind: "merge"` for a workspace's change, as it always
has, and its routes (`changes`, `changes/{id}/bundle`, `changes/held`, `workspaces/{key}/link`,
`exchange`, `sync`) keep their paths.

- **`crombolo` of 0.111 asking a site from before it** reads that site's names and shows the new
  ones. What publishes a workspace there, as `workspace publish` does, is refused before
  anything is sent, saying which site to upgrade.
- **`crombolo` of 0.110 asking a site of 0.111** is answered `410` or `400` for the same, with
  nothing written. Its other commands work, showing a workspace's state in the new words.
- **One old name is still answered:** `GET changes?take=500`, with nothing else in the query, says
  `merge` for a workspace's change. That is exactly what `workspace pull --from` and `workspace open
  --from` of 0.110 and before ask, and they bring only changes of that kind: told
  `published-workspace` they would bring nothing and say so. Ask with a `skip`, or another `take`,
  for the name of now. It goes at 1.0.

## Changes (`changes`, optional)

A change moves from one copy of a site to another (story 383), where workspaces are on.
Taking one is a pull (level `read`, `Crombolo.Remote.Pull`); staging or applying one
needs level `content` and `Crombolo.Remote.ApplyChanges`, and `Crombolo.Remote.InstallCode`
too when it carries code (403 `forbidden`, with the files in `items`). `may.applyChanges`
in the environment's listing says whether the caller may.

**What a change's files may be (story 481).** Each `files[].path` names one place: parts
joined by `/`, none empty, `.` or `..`, no backslash. It is a template (`components/`,
`.tsx` or `.ts`), a stylesheet (`stylesheets/`, `.css`), a script (`scripts/`, `.js`), a
file the site reads as it starts (`site/`: `package.json`, the lock file,
`crombolo.config.ts`, and `routes/`, `jobs/`, `middleware/` or `handlers/`), a definition
in `schema/` where the layout has a place for it (story 505), so
never a value migration, or the dictionary. A change is format 2; one of format 1,
whose pages carried their template, is refused with 400 `not-a-change`, naming 0.92. Any other path refuses the whole change with 400 `not-a-change`, naming it;
no file is skipped.

**Which of them are code.** A file under `components/`, a type's `.type.ts` beside its
template included (story 505); a file under `site/`; a stylesheet with an
`@plugin` or `@config` line, since the stylesheet compiler imports the module it names;
and a file that such a line names, in the site's stylesheets or the change's own. An
ordinary stylesheet or script is not.

**A user group's definition (story 482).** A change carrying a file in
`schema/user-groups/` that is new here, or differs from the one here, is taken only from
an administrator signed in as themselves, with their own sign-in or their command-line
token; never from CI, an API client or an exchanged sign-in, whatever they hold. It is
refused before anything is staged, as a change the site cannot take is (409, `refused`,
its `conflicts` naming the files). The same holds for `schema/edits` and for a bundle
(403 `groups-need-administrator`, the files in `items`). A file the same as the site's,
and a file removed, are no change to a group. A whole-site push is as it was: it needs
`InstallCode`.

| | |
| --- | --- |
| `GET <api>/environments/{id}/changes` `?skip&take` | the site's changes, newest first: `{ total, items }`, each with its `id` and the `key` it travels with, its `state`, and its `workspace` where the reader may open it. `&state=open`, `scheduled` or `not-published`, offered as `change-states`, lists those not published yet that the reader may open ([changes](changes.md#from-begun-to-reverted-story-1147)) |
| `GET <api>/environments/{id}/changes/held?keys=a,b` | which of those changes the site holds, made or applied here: `{ held }`. From 0.118.0, where a published revert took any of them back here, `undone` too: each `{ key, name, undoneBy: { id, name }, says }` (story 1119) |
| `GET <api>/environments/{id}/changes/{id}/bundle` | one change as a change bundle, a gzipped package, its SHA-256 in `Crombolo-Sha256`. 409 `bundle-before-files` for a bundle applied before the files it wrote were recorded; 409 `undo-not-finished` for a revert still being finished (story 1082); 409 `import-not-finished` for an import still being finished (story 1322); 413 `change-too-large` for one larger than the upload limit; 403 `forbidden` to someone who may not open all it holds, the names in `items` (story 908). Its `change.json` may list `leftOut`: paths a site file wrote that the change does not carry, which a site staging it returns among its `notes` (story 492). It may list `foldersBinned` and `foldersRestored`, the Library folders it put in the recycle bin or took out of it (`key`, `kind`, `name`, `parentKey`); one that stays, as something else is in it, is named in `notes` (story 1078) |
| `GET <api>/environments/{id}/workspaces/{key}/change` | an open workspace as the change its publish will be, with the workspace's key; to someone in it or an administrator, and 404 to anyone else (story 660). 403 `forbidden` to a member who may not open all it holds, the names in `items` (story 902). With `linked=true`, for the workspace it is linked to (story 730) |
| `GET <api>/environments/{id}/changes/since?at=` | everything edited, moved, deleted or restored since `at` (ISO), as one change. `places: true` in it says that it holds the moves and deletions, or names them in `leftOut` (story 986); a release before 0.117.0 sends neither, and a site that receives such a change says so in `notes`. `before` says the languages live at `at`, and `leftOut` names an item whose languages then can't be told (story 1216). 403 `forbidden` to someone who may not open all of them, where they are or where they were, the names in `items` (story 908) |
| `POST <api>/environments/{id}/changes/check` `{ since?, all? }` | checks what the site shares since a change, or as a whole: `{ ok, since, upTo, changes, pages, failures, notChecked }` (story 406, [changes](changes.md#main-checked-since-a-change-story-406)), `notChecked` a list of `{ kind, item, why, says }` since 0.78.0 (story 418); needs Pull |
| `PUT <api>/environments/{id}/changes` `?accept=` | applies the change in the body (`Crombolo-Sha256` required): `{ ok, skipped, changeId, nothingToDo? }`, or 409 `{ conflicts, workspace }`; `nothingToDo: true` when it changed nothing here (story 782). A member type or a workflow it carries is left out, its path in `leftOut` and why in `notes` (story 1204) |
| `PUT <api>/environments/{id}/changes?check=true` | what applying it would do, staged and set aside again: `{ name, skipped, conflicts, pages, files, notes?, waiting? }`, `name` what the workspace staging it opens is called (story 729), or 409 `{ skipped, conflicts, refused: true, nameTaken? }` when it is refused before anything is staged, `nameTaken` naming the open workspace that already has its name |
| `PUT <api>/environments/{id}/changes?stage=true` `&into=` `&editable=true` `&visibility=editors` | stages it, in a new workspace or `into` a staged one: `{ workspace, name, skipped, conflicts, actions, notes?, waiting? }`; a new workspace is named as the change is, a pushed workspace's by the workspace's name, and a name an open workspace there has, whatever its case, is 409 `refused: true` with `nameTaken`, nothing staged (story 729); with `editable=true` it lands open to work in rather than locked, under the route's own rights (stories 386, 729); `actions` its action modules as the check lists them (story 723), or 409 with `refused: true` when it is refused before anything is staged, `notes` naming what is staged as it comes but should be known, such as a group a page's rule names that the site lacks (story 460) or a page only members see where the change was made, which the change does not say (story 604), `waiting` each extension version it waits for this site to run (story 462); with `visibility=editors`, shown to the site's editors to read before it is applied (story 416); `into` stages over the changes staged there before, skipping one already staged (story 421), into a staged workspace the person is in, and 404 for any other (story 658). A change that holds only member types or workflows is taken as done: `{ workspace: null, nothingToDo: true, leftOut, notes }`, and with `check=true` `nothingToDo: true` too; one that holds others beside them is staged without them, their paths in `leftOut` (story 1204) |
| `POST <api>/environments/{id}/workspaces/{key}/send-back` | rejects a staged workspace and answers this site's changes behind its conflicts as one change bundle, naming them in `includes` (story 458, [changes](changes.md#a-conflict-sent-back-story-458)); 409 `conflict` when there is nothing to send back. Needs level `content`, as the workspace routes do |
| `PUT <api>/environments/{id}/changes/expected` `{ bundle }` | declares the import of a bundle, by its id, before the restart onto its files (story 690, [changes](changes.md#the-sites-files-listed-by-hash-story-493)): `{ id, bundle }`, `id` the run each start-up files what it finds into until the import fills it. The same bundle again answers the same run; another ends the one expected before. 400 `bundle-required` without one. Level `all` and `Crombolo.Remote.ApplyTypes` (403 `forbidden`) |
| `DELETE <api>/environments/{id}/changes/expected` | the import expected is not coming: `{ cancelled }`, the run ended or null; what start-ups filed into it is a change made outside the back office. As `PUT` |
| `PUT <api>/environments/{id}/changes/from-site` `?source=&into=&base=&prune=&keep-edits=&check=` | stages a site bundle as a change, measured from the source's last publish (story 399, [changes](changes.md#a-site-bundle-staged-as-a-change-story-399)): `{ workspace, skipped, conflicts, pages, files, actions, leftOut, memberTypes, notes? }`; `memberTypes` names the member types it carries, which are left out (story 680). With `keep-edits=true` (capability `staging-keeps-edits`, story 834, [changes](changes.md#keeping-edits-as-a-source-is-staged-again-story-834)) it is merged into the open workspace `into` names, and the answer adds `opened` and `kept: [{ kind, key, name }]`; or 409 `{ workspace: null, refused: true, conflicts }`, nothing staged, each conflict naming its `page` and `field` or its `file`. A site without the capability ignores `keep-edits` and replaces the workspace, so look for it before sending |

### A change's public files (story 1221)

A change that holds public files is format 4, and says of each only its path, SHA-256 and size. The bytes go before it. A change with none is format 2 or 3 as it was, so a
site of 0.117 goes on taking those.

| | |
| --- | --- |
| `POST <api>/environments/{id}/changes/files/lacking` `{ files: [{ path, sha256, size }] }` | `{ lacking: [sha256] }`: those to send. One the site serves already, under any name, is kept from then on and isn't lacking. 413 `too-large` where one, or all together, are over the limit |
| `PUT <api>/environments/{id}/changes/files/{sha256}` | the bytes, streamed. 400 `hash-mismatch` where they are others, keeping nothing; 413 `too-large` |
| `GET <api>/environments/{id}/changes/files/{sha256}` `?change=<id>` or `?workspace=<key>` | the bytes of a file that change or workspace holds; 400 `change-required` with neither, 404 where it holds none |

- **Files of the site's code that aren't text** (story `1259`) go the same way: a change with one is format 4, `lacking` and `files-missing` name them by `site/<path>`, and its text in `change.json` is the line that
  names its bytes. One the site has only in its folder, in no change yet, is sent.
- **Who:** sending asks what `PUT changes?stage=true` does (level `content`, `Crombolo.Remote.ApplyChanges`), before any of the body is read. Fetching asks what taking that change or workspace does,
  so a hash alone gives nobody a file.
- **The same three are at the Management API,** under `<backoffice>/crombolo/api/changes/files/…`, with a sign-in token.
- **`PUT changes`** answers 409 `files-missing` where bytes aren't there yet, and stages nothing. `?check=true` needs none of them. What was sent and never used goes after a day.
- **Any server of a site** takes any of these requests: the bytes are in the media store as soon as they are answered for.
- **A file that carries itself:** `?files=true` on `changes/{id}/bundle`, `changes/since` and `workspaces/{key}/change` puts the bytes in the package as `public/<sha256>`, each checked as it is taken.
  `crombolo changes send-back` writes such a file.
- **Between releases.** The sender looks for `change-public-files` first: without it, `crombolo` sends nothing and ends with the code `site-needs-upgrade`, naming the site. Whoever carries
  the change themselves meets the receiver's own refusal: 409 `change-format-newer` from this release on, and from 0.117 and before 400 `not-a-change`, which says there that the change was made by a newer release.

- **A linked workspace** (capability `workspace-links`, story 730,
  [workspaces](workspaces.md#linked-to-its-copy-on-another-site-story-730)). `PUT changes` with
  `stage=true` or `check=true` takes `link`, a JSON object URL-encoded: `{ workspace, name, site:
  { name, address, environment }, to?, revision? }`, the sender's workspace and its site.
  - **Without `to`,** the first: it is staged as any change is, under its own name, and linked.
    A workspace that holds nothing is sent the same way, and opens an empty one linked to it
    (story 732).
  - **With `to`,** the key here of the workspace it is linked to: it is merged into it three ways
    from what the two last agreed. `revision` is the sender's count of their exchanges.
  - **The answer** adds `link: { revision, agreed, toSend, toBring }`, which the sender's site keeps
    with `PUT workspaces/{key}/link`: `toSend` is what the workspace here has that the sender lacks.
    With `check=true` nothing is staged and there is none. What both changed differently is in
    `conflicts` (409) and is settled here.
  - **Refused, staging nothing:** 404 `not-found` for a workspace that is not here, not open or not
    the person's; 409 `not-linked`; 409 `link-moved` when `revision` is not the workspace's here,
    whose link is then read with `workspaces/{key}/link?agreed=true`; 409 `waiting-for-approval` with
    `sentBy: { name, you }`; 400 `bad-link` for one that cannot be read.
  - `GET`, `PUT` and `DELETE workspaces/{key}/link` and `GET workspaces/linked/ended` are the
    workspace routes' own. `GET` says `ended` of a workspace published or discarded here.
- **A page the change published** (story 782, from 0.110.0) says so in `change.json`: `publishes:
  { cultures }` on the page, the languages it published, or null for a page in none. A site on
  0.109.0 ignores it, and publishes such a page only where it was not live before the change.
- **What was live before a change** (story 793, from 0.111.0): a page's `before.live` in
  `change.json` lists the languages live before it, and `newerDraft: true` says the page has a newer
  draft at its source, which is left there: `after` is what is live. A page not live at its source is
  staged as one that arrives down. A change from an earlier release is read as before; one that says
  a page was live before "as now" leaves a page that is down here down, and names it.
- **How else a site may have the page** (story 1075, from 0.117.0): `foundAs`, a list of states as `before` is. A field that is as one of them says, is as the change found it. Without it only `before` is asked, as before.
- **The draft a revert leaves beside what it makes live** (story 1076, from 0.117.0): `draftAfter` on the page, a state as `after` is, with `newerDraft: true`. `after` is what is live. The publish view's `refusals` holds a draft that the person may not save, and its `notes` name each.
- **Who may see a page the change also takes away** (story 1077, from 0.117.0): `rules: [{ page, before, after }]` in `change.json`,
  beside its pages. A page the change makes or restores has its rule as `after.access`. An earlier release sends neither, and ignores `rules`.
  Any other page it leaves has `rule`, null for everyone, for a site that has to make it. A page or blueprint that isn't here and has neither is a conflict, and isn't made. `rules` is taken only for a page that is deleted here too.
  The stage and `check` answers list them: `rules: [{ key, name, open }]`, `open` where the page is for everyone since. A name the caller may not see is *A page you can’t open*.
- **A body that does not match its hash,** or is not a whole change bundle, is 400.
- **A slow answer** (stories 607, 1237): a request sends nothing until it is done, which for a large change
  takes minutes. The site waits up to an hour with it, once it knows who asks; what is between may not. A caller
  whose connection closes first cannot tell whether a staging or a publish finished: it goes on at
  the site, so look at `workspaces` or `changes` before sending it again.
- **An extension's version** (story 462, [changes](changes.md#an-extensions-version-story-462)):
  a change naming an extension at a version newer than this site's is staged and waits,
  listed in `waiting` (`{ change, item, says }`, "Made with Shop 2.1.0; this site has
  2.0.0. Upgrade Shop to apply it."); its workspace's publish (`workspaces/{key}/publish`) is
  409 with the same words until the site runs that version, and its publish view says so in
  `waiting`. A one-step apply is 409 with the same words in `conflicts`, staging nothing.
  One naming a version older than this site's, or an extension not installed here, or
  touching an item only this site's extension owns, is refused before anything is staged.
- **Definitions that do not hold together here** (story 550, [changes](changes.md#between-sites)):
  a change whose definitions the site's sync refuses, once staged into its workspace, is
  409 with `refused: true`, staged, checked, applied or from a site, and nothing of it
  stays. Each problem is a conflict `{ change, item, says, file, path, message }`, `item`
  its file and `says` `<path>: <message>`.
- **A change sent back** (`kind: "send-back"`, story 458) is staged into a workspace of its
  own, opened to work in: `into` is refused (409 `sent-back`), and applied, it publishes only
  when nothing in it conflicts.
- **A refused apply changes nothing** and answers the workspace holding the change,
  staged and locked (story 457): it is applied by its publish, rejected by its discard, or
  opened to work in (`POST workspaces/{key}/editable`) and settled there. A staged workspace is applied by its publish
  (`workspaces/{key}/publish`), several staged into one together. A change already held
  is skipped and named in `skipped`.

## Restarting (`restart`, optional)

`POST <api>/environments/{id}/restart` asks for a new server, and answers once
it is serving or has failed (story 241). In the reference server, the
`crombolo start` that supervises the site starts the new server beside the old
one, so a restart is not an outage ([`operations.md`](operations.md),
"Restarting"). Code installed since the site started runs once it has
restarted.

- **Who:** the site's level must be `all` (403 `access-level`). A person must
  be an administrator, and CI's trust rule must hold
  `Crombolo.Remote.InstallCode` (403 `forbidden`).
- **The answer:** 200 `{ "restarted": true }`. A new server that failed to
  start answers 502 `restart-failed`, with why in `detail`, and the old server
  is still serving.
- **A site with no room for two servers** (1 GB or less, story 718) answers 202
  `{ "restarted": false, "restarting": "<when>" }`, finishes what it has in hand and stops, and
  the new server starts in its place. `GET <api>/environments/{id}/restart` answers
  `{ "last": { "at", "ok", "reason" } | null }`, to the same people: ask until a server answers with
  an `at` no earlier than `restarting`. None answers while the site is down.
- **A site nothing supervises** answers 409 `not-supervised`, and does not offer
  the capability.
- **The audit log** records `RemoteRestart`, or `RemoteRestartFailed` with the
  reason.

## Errors

| Status | `code` | |
| --- | --- | --- |
| 400 | `passphrase-required`, `hash-required`, `hash-mismatch`, `body-required`, `bad-key`, `too-many`, `bad-query`, `bad-request`, `invalid` | the request is wrong; `invalid`, a member that does not validate |
| 401 | `sign-in-required` | no token, or a lapsed one |
| 403 | `forbidden`, `forbidden-protected`, `forbidden-structure`, `forbidden-code`, `groups-need-administrator`, `own-push`, `needs-person`, `ci-cannot-change-people`, `ci-cannot-manage-jobs` | the person may not; `needs-person`, `ci-cannot-change-people` and `ci-cannot-manage-jobs`, CI may not |
| 403 | `signature-refused` | the site does not take the bundle: unsigned where it requires a signature, from a source it does not list, or a signature that does not check out (story 060) |
| 403 | `access-level` | the site does not take that, at its `CROMBOLO_REMOTE_ACCESS` |
| 403 | `workflow-covers-pages` | a sign-in through a provider pushing a whole site, or applying a bundle with `publish` (a dry run too), while a workflow covers pages (stories 367, 488) |
| 404 | `not-found`, `no-such-environment`, `not-enabled` | |
| 409 | `not-waiting`, `approval-expired` | the job is not in a state for that |
| 409 | `place-gone`, `needs-approval` | a restore needs a `target`; a publish needs an approval |
| 409 | `conflict` | an e-mail, login or group name taken, a group a page names removed unconfirmed, a job prefix naming two, or a retry of a job that has not failed |
| 409 | `not-supervised` | nothing on the site can restart it |
| 409 | `installs-elsewhere`, `grant-mismatch` | the site installs no code while it runs; the grant is not what the bundle asks for |
| 410 | `gone` | the download has expired |
| 409 | `files-missing` | a change names public files whose bytes the site hasn't got; their paths in `items` (story 1221) |
| 409 | `change-format-newer` | the change was made by a newer release: send it again once this site is upgraded (story 1221) |
| 413 | `too-large` | over the remote's upload limit |
| 502 | `restart-failed` | the new server did not start; the old one is serving |
| 503 | `approvals-unavailable` | the remote cannot hold a push for approval |
| 503 | `server-behind` | the site is being upgraded, so nothing was changed: try again shortly (story 860). With `restart: true`, the server that answered takes nothing until it is restarted (story 1109) |
| 503 | `editing-paused` | editing is paused, so nothing was changed; the pause's reason in `detail` (story 860) |

## The reference server

Off by default:

| Setting | |
| --- | --- |
| `remote.access` / `CROMBOLO_REMOTE_ACCESS` | what the site takes from elsewhere: `off` (the default), `read`, `content` or `all`, below |
| `remote.environment` / `CROMBOLO_REMOTE_ENVIRONMENT` | this server's environment, default `production` |
| `remote.protected` / `CROMBOLO_REMOTE_PROTECTED` | default true |
| `remote.approvals` / `CROMBOLO_REMOTE_APPROVALS` | protected pushes wait for approval; needs `CROMBOLO_SECRET_KEY` |
| `remote.maxUploadBytes` / `CROMBOLO_REMOTE_MAX_UPLOAD_GB` | default 8 GB, a fraction such as `0.5` taken, for pushes, media uploads and changes (`changes`, `changes/from-site`, here and at the Management API, which takes them wherever workspaces are on: story 422) only |

**Access levels** (story 167). Each level takes everything the one before it
does:

| `CROMBOLO_REMOTE_ACCESS` | The site takes |
| --- | --- |
| `off` | nothing: the protocol answers 404 `not-enabled`, but for a person's exchange through a provider that opts in |
| `read` | pulls |
| `content` | also bundles of content and media, applied and reverted |
| `all` | also whole-site pushes, and bundles that change content types, views, styles or code |

A request the level does not allow is refused with 403 `access-level`, naming
the level it needs. `CROMBOLO_REMOTE_ENABLED`, the switch this replaced, now
stops the site starting, naming `CROMBOLO_REMOTE_ACCESS` instead.

**Permissions.** Each is a user group permission under "Moving whole sites":

| Permission | |
| --- | --- |
| `Crombolo.Remote.Pull` | pull, either copy; export a members file (story 478) |
| `Crombolo.Remote.ImportMembers` | import a members file, and list and revert its runs (story 477) |
| `Crombolo.Remote.Push` | push, and apply or revert a bundle of content |
| `Crombolo.Remote.PushProtected` | push to, and approve pushes to, a protected environment |
| `Crombolo.Remote.ApplyTypes` | "Change a site's structure": a whole-site push, and a bundle that changes content types, stylesheets, scripts or code |
| `Crombolo.Remote.InstallCode` | "Install code on this site": installing a bundle, a bundle whose code, migrations or templates change the site's files (stories 241, 336), and a whole-site push |

A whole-site push and a structural bundle need `ApplyTypes` as well as
`Push`, and `PushProtected` too on a protected environment. A whole-site push
also needs `InstallCode` (story 336): it replaces the site's templates, which
are code, and what it will change is not known until it is uploaded. A bundle of content
alone needs `Push`, and `PushProtected` where the environment is protected.
Administrators have the first five. `InstallCode` is held only where a group
names it, administrators included, and no group has it until someone gives it.

**How it runs:**
- **Where jobs live.** A job runs on the node that took it. Its state is in
  `remote_job` and its file in the media store under `.remote/`, so any node
  in a cluster answers a poll or a download.
- **Clean-up.** Files go an hour after a job finishes, and rows a day after
  that.
- **Upload size.** Only the push and media upload routes take bodies beyond
  `maxRequestBodyBytes`; every other route keeps that limit.
- **Audit.** Every pull, push and approval decision is written to the audit
  log.

## The CLI (stories 108, 352)

`crombolo profile`, `remote trust`, `remote job`, `login`, `logout`, `whoami`,
`pull`, `push` and `media fetch` are this protocol's reference client
(`packages/cli/src/remote/`, `packages/cli/src/profiles/`).

- **Profiles** name the sites a person reaches, in `~/.crombolo/profiles`
  (`CROMBOLO_PROFILES_FILE` puts it elsewhere), a file of their own with a
  `[name]` section per profile and `key = "value"` lines under it: a hosted site's
  `url`, with an optional `environment`, or a site folder's `path`, absolute or from
  `~`. A key it doesn't know, a bad name or a line that does not read is refused,
  naming the line. `profile add` and `profile remove` rewrite only the section they
  are about, so the person's comments and order
  stay.
- **Which site a command acts on:** `--profile`, then `CROMBOLO_PROFILE`, then
  `CROMBOLO_PROFILE_URL` with `CROMBOLO_PROFILE_ENVIRONMENT`, then the `default` profile. The
  default is used only by a command that always acts on a hosted site
  (`site deploy`, `remote trust`, `remote job`) and for the side of `push` or
  `pull` that defaults to it. A command that can act on this folder's site
  acts on it unless one of the first three says otherwise, so nobody publishes
  to production by forgetting where they are. With nothing chosen and no
  `default`, a hosted-only command is refused, listing the profiles there are.
- **A folder profile** on a single-site command runs the command as it would
  run in that folder, with the settings in that folder's `.env` and none of this
  folder's (story 1264). What the shell itself sets holds for both, but for what only
  one site can have: `CROMBOLO_DB`, `CROMBOLO_POSTGRES_URL`, `DATABASE_URL`,
  `CROMBOLO_SQLITE_FILE` and `CROMBOLO_SECRET_KEY`. Those are for the site
  whose folder, or a folder inside it, the command is run in; another site uses its own
  `.env`. Run in a folder that is in no site, as a deploy script may be, the command uses
  them for the site it names. Where it names two site folders there, each one's `.env` wins
  and the shell's fills in what it doesn't say. A hosted-only command refuses one.
- **`push` and `pull`** copy one site over another, `--from` and `--to`, each a
  profile and either a folder or hosted. `push` defaults `--from` to this
  folder's site and `--to` to the default; `pull` the other way round. Folder
  to folder is an export applied here, checked and backed up, refused where the two
  keep their content in one database; folder and
  hosted is a push or a pull as above; hosted to hosted is a pull into a
  temporary folder, then a push from it, everything passing through this
  machine. The receiving site's own rules hold either way.
- **Sign-ins** are in the keychain, through `Bun.secrets`, keyed by the API's
  origin and refreshed as they run out, so two profiles for one site share a
  sign-in. A machine whose keychain can't be reached keeps them in
  `~/.crombolo/credentials` instead, JSON by origin, readable only by its owner,
  and `crombolo login` says which it used. `CROMBOLO_CREDENTIALS=keychain|file`
  chooses one. A sign-in is never in the profiles file.
- **A CI job** names its site with `CROMBOLO_PROFILE_URL` (and `CROMBOLO_PROFILE_ENVIRONMENT`)
  alongside its other settings, and signs in with its identity token, as above.
- **An address that answers as another host (story 484)**, such as `example.com`
  redirecting to `www.example.com`, is confirmed once and then kept. At a terminal the
  command shows both hosts and asks; a yes is saved in the profile as `answers-as`, and
  from then on only that host is asked and taken. With nobody to ask (CI, a script) the
  command stops, names the host, and prints what saves it:
  `crombolo profile add <name> <url> --answers-as <host> --force`, or for
  `CROMBOLO_PROFILE_URL` the address to set instead. A profile that already has
  `answers-as` is taken without asking. A host other than the one saved is refused, not
  offered again: change the profile to move it. The discovery document is still read at
  the profile's own address (story 561), following a redirect only to the saved host:
  a host serving many sites' remotes answers there with that site's addresses, all on it.
- **A checkout and a hosted site's schema** (story 374): `types check --against`
  lists where they differ, `types export --from` mirrors the site's definitions
  into `schema/`, and the type commands' `--to` changes the files and then the
  site, as described in [schema-as-code](schema-as-code.md).
- **Passphrases:** each pull and push seals its file with a passphrase made
  for that transfer alone.
- **A lazily pulled site** reads media through from the remote it came from,
  with `.crombolo/remote-media.json` saying which remote, under the same
  sign-in the CLI keeps.

## Conformance

```bash
bunx crombolo-remote-conformance https://example.com --token <token> [--environment <id>] [--push]
```

The suite is read-only unless `--push` is given. It covers:
- discovery and the device endpoint;
- the API's refusals;
- environments;
- a pull to completion, checked against its stated hash;
- media links, when offered;
- an audit page, oldest first, when offered;
- an unknown page's history and version, and the recycle bin, when offered;
- members and member groups listed and an unknown member not found, and a page's
  access read back, when offered;
- background jobs listed, and a retry of an unknown job and of one that has not
  failed refused, when offered and the token may;
- a drop of an unknown job, and of one that is done, refused, when `background-job-drops` is
  offered and the token may: it drops none that waits;
- every form's entries listed, one read, and an unknown one not found, when
  `form-entry-reads` is offered;
- media listed and one shown with what uses it, an unknown item not found, and its
  name changed and changed back; files listed and one given, one already held not given
  again, and an import asked about with nothing made, when `media-transfer` is offered; an item's access read and a change it cannot read
  refused; and a page shown, when offered and the token may;
- a level of the published tree, paged, a page as published, an unknown one not found
  and a POST refused, when `published-items` is offered and the token may;
- a refused tampered push;
- with `--push`, a full push.

A write to what the site serves may be refused instead of tried: with 403 `access-level` by a site that takes no
changes, or with `covered` or `refused` by one that takes them only from a workspace (story `1119`). The check then
passes on the refusal, and nothing is changed.

The reference server passes it in `tests/remote-conformance.test.ts` on both
database dialects.

[RFC 8628]: https://www.rfc-editor.org/rfc/rfc8628
