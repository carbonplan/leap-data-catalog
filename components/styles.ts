import { ThemeUICSSObject } from 'theme-ui'

// The only two breakpoints: one column below `narrow`, phone tweaks below `phone`.
export const narrow = '@media (max-width: 940px)'
export const phone = '@media (max-width: 600px)'

export const TITLE_SIZE = 'clamp(30px, 4vw, 44px)'
// Height of the catalog's sticky title and search: 36 + 20 + 44 + 12 px around the title line.
export const STICKY_TOP = `calc(112px + 1.05 * ${TITLE_SIZE})`

export const wrapSx: ThemeUICSSObject = {
  maxWidth: 1360,
  mx: 'auto',
  px: 5,
  [narrow]: { px: 3 },
}

export const labelSx: ThemeUICSSObject = {
  fontFamily: 'heading',
  fontSize: 0,
  fontWeight: 500,
  letterSpacing: 'smallcaps',
  textTransform: 'uppercase',
  color: 'secondary',
}

export const headingSx: ThemeUICSSObject = {
  m: 0,
  fontFamily: 'heading',
  fontWeight: 700,
  letterSpacing: 'heading',
  textWrap: 'balance',
}

/** For CarbonPlan's Button. Padding makes it easier to hit; the component has none. */
export const buttonSx: ThemeUICSSObject = {
  py: 2,
  fontFamily: 'heading',
  fontWeight: 500,
  // One size per breakpoint: CarbonPlan's controls set larger text on wide screens.
  fontSize: [0, 0, 0, 0],
  letterSpacing: 'smallcaps',
  lineHeight: 1.2,
  textTransform: 'uppercase',
  whiteSpace: 'nowrap',
}

/** For the wrapper and the inner select of CarbonPlan's Select: long names shrink to the space there is. */
export const selectSx: ThemeUICSSObject = {
  display: 'inline-flex',
  alignItems: 'center',
  justifySelf: 'start',
  maxWidth: '100%',
  minWidth: 0,
  svg: { flex: 'none' },
}
export const selectInnerSx: ThemeUICSSObject = {
  fontFamily: 'heading',
  letterSpacing: 'normal',
  fontSize: [1, 1, 1, 1],
  minWidth: 0,
  maxWidth: '100%',
  textOverflow: 'ellipsis',
}

export const checkSx: ThemeUICSSObject = {
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  minHeight: 32,
  fontSize: 1,
  cursor: 'pointer',
  input: {
    width: 16,
    height: 16,
    m: 0,
    flex: 'none',
    accentColor: 'var(--theme-ui-colors-text)',
  },
}

export const specSx: ThemeUICSSObject = {
  m: 0,
  fontFamily: 'mono',
  fontSize: '12.5px',
  lineHeight: 1.5,
  color: 'secondary',
  // Spec parts are joined with no-break spaces; long ones must still wrap.
  overflowWrap: 'break-word',
}

/** Cards and rows: a light fill under the pointer or the keyboard focus. */
export const highlightSx: ThemeUICSSObject = {
  transition: 'background-color 150ms, border-color 150ms',
  '&:hover, &:has(:focus-visible)': { bg: 'hinted', borderColor: 'secondary' },
}

export const plainListSx: ThemeUICSSObject = {
  listStyle: 'none',
  m: 0,
  p: 0,
}

export const gridSx: ThemeUICSSObject = {
  ...plainListSx,
  display: 'grid',
  gap: '22px',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 290px), 1fr))',
}
