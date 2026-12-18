export type Inline =
  | { kind: 'text' | 'code' | 'bold'; text: string }
  | { kind: 'link'; text: string; url: string }

// The markdown upstream (dynamical.org) descriptions use: `code`, **bold** and [label](https://...).
const INLINE = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g

export const inlineParts = (s: string): Inline[] => {
  const parts: Inline[] = []
  let at = 0
  for (const m of s.matchAll(INLINE)) {
    if (m.index > at) parts.push({ kind: 'text', text: s.slice(at, m.index) })
    const [, code, bold, label, url] = m
    parts.push(
      code !== undefined
        ? { kind: 'code', text: code }
        : bold !== undefined
          ? { kind: 'bold', text: bold }
          : { kind: 'link', text: label, url },
    )
    at = m.index + m[0].length
  }
  if (at < s.length) parts.push({ kind: 'text', text: s.slice(at) })
  return parts
}
