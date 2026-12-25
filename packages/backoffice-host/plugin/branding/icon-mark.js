/**
 * The Crombolo mark as a registry icon, served in place of the vendored
 * `icon-umbraco.js` (see `BRANDED_ASSETS` in `graphics.ts`).
 *
 * `icon-registry.js` keeps this name out of the icon picker, so nothing in the
 * interface offers it. This exists because the registry is addressed by name
 * and any element may ask for one, so the glyph behind the name is ours rather
 * than the roundel.
 *
 * `currentColor` and no explicit size, as every icon in the registry: the
 * consumer sets both. The mask id is namespaced because `uui-icon` inlines this
 * markup into the page, where a bare `id="b"` would collide with the marks in
 * the shells.
 */
export default `<svg xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="81.25 269.75 237.5 237.5"><defs><mask id="crombolo-icon-mark"><rect x="83.25" y="271.75" width="233.5" height="233.5" fill="#fff"/><g transform="translate(200 388.5) scale(1.1675)" fill="none"><path d="M53.51 48.18A72 72 0 1 1 53.51 -48.18" stroke="#000" stroke-width="16"/><path d="M37.90 34.13A51 51 0 1 1 37.90 -34.13" stroke="#000" stroke-width="16"/><path d="M22.29 20.07A30 30 0 1 1 22.29 -20.07" stroke="#000" stroke-width="16"/></g></mask></defs><circle cx="200" cy="388.5" r="116.75" mask="url(#crombolo-icon-mark)"/></svg>`
