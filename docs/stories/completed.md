# Crombolo — completed stories

The index of every story that is done, by epic, as [`README.md`](README.md) lists the
rest. A story's row moves here when the story moves to `05_completed/`. A completed story
is frozen: new scope is a new story, listed in `README.md`.

### Epic A — Foundations

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `001` | Skeleton and contract | must | L | done | — |
| `002` | The backoffice boots | must | M | done | 001 |
| `003` | Auth | must | L | done | 002 |
| `004` | Schema and content types | must | L | done | 003 |
| `005` | The vertical slice | must | L | done | 004 |

### Epic B — Packaging and upgrades

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `010` | Packaging | must | M | done | 005 |
| `011` | Schema as code and the value layer | must | L | done | 010 |
| `012` | Framework migrations, hardened | must | M | done | 011 |
| `013` | Pending elements at runtime | must | M | done | 012 |
| `014` | Check, fix, upgrade | must | L | done | 013 |
| `015` | The upgrade dashboard and the static check | must | M | done | 014 |
| `192` | A site's bundle carries its code | should | M | done | 063, 181 |
| `193` | One manifest for the whole bundle | should | M | done | 192 |
| `195` | A bundle's media directory, with its own manifest | should | M | done | 193 |
| `480` | Crombolo under the Apache licence | should | S | done | — |
| `636` | Servers on an older release step aside during an upgrade | must | M | done | 618 |
| `966` | An upgrade that stops leaves the servers right (0.117.0) | must | M | done | — |
| `1212` | A setting that takes a number refuses what isn’t one (0.118.0) | must | S | done | — |
| `1111` | A command isn’t counted as a server still running (0.118.0) | should | S | done | — |

### Epic C — The backoffice, end to end

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `020` | The document workspace | must | M | done | 005, 015 |
| `021` | The Settings section | must | L | done | 020 |
| `022` | Property editors that need the server | must | L | done | 021 |
| `023` | Media | must | L | done | 022 |
| `024` | Content editing completion | must | L | done | 020 |
| `025` | Variants and localisation | must | M | done | 024 |
| `026` | Users and user groups | must | L | done | 020 |
| `027` | The Library section (elements) | should | M | done | 024 |
| `028` | Approval before publishing | should | L | done | — |
| `029` | Scheduled publishing through approval | could | M | done | 028 |
| `182` | Extensions can dock a panel beside the back office | should | M | done | — |
| `228` | User groups a site declares in files | should | M | done | 028 |
| `229` | A workflow nobody can approve says so | should | S | done | 028 |
| `234` | A Settings landing page of cards | should | L | done | 021, 235 |
| `235` | A fork of Umbraco's back-office client | should | L | done | — |
| `236` | An overview to sign in to, and a guide in the empty site | should | M | done | — |
| `237` | The back office in the mock-up's colours | should | M | done | 236 |
| `238` | Bundles in Settings | should | L | done | 234 |
| `266` | Library elements publish the cultures chosen, and when scheduled | must | S | done | 027 |
| `267` | The Public access dialog shows a page's rules | must | S | done | 024 |
| `268` | Scheduled pages and elements are marked in the tree | should | S | done | 029, 266 |
| `269` | The pages list view searches, sorts and names who edited | should | M | done | 024 |
| `270` | Pickers that ignore a user's start nodes | should | M | done | 022, 026 |
| `271` | The copy dialog does not offer to relate a copy | could | S | done | 046 |
| `276` | The pages list view sorts by its property columns | could | M | done | 269 |
| `345` | The Single Block | should | L | done | — |
| `456` | The block editors behave as Umbraco's | must | L | done | 184, 345 |
| `429` | Users are in Settings | should | M | done | 234, 385 |
| `433` | Service accounts in Settings | should | M | done | 026, 207, 298, 389, 405, 429 |
| `288` | The overview is the home of the back office | should | M | done | — |
| `289` | A second-level menu under Content | should | L | done | 288 |
| `291` | A session ending asks you to sign in, on every screen | should | S | done | — |
| `292` | Plain `.ts` files beside the views | should | M | done | — |
| `293` | One form in every language | should | M | done | — |
| `294` | Dictionary suggestions in the form editor | could | S | done | 293 |
| `295` | Every form word has a box in the form editor | should | S | done | 294 |
| `296` | Admins choose what a group sees under Content | should | L | done | — |
| `297` | Dictionary words as chips, in forms and on pages | should | L | done | 293, 294 |
| `322` | Settings is one grant again | should | M | done | 296 |
| `338` | A user group is set up in levels, not checkboxes | should | XL | done | 302 |
| `385` | Every place under Content has its own permission and address | should | XL | done | 289, 322 |
| `419` | Content is what a workspace holds | should | L | done | 385, 392 |
| `339` | Where a user may work comes only from their groups | could | M | done | 338 |
| `342` | The schema is exported and imported from Settings | should | L | done | — |
| `343` | The content mode is development or production | should | S | done | 337 |
| `466` | Preview controls in a bar at the top | could | S | done | — |
| `471` | The preview bar in black, with green buttons | could | S | done | 466 |
| `545` | A working copy's back office switches to the live site | should | L | done | 389, 444, 461, 542 |
| `546` | The live site's pages and media, read-only, from its working copy | should | L | done | 545 |
| `554` | A site's live-site handlers vouch for the person to the host | should | S | done | 178, 372, 545 |
| `592` | A page's history, compared and rolled back in a tab of its own | should | M | done | — |
| `583` | Editors leave comments on a page | could | M | done | 595 |
| `585` | A page sent for translation | should | L | done | 345, 375 |
| `597` | Blocks from content files survive an edit | must | S | done | 456 |
| `595` | Approvals becomes Inbox | should | M | done | — |
| `599` | A version restored after its type changed | should | L | done | 592 |
| `628` | A page stays live when its type starts varying by language | must | M | done | 599 |
| `629` | Site search has its own settings, and shows how a reload is going | should | M | done | 588, 603 |
| `630` | Data type settings as Umbraco 19 has them | should | L | done | 235 |
| `277` | The back office on Umbraco 19 | should | XL | done | 235, 596, 630 |
| `632` | The Inbox is one list, with filters and the chosen item beside it | should | L | done | 542, 583, 592, 595 |
| `640` | A translation job named without its id | should | S | done | — |
| `600` | Translation through a service, DeepL first | should | M | done | 585 |
| `275` | Crombolo's own back-office screens are accessible | should | L | done | 235 |
| `652` | Leaving a list before it loads raises no error | must | S | done | — |
| `808` | The sunrise sign-in | should | M | done | — |
| `823` | The new logo | should | S | done | — |
| `810` | The approval pages match the sign-in | could | S | done | 808 |
| `809` | Sign in again without a pop-up | should | M | done | 808 |
| `829` | What is shown of the live site stays current | should | S | done | 545 |
| `830` | A host says that this site needs attention | should | S | done | 545 |
| `582` | Click a part of the preview to edit it | should | XL | done | 466, 800, 801, 807 |
| `581` | Media that varies by language | should | XL | done | 277 |
| `844` | The language screens are as they were drawn (0.114.0) | should | S | done | 581 |
| `846` | Media can be rolled back to an earlier file (0.114.0) | should | L | done | 581 |
| `827` | Click to edit on a separate front end (0.114.0) | should | L | done | 582 |
| `847` | The header reads well in High contrast (0.114.0) | should | S | done | — |
| `858` | A notice's link is one to follow (0.115.0) | should | S | done | — |
| `870` | Your profile is a page | should | M | done | — |
| `868` | A person's picture is shown where they are named | should | L | done | 870 |
| `869` | People are mentioned by a handle | should | M | done | 870 |
| `911` | Clearing a schedule publishes nothing (0.116.0) | must | S | done | 874 |
| `915` | Children are sorted by their name in the language asked for (0.116.0) | should | S | done | 911 |
| `1217` | The Inbox asks only for what its reader may see (0.118.0) | should | S | done | — |
| `1332` | The links on Home and on a workspace's approval can be read in Dark (0.118.0) | should | S | done | — |
| `1346` | A banner doesn’t hide the row with Save (0.118.0) | must | S | done | — |
| `1328` | Health Check says when a change's packages aren't installed (0.118.0) | must | S | done | 1285 |

### Epic D — Members and identity

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `030` | Members and member types | must | L | done | 023, 026 |
| `031` | External identity providers | should | L | done | 030 |
| `032` | Two-factor sign-in | should | M | done | — |
| `033` | Entra settings bundle | could | M | done | 031 |
| `034` | An unattended install seeds an API client | should | S | done | 031 |
| `035` | A member created without a password | should | S | done | 031 |
| `196` | Media only the right people can read | should | L | done | 030, 031 |
| `203` | Media member permission defaults | must | M | done | 196 |
| `204` | Public, Private and Custom media access | should | M | done | 203 |
| `205` | Media Public Access with inherited permissions | should | M | done | 204 |
| `191` | Azure AD B2C user flows for members | should | M | done | 031 |
| `432` | Imported members keep their provider sign-in | must | M | done | 031 |
| `282` | A member resets their password | should | M | done | — |
| `305` | An identity provider the config declares can be locked | should | S | done | — |
| `314` | An administrator sees the back office as a group does | should | M | done | — |
| `389` | Users managed from outside the site | should | S | done | 031, 034 |
| `391` | The code setting says what it locks | should | S | done | 343, 385 |
| `444` | A site's members held by another site | should | L | done | 030, 034, 388, 443, 445 |
| `445` | A provisioned member is changed only by what provisioned it | should | S | done | 030, 034, 035 |
| `446` | A site open only to its back-office users | should | M | done | 031, 305 |
| `448` | The command line manages members held by another site | must | M | done | 444 |
| `461` | Members held by another site say when that site can't be reached | should | S | done | 444 |
| `540` | Member types are the site's settings, not a workspace's | should | L | done | — |
| `633` | Member types are in Members | should | S | done | 540 |
| `816` | A page with public access can be deleted | must | S | done | — |
| `914` | An access rule names only groups and members that exist (0.116.0) | must | S | done | 906 |
| `987` | A user group arrives with the places it works in (0.117.0) | should | S | done | — |
| `1068` | An upgrade refused at its last step says so (0.117.0) | must | S | done | 1062 |
| `1069` | An import isn't refused for a type saved beside it (0.117.0) | should | S | done | 1046 |
| `1085` | A branch written as content files stays in its place (0.117.0) | must | S | done | 984 |
| `1067` | Media moved by hand is judged by where it was, too (0.117.0) | should | S | done | 908 |
| `1086` | What a workspace made in something it deleted doesn't stop its publish (0.117.0) | should | S | done | 1054 |
| `1074` | An import of media goes on though a type is saved beside it (0.117.0) | should | S | done | 1069 |
| `1282` | Where another site holds the members, a member is made only of what that site has (0.118.0) | should | M | done | 444 |

### Epic E — Cross-cutting

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `040` | The log viewer | should | M | done | — |
| `041` | References and content-type transfer | should | M | done | — |
| `042` | Redirects and the URL tracker | must | M | done | — |
| `043` | Search over content | must | L | done | — |
| `044` | Webhooks | should | M | done | — |
| `045` | E-mail delivery | must | M | done | — |
| `046` | Relations and relation types | could | S | done | 041 |
| `047` | Diagnostics: health checks, telemetry, profiling and troubleshooting | could | M | done | — |
| `048` | The rest of the contract | could | M | done | — |
| `049` | Light and dark in the back office | should | M | done | — |
| `183` | Find content by its properties | should | M | done | 043 |
| `262` | Telemetry that reaches the tools you already watch | should | L | done | 047 |
| `273` | Search through providers a site can replace | could | L | done | 043, 140 |
| `334` | A Windows developer works through Docker | could | M | done | — |
| `335` | A key vouches for an extension only when the site trusts it | must | M | done | 316, 324 |
| `340` | E-mail is set up in Settings, and takes effect at once | should | M | done | 045 |
| `469` | Structured log lines on the console | should | S | done | — |
| `539` | An upgrade is not refused for a hash it changed itself | must | S | done | — |
| `541` | A workspace opened after a conversion holds only the files there now | must | S | done | 529, 530, 539 |
| `543` | A locked site refuses every write that isn't a change | must | XL | done | 388 |
| `544` | A site's settings and manual redirects travel in a change | must | L | done | 543 |
| `552` | A locked site takes its groups from whoever defines them | must | M | done | 405, 482, 543 |
| `555` | A locked site keeps its webhook files as a change left them | should | S | done | 543 |
| `556` | A live-side address opens on a reload | must | S | done | 545 |
| `557` | A locked site throws away a staged workspace | must | S | done | 543 |
| `588` | Site search filters by type, tag and date | could | L | done | 273 |
| `603` | What visitors search for | should | M | done | — |
| `596` | Site search through Typesense: typos, word forms, synonyms and counts | could | L | done | 588, 603, 629 |
| `602` | Analytics set up in Settings, and shown beside each page, Plausible first | should | L | done | — |
| `625` | Google Analytics | should | M | done | 602 |

### Epic F — Headless

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `050` | The Delivery API | should | L | done | — |
| `051` | An app on another site reads the API | must | S | done | — |
| `052` | Types for every content type | should | M | done | — |
| `053` | An app previews drafts | should | L | done | 051 |
| `054` | One lookup answers a route | should | M | done | — |
| `055` | Search and sharing details reach the app | should | S | done | — |
| `056` | An app renders a form itself | could | M | done | 051 |
| `057` | A CDN can cache the site and the API | should | L | done | — |
| `058` | Translations, menus and site settings reach the app | could | L | done | 141 |
| `216` | Rich text as JSON | should | M | done | — |
| `258` | A page says whether it changed without being rendered | should | M | done | 057, 174 |
| `259` | Lifetimes that suit a shared cache | should | S | done | 057, 258 |
| `260` | Stylesheets and scripts at addresses that change with their content | should | M | done | 057 |
| `347` | Harbourstone as a single-page app | could | L | done | 051, 053, 054, 208, 348 |
| `348` | The Delivery API serves what the site publishes, with no setup | should | S | done | 050, 051 |
| `626` | Analytics on a front end built apart | should | S | done | 602 |
| `712` | The Harbourstone's shop, search and contact pages render on Next.js 15 | must | S | done | 626 |
| `756` | A cart in Next's draft mode checks out to a temporary order | should | S | done | 738 |

### Epic G — Trusting and extending bundles

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `060` | Provenance: where a bundle's code came from | should | L | done | 010 |
| `062` | Tables a bundle owns | should | L | done | 063 |
| `063` | A bundle is an npm package | should | L | done | — |
| `178` | The back office vouches for its user to a host | should | S | done | 063, 177 |
| `181` | A host installs a site's bundles | should | S | done | 063 |
| `186` | Member and public routes for server bundles | should | M | done | 030, 063 |
| `187` | Background and scheduled work for the site and its bundles | should | M | done | 063, 171, 222 |
| `198` | Server bundles create media as the member | should | M | done | 186, 196 |
| `189` | A schema of the site's own | should | L | done | 062, 173, 221 |
| `194` | Installing server code takes an explicit yes | must | S | done | 063, 181 |
| `222` | Bundles ask for permissions | should | L | done | 063, 194 |
| `244` | The provenance check from the host entry | should | S | done | 060 |
| `346` | A granted extension starts without a restart | should | M | done | 311 |
| `372` | The host token names the host's own sign-in | should | S | done | 178, 305, 364 |
| `825` | Every server hears of an extension's changed settings | should | S | done | 310, 346 |
| `824` | The Marketplace installs through the host | should | L | done | 181, 332, 346 |
| `859` | An extension says its site no longer needs attention (0.115.0) | could | S | done | 830 |
| `871` | An extension is installed at a version this site can run | should | M | done | — |
| `872` | The Marketplace lists every extension | must | S | done | — |

### Epic H — Importing a site

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `070` | Import schema, content and views | should | L | done | — |
| `071` | Import members, users, redirects, protected pages and schedules | should | L | done | 070 |
| `278` | A site can be written from the public package | should | S | done | — |
| `279` | The Umbraco importer leaves the CMS | should | M | done | 278 |
| `393` | A bundle's user groups arrive as they were | should | M | done | 071, 385 |
| `836` | A replace takes down what its file has unpublished (0.117.0) | must | S | done | — |

### Epic I — Hardening

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `080` | Install and upgrade flows | should | M | done | 015 |
| `081` | Concurrency and locking under load | should | M | done | — |
| `083` | Audit log | should | M | done | — |
| `085` | A full Postgres parity run | must | M | done | — |
| `086` | Performance of the tree and the published cache | should | M | done | — |
| `087` | A ready-to-run container image | should | M | done | — |
| `088` | A read-only group changes nothing | must | M | done | 023, 026, 027, 028 |
| `200` | Bundle import fixtures close before reset | must | S | done | — |
| `201` | Postgres load and benchmark shards | should | S | done | — |
| `300` | Checking a bundle runs none of its code | must | S | done | — |
| `301` | A webhook reaches only what it should | must | M | done | — |
| `302` | A group's owners decide who is in it | should | M | done | — |
| `304` | Every request a user sets up goes only outside | should | M | done | 301 |
| `306` | A site package says what it is | must | L | done | — |
| `308` | Each permission an extension asks for says why | must | XL | done | — |
| `309` | A grant is what lets an extension run | must | M | done | 308 |
| `310` | A granted extension runs without wiring | must | M | done | 309 |
| `311` | A Deno process per extension | must | XL | done | 310 |
| `312` | An extension's templates render in its own process | must | L | done | 311 |
| `313` | The back office reaches only the origins extensions declared | should | S | done | 308 |
| `318` | The host's origin is in the back office's content security policy | must | S | done | 313 |
| `319` | A host vouches for the site bundles it applies | should | S | done | 316 |
| `316` | A site bundle is applied only from a key you trust | must | M | done | 306 |
| `317` | An administrator sets where a page's search and sharing values come from | should | M | done | — |
| `320` | An extension's back-office code is asked for, built and kept apart | must | L | done | 311, 308 |
| `321` | A host provisions custom-table owners itself | should | M | done | 189, 311 |
| `323` | An extension's screens are described, not shipped | must | XL | done | 311 |
| `324` | The install panel says what you accept at a glance | must | L | done | 308, 320, 325 |
| `325` | An extension acts for the person using it | should | L | done | 309 |
| `326` | An extension installs into a root of its own | should | L | done | 311 |
| `327` | What each extension did | should | L | done | 309, 311, 325 |
| `328` | Removing an extension leaves nothing | should | L | done | 326, 321 |
| `329` | Redirects and Entra describe their screens | must | L | done | 323, 324 |
| `330` | An extension's templates carry no script | must | S | done | 312 |
| `332` | A host installs extensions into their roots | should | M | done | 326 |
| `336` | A bundle's components are installed as code | must | M | done | — |
| `337` | The back office writes templates only where the site allows | should | S | done | — |
| `435` | An extension runs only what was installed, and writes no script into the site | must | L | done | 311, 312, 330 |
| `459` | An extension owns a root of the site, and runs on every node | should | XL | done | 311, 312, 321, 326, 328, 380 |
| `467` | An installed extension's root placed from the command line | should | S | done | 459 |
| `468` | The release before runs on a database an upgrade only added to | should | S | done | — |
| `474` | Deletes and retirements refused with a reason | must | M | done | 434, 439 |
| `481` | A change's files stay where they belong | must | M | done | — |
| `482` | A group's rights arrive only from an administrator | must | M | done | — |
| `483` | A bundle's paths are read one way | must | M | done | — |
| `484` | The command line trusts a remote only for itself | must | M | done | — |
| `485` | A users file is an administrator's, on the command line too | should | S | done | — |
| `486` | A closed site stays closed to an unchecked preview link | should | S | done | — |
| `487` | A cleaned address never leaves the site | should | S | done | — |
| `488` | A bundle applied by a tool never skips a workflow | should | S | done | — |
| `489` | History and versions keep to where a person may work | should | S | done | — |
| `490` | A bundle's media lands only once it is checked | should | M | done | — |
| `491` | The command line checks an address a remote gives it | should | S | done | — |
| `601` | A release is tried against the one before it | should | M | done | — |
| `604` | An imported site's change can be staged on another site | must | M | done | 460, 476, 492 |
| `606` | A change finds the types and pages staged before it | must | M | done | 403, 421, 430 |
| `607` | A large change moves without queries for every page | must | L | done | 381, 492 |
| `608` | Undoing a merge finishes, or changes nothing | must | S | done | 381, 604 |
| `609` | A merge serves its templates at once | must | S | done | 377, 528 |
| `635` | A group limited to a Library folder works in that folder alone | must | M | done | — |
| `621` | A way to report a security flaw | must | S | done | — |
| `650` | One set of permissions, directly and at a merge | must | L | done | — |
| `653` | A file's conflict is answered by someone who may change the file | must | S | done | — |
| `654` | A workspace's files stay in the workspace's folder | must | S | done | — |
| `657` | A staged site carries only the files a change may | should | M | done | — |
| `680` | A site's own export stages without its member types | should | S | done | 657 |
| `658` | A change is staged only into a workspace that is yours | should | S | done | — |
| `660` | Pull exports only a workspace you may open | should | S | done | — |
| `661` | Exchange-only holds for merging a staged change | should | S | done | — |
| `662` | Main's render shows only the pages you may read | should | S | done | — |
| `655` | Applying a change asks what merging it asks | should | M | done | — |
| `656` | A merge keeps to a page's approval | should | M | done | — |
| `659` | A change's media waits for the merge | should | M | done | — |
| `663` | Every area and permission is named as it is shown | must | L | done | 650 |
| `758` | A sensitive answer is held back from search, and once its form or field is gone | must | S | done | — |
| `838` | A language in use is not deleted | must | S | done | 581 |
| `857` | Looking after users does not let someone sign in as them (0.114.0) | must | M | done | — |
| `839` | A language is deleted with what it holds, once someone has seen what goes (0.114.0) | should | M | done | 838 |
| `855` | Data is Custom tables, and hides personal details everywhere (0.114.0) | must | S | done | — |
| `854` | Types and forms, and Approvals, stop being permissions (0.114.0) | should | L | done | — |
| `856` | Releases says who creates and schedules a release (0.114.0) | should | S | done | — |
| `853` | A user group says which permissions are for trusted people only (0.114.0) | should | S | done | 854, 855, 856, 857 |
| `850` | A renamed member group keeps the pages it opens (0.115.0) | must | S | done | — |
| `860` | A server behind its database refuses a staging, rather than making a conflict of it (0.115.0) | should | S | done | — |
| `887` | A language permission holds when no language is named | must | M | done | 862 |
| `890` | Nobody gets past their start folder through a workspace (0.116.0) | must | M | done | — |
| `863` | Finding and showing content keeps to a person's start folders (0.116.0) | should | S | done | — |
| `893` | What a workspace holds is shown only to who may see it (0.116.0) | must | M | done | 890 |
| `894` | Host names, "Used by" and suggestions keep to what someone may open (0.116.0) | must | M | done | 863, 890 |
| `902` | Conflicts and exports of a workspace keep to what someone may open (0.116.0) | must | S | done | 893 |
| `908` | A recorded change is given only to who may open it (0.116.0) | must | S | done | 902 |
| `905` | The last lists that name what someone may not open (0.116.0) | must | M | done | 893, 894 |
| `988` | An item’s id is read one way (0.117.0) | must | S | done | — |
| `989` | Reading an item by its id asks what opening it asks (0.117.0) | must | M | done | — |
| `990` | A copied branch holds only what the person may read (0.117.0) | must | S | done | — |
| `991` | Going back to a version keeps to the fields a person may change (0.117.0) | should | S | done | — |
| `1003` | A draft or its preview asks for the Pages area (0.117.0) | must | S | done | 989 |
| `993` | Publish alone and writing a page (0.117.0) | should | S | done | — |
| `994` | What Settings lets somebody read (0.117.0) | should | S | done | — |
| `995` | A search total counts only what the caller may open (0.117.0) | could | S | done | — |
| `1010` | A copy of a members-only page isn’t opened to everyone (0.117.0) | must | S | done | — |
| `1135` | A page started from a members-only blueprint keeps its rule however it is saved (0.117.0) | must | S | done | 1010 |
| `992` | Publishing a workspace and the fields a person may not change (0.117.0) | should | S | done | 991 |
| `1019` | Smaller faults in what a person is told and given (0.117.0) | should | S | done | 993, 994, 995 |
| `942` | The riskiest code is read through (0.117.0) | must | L | done | — |
| `1223` | The recycle bin names and restores only what its reader may open (0.118.0) | must | S | done | 1154 |
| `1225` | Media a workspace publishes is for who its folder says (0.118.0) | must | M | done | 1126 |
| `1224` | A site in production starts again after a workflow is changed in Settings (0.117.1) | must | S | done | — |
| `1236` | A workflow that lacks a part is refused in words (0.118.0) | should | S | done | — |
| `1250` | A page goes only where all below it is theirs to delete (0.118.0) | must | S | done | 1223 |
| `1292` | A place that is closed to somebody, or of another kind, is answered as one that isn't there (0.118.0) | should | S | done | — |
| `1253` | A remote import’s option of the wrong kind is refused (0.118.0) | should | S | done | 1210 |
| `1265` | A page copied in a workspace takes what the workspace has below it (0.118.0) | must | S | done | — |
| `1271` | A page published or taken down with those below it, in a workspace, takes the pages the workspace has there (0.118.0) | must | M | done | 1265 |
| `1300` | A workflow’s switch pressed twice quickly does what was asked (0.118.0) | should | S | done | — |
| `1272` | What a workspace moved or made under a page keeps that page's access once the page is deleted (0.118.0) | should | S | done | 1247 |
| `1309` | Four answers say what a person can use (0.118.0) | should | S | done | 1119 |
| `1274` | A picker doesn't name what is outside a person's start folders (0.118.0) | should | M | done | — |
| `1375` | Who may see a page in the bin there comes with the change (0.118.0) | must | S | done | 1077 |
| `1317` | A command that can't be loaded says why (0.118.0) | should | S | done | — |
| `1306` | A workspace sent for approval as a workflow is removed waits under one that is there (0.118.0) | must | S | done | 1097 |
| `1314` | No file is read or written in the store while a transaction is open (0.118.0) | must | L | done | — |
| `1322` | An import that was undone is never finished afterwards (0.118.0) | must | S | done | — |
| `1372` | An extension brings no user group, language or approval workflow (0.118.0) | must | S | done | — |

### Epic J — Forms

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `090` | Choices from a prevalue source | should | M | done | — |
| `091` | An e-mail template for the send-e-mail workflow | should | M | done | — |
| `093` | A multi-page form steps a page at a time | could | M | done | — |
| `094` | The form designer edits layout | should | M | done | — |
| `095` | Field and workflow types from a bundle | could | L | done | — |
| `202` | A page's form picker shows its fields | must | S | done | — |
| `239` | Forms in the Library | should | L | done | 027, 202 |
| `096` | A form's markup is a component typed from the form | should | L | done | 094, 499, 501, 503 |
| `542` | Form entries reviewed in Approvals, from the site that holds them | should | XL | done | 028, 243, 444, 461, 524 |
| `547` | The inbox on each side | should | M | done | 542, 545 |
| `548` | Files the live site received, added to Media by hand | should | M | done | 545, 546, 547 |
| `740` | A form's type says what a visitor is asked | must | M | done | — |
| `743` | An action stores an entry in one call | must | M | done | 740 |
| `741` | A form is a component over a type and an action | must | L | done | 740 |
| `742` | A form's post is an action's post | must | L | done | 740, 741, 726 |
| `746` | What a submission does is code: an e-mail, an address, a page, a job | must | M | done | 742 |
| `744` | Entries are kept by their form and shown in the Inbox in its own words | must | L | done | 740, 741, 743 |
| `745` | What runs when an entry is approved | should | M | done | 742, 744 |
| `748` | A separate app draws and posts a form | should | M | done | 742 |
| `749` | A page shows the form an editor picked, with their words around it | must | M | done | 741, 742 |
| `747` | New form joins a type and an action, and writes the markup | must | M | done | 740, 741, 742, 760 |
| `750` | A bundle's fields and steps under the new forms | should | L | done | 740, 741, 746 |
| `751` | Existing forms are converted at the upgrade | must | L | done | 740, 741, 742, 743, 744, 745, 746, 747, 748, 749, 750 |
| `752` | The forms of before are removed | must | L | done | 751 |
| `753` | Forms are tested end to end, documented and walked through | must | L | done | 740, 741, 742, 743, 744, 745, 746, 747, 748, 749, 750, 751, 752, 764 |
| `764` | Deleting an entry deletes every copy of its answers | must | S | done | 746, 752 |
| `765` | The old forms' tables are dropped | should | S | done | 752 |
| `780` | No form's name is read as a remote address, and the remote checks cover entries and jobs | should | M | done | 744, 751 |
| `781` | The list of forms gives each form's key | should | S | done | 744 |
| `1240` | A field of a form with entries is asked about before it goes (0.118.0) | must | S | done | 1166 |
| `1244` | What is asked before a form’s field goes says how many entries answered it (0.118.0) | should | S | done | 1240 |

### Epic K — Moving content

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `101` | The dry run predicts publish refusals | could | S | done | — |
| `102` | Per-property conflict resolutions | could | M | done | — |
| `103` | Resolve transfer conflicts in the backoffice | should | M | done | — |
| `104` | A whole site in one file | should | M | done | 106 |
| `105` | Start a site from a file | should | L | done | 104, 106 |
| `106` | An imported schema reaches the schema store | must | S | done | — |
| `107` | The remote protocol | should | L | done | 104, 105, 106 |
| `108` | crombolo pull and push | should | M | done | 107 |
| `177` | A host's own bundles stay with the host | should | S | done | 063, 104 |
| `226` | Picked packages carry forms and approval workflows | should | M | done | 233 |
| `233` | A Bundle Editor of Crombolo's own | should | L | done | — |
| `283` | Library folders travel with their elements | should | M | done | — |
| `424` | A replace takes the file's schema whatever its version | should | M | done | 105 |
| `427` | A site file carries the schema the site has | should | M | done | 104, 424 |
| `453` | An import says whether it moved the schema | should | S | done | — |
| `476` | A replace takes its pages back out of the recycle bin | should | S | done | 105 |
| `478` | A site file carries no members or users | should | L | done | 104, 105, 477, 479 |
| `492` | An applied bundle's change carries the files it wrote | should | M | done | 381, 383, 399, 493 |
| `493` | The site's files are listed by hash, as a workspace's are | should | L | done | 376, 381 |
| `494` | A check knows a page's member group where another site holds the members | could | S | done | 444, 460, 461 |
| `615` | A large change is saved in sets of pages | should | L | done | 607 |
| `616` | Blueprints in folders move with the rest | must | M | done | 283, 392 |
| `634` | Content exported before data types took Umbraco 19's settings can still be imported | must | S | done | 630 |
| `651` | A replace moves a page where the bundle's types allow it | must | S | done | 613 |
| `837` | An import into a workspace deletes the files it names (0.114.0) | should | M | done | — |
| `937` | An import into something in the recycle bin is refused (0.116.0) | should | XS | done | `930` |
| `947` | An import keeps the order of media and Library items (0.117.0) | should | S | done | — |
| `978` | A staged import changes only what its file holds (0.117.0) | must | M | done | — |
| `981` | An import never publishes an unfinished draft (0.117.0) | must | S | done | — |
| `979` | An answer given to an import is kept (0.117.0) | must | M | done | — |
| `982` | Values for each environment survive export and import (0.117.0) | must | S | done | — |
| `984` | What is imported lands where the file has it (0.117.0) | must | M | done | 947 |
| `1016` | A package waiting in a workspace isn’t taken for one in Main (0.117.0) | must | S | done | — |
| `980` | A staged import keeps people’s edits, as the check says (0.117.0) | must | M | done | 979 |
| `983` | Content files hold all of a block and of a media folder (0.117.0) | must | M | done | — |
| `986` | A change sent to another site brings all of it (0.117.0) | should | S | done | — |
| `1038` | A content file from before takes no language of a block away unsaid (0.117.0) | must | S | done | — |
| `985` | A replace, and its undo, leave the site as they say (0.117.0) | should | M | done | 836, 957 |
| `1134` | Words kept by an undo stay where their nesting was changed (0.117.0) | must | S | done | 985 |
| `1137` | An import keeps and undoes a blueprint’s rule (0.117.0) | must | S | done | 1010, 1019 |
| `1108` | A site’s own content files are applied to it after a picture was uploaded (0.117.0) | must | M | done | — |
| `1022` | An import and its undo leave what was changed since (0.117.0) | must | S | done | 984, 1016 |
| `1110` | An export after a page was moved leaves one file for it (0.118.0) | should | M | done | — |
| `1140` | An undo of an import keeps what it was told to keep: a media file, and words changed before it finished (0.118.0) | should | S | done | — |
| `1128` | A dry run of a media import isn’t refused over a folder it hasn’t made (0.118.0) | should | S | done | 1074 |
| `1139` | Undoing an import puts back the files it wrote, not whole folders (0.118.0) | must | L | done | — |
| `1210` | A remote import whose options can’t be read is refused (0.118.0) | must | S | done | — |
| `1295` | An import left to finish can be finished, or cleared (0.118.0) | must | M | done | 1290 |

### Epic L — Routing

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `110` | URL options Umbraco sites rely on | could | S | done | — |

### Epic M — Running at scale

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `120` | Cache instructions arrive without polling | could | S | done | — |
| `197` | Media cached apart from pages | should | L | done | 171, 174, 196 |
| `246` | The Media section at a million items | should | L | done | 197 |
| `223` | A worker role that runs only the jobs | could | L | done | 187 |
| `528` | A changed view copies only what changed | could | S | done | — |
| `529` | A site converted from TOML takes its open workspaces with it | must | M | done | 521 |
| `530` | Upgrade definitions on a copy leaves the database alone | should | S | done | 521, 529 |
| `623` | A second `api` node is noticed | should | S | done | — |
| `699` | A site short of memory sheds work and says so, before it is killed | should | M | done | 698 |
| `718` | `crombolo restart` fits a small instance | should | S | done | 698, 699 |
| `698` | A site runs within 512 MB, and a test holds it there | should | M | done | 175 |
| `814` | `crombolo restart` does not run out of memory with a workspace open | must | S | done | 718 |
| `822` | A workspace process loads only what it draws with | could | M | done | 699 |
| `818` | A restart leaves no finished process behind | could | S | done | 814 |
| `821` | The server takes less memory to load | should | S | done | 698 |
| `819` | A first start and an import hold less at once | should | M | done | 698 |

### Epic N — The assistant (closed with 179)

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `179` | The assistant leaves the CMS | should | M | done | 178 |

### Epic O — Building a site

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `140` | Site search for visitors | should | M | done | — |
| `141` | Navigation menus | should | M | done | — |
| `184` | Blocks render their own components | should | M | done | — |
| `199` | Crop URLs with Umbraco's options | should | S | done | 197 |
| `206` | Pages with the site's own logic | should | L | done | — |
| `207` | Members from the site's own code | should | M | done | 206 |
| `431` | Staff screens reach the site's own tables | must | L | done | 189, 211, 289, 320, 323, 324 |
| `437` | The site's own side panels, and modules from its packages | must | M | done | 182, 431 |
| `438` | The site's own code as the back office starts, and panels for everyone | must | S | done | 431, 437 |
| `439` | Conflicts resolved end to end | should | M | done | 085 |
| `440` | Webhooks for media, Library items and emptied bins | should | M | done | — |
| `441` | Webhooks for approvals | should | M | done | 028, 229, 440 |
| `208` | A Next.js front end | should | L | done | — |
| `209` | Interactive islands | should | M | done | — |
| `210` | Middleware | should | M | done | — |
| `211` | Route handlers | should | L | done | — |
| `214` | Live reload and an error overlay | should | L | done | — |
| `219` | Server actions | should | L | done | 211 |
| `220` | `/crombolo/bundle.js` is served on every node | should | S | done | 211 |
| `224` | A route handler's signal is let go once it has answered | should | S | done | 211 |
| `225` | Bundles in the site's code are approved, and an administrator can disable one | should | M | done | 222 |
| `232` | Plain Signal, a magazine demo | could | L | done | 058, 209, 228 |
| `263` | Personalised parts of a shared page | should | L | done | — |
| `264` | Personalised parts in the back office | could | M | done | 263 |
| `443` | Preview as a member of a group | should | M | done | 264 |
| `281` | A marked gap in a template | should | S | done | — |
| `284` | A site's public folder | should | M | done | — |
| `285` | An import tells the other nodes what it changed | should | S | done | — |
| `286` | A date is the same on any server | should | S | done | — |
| `287` | A template's element has its name | should | S | done | — |
| `290` | A starter site that shows what the CMS does | should | L | done | — |
| `298` | Site code writes content and handles its events | should | L | done | 187, 206 |
| `450` | A content item served as a file | should | L | done | 284, 377, 381 |
| `452` | Tailwind on every site | should | L | done | 260, 337 |
| `455` | Code that reads as it does in a developer's editor | could | M | done | 452 |
| `549` | A site's own tables seen on each side | should | XL | done | 062, 189, 545 |
| `611` | The Crombolo demo leads each reader through the site | should | L | done | 578 |
| `612` | The guides are in the Crombolo demo | should | L | done | 611 |
| `613` | Walkthroughs a developer picks by topic | should | XL | done | 612 |
| `614` | One site about Crombolo | should | M | done | 612 |
| `644` | Server actions load with the components | should | L | done | — |
| `646` | Sites move their actions into components | should | S | done | 644 |
| `772` | `after()` runs code once the answer is sent | should | M | done | — |
| `767` | A site's routes are kept with its components | should | L | done | — |
| `768` | Sites move their routes into components | should | M | done | 767 |
| `770` | A site's middleware is kept with its components | should | L | done | 767 |
| `773` | Routes and middleware are followed end to end, documented and walked through | should | M | done | 767, 768, 769, 770, 771, 772 |
| `799` | A page says what drew it | should | L | done | — |
| `800` | Developer tools in preview, with the component tree | should | L | done | 799 |
| `807` | What a page's head says | could | S | done | 799, 800 |
| `801` | The data a page was given | should | M | done | 799, 800 |
| `805` | How an address was answered | could | S | done | 799, 800 |
| `802` | What a preview's posts did | should | M | done | 800 |
| `804` | What a page cost to draw | could | M | done | 799, 800 |
| `806` | A page's problems in one list | could | M | done | 799, 800 |
| `803` | What a page and its actions logged | should | M | done | 799, 800, 802 |
| `877` | An import staged again keeps what people changed | should | M | done | — |
| `876` | Five faults found while writing the walkthroughs | should | M | done | — |
| `873` | Walkthroughs for what the guides leave out | should | L | done | — |
| `874` | Walkthroughs for Insights, extensions, search, history and apps | should | L | done | — |

### Epic P — The command line

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `150` | A scriptable CLI | should | L | done | — |
| `151` | People from the command line | should | M | done | — |
| `152` | Operating a running site | should | M | done | — |
| `153` | Media in bulk | should | M | done | — |
| `156` | The audit log from the command line | could | M | done | — |
| `157` | A docs section on the product site | should | L | done | 150 |
| `158` | A hosting plugin for the CLI | should | S | done | 150 |
| `159` | A site file without its hostnames | should | S | done | 104, 105 |
| `349` | The command line does what the back office does | should | XL | done | — |
| `350` | The command line signs in to the site it changes | should | L | done | — |
| `351` | Personal access tokens for the command line | should | M | done | 350 |
| `352` | Profiles in place of remotes | should | L | done | — |
| `353` | Undoing a change from the command line | should | M | done | 349, 352 |
| `354` | Members from the command line | should | M | done | 349, 350, 352 |
| `355` | Media already in the library | should | M | done | 349, 352, 353 |
| `356` | Users and groups filled in | should | S | done | 349, 350, 352 |
| `357` | Every data type editor from the command line | should | M | done | 349 |
| `358` | Blueprints from the command line | could | S | done | 349 |
| `359` | Background jobs from the command line | could | S | done | 349, 352 |
| `360` | Search and sharing settings from the command line | could | S | done | 349 |
| `361` | Library elements and menus from the command line | could | L | done | 349 |
| `362` | What an extension did, from the command line | could | S | done | 349, 352 |
| `409` | Editing paused over HTTP, for a set time | should | M | done | 152, 351 |
| `477` | Members move in a file of their own | should | L | done | 104, 388, 432, 444 |
| `479` | Users move in a file of their own | should | M | done | 393, 404, 405, 477 |
| `577` | Users listed and shown on another site | should | M | done | 352, 356 |
| `591` | Schedules and dictionary items from the command line | should | S | done | — |
| `627` | A page changed in a named workspace from the command line | should | M | done | — |
| `637` | A backup that brings the whole site back | should | M | done | — |
| `638` | A site moved to Postgres in place | should | M | done | — |
| `643` | An MCP server for a person's own agent | should | L | done | — |
| `862` | A page is updated and published in one language alone (0.116.0) | must | M | done | — |
| `864` | Dictionary changes made from the command line can be undone (0.116.0) | should | S | done | — |
| `865` | Unscheduling in a workspace says what Main has scheduled (0.116.0) | could | XS | done | — |
| `944` | Emptying the recycle bin reaches the Library (0.117.0) | should | S | done | — |


### Epic Q — A site from the command line

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `160` | Signing in to a remote from CI | should | M | done | — |
| `161` | Schema files without the raw keys | should | L | done | — |
| `163` | Content as code: seed files | should | XL | done | — |
| `164` | The demo sites from seed files | should | L | done | 163 |
| `165` | Moving, sorting and deleting content | could | M | done | — |
| `167` | Changing a remote site piece by piece | should | M | done | 160 |
| `168` | The dictionary and single media files | could | S | done | — |
| `180` | A working site from an empty directory, from the command line | should | S | done | 163 |
| `241` | Bundles managed from the command line | should | L | done | 160, 167 |
| `242` | The Library in content files | could | S | done | — |
| `245` | A bundle installed from a file is kept in the site | should | S | done | 241 |
| `247` | The schema read from the command line | should | M | done | — |
| `248` | Content, media and member types edited from the command line | should | L | done | 247 |
| `249` | Data types edited from the command line | should | M | done | 247 |
| `250` | Renames that keep their content | should | M | done | 248, 249 |
| `251` | Every site definition from the command line | should | L | done | 247 |
| `252` | The files out of sight | should | L | done | 248, 249, 250, 251, 253 |
| `253` | Pages written from the command line | should | XL | done | — |
| `254` | Permissions, sections and events listed | should | M | done | — |
| `255` | Compositions shown and checked | should | M | done | — |
| `256` | Getting started from the command line, and the CLI spec | should | M | done | 252, 253 |
| `257` | The guides written command line first | should | M | done | — |
| `341` | A new site opens on a welcome page | should | S | done | 163, 180 |
| `344` | A save the schema files can't take is refused | must | S | done | 021 |
| `364` | A person signed in through a provider reaches the remote | should | M | done | 160 |
| `365` | The remote at `/crombolo`, and a person's exchange with it off | should | S | done | 364 |
| `366` | The actor an exchanged token names is in the history | should | S | done | 364 |
| `367` | An exchanged sign-in never skips a workflow | should | S | done | 364 |
| `368` | A preview link for a rendered page | should | S | done | 364 |
| `370` | `init` writes a guide for agents | should | S | done | 352 |
| `374` | A hosted site's schema changes land in its code | should | M | done | — |
| `240` | Approvals from the command line | should | L | done | 350, 352 |
| `243` | Form entries from the command line | could | M | done | — |
| `533` | A global `crombolo` runs the site's own | must | S | done | — |
| `534` | `crombolo install` takes a new site, and its extensions | must | S | done | — |
| `535` | A template brings its extensions in roots of their own | must | S | done | 534 |
| `536` | Every demo template walked through from packed packages | must | M | done | 533, 534, 535 |
| `537` | A new site starts with its content | must | S | done | — |
| `538` | Shared components without folders | should | S | done | — |
| `166` | People and access from the command line, without gaps (0.115.0) | should | M | done | 850 |
| `845` | Media is imported to and exported from a remote site (0.115.0) | could | M | done | 581 |
| `852` | Search settings are changed on a hosted site (0.115.0) | should | S | done | — |
| `831` | Content is changed on a hosted site from the command line (0.115.0) | must | XL | done | — |
| `1264` | A command given another site's folder acts on that site, with that site's own settings (0.118.0) | must | M | done | — |
| `1287` | A publish that sets an extension from the command line ends, on Postgres too (0.118.0) | must | S | done | — |
| `1289` | A site that says Postgres in its config file is read there by every command (0.118.0) | must | S | done | — |
| `1267` | A site whose signing key can't be opened says so, and has a command for each way out (0.118.0) | must | M | done | 1264 |
| `1277` | A site with its content locked refuses a command in its own folder as the back office does, and says why (0.118.0) | should | S | done | — |
| `1278` | A command on a site that was never started says so (0.118.0) | should | S | done | — |

### Epic R — Architecture and reliability

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `170` | The same content rules from every entry point | should | L | done | 028, 081, 083 |
| `171` | Published changes reliably reach subscribers | should | XL | done | 170, 044, 045 |
| `172` | An older edit cannot overwrite a newer one | should | M | done | 170, 081 |
| `173` | A supported API for extensions | should | M | done | 062, 063 |
| `174` | Renderers know which published changes they serve | should | L | done | 011, 120 |
| `175` | Published cache growth stays within measured limits | could | L | done | 086, 174 |
| `221` | Kysely as the query layer | should | XL | done | — |
| `230` | No render waits seconds through a burst of publishes | could | M | done | 175 |
| `231` | The local Postgres suite fits the database's connections | could | S | done | — |
| `426` | An update says how many rows it changed | should | S | done | 221 |
| `775` | Tests that only read the source are removed, or run it | should | M | done | — |
| `797` | The tests a change affects are picked for you | should | M | done | 796 |
| `798` | One command writes every generated file | should | S | done | — |
| `796` | Named test files run in parallel | should | S | done | — |
| `811` | The back office calls the server one way | should | L | done | — |
| `812` | Actions, routes and middleware share one editor | should | M | done | 811 |
| `813` | Trees, token lists and shop pickers share what they repeat | could | M | done | 811 |
| `815` | An action can be saved again after a dropped connection | should | S | done | 812 |
| `948` | Tests can’t pass by doing nothing (0.117.0) | must | M | done | — |
| `940` | A site’s content is checked for damage (0.117.0) | must | L | done | — |
| `960` | A published change keeps its media files (0.117.0) | must | M | done | — |
| `1000` | A publish that fails leaves nothing of itself (0.117.0) | must | M | done | — |
| `961` | Emptying the media bin takes only what is in it (0.117.0) | must | S | done | — |
| `962` | A scheduled time is kept until it is done (0.117.0) | must | S | done | — |
| `963` | An upload is safe while it is being saved (0.117.0) | should | S | done | — |
| `964` | A job runs once, where it can (0.117.0) | must | M | done | — |
| `965` | A translation interrupted is tried again (0.117.0) | should | S | done | — |
| `1001` | A server that is behind says so and catches up (0.117.0) | must | M | done | — |
| `1046` | A server is never behind its own types (0.117.0) | should | S | done | — |
| `952` | A server stopped halfway leaves a sound site (0.117.0) | must | M | done | 940 |
| `1042` | Two at once: a first visit, and an edit during a move (0.117.0) | should | S | done | — |
| `1058` | Checking Main doesn't start a compiler nobody reads (0.117.0) | must | S | done | — |
| `1064` | A revert cut short between its pages and its files is finished (0.117.0) | should | M | done | 1041 |
| `1066` | A field published on one server is shown by all of them (0.117.0) | must | M | done | 1001, 1028 |
| `1136` | A stopped restore loses nothing, and no server starts on it (0.117.0) | must | S | done | 952 |
| `1073` | A server goes on without an error once its Postgres database is put back (0.117.0) | should | S | done | 952 |
| `1101` | Saving or publishing a type takes no longer as a site gains types (0.117.0) | must | M | done | — |
| `1096` | What writes the database and files together is listed (0.118.0) | must | S | done | — |
| `1237` | A long undo, delete or import isn’t cut off before it is answered (0.118.0) | should | S | done | — |
| `1144` | A restore keeps servers and other restores off for all of the time it runs (0.118.0) | should | S | done | 1136 |
| `1230` | Commands say when a restore was cut short (0.118.0) | should | S | done | 1144 |
| `1245` | A server started on older files doesn’t take away what was published since (0.118.0) | must | M | done | — |
| `1260` | The types' version is the server's once its publish commits (0.118.0) | must | S | done | 1098 |
| `1290` | Work of over a minute keeps its lock (0.118.0) | must | M | done | — |
| `1339` | A restart leaves the running site whole until the new server takes over (0.118.0) | must | S | done | — |
| `1268` | A page stays served on a running server while it takes up a change to its type (0.118.0) | must | S | done | 1339 |
| `1284` | What is saved to a site's files while an import runs is kept, with `1294` (0.118.0) | must | L | done | 1097, 1290, 1295, 1322 |

### Epic S — Workspaces and changes

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `375` | A workspace: pages changed apart from Shared | should | XL | done | — |
| `376` | A workspace holds schema changes | should | XL | done | 375 |
| `377` | A workspace holds components, stylesheets and scripts | should | L | done | 375, 376 |
| `378` | A workspace with code renders in a process of its own | should | L | done | 377 |
| `379` | A workspace is looked at before it is merged | should | M | done | 375 |
| `380` | Merging a workspace into Shared | should | L | done | 375 |
| `381` | Every change is recorded, and every item has its history | should | L | done | 376, 380 |
| `382` | A change that loses data says so, and takes two steps | should | M | done | 376, 380 |
| `383` | A change moves from one site to another | should | L | done | 380, 381 |
| `384` | Workspaces in the back office | should | L | done | 375, 376, 377, 379, 380, 381, 382 |
| `386` | Workspaces and changes from the command line | should | L | done | 378, 379, 380, 381, 383 |
| `387` | A property with a value per environment | should | M | done | 383 |
| `388` | Content and schema that arrive only by a change | should | M | done | 383, 391 |
| `392` | Changes carry languages, the dictionary, blueprints, forms and workflow set-up | could | L | done | 376, 377, 381, 383, 388, 390 |
| `394` | Moving a change through the Management API | should | M | done | 383, 388 |
| `395` | What is live, for an editor where a site is made | should | M | done | 380, 388, 394 |
| `396` | A workspace process that keeps failing is reported | should | M | done | 378 |
| `397` | A publish in a person's own workspace is passed on | should | S | done | 380, 388, 395 |
| `398` | A workspace says whether it is someone's own | should | S | done | 380, 384 |
| `399` | A site bundle staged as a change | should | L | done | 382, 383, 392, 394 |
| `400` | A workspace's life raised as events | could | M | done | 380, 384, 388, 398 |
| `401` | An administrator reads any workspace, when they ask to | should | S | done | 384, 386 |
| `402` | A staged dictionary keeps what the bundle leaves out | must | S | done | 399 |
| `403` | A staged change needing what the site lacks is refused | must | S | done | 383, 399 |
| `404` | A managed user's external login, linked by its directory, and nothing else writes users | must | S | done | 031, 389 |
| `405` | User groups defined from outside the site | should | L | done | 338, 389 |
| `406` | Shared checked as a whole since a change | should | M | done | 381, 383, 386 |
| `407` | A workspace's conflicts in its listing | should | S | done | 384, 400 |
| `408` | A workspace's errors answered for the whole site | should | M | done | 386, 396 |
| `410` | A workspace's address is only ever on its own site | must | S | done | 379 |
| `411` | An unpublish, a move, a reorder and a delete are passed on | should | M | done | 388, 395, 397 |
| `412` | A locked site's refusal says where content is edited | should | S | done | 388 |
| `413` | An approved publish is passed on | should | M | done | 028, 388, 395, 411 |
| `414` | A schedule set in a workspace goes with its change | should | M | done | 395, 397 |
| `415` | A workspace's link is on the site's own address | must | S | done | 379, 410 |
| `416` | A staged change read by the site's editors | should | M | done | 383, 384, 386, 401 |
| `417` | A change that only schedules says so | could | S | done | 411, 414 |
| `418` | A check passes a page that has nothing to render | must | S | done | 386, 406 |
| `420` | Workspaces are on unless turned off | should | M | done | 375, 380 |
| `421` | A change staged after another builds on it | must | S | done | 383, 399, 403 |
| `422` | A large change is taken wherever workspaces are on | should | S | done | 383, 399, 420 |
| `423` | A staged change's schedule is set however it is merged | must | S | done | 395, 414 |
| `425` | A page that arrives by a change takes its place in the order | must | M | done | 411 |
| `428` | Workspace controls beside the Content menu | should | S | done | 384, 419 |
| `430` | A promoted delete goes to the recycle bin | must | M | done | 383, 411 |
| `434` | A change staged after another that made the same page builds on it | should | S | done | 383, 394, 421 |
| `436` | Each workspace makes its own new pages | must | L | done | 375, 376, 383, 434 |
| `390` | A workspace holds media and its files | should | L | done | 375, 385 |
| `447` | Shared answers the workspace routes | should | M | done | 379, 401, 408, 446 |
| `451` | A workspace shared with user groups | should | M | done | 384, 386 |
| `457` | A staged workspace is taken whole: a file two changes edit keeps its base | must | M | done | 383, 421, 439 |
| `458` | A staged change that conflicts goes back to where it was made | should | L | done | 457 |
| `460` | Who may see a page moves with its changes | should | M | done | 375, 383, 388, 414, 423 |
| `462` | A change to an extension's items waits for the version it was made with | should | M | done | 459 |
| `463` | Answering a page's conflicts keeps what Shared changed without one | must | S | done | 439 |
| `464` | Who may see a page holds up past its merge | should | M | done | 400, 403, 418, 460, 465 |
| `465` | A template has the same key on every site | should | M | done | 161 |
| `470` | A published page keeps its name in each language | must | M | done | — |
| `472` | A change reverted where it was applied can be applied again | must | S | done | 439, 457 |
| `473` | A merge names what Shared's definitions no longer fit | must | M | done | 439, 456, 457 |
| `475` | The merge view names a page in languages | must | S | done | 470 |
| `550` | A staged change whose definitions cannot be used is refused, saying why | must | S | done | 376, 399, 434 |
| `551` | Types converted from an older layout are still served | must | M | done | 395, 520, 527, 529 |
| `553` | Back-office code reads and chooses the person's workspace | should | L | done | 545 |
| `558` | A save never drops a value without saying so | must | S | done | — |
| `559` | A merge that stalls does not stall the site | must | M | done | — |
| `560` | A live item is "Newer here" only when it is | must | S | done | 546 |
| `561` | A pinned remote is read at its own address | must | S | done | 484 |
| `562` | A workspace link's holder reads its Delivery API on a closed site | must | S | done | 379, 446 |
| `563` | A bundle installs the values of the types it brings | must | S | done | 558 |
| `564` | Two workspaces merged into one Shared | should | M | done | — |
| `593` | An approved page from a person's own workspace arrives published | must | M | done | 397, 413 |
| `598` | A locked site doesn't ask again for what was approved where it was made | must | S | done | 388, 423, 593 |
| `594` | Reverting a change puts a live page back live | must | M | done | 592 |
| `639` | The last import undone without its run id | could | S | done | — |
| `642` | Shared is named Main | should | S | done | — |
| `677` | A change in a workspace is put back as Main has it | must | M | done | — |
| `678` | A change is copied from one workspace to another | should | L | done | 677 |
| `679` | Main's changes are brought into an item a workspace changed | should | L | done | 677, 678 |
| `664` | A workspace is sent for approval as one request | must | XL | done | 650, 656 |
| `681` | An opened staged change, merged on approval, records the change it became | should | S | done | 664 |
| `665` | Approval stands in for Publish when a workspace is sent | must | M | done | 664 |
| `668` | Sending a workspace from its bar | must | M | done | 664 |
| `669` | A covered change is made in a workspace, never onto Main | must | L | done | 664, 668 |
| `666` | A request in the Inbox, with each item marked | must | L | done | 664 |
| `667` | The workspace shows what was accepted and rejected | must | L | done | 666 |
| `675` | Approvers take part in a workspace's comments | must | M | done | 666, 667 |
| `682` | A person's open workspaces get a new owner when their rights are taken away | must | M | done | 665 |
| `673` | A workflow covers media, the Library, types and code, and settings | must | L | done | 664 |
| `674` | Workflows are set in Settings, in Main | must | M | done | 663 |
| `671` | Skipping a workflow is chosen each time | must | M | done | 668, 669 |
| `672` | An administrator merges without approval, with a reason | must | M | done | 671 |
| `670` | The workspace of one's own is removed | must | M | done | 669 |
| `676` | What carries over to approvals per workspace | must | M | done | 664, 669 |
| `684` | Main refuses a change of a kind a workflow covers | must | M | done | 669, 673 |
| `685` | Files a deploy brings belong to the change that brought them | must | M | done | — |
| `689` | A site bundle carries its workflows whole | must | S | done | 674 |
| `690` | A deploy declares its import before the restart | must | M | done | 685 |
| `691` | A covered page is rolled back through a workspace | must | L | done | 669, 679, 684 |
| `683` | A page's access is changed in a workspace on a hosted site | should | S | done | 669 |
| `687` | An administrator turns workflows off | must | L | done | 684 |
| `686` | The workflow journeys are tested end to end | must | M | done | 676, 683, 684, 685, 687, 689 |
| `693` | A workflow's page lists the workspaces in it | should | S | done | 687 |
| `694` | The demo site sells approvals per workspace | must | S | done | 686, 687, 691, 693 |
| `688` | Walkthroughs for approvals per workspace | must | M | done | 683, 684, 685, 686, 687 |
| `695` | An import carrying a covered change is sent through its workflows | must | M | done | 457, 664, 665, 669, 684 |
| `696` | An extension adds a choice to a workspace's merge, recorded on the change | should | M | done | 664, 672, 695 |
| `697` | A workspace's people see where its approvals stand | should | M | done | 664, 666, 667 |
| `700` | An unattended import lands in a merge-only Main | must | S | done | 695 |
| `701` | A page deleted while search indexes it never deadlocks | must | S | done | — |
| `702` | A site's own config asks a choice at a workspace's merge | should | S | done | 696 |
| `703` | Where Main takes changes only by a merge, a publish no workflow covers can go to Main in one step | should | S | done | 669, 696, 702 |
| `704` | A merge choice's default can follow who merges | could | S | done | 696, 702 |
| `705` | Approvals given at the same moment never leave a request stuck | must | M | done | — |
| `707` | A staged import uses one database pool, not two | must | S | done | 695, 700 |
| `708` | A webhook belongs to the environment it is on, and nothing carries it | must | L | done | 669, 670 |
| `709` | A change that brings a type and the pages nested under it is taken in one go | must | S | done | 651, 695 |
| `710` | A sealed site file imports into a merge-only Main | must | S | done | 695, 700 |
| `711` | The Delivery API at Crombolo's address answers a workspace's site on its host | must | S | done | 626 |
| `714` | A page's History shows its merges, and its Info tab lists no changes | should | M | done | 592, 675 |
| `692` | Approvals per page are removed | must | M | done | 669, 687, 691 |
| `716` | A covered page says on its buttons that it saves to a workspace | should | L | done | 669, 684, 703 |
| `717` | A workspace's changed pages reach the site's services | must | M | done | 378 |
| `719` | A workspace's changed pages show their forms, products, results and status pages | must | S | done | 717 |
| `720` | Media, Library items and kinds say on their buttons that they save to a workspace | should | M | done | 716 |
| `721` | A preview from a workspace shows the workspace's draft | should | M | done | — |
| `722` | A workspace holds its own copy of the site's actions | should | L | done | 645, 679 |
| `723` | A workspace's actions merge with it | should | M | done | 722 |
| `724` | A post is run by the workspace whose page drew the form | should | L | done | 722, 723 |
| `725` | A developer wraps an operation so that it happens only on the live site | should | M | done | 724 |
| `726` | A developer wraps an action so that its writes go to a scratch store off the live site | should | L | done | 725 |
| `727` | The rule for where to intercept can be replaced | should | M | done | 725, 726 |
| `728` | A developer sees what each action has intercepted | should | M | done | 725, 726, 727 |
| `733` | A tester follows a journey of several posts off the live site | should | M | done | 726 |
| `730` | A workspace is linked to its copy on another site, and a push or pull updates it | should | L | done | 729 |
| `732` | A workspace started from another site's Main in one command | could | S | done | 729, 730, 731 |
| `739` | Two pages of one name beside each other leave a site holding a change it can't pass on | must | M | done | |
| `734` | A workspace's page lists the temporary records a tester's visit made | should | M | done | 726 |
| `735` | Server actions in workspaces are tested end to end | must | M | done | 722, 723, 724, 725, 726, 727, 728, 733, 734 |
| `736` | Server actions and interception are documented and walked through | must | M | done | 722–735 |
| `738` | Off the live site, a checkout makes a temporary order in place of the shop's | must | M | done | 726, 734 |
| `755` | Islands work on a workspace's site once it changes a component | must | L | done | — |
| `757` | Someone who opened a preview link can leave the preview | should | S | done | 738 |
| `737` | The walkthroughs come in a command-line and a back-office way | must | L | done | 736 |
| `729` | A pushed workspace keeps its name and can land open to work in | should | M | done | 457, 658 |
| `731` | A copy of a site holds the changes its source holds | should | M | done | 383 |
| `763` | A workspace command's JSON is only JSON | should | S | done | — |
| `766` | A page renamed in a workspace is found by its new name | should | S | done | 627 |
| `762` | The workspaces list shows the workspace that is open | could | S | done | — |
| `777` | Save offers a workspace where Main can be changed | should | M | done | — |
| `778` | *Publish to Main* schedules, publishes with descendants and unpublishes | should | M | done | — |
| `769` | A workspace holds and answers its own routes | should | L | done | 767 |
| `771` | A workspace tries its own middleware | should | L | done | 769, 770 |
| `782` | A change that only publishes a page publishes it where it is taken | must | S | done | 383, 593 |
| `786` | A merge asks no question of an extension's or the site's own | should | M | done | — |
| `784` | An editor finds their own draft of a page, and who else has one | should | M | done | 384, 670, 703, 777 |
| `783` | A merge's event says what became of each page | should | S | done | — |
| `785` | A site's code publishes as the back office's own buttons do | should | L | done | 553, 669, 703, 716, 778, 786 |
| `787` | An approved workspace can wait to be merged | should | M | done | 664 |
| `793` | A workspace is published whole: nothing in it is a draft | should | L | done | 414, 650, 677, 782 |
| `795` | An export to content files writes what is live, not edits still unpublished | must | S | done | 163, 793 |
| `794` | A workspace is published, not merged, in every name and word | should | L | done | 793 |
| `792` | A toast says where a change was saved | should | S | done | 716, 777 |
| `788` | A workspace is scheduled, and published at its time | should | L | done | 785, 787, 793, 794 |
| `789` | Scheduled workspaces are checked against each other, and a change in their way is warned of | should | L | done | 788 |
| `790` | A release puts workspaces together | should | L | done | 787, 788, 789, 794 |
| `791` | What is scheduled is listed | should | M | done | 788, 790 |
| `817` | A draft in Main does not stop a scheduled workspace unsaid | should | M | done | 788, 789 |
| `832` | A publish says how many live pages each loss affects | should | M | done | — |
| `834` | A site bundle staged again keeps edits made in its workspace | should | L | done | — |
| `833` | Whoever may publish a change may undo it | should | L | done | — |
| `842` | An approver accepts what a workspace takes away (0.114.0) | must | M | done | 832 |
| `849` | A rejection is a conversation (0.114.0) | should | M | done | 675, 842 |
| `843` | `--keep-edits` replaces a workspace nobody has opened (0.114.0) | should | S | done | 834 |
| `840` | Undo says what it can't put back, and keeps a new page as a draft (0.114.0) | should | M | done | 833 |
| `841` | A tab goes back to Main when its workspace has gone (0.114.0) | should | S | done | — |
| `851` | A page's history says no draft in a workspace (0.114.0) | could | S | done | 714, 793 |
| `861` | A language a workspace removes is said before it is published (0.116.0) | must | S | done | — |
| `866` | A picture that is only in a workspace is shown on its Details (0.116.0) | should | S | done | — |
| `867` | The History tab in a workspace has no Save button (0.116.0) | could | XS | done | — |
| `888` | A language a workspace removes is gone once it is published (0.116.0) | should | M | done | — |
| `899` | A shared field is published in every language that is live (0.116.0) | must | S | done | 817, 862 |
| `897` | What is written in a language the site lacks is refused, and never dropped (0.116.0) | must | M | done | 862 |
| `900` | Undoing a publish that added a language takes it out again (0.116.0) | should | S | done | 888 |
| `892` | Everything a workspace is meant to do is tried, for every type (0.116.0) | must | L | done | 375 |
| `891` | A picture added in a workspace can be moved and deleted there (0.116.0) | should | S | done | 890 |
| `901` | A definition is saved while another workspace is published (0.116.0) | must | S | done | 376 |
| `895` | Undoing one dictionary change takes no other away (0.116.0) | must | M | done | 864 |
| `906` | Every change has a place that takes it (0.116.0) | must | M | done | 703, 684 |
| `913` | A publish says what is in the bin and what goes with a folder (0.116.0) | must | M | done | 895 |
| `917` | An earlier version says the names it had (0.116.0) | must | S | done | — |
| `910` | Synonyms are written for a language the workspace adds (0.116.0) | should | S | done | 892 |
| `921` | A rollback in a workspace restores every language's name (0.116.0) | must | S | done | 917 |
| `907` | Answering one conflict settles no other (0.116.0) | must | S | done | 902 |
| `909` | A value for a field Main removed is asked about in every order (0.116.0) | must | S | done | 892 |
| `920` | A refused publish is said in plain words, and names only what you may open (0.116.0) | must | S | done | 905, 913 |
| `922` | A value follows a field that is moved or made again (0.116.0) | must | S | done | 909 |
| `929` | A workspace keeps every language of a field that started to vary (0.116.0) | must | S | done | 907 |
| `919` | A page out of the recycle bin is published in no language (0.116.0) | must | S | done | — |
| `925` | Approving a deletion covers only what was shown (0.116.0) | must | S | done | 913, 920 |
| `928` | A field moved to another type, keeping its key, is moved (0.116.0) | must | S | done | 922 |
| `924` | A saved file's text is never thrown away (0.116.0) | must | S | done | — |
| `926` | Drafts in Main and workspaces, every combination tried (0.116.0) | must | M | done | — |
| `927` | A publish goes by Main's version, never the workspace's (0.116.0) | must | S | done | — |
| `931` | Undoing a deletion for good brings back all that went with it (0.116.0) | must | M | done | 895, 926 |
| `930` | A Library folder comes out of the recycle bin with what is in it (0.116.0) | must | S | done | `919` |
| `935` | What left a binned branch in a workspace can be published (0.116.0) | must | S | done | `930` |
| `934` | Undoing a move to the recycle bin puts live again all that it took down (0.116.0) | must | S | done | 919, 931 |
| `955` | An undo never opens what was for members only (0.117.0) | must | S | done | — |
| `956` | Two changes to one page can be undone one after the other (0.117.0) | must | M | done | — |
| `957` | Undoing an undo leaves the record right (0.117.0) | must | M | done | — |
| `1009` | A value for one environment stays in its workspace (0.117.0) | must | S | done | 989 |
| `1011` | Several changes to one branch in a workspace publish and undo as one (0.117.0) | must | L | done | 955, 956, 957 |
| `1012` | What is made in a workspace goes last, as in Main (0.117.0) | must | S | done | — |
| `967` | Workspaces published together keep each other’s work (0.117.0) | must | M | done | — |
| `968` | Clearing out idle workspaces leaves the ones in use (0.117.0) | must | S | done | — |
| `969` | A scheduled release publishes at its time (0.117.0) | must | S | done | — |
| `1020` | Member types can be changed where a change was reported served (0.117.0) | must | S | done | — |
| `1021` | Nothing a workspace holds is lost with what it was in (0.117.0) | must | M | done | — |
| `1024` | What is made or moved goes only where it can be (0.117.0) | must | M | done | — |
| `971` | What was agreed to is what is published (0.117.0) | should | S | done | 967 |
| `999` | A file is never written over a change nobody saw (0.117.0) | must | M | done | 971 |
| `1039` | One package imported in a workspace and in Main stays one (0.117.0) | must | M | done | 1016, 1021 |
| `1025` | Every change finished in Main is announced (0.117.0) | should | S | done | — |
| `1015` | What is copied or put back in Main is a change like any other (0.117.0) | must | M | done | — |
| `1014` | A Library item in a folder is brought back in a workspace (0.117.0) | should | S | done | — |
| `970` | A change copied to another workspace keeps its move (0.117.0) | should | S | done | — |
| `1002` | Updating from Main finds no conflict in languages nobody changed (0.117.0) | should | S | done | — |
| `1017` | Smaller faults with the recycle bin (0.117.0) | could | S | done | 957 |
| `1018` | An undo leaves nothing out unsaid (0.117.0) | should | M | done | 956, 957 |
| `1023` | An undo puts each thing back where it was (0.117.0) | should | M | done | 1017, 1018 |
| `958` | A change reopened as a workspace holds all of it (0.117.0) | should | M | done | — |
| `996` | A type moved in Main is still the same type to a workspace (0.117.0) | must | L | done | — |
| `1040` | What is edited and then deleted in one workspace goes on the other site too (0.117.0) | must | S | done | — |
| `1041` | What is only in the recycle bin doesn’t stop a change from another site (0.117.0) | must | M | done | 430, 604 |
| `1043` | A page moved and taken down is taken down on the other site too (0.117.0) | must | S | done | — |
| `1044` | A draft in a language that isn’t published doesn’t stop a deletion on the other site (0.117.0) | must | S | done | — |
| `1045` | An edit to something in the bin leaves it in the bin on the other site (0.117.0) | must | S | done | — |
| `1048` | What is named in several languages is compared by those names (0.117.0) | must | S | done | — |
| `1050` | Nothing is left out of every list (0.117.0) | must | M | done | 1015, 1039 |
| `1051` | What a workspace has of an item is what it shows and publishes (0.117.0) | must | M | done | 1015, 1039 |
| `1052` | An import that changes nothing doesn’t say that it is done (0.117.0) | should | S | done | 1015, 1039 |
| `1053` | Undoing a restore of a Library folder leaves what was moved out of it (0.117.0) | should | S | done | 1015, 1018 |
| `1054` | An undo in a workspace puts an item back where it was (0.117.0) | must | M | done | 1017, 1018, 1039 |
| `1055` | Publishing a page beneath one that is down in Main says so (0.117.0) | should | S | done | 1017, 1039 |
| `1056` | A copy made in a workspace holds what the workspace has (0.117.0) | should | S | done | 1017, 1039 |
| `1059` | An undo puts an item back in its order after a later sort (0.117.0) | should | S | done | 1017 |
| `1060` | An undo in Main after a later step leaves things as they were, or is refused (0.117.0) | must | M | done | 1017, 1053 |
| `1061` | What a workspace sets live again has the workspace's text, not Main's newer (0.117.0) | must | S | done | 1051 |
| `943` | Media deleted by hand can be undone (0.117.0) | should | M | done | — |
| `959` | An undo and its versions say what they leave (0.117.0) | should | S | done | 955 |
| `1065` | What is below an item in the bin stays with it (0.117.0) | should | S | done | 1060 |
| `1070` | An undo puts an item back in its order beside a copy made since (0.117.0) | should | S | done | 1059 |
| `1132` | Emptying the media bin keeps what a workspace made there (0.117.0) | must | S | done | 961, 1021, 1050 |
| `1133` | Undoing an order leaves what came there since in its place (0.117.0) | must | M | done | 947, 1059, 1070, 1071 |
| `1049` | The random runs carry each change to a second site (0.117.0) | must | M | done | 938, 1043 |
| `1071` | An import undone in a workspace, and an undo in Main beside a workspace that went live (0.117.0) | must | S | done | 1070 |
| `1072` | Work reopened by an undo is shared with who had it (0.117.0) | should | S | done | — |
| `1084` | An undo brings a page back live, and a deletion out of the bin leaves the rest whole (0.117.0) | should | S | done | 1049 |
| `1075` | An edit published in Main arrives on the other site (0.117.0) | must | M | done | 1049 |
| `1076` | What is taken down on one site stays down on the other (0.117.0) | must | S | done | 1049 |
| `1077` | Who may see a page goes with it to the other site (0.117.0) | must | S | done | 1049 |
| `1083` | An open workspace is taken whole (0.117.0) | should | S | done | 1049 |
| `1147` | A change is there from when it is begun, and says how it stands (0.118.0) | must | M | done | — |
| `1160` | A test run leaves no database behind (0.118.0) | should | S | done | — |
| `1150` | What is in the recycle bin stays as it was deleted (0.118.0) | must | M | done | 1126 |
| `1116` | A workspace is published or given a time in Scheduling, on its own screen (0.118.0) | must | L | done | — |
| `1115` | In a workspace the bottom bar is the page’s, and Publish is beside the workspace’s name (0.118.0) | must | M | done | 1114, 1116 |
| `1161` | Undoing an edit leaves down a page deleted and restored since (0.118.0) | must | S | done | 1150 |
| `1159` | Undoing a sort in a workspace puts every item back where it was (0.118.0) | should | S | done | — |
| `1162` | Undoing a change that took down one language brings it back (0.118.0) | must | S | done | 1161 |
| `1148` | What is done in one step makes a change with no workspace (0.118.0) | must | L | done | 1114, 1147 |
| `1163` | Taking back a move or a deletion in a workspace leaves everything in its place (0.118.0) | should | S | done | 1159 |
| `1114` | What a workspace can hold opens read only in Main, with Edit in workspace (0.118.0) | must | L | done | — |
| `1117` | A workspace that puts a page up can be given a time to take it down (0.118.0) | must | L | done | 1116, 1148 |
| `1164` | What is undone in a workspace leaves the other media as they are (0.118.0) | should | S | done | 1163 |
| `1165` | Media published from a workspace is served at once, and logged as media (0.118.0) | should | S | done | — |
| `1171` | Media published from a workspace is announced as media (0.118.0) | must | S | done | 1165 |
| `1151` | Restoring something is a change (0.118.0) | must | L | done | 1148, 1150 |
| `1149` | Changes waiting, scheduled and published are listed, and each has a page (0.118.0) | must | L | done | 1116, 1147, 1148 |
| `1170` | A change the other site has undone isn’t brought as new (0.118.0) | must | S | done | — |
| `1121` | At the upgrade each person’s drafts in Main move into a workspace of their own (0.118.0) | must | L | done | 1114 |
| `1118` | Publish… and Unpublish… on a page in Main make a change with no workspace (0.118.0) | must | M | done | 1114, 1116, 1117, 1149 |
| `1152` | What is in the recycle bin goes by itself after a time (0.118.0) | must | M | done | 1150, 1151 |
| `1141` | A publish keeps Main’s order for an item both moved alike, and a move to another workspace takes the moves into it (0.118.0) | should | M | done | — |
| `1166` | Types and files in a workspace are changed as they were in Main (0.118.0) | should | M | done | — |
| `1154` | The recycle bin is a list of what was deleted (0.118.0) | must | L | done | 1114, 1149, 1151, 1152 |
| `1122` | A page has no times of its own, and each one waiting becomes a scheduled change (0.118.0) | must | L | done | 1116, 1117, 1121, 1148 |
| `1211` | On a page in Main, someone who may not publish asks for it (0.118.0) | should | S | done | 1138 |
| `1208` | The random sequences know a later name in Main is kept (0.118.0) | must | S | done | — |
| `1216` | A language taken down in Main comes down on the other site (0.118.0) | must | S | done | — |
| `1228` | A workflow saved on a site running older files keeps the others (0.118.0) | must | S | done | 1224 |
| `1218` | A workspace sent for approval doesn’t offer Undo change (0.118.0) | should | S | done | — |
| `1167` | In a workspace the history has its languages, and the trees their empty folders (0.118.0) | should | S | done | 1115 |
| `1214` | A loss with a long title can be approved (0.118.0) | should | S | done | — |
| `1204` | A change made in Main is sent without the member types it holds (0.118.0) | must | S | done | — |
| `1203` | A page made and then taken down stays down on the other site (0.117.1) | must | S | done | — |
| `1207` | A draft saved in Main isn't made live on the other site (0.117.1) | must | S | done | — |
| `1215` | A parent’s order is recorded whole, however many it holds (0.118.0) | should | S | done | — |
| `1138` | Someone who may not publish a workspace asks for it with Request to publish (0.118.0) | must | L | done | 1116, 1117, 1148, 1149 |
| `1252` | A definition changed in a workspace from the command line is in the audit log (0.118.0) | should | S | done | 1227 |
| `1227` | `components new` and `assets new` in a workspace ask who you are (0.118.0) | should | S | done | — |
| `1238` | A push that would be refused says only that (0.118.0) | should | S | done | — |
| `1229` | A type saved in Main stops no other server (0.118.0) | must | S | done | — |
| `1146` | A site says where two items share a place in the order, and puts it right (0.118.0) | should | S | done | 1133 |
| `1221` | A change holds public files (0.118.0) | must | L | done | 1098 |
| `1213` | A page still used in Main isn’t staged for deletion (0.118.0) | must | S | done | — |
| `1248` | A conflict is asked about when the item was restored in Main since (0.118.0) | should | S | done | — |
| `1246` | A deletion undone in a workspace leaves what is shown there as it was (0.118.0) | should | S | done | — |
| `1220` | A change holds the site’s own code and settings files, and its publish installs them (0.118.0) | must | L | done | 1098, 1120 |
| `1259` | A change holds the files of a site’s code that aren’t text (0.118.0) | must | M | done | 1220, 1221 |
| `1247` | A page can be deleted in a workspace after the page it was moved into is deleted in Main (0.118.0) | should | S | done | — |
| `1082` | An import, and the undo of one, can be taken to the other site (0.118.0) | should | S | done | 1049 |
| `1275` | A branch undone in a workspace goes to the recycle bin whole (0.118.0) | must | S | done | — |
| `1286` | Words published in a workspace are shown by every server (0.118.0) | must | S | done | — |
| `1298` | What is restored takes a place of its own where the same workspace also brings an order (0.118.0) | must | S to M | done | — |
| `1301` | An order made in a workspace counts what the workspace restores (0.118.0) | must | M | done | 1298 |
| `1297` | A server doesn't take its own change for another server's (0.118.0) | should | S | done | — |
| `1276` | A log entry names a type made in a workspace (0.118.0) | should | S | done | — |
| `1087` | What happens to an item’s place is written down once (0.118.0) | must | M | done | 1119 |
| `1311` | A blueprint that is published is not announced as a page (0.118.0) | must | S | done | — |
| `1257` | Making, publishing and undoing a change are waited for as jobs (0.118.0) | must | M | done | 1098, 1260 |
| `1312` | An undo of a restore gives the page back the name it had (0.118.0) | should | S | done | — |
| `1262` | A workspace approved or sent past approval is published though its server stops in between (0.118.0) | must | S | done | 1257 |
| `1329` | The recycle bin doesn't clear what an open workspace has edited (0.118.0) | must | S | done | 1152 |
| `1255` | User groups on a hosted site are set from the command line (0.118.0) | must | M | done | — |
| `1256` | Workflows and member types on a hosted site are set from the command line (0.118.0) | must | L | done | — |
| `1330` | A workspace that has been published takes nothing more (0.118.0) | must | S | done | — |
| `1293` | An import brings the folders that hold nothing (0.118.0) | must | M | done | 1119 |
| `1279` | A folder restored with what is in it arrives whole on a site that had deleted it for good (0.118.0) | must | M | done | — |
| `1302` | An undo made in a workspace leaves the bin, what the change made and the order as they were (0.118.0) | must | M | done | 1119 |
| `1333` | A change with no workspace has its conflicts settled on its own page (0.118.0) | must | S | done | 1148, 1149, 1302 |
| `1283` | A publish is stopped by what it breaks, not by a file that was broken before it (0.118.0) | must | S | done | 1119 |
| `1343` | The command line says why a publish or a revert was refused (0.118.0) | must | S | done | 1325 |
| `1273` | A Library folder is deleted in one step where nothing in it is in use (0.118.0) | must | M | done | 1119 |
| `1340` | Publish alone publishes what others wrote in a workspace (0.118.0) | must | S | done | 1119 |
| `1354` | What is in the recycle bin doesn't keep a Library folder from being deleted (0.118.0) | must | S | done | 1273 |
| `1355` | Save waits for a file that is on its way (0.118.0) | must | S | done | 581 |
| `1349` | Edit in workspace is one click, and a workspace is renamed from the bar (0.118.0) | must | M | done | 1119 |
| `1357` | The code editor knows the workspace's types (0.118.0) | must | S | done | 392, 747, 1114 |
| `1358` | A language that was added is shown as saved (0.118.0) | must | S | done | — |
| `1124` | The pairs and sequences of operations do their work in workspaces (0.118.0) | must | L | backlog | 1119, 1120, 1126, 1148 |
| `1325` | Taking back a published change is called Revert (0.118.0) | should | M | done | 1119 |

### Epic T — Types and templates

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `496` | A content type is a TypeScript file, read and never run | should | L | done | — |
| `497` | A save edits a type's file in place and keeps its comments | should | L | done | 496 |
| `498` | A page type has exactly one template, found by its name | should | M | done | 496 |
| `499` | A template is typed from its type's file | should | M | done | 496, 498 |
| `500` | Types listed by kind, in folders that are the folders on disk | should | M | done | 496, 497, 498 |
| `501` | A type's template and source are tabs on the type | should | XL | done | 497, 498, 499, 500 |
| `502` | A site's set-up in TypeScript | should | L | done | 496, 497 |
| `511` | A form's workflows are its handlers | should | M | done | none |
| `503` | Forms and workflows in TypeScript, with typed entries | should | XL | done | 496, 497, 511 |
| `504` | Content files in TypeScript, checked against their types | should | L | done | 496 |
| `505` | Workspaces, changes and bundles carry the new files | should | L | done | 496, 497, 498, 500, 502, 503, 504 |
| `507` | A site converted with one command | should | L | done | 496, 498, 499, 502, 503, 504, 505 |
| `508` | The public package writes the new files | should | M | done | 496, 499, 502, 503, 504 |
| `509` | No TOML left, and a page's stored template dropped | should | L | done | 496, 497, 498, 499, 500, 501, 502, 503, 504, 505, 507, 508 |
| `510` | A type's kind changed from the back office | could | M | done | 500, 520 |
| `912` | A type that allows itself keeps that when it is made (0.116.0) | should | S | done | 906 |
| `903` | A type or data type that is deleted is gone from every list (0.116.0) | must | M | done | 892 |
| `904` | A block type composed of another stops no workspace (0.116.0) | must | S | done | 892 |
| `923` | Compositions offered are ones a save takes, and nothing is left out silently (0.116.0) | should | S | done | 904 |
| `933` | A field made again under another key keeps its values in every workspace (0.116.0) | must | S | done | 903, 928 |
| `936` | A site's definitions are written in the same order every time (0.116.0) | must | S | done | — |
| `1005` | A type that is refused is not left half made (0.117.0) | should | S | done | — |
| `1004` | A folder of types may have any name (0.117.0) | must | M | done | — |
| `1007` | Smaller faults found beside folders’ names and ids (0.117.0) | could | S | done | 1004 |
| `972` | A type others are built from can’t be deleted from under them (0.117.0) | must | S | done | — |
| `973` | Blocks inside areas survive a sync (0.117.0) | must | M | done | — |
| `974` | Purging types leaves what a workspace still uses (0.117.0) | must | S | done | — |
| `976` | A required field can be renamed and released (0.117.0) | must | S | done | — |
| `998` | A type’s new layout is published (0.117.0) | must | M | done | — |
| `1008` | A type deleted or moved goes whole (0.117.0) | should | S | done | 1005 |
| `1013` | A type deleted and made again, or undone with its pages (0.117.0) | should | S | done | 972 |
| `1028` | What is restored or paused as it is deleted stays (0.117.0) | must | S | done | — |
| `975` | A field given another editor keeps and holds its text (0.117.0) | must | L | done | — |
| `997` | Folders of copies and of the bin are told rightly (0.117.0) | should | S | done | — |
| `1026` | A type renamed in a workspace is published with its items (0.117.0) | must | S | done | — |
| `1062` | A start refused for a removed type and a lost value can be forced (0.117.0) | should | S | done | 975 |
| `1063` | A block type in use isn't removed without a word (0.117.0) | must | M | done | 1026 |
| `1129` | An item edited where its deletion is taken isn’t deleted without a word (0.117.0) | must | S | done | 1044 |
| `1130` | What is typed in a field given another editor is kept once Main has that editor too (0.117.0) | must | S | done | 975 |
| `1131` | A publish leaves a field Main gave another editor as Main has it (0.117.0) | must | M | done | 975 |
| `1027` | A release asks about what its workspaces do to each other (0.117.0) | should | S | done | — |
| `977` | A sync’s smaller faults (0.117.0) | could | S | done | — |
| `1109` | A server that waits for a restart after types are published says so (0.118.0) | should | S | done | 1111 |
| `1205` | A template deleted in a workspace is deleted where Main moved it (0.118.0) | should | S | done | — |
| `1127` | A field renamed under a prepared sync keeps its old name until the cut-over, where the name is used again (0.118.0) | should | S | done | 977 |
| `1142` | A field given another editor in a workspace: values joined after an import, blocks in the workspace’s own fields, and a forced upgrade (0.118.0) | should | M | done | 1130, 1131 |
| `1239` | A workspace’s code isn’t saved while editing is paused (0.118.0) | must | S | done | — |
| `1242` | A field renamed in a workspace is told as a rename (0.118.0) | should | S | done | — |
| `1251` | A type takes the name another leaves in the same publish (0.118.0) | must | S | done | 1242 |
| `1261` | A site taken to an earlier version keeps drawing what it has (0.118.0) | must | S | done | — |
| `1337` | A field in a group or tab its type doesn’t have is refused by name (0.118.0) | must | S | done | — |
| `1285` | A type that is broken in Main can be mended, and stops no other type being saved (0.118.0) | must | M | done | 1119 |


### Epic U — The Components tab

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `520` | Content types in one folder tree | must | L | done | — |
| `527` | Definitions kept in `components/`, as code | must | L | done | 520 |
| `521` | A site converted to the new layout | must | L | done | 520, 527 |
| `522` | Components: one tree, with content types in one list | must | L | done | 520 |
| `526` | A type's Structure settings are under Settings | should | M | done | — |
| `523` | A new content type asks for its kind | must | M | done | 522 |
| `524` | Shared code, forms and workflows in the tree; the Code tab goes | must | M | done | 522 |
| `525` | Media, member and data types as rows of the tree | should | M | done | 522, 523, 527 |
| `531` | The 0.94 notes say exactly which bundles and extensions are refused | could | S | done | 521 |
| `532` | Every row of Components has its own icon and a count | should | S | done | 524, 525 |
| `645` | Server actions in the back office | should | M | done | 644 |
| `713` | An action is made from the Components tree | must | M | done | 645 |
| `759` | Every component's code editor fills its column, with a panel that opens and closes | should | M | done | — |
| `760` | The code editor knows the types a shop or a form is written with | should | S | done | — |

### Epic V — Commerce

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `565` | A site names its commerce platform | should | M | done | — |
| `566` | An editor picks products and collections | should | L | done | 565 |
| `567` | A template reads a page's products | should | L | done | 565, 566 |
| `568` | Prices and stock are never long out of date | should | L | done | 565 |
| `569` | Shopify as the first platform | should | L | done | 565, 568 |
| `570` | Every product has a page | should | XL | done | 567, 568 |
| `571` | Visitors browse and search the shop | should | L | done | 567 |
| `572` | A visitor fills a cart and checks out | should | XL | done | 565 |
| `573` | A customer signs in with their shop account | could | L | done | 569, 572 |
| `574` | An administrator sees how the shop is connected | should | M | done | 566, 568 |
| `575` | A site from Umbraco Commerce points at its products | could | M | done | 566 |
| `576` | The shop is documented, and in the demo | should | L | done | 570, 571, 572 |
| `580` | A site open only to its users still takes its shop's notices | should | S | done | 446, 568 |
| `578` | Harbourstone sells from a real Shopify store | should | L | done | 576 |
| `641` | A shop set up from the command line | should | S | done | — |
| `848` | The demo shop shows its bottles | must | S | done | 576 |
