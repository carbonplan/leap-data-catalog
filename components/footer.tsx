import { GitSHA } from '@/components/git-sha'
import { Logo } from '@/components/logo'
import { narrow, wrapSx } from '@/components/styles'
import Image from 'next/image'
import Link from 'next/link'
import { FaGithub, FaGlobe, FaYoutube } from 'react-icons/fa'
import { FaXTwitter } from 'react-icons/fa6'
import { Box, Flex, IconButton, Text } from 'theme-ui'

const LINKS = [
  { label: 'LEAP on X', href: 'https://x.com/LeapStc', Icon: FaXTwitter },
  { label: 'GitHub', href: 'https://github.com/leap-stc', Icon: FaGithub },
  {
    label: 'YouTube',
    href: 'https://www.youtube.com/@LEAP_STC',
    Icon: FaYoutube,
  },
  {
    label: 'LEAP website',
    href: 'https://leap.columbia.edu/',
    Icon: FaGlobe,
  },
]

export const Footer = () => {
  return (
    <Box as='footer' sx={{ bg: 'hinted', py: 4, mt: 6 }}>
      <Flex
        sx={{
          ...wrapSx,
          alignItems: 'center',
          gap: '16px 32px',
          [narrow]: {
            ...(wrapSx[narrow] as object),
            flexWrap: 'wrap',
            justifyContent: 'space-between',
          },
        }}
      >
        <Link href='https://leap.columbia.edu/'>
          <Flex sx={{ alignItems: 'center' }}>
            <Image src={'/nsf.png'} height={36} width={36} alt='NSF logo' />
            <Box
              sx={{ mx: 2, height: '30px', width: '1px', bg: 'secondary' }}
            />
            <Logo width={120} height={27} alt='LEAP logo' />
          </Flex>
        </Link>
        <Box
          sx={{
            ml: 'auto',
            fontSize: 1,
            // Below `narrow`: logos and icons share the top row, copyright drops beneath.
            [narrow]: { ml: 0, order: 1, width: '100%' },
          }}
        >
          <Text>© {new Date().getFullYear()}, LEAP-STC</Text>
          <GitSHA />
        </Box>
        {/* The buttons pad their icons by 4px; the margin lines the icons up with the page edge. */}
        <Flex sx={{ gap: 2, mx: '-4px' }}>
          {LINKS.map(({ label, href, Icon }) => (
            <IconButton
              key={href}
              as='a'
              aria-label={label}
              // @ts-ignore
              href={href}
            >
              <Icon size={20} />
            </IconButton>
          ))}
        </Flex>
      </Flex>
    </Box>
  )
}
