/** @jsxImportSource theme-ui */
import { wrapSx } from '@/components/styles'
import { Logo } from '@/components/logo'
import { Dimmer } from '@carbonplan/components'
import Link from 'next/link'

const linkSx = { color: 'text', ':hover': { color: 'secondary' } }

export const Header = () => {
  return (
    <header sx={{ borderBottom: '1px solid', borderColor: 'line' }}>
      <div
        sx={{
          ...wrapSx,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 3,
          py: '14px',
        }}
      >
        <Link href='/'>
          <Logo width={120} height={27} alt='LEAP Data Catalog home' />
        </Link>
        <nav
          aria-label='Site'
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: '20px',
            fontSize: 1,
          }}
        >
          <Link href='/' sx={linkSx}>
            Datasets
          </Link>
          <Link href='/access' sx={linkSx}>
            Search with Python
          </Link>
          <a href='https://leap.columbia.edu/' sx={linkSx}>
            About LEAP
          </a>
          <Dimmer />
        </nav>
      </div>
    </header>
  )
}
