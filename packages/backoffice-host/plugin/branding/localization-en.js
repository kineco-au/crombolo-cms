/**
 * The strings that name the product, in the flows crombolo actually has.
 *
 * A `localization` extension rather than a patched `assets/lang/en.js`: the
 * vendored client is served unmodified, and `vendor:backoffice` would overwrite
 * any edit to it on the next upgrade. Overriding through the extension point
 * survives that.
 *
 * Registered with a weight **below** the core dictionary's, because the registry
 * sorts highest-to-lowest and applies in that order — so the lowest weight is the
 * one that wins. See `localization.registry.js`: `$weight: extension.weight ?? 100`.
 *
 * Only what a person reads in a flow this CMS implements. Strings about
 * `appsettings.json`, IIS permissions or the .NET installer are left alone: they
 * name real things that are not ours to rename, and the features they belong to
 * are not built. Examine is the exception: the search dashboard is built, over
 * the database's own indexes, so its tab and heading say what it is.
 *
 * `sections` and `packager` are the other kind of rename: not the product's name
 * but a feature's. Umbraco's Packages section builds a `.umb` file; the artifact
 * here is a bundle (`docs/bundles.md`), so the section and the flow that
 * builds one say so. `build-localizations.ts` reads this file for its key set and
 * rewrites only values that name the product, so these pass through untouched and
 * every other language keeps its own word.
 */
export default {
  login: {
    instruction: 'Sign in to Crombolo',
    userInviteWelcomeMessage:
      "Hello there and welcome to Crombolo! In just 1 minute you'll be good to go, we just need you to setup a password.",
    userInviteExpiredMessage:
      'Welcome to Crombolo! Unfortunately your invite has expired. Please contact your administrator to get a new one.',
  },
  user: {
    yourHistory: 'Your history',
    sectionsHelp: 'Pages needs Content. Settings changes the whole site, so give it with care.',
    changePasswordDescription:
      "You can change your password for accessing the Crombolo backoffice by filling out the form below and click the 'Change Password' button",
    createUserHelp:
      'Create new users to give them access to Crombolo. When a new user is created a password will be generated that you can share with them.',
    inviteUserHelp:
      'Invite new users to give them access to Crombolo. An invite email will be sent to the user with information on how to log in.',
    noConsole: 'Disable Crombolo Access',
    userCreatedSuccessHelp:
      'The new user has successfully been created. To log in to Crombolo use the password below.',
    userInvitedSuccessHelp:
      'An invitation has been sent to the new user with details about how to log in to Crombolo.',
    userinviteWelcomeMessage:
      "Hello there and welcome to Crombolo! In just 1 minute you'll be good to go, we just need you to setup a password and add a picture for your avatar.",
    userinviteExpiredMessage:
      'Welcome to Crombolo! Unfortunately your invite has expired. Please contact your administrator to get a new one.',

    // The heading over the remote permissions (story 107) in a user group.
    'permissionsEntityGroup_crombolo-remote': 'Moving whole sites',
  },
  general: {
    umbracoInfo: 'Crombolo info',
  },
  // A field with one value for every language (story 581).
  content: {
    shared: 'All languages',
    sharedAcrossCultures: 'All languages',
  },
  contentTypeEditor: {
    cultureInvariantLabel: 'All languages',
  },
  visuallyHiddenTexts: {
    searchOverlayTitle: 'Search the Crombolo backoffice',
  },
  dashboardTabs: {
    contentIntro: 'Welcome to Crombolo',
    // Search here is the database's own (docs/search.md), not Examine.
    settingsExamine: 'Search indexes',
  },
  examineManagement: {
    manageIndexes: 'Manage search indexes',
  },
  languages: {
    defaultLanguageHelp: 'A Crombolo site can only have one default language set.',
  },
  member: {
    externalMemberDescription:
      'This member is managed by an external authentication provider. Identity data such as email and username is maintained by the provider, not Crombolo.',
  },
  paste: {
    errorMessage:
      "The text you're trying to paste contains special characters or formatting. This could be caused by copying text from Microsoft Word. Crombolo can remove special characters or formatting automatically, so the pasted content will be more suitable for the web.",
  },
  dashboard: {
    nothinghappens: "If Crombolo isn't opening, you might need to allow popups from this site",
  },
  sections: {
    packages: 'Bundles',
  },
  create: {
    // The create options on the Components tree. The folder option is Umbraco's
    // own and already reads correctly.
    newEmptyPartialView: 'Component',
    newModule: 'Module',
    newPartialViewFromSnippet: 'Component from snippet',
  },
  treeHeaders: {
    // Components, modules, stylesheets and scripts: more than templates.
    templatingGroup: 'Code',
    // One tree over one directory: templates and partial views are the same
    // kind of file here, and what makes one a template is that a content type
    // names it, not where it sits.
    partialViews: 'Shared components',
  },
  packager: {
    createPackage: 'Create bundle',
    noPackagesCreated: 'No bundles have been created yet',
  },
  logViewer: {
    // The two items `log-viewer-menu.js` keeps and repoints at this project's
    // repository. The keys stay Umbraco's, as every key here does; only what a
    // person reads changes, so the generated languages rename the product in
    // their own wording and keep pointing at the same two items.
    searchUmbracoSource: 'Search Crombolo source',
    searchWithinUmbracoSourceCodeOnGithub: 'Search within Crombolo source code on GitHub',
    searchUmbracoIssues: 'Search Crombolo issues',
    searchUmbracoIssuesOnGithub: 'Search Crombolo issues on GitHub',
  },
  redirectUrls: {
    // Followed by `CROMBOLO_TRACK_REDIRECTS`, which `vendor:backoffice` puts in
    // place of the .NET setting; it tracks when true, the inverse of Umbraco's.
    disableUrlTrackerInstruction:
      "Redirect URL tracking is set in the site's environment. To turn it off, set this variable to false:",
    enableUrlTrackerInstruction:
      "Redirect URL tracking is set in the site's environment. To turn it on, set this variable to true, or remove it:",
  },
  // Story 391: what Umbraco calls its Production runtime mode is CROMBOLO_CODE=locked here.
  template: {
    productionMode: 'Code locked',
    runtimeModeProduction:
      'The code is locked on this site: its templates, stylesheets and scripts are changed where its files are kept.',
  },
  // Settings → Caching: what reloading the in-memory cache does, in plain words.
  nuCache: {
    memoryCacheDescription:
      'Rebuild the in-memory cache to force a refresh of cached content. This will not cause any system downtime. A cache refresh triggers a reload on all servers in the environment.',
    databaseCacheDescription:
      'This button lets you rebuild the database cache. Rebuilding can be slow.',
  },
  defaultdialogs: {
    linkYourConfirm:
      'You are about to link your Crombolo and {0} accounts and you will be redirected to {0} to complete the process.',
    unLinkYourConfirm:
      'You are about to un-link your Crombolo and {0} accounts and you will be logged out.',
  },
}
