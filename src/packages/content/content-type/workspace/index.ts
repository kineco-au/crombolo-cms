export type * from './content-type-workspace-context.interface.js';
export * from './content-type-workspace-context-base.js';

/** Crombolo: loads the design editor, for a view that shows it inside another. */
export const loadContentTypeDesignEditor = () => import('./views/design/content-type-design-editor.element.js');
