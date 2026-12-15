/** A small XML reader for files from outside (story 585): elements and text, no DTDs or entities of its own. */

export interface XmlElement {
  /** Without its prefix. */
  name: string
  attributes: Record<string, string>
  children: Array<XmlElement | string>
}

export class XmlError extends Error {}

const MAX_DEPTH = 200
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([A-Za-z_][^\s/>]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+/y

const local = (name: string) => name.slice(name.indexOf(':') + 1)

const decode = (text: string) =>
  text.replace(/&(#\d+|#x[0-9a-f]+|\w+);|&/gi, (entity, name: string | undefined) => {
    if (name?.startsWith('#')) {
      const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
      if (code > 0 && code <= 0x10ffff) return String.fromCodePoint(code)
    }
    const known = name === undefined ? undefined : ENTITIES[name]
    if (known === undefined) throw new XmlError(`"${entity}" is not something XML knows.`)
    return known
  })

export const escapeXml = (text: string): string =>
  text
    // XML 1.0 has no way to write these at all.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the characters XML refuses
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\r', '&#13;')

export function parseXml(source: string): XmlElement {
  const text = source.replace(/^﻿/, '')
  if (/<!DOCTYPE/i.test(text)) throw new XmlError('A file with a DOCTYPE is not taken.')
  const root: XmlElement = { name: '', attributes: {}, children: [] }
  const stack = [root]
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex
    const token = TOKEN.exec(text)
    if (!token) throw new XmlError(`It cannot be read from character ${at + 1}.`)
    const [whole, cdata, closing, opening, attributes, empty] = token
    const top = stack.at(-1) as XmlElement
    if (cdata !== undefined) top.children.push(cdata)
    else if (closing !== undefined) {
      if (stack.length === 1 || local(closing) !== top.name)
        throw new XmlError(`</${closing}> closes nothing.`)
      stack.pop()
    } else if (opening !== undefined) {
      const element: XmlElement = { name: local(opening), attributes: {}, children: [] }
      for (const [, name, double, single] of (attributes ?? '').matchAll(
        /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
      ))
        element.attributes[name as string] = decode(double ?? single ?? '')
      top.children.push(element)
      if (!empty) {
        if (stack.length > MAX_DEPTH) throw new XmlError('It is nested too deeply.')
        stack.push(element)
      }
    } else if (!whole.startsWith('<')) {
      if (stack.length > 1) top.children.push(decode(whole.replace(/\r\n/g, '\n')))
      else if (whole.trim()) throw new XmlError('There is text outside its elements.')
    }
  }
  if (stack.length > 1) throw new XmlError(`<${stack.at(-1)?.name}> is never closed.`)
  const elements = root.children.filter((c): c is XmlElement => typeof c !== 'string')
  if (elements.length !== 1) throw new XmlError('It holds no XML document.')
  return elements[0] as XmlElement
}

export const childrenNamed = (element: XmlElement, name: string): XmlElement[] =>
  element.children.filter((c): c is XmlElement => typeof c !== 'string' && c.name === name)
