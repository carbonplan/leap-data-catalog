import { defaultProps } from 'prism-react-renderer'

// Prism colours Python function definitions only, and the snippets are mostly calls.
// @carbonplan/prism highlights with this same Prism instance.
const { languages } = defaultProps.Prism as unknown as {
  languages: {
    insertBefore: (lang: string, before: string, rules: object) => void
  }
}
languages.insertBefore('python', 'keyword', {
  call: { pattern: /\b[a-z_]\w*(?=\()/i, alias: 'function' },
})
