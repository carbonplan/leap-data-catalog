/** @jsxImportSource theme-ui */
import { CopyButton } from '@/components/copy-button'
import { phone } from '@/components/styles'
import '@/utils/highlight'
import { Code } from '@carbonplan/prism'

// The theme's hues are too pale for text, so each is mixed with the text colour of the mode.
const ink = (color: string) =>
  `color-mix(in srgb, var(--theme-ui-colors-${color}) 50%, var(--theme-ui-colors-text))`

export const CodeBlock = ({ code }: { code: string }) => (
  <div
    sx={{
      position: 'relative',
      '& pre': {
        m: 0,
        pr: 8,
        fontSize: 1,
        whiteSpace: 'pre-wrap',
        [phone]: { pt: '44px', pr: 3 },
      },
      // Lines wrap; the hanging indent tells a wrapped line from a new one.
      '& pre > div': { pl: '2ch', textIndent: '-2ch' },
      '& pre .comment': { color: ink('secondary') },
      '& pre .string': { color: ink('green') },
      '& pre .number, & pre .boolean': { color: ink('red') },
      '& pre .function': { color: ink('blue') },
      '& pre .keyword': { color: ink('purple') },
    }}
  >
    <CopyButton
      text={code}
      label='code'
      sx={{ position: 'absolute', top: '6px', right: 3 }}
    />
    <Code language='python' theme='polychrome'>
      {code}
    </Code>
  </div>
)
