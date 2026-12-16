/**
 * Crombolo's seams in the back office: the places Crombolo's plugin plugs in
 * behaviour of its own, set at start-up. Each is optional, and unset leaves
 * Umbraco's behaviour as it was. Kept to the seam itself, so the logic and its
 * tests stay with Crombolo and this fork stays small to rebase.
 */
export interface UmbCromboloViewEditor {
	/** The language monaco uses for the view. */
	language: string;
	/** Run before the editor is created, once per editor. */
	prepare?(): Promise<void>;
	/** Run once the editor exists, with monaco's editor. */
	created?(editor: unknown): void;
	/** Text inserted at the cursor, in the view's dialect. */
	insert?(text: string): string;
}

export interface UmbCromboloInsert {
	label: string;
	/** What to insert, in the views' dialect, or undefined when the user chose nothing. */
	pick(host: HTMLElement): Promise<string | undefined>;
}

export interface UmbCromboloNameSuffixes {
	/** The endings a name may have, in order; '' for none. */
	options: Array<{ value: string; label: string }>;
	/** The one chosen while the name is still empty. */
	initial: string;
}

/** A code editor theme's additions: rules after its own, colours over its own. */
export interface UmbCromboloThemeOverride {
	rules?: Array<{ token: string; foreground?: string; background?: string; fontStyle?: string }>;
	colors?: Record<string, string>;
}

/** What a document type is made as: it decides what its Settings tab shows. */
export type UmbCromboloTypeKind = 'page' | 'block' | 'composition';

/** Which of the two sites the back office shows: this one, or the live one (story 545). */
export type UmbCromboloSide = 'here' | 'live';

/** A section as the sides read it. */
export interface UmbCromboloSideSection {
	alias: string;
	meta: { pathname: string; cromboloSide?: string };
}

/** Where a site names its live site, the sections each side lists and the addresses they open at. */
export interface UmbCromboloSides {
	/** The side an address is on. */
	sideOf(pathname: string): UmbCromboloSide;
	/** The sides a section opens on. */
	sidesOf(section: UmbCromboloSideSection): Array<UmbCromboloSide>;
	/** A section's address on a side, below the back office. */
	pathOf(section: UmbCromboloSideSection, side: UmbCromboloSide): string;
	/** Where an address of a section that moved sides opens now, or undefined. */
	forward(pathname: string, search: string): string | undefined;
	/** A section opening on the live side: the page shown in its place, or undefined to open it. */
	away(section: UmbCromboloSideSection): Promise<HTMLElement | undefined>;
}

/** What visitors search, as Settings → Caching shows and empties it (story 588). */
export interface UmbCromboloSiteSearch {
	/** The pages visitors can find and those waiting to be indexed, or undefined when it cannot be read. */
	state(): Promise<{ pages: number; pending: number } | undefined>;
	/** Empties it and indexes every page again; false when that failed. */
	clear(): Promise<boolean>;
}

export interface UmbCromboloHooks {
	/** Site search, for Settings → Caching. Unset, it is not shown there. */
	siteSearch?: UmbCromboloSiteSearch;
	/** The two sides, where the site names its live site. Unset, every section is this site's. */
	sides?: UmbCromboloSides;
	/** How much waits in a section on a side, shown on its tab above 0. Announced by `crombolo:section-counts`. */
	sectionCount?(alias: string, side: UmbCromboloSide): number | undefined;
	/** What else to say when an item is about to be trashed, or undefined for nothing. */
	trashNote?(entityType: string, unique: string): Promise<string | undefined>;
	/** An element beside a field's name in an item's editor, in the language it is edited in, or undefined. */
	propertyMark?(field: { alias: string; name: string; culture: string | null }): HTMLElement | undefined;
	/** Additions to the code editor's themes, by name (`umb-light`, `umb-dark`), merged in when each is defined. */
	codeEditorThemes?(): Record<string, UmbCromboloThemeOverride> | undefined;
	/** For an item of this content type: its name typed without an ending, chosen from these. */
	nameSuffixes?(contentTypeUnique: string): UmbCromboloNameSuffixes | undefined;
	/** For a code editor in `language`: how a view is edited, or undefined to leave it as it is. */
	viewEditor?(language: string): UmbCromboloViewEditor | undefined;
	/** The content of a new template. */
	templateScaffold?(): string;
	/** The content of a new, empty partial view. */
	partialViewScaffold?(): Promise<string | undefined>;
	/** A template's content with its layout set to `alias`, or removed when null. */
	writeLayout?(content: string, alias: string | null): string;
	/** A snippet as a view written in the views' dialect would hold it. */
	translateSnippet?(snippet: string): string;
	/** The name of the views' dialect, as a code sample's label shows it. */
	viewLanguageLabel?: string;
	/** Hide the inserts a view in the views' dialect cannot take: partial views and sections. */
	hideRazorInserts?: boolean;
	/** Offer the partial view insert even with `hideRazorInserts`, the dialect writing its import. */
	showPartialViewInsert?: boolean;
	/** Inserts of the plugin's own, after Umbraco's: each picks what to insert, or nothing. */
	extraInserts?: Array<UmbCromboloInsert>;
	/** An entity's editor is loading it; the returned function is called once it has. */
	onEntityLoad?(entityType: string, unique: string): (() => void) | undefined;
	/** Why a page's notifications cannot be chosen here, or undefined when they can. */
	notificationsUnavailable?(): Promise<string | undefined>;
	/** A dictionary item's words, for a label's `{#name}` that names no term of the back office's own. */
	dictionaryWord?(name: string): Promise<string | undefined>;
	/**
	 * A page's template is its type's: where "Edit template" opens it, for those who may
	 * change it, or undefined. Set, the page's Info offers nothing to choose or remove.
	 */
	typeTemplateHref?(documentTypeUnique: string): Promise<string | undefined>;
	/** A document type's kind, or undefined to take it from whether it is an element type. */
	typeKind?(documentTypeUnique: string): Promise<UmbCromboloTypeKind | undefined>;
}

export const umbCromboloHooks: UmbCromboloHooks = {};
