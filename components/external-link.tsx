/** @jsxImportSource theme-ui */
import { ReactNode } from 'react'

interface ExternalLinkProps {
  href: string
  children: ReactNode
}

export const ExternalLink = ({ href, children }: ExternalLinkProps) => (
  <a
    href={href}
    target='_blank'
    rel='noopener noreferrer'
    sx={{ color: 'text', ':hover': { color: 'secondary' } }}
  >
    {children}
  </a>
)
