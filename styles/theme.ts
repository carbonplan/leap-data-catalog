import { Theme } from 'theme-ui'

export const theme: Theme = {
  space: [0, 4, 8, 16, 24, 32, 48, 64, 96, 128, 172, 256, 512],
  fonts: {
    body: 'relative-book-pro, Roboto, system-ui, -apple-system, BlinkMacSystemFont',
    faux: 'relative-faux-book-pro, Roboto, system-ui, -apple-system, BlinkMacSystemFont',
    heading:
      'relative-medium-pro, Roboto, system-ui, -apple-system, BlinkMacSystemFont',
    mono: 'relative-mono-11-pitch-pro, Menlo, monospace',
  },
  fontSizes: [12, 14, 16, 18, 24, 34, 48, 64, 80, 96, 128],
  letterSpacings: {
    body: '0.01em',
    mono: '0.07em',
    faux: '0.05em',
    heading: '-0.015em',
    smallcaps: '0.07em',
  },
  fontWeights: {
    body: 400,
    heading: 400,
    bold: 400,
  },
  lineHeights: {
    body: 1.35,
    heading: 1.05,
    h1: 1.05,
    h2: 1.1,
    h3: 1.2,
  },
  colors: {
    text: '#1b1e23',
    background: '#FFFFFF',
    primary: '#1b1e23',
    secondary: '#62676e',
    line: '#dcdddd',
    muted: '#b9b9bb',
    hinted: '#f2f2f1',
    red: '#f07071',
    orange: '#ea9755',
    yellow: '#d4c05e',
    green: '#7eb36a',
    teal: '#64b9c4',
    blue: '#85a2f7',
    purple: '#bc85d9',
    pink: '#e587b6',
    grey: '#a9b4c4',
    // CarbonPlan dark palette
    modes: {
      dark: {
        text: '#ebebec',
        background: '#1b1e23',
        primary: '#ebebec',
        secondary: '#808080',
        line: '#303439',
        muted: '#4a4d52',
        hinted: '#26292e',
      },
    },
  },
  layout: {
    container: {
      px: [3, 4, 5, 6],
    },
  },
  styles: {
    root: {
      fontFamily: 'body',
      lineHeight: 'body',
      fontWeight: 'body',
      // Plain links follow the page; classes still override this.
      a: { color: 'text' },
      code: { fontFamily: 'mono' },
      letterSpacing: 'body',
      scrollBehavior: 'smooth',
      // CarbonPlan's scrollbar colours, inherited by every scrolling box.
      scrollbarColor: 'rgb(128, 128, 128, 0.5) transparent',
    },
    a: {
      color: 'text',
      '@media (hover: hover) and (pointer: fine)': {
        '&:active': {
          color: 'text',
        },
        '&:hover': {
          color: 'secondary',
        },
      },
      textDecoration: 'underline',
      cursor: 'pointer',
    },
    pre: {
      p: [3, 3, 3, 4],
      fontSize: [1, 1, 1, 2],
      fontFamily: 'mono',
      letterSpacing: 'mono',
      borderRadius: '1px',
      overflowWrap: 'break-word' as const,
      wordWrap: 'break-word' as const,
      wordBreak: 'break-word' as const,
      whiteSpace: 'break-spaces' as const,
      color: 'primary',
      bg: 'hinted',
      '.comment,.prolog,.doctype,.cdata,.punctuation,.operator,.entity,.url': {
        color: 'secondary',
      },
      '.property,.boolean,.deleted,.class-name,.variable': {
        color: 'primary',
      },
      '.function,.boolean,.number,.constant,.symbol,.class-name': {
        color: 'primary',
      },
      '.atrule, .attr-value, .keyword': {
        color: 'primary',
      },
      '.selector, .string, .char, .inserted': {
        color: 'secondary',
      },
    },
  },
  breakpoints: ['40em', '64em', '102em'],
  config: {
    initialColorModeName: 'light',
    printColorModeName: 'light',
    useColorSchemeMediaQuery: true,
  },
}
