/** @jsxImportSource theme-ui */
import { CopyButton } from '@/components/copy-button'
import { ExternalLink } from '@/components/external-link'
import { buttonSx } from '@/components/styles'
import { FeedstockDetail, Link } from '@/types/types'
import { Button } from '@carbonplan/components'
import { Down, Up } from '@carbonplan/icons'
import { useEffect, useId, useState } from 'react'

// doi.org answers with a formatted citation when asked for one of these types.
const FORMATS = {
  APA: 'text/x-bibliography; style=apa',
  BibTeX: 'application/x-bibtex',
} as const
type Format = keyof typeof FORMATS

const fetchCitation = async (url: string, format: Format) => {
  if (new URL(url).hostname !== 'doi.org') throw new Error('Not a DOI')
  const res = await fetch(url, {
    headers: { Accept: FORMATS[format] },
    signal: AbortSignal.timeout(15000),
  })
  // A DOI whose registrar has no such format redirects to its web page.
  if (!res.ok || res.headers.get('content-type')?.includes('text/html'))
    throw new Error(`No ${format} for ${url}`)
  const text = (await res.text()).trim()
  if (format === 'BibTeX') return text
  // DataCite's APA has markup: <i>, &amp;. Only its text is used.
  const { body } = new DOMParser().parseFromString(text, 'text/html')
  return body.textContent.trim()
}

const textSx = {
  m: 0,
  fontSize: '13px',
  lineHeight: 1.45,
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
} as const

const Citation = ({ link }: { link: Link }) => {
  // Each format is undefined while it loads and null when it could not be loaded.
  const [texts, setTexts] = useState<Partial<Record<Format, string | null>>>({})
  useEffect(() => {
    let current = true
    for (const format of Object.keys(FORMATS) as Format[])
      fetchCitation(link.url, format)
        .catch(() => null)
        .then(
          (text) => current && setTexts((all) => ({ ...all, [format]: text })),
        )
    return () => {
      current = false
    }
  }, [link.url])
  const { APA, BibTeX } = texts

  return (
    <li sx={{ display: 'grid', gridTemplateColumns: '100%', gap: 1 }}>
      <span sx={{ fontSize: '14.5px' }}>
        <ExternalLink href={link.url}>{link.label}</ExternalLink>
      </span>
      {APA && <p sx={textSx}>{APA}</p>}
      {(APA === undefined || BibTeX === undefined) && (
        <p sx={{ ...textSx, color: 'secondary' }}>Loading...</p>
      )}
      {APA === null && BibTeX === null && (
        <p sx={{ ...textSx, color: 'secondary' }}>
          No citation text could be loaded. Use the link above.
        </p>
      )}
      <div sx={{ display: 'flex', flexWrap: 'wrap', gap: '0 24px' }}>
        {APA && <CopyButton text={APA} action='Copy APA' label={link.label} />}
        {BibTeX && (
          <CopyButton text={BibTeX} action='Copy BibTeX' label={link.label} />
        )}
      </div>
    </li>
  )
}

export const Cite = ({ feedstock }: { feedstock: FeedstockDetail }) => {
  const { citations, attribution } = feedstock
  const id = useId()
  const [open, setOpen] = useState(false)

  return (
    <div>
      <Button
        type='button'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        suffix={open ? <Up /> : <Down />}
        sx={{ ...buttonSx, py: '2px' }}
      >
        Cite this
      </Button>
      <div
        id={id}
        hidden={!open}
        // As wide as the facts table: back over the 90px name column and its 12px gap.
        sx={{ mt: 2, ml: '-102px', p: 3, bg: 'hinted' }}
      >
        {open && (
          <div sx={{ display: 'grid', gridTemplateColumns: '100%', gap: 3 }}>
            {attribution && (
              <div>
                <p sx={textSx}>{attribution}</p>
                <CopyButton text={attribution} label='attribution' />
              </div>
            )}
            {citations.length > 0 && (
              <ul
                sx={{
                  display: 'grid',
                  gridTemplateColumns: '100%',
                  gap: 3,
                  m: 0,
                  p: 0,
                  listStyle: 'none',
                }}
              >
                {citations.map((link) => (
                  <Citation key={link.url} link={link} />
                ))}
              </ul>
            )}
            {!attribution && citations.length === 0 && (
              <p sx={textSx}>No citation found for this dataset.</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
