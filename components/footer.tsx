import { GitSHA } from '@/components/git-sha'
import { Logo } from '@/components/logo'
import { wrapSx } from '@/components/styles'
import { Column, Row } from '@carbonplan/components'
import Image from 'next/image'
import Link from 'next/link'
import { FaGithub, FaGlobe, FaYoutube } from 'react-icons/fa'
import { FaXTwitter } from 'react-icons/fa6'
import { Box, Flex, IconButton, Text } from 'theme-ui'

export const Footer = () => {
  return (
    <Box as='footer' sx={{ bg: 'hinted', py: 4, mt: 4 }}>
      <Row sx={wrapSx}>
        <Column start={[1, 1, 1, 1]} width={[3, 3, 3, 3]}>
          <Link
            href='https://leap.columbia.edu/'
            style={{
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            <Flex sx={{ alignItems: 'center' }}>
              <Image src={'/nsf.png'} height={36} width={36} alt='NSF logo' />
              <Box
                sx={{ mx: 2, height: '30px', width: '1px', bg: 'secondary' }}
              />
              <Logo width={120} height={27} alt='LEAP logo' />
            </Flex>
          </Link>
        </Column>
        <Column start={[1, 5, 7, 7]} width={[6, 4, 5, 5]}>
          <Box sx={{ mt: [3, 0, 0, 0] }}>
            <Text>
              © {new Date().getFullYear()}, LEAP-STC. Site code{' '}
              <a
                href='https://github.com/carbonplan/leap-data-catalog'
                style={{ color: 'inherit' }}
              >
                MIT licensed
              </a>
              ; each dataset has its own license.
            </Text>
            <GitSHA />
          </Box>

          <Box sx={{ mt: [3] }}>
            <IconButton
              as='a'
              aria-label='LEAP on X'
              // @ts-ignore
              href='https://x.com/LeapStc'
              sx={{ mr: 2 }}
            >
              <FaXTwitter size={24} />
            </IconButton>
            <IconButton
              as='a'
              aria-label='GitHub'
              // @ts-ignore
              href='https://github.com/leap-stc'
              sx={{ mx: 2 }}
            >
              <FaGithub size={24} />
            </IconButton>
            <IconButton
              as='a'
              aria-label='YouTube'
              // @ts-ignore
              href='https://www.youtube.com/@LEAP_STC'
              sx={{ mx: 2 }}
            >
              <FaYoutube size={24} />
            </IconButton>

            <IconButton
              as='a'
              aria-label='LEAP website'
              // @ts-ignore
              href='https://leap.columbia.edu/'
              sx={{ mx: 2 }}
            >
              <FaGlobe size={24} />
            </IconButton>
          </Box>
        </Column>
      </Row>
    </Box>
  )
}
