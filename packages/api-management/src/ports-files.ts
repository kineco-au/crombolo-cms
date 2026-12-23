/**
 * File-system areas of the Settings section — partial views, stylesheets and
 * scripts — where the files on disk are the entities and their paths
 * (`/folder/site.css`, relative to the area's root) are their ids.
 */

export interface FileEntry {
  path: string
  name: string
  parentPath: string | null
  isFolder: boolean
  hasChildren: boolean
}

export interface FileContent {
  path: string
  name: string
  parentPath: string | null
  content: string
}

/** Umbraco's file-system operation statuses. */
export type FileStatus =
  | 'AlreadyExists'
  | 'NotFound'
  | 'ParentNotFound'
  | 'InvalidName'
  | 'InvalidFileExtension'
  | 'NotEmpty'
  /** Crombolo: the site keeps these files read-only in the back office (story 337). */
  | 'ReadOnly'
  /** Crombolo: a component saved in a workspace must compile (story 377). */
  | 'DoesNotCompile'
  /** Crombolo: the site's routes would not serve after this (story 767). */
  | 'RouteRefused'
  /** Crombolo: the site's middleware would not run after this (story 770). */
  | 'MiddlewareRefused'
  /** Crombolo: a workspace keeps files of up to a megabyte (story 377). */
  | 'TooLarge'

/** Why the back office may not change a template, stylesheet or script here (story 337). */
export const CONTENT_FILES_READ_ONLY =
  "This site doesn't allow templates, stylesheets and scripts to be changed in the back office."

export type FileResult =
  | { ok: true; path: string }
  | { ok: false; status: FileStatus; detail?: string }

export interface FileSystemPort {
  /** Folders then files, each by name; the root when `parentPath` is null. */
  children(parentPath: string | null): Promise<FileEntry[] | undefined>
  entry(path: string): Promise<FileEntry | undefined>
  read(path: string): Promise<FileContent | undefined>
  /** `by` is the person's key, for the change a direct edit is recorded as (story 381). */
  create(parentPath: string | null, name: string, content: string, by?: string): Promise<FileResult>
  update(path: string, content: string, by?: string): Promise<FileResult>
  rename(path: string, name: string, by?: string): Promise<FileResult>
  delete(path: string, by?: string): Promise<FileResult>
  createFolder(parentPath: string | null, name: string): Promise<FileResult>
  deleteFolder(path: string): Promise<FileResult>
}

/** A partial view snippet the "create from snippet" dialog offers. */
export interface Snippet {
  id: string
  name: string
  content: string
}
