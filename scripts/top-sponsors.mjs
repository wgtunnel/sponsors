// Rewrites the Top Sponsors block between these markers in each README given as an argument:
//   <!-- TOP-SPONSORS-START -->          left-aligned, under a bold label
//   <!-- TOP-SPONSORS-START center -->   centered
//   <!-- TOP-SPONSORS-END -->
// Usage: node top-sponsors.mjs <README.md>...

import { readFileSync, writeFileSync } from 'node:fs'

const RAW = 'https://raw.githubusercontent.com/wgtunnel/sponsors/master'
const root = new URL('..', import.meta.url)
const { sponsors } = JSON.parse(readFileSync(new URL('output/sponsors.json', root), 'utf8'))
const logos = JSON.parse(readFileSync(new URL('logos.json', root), 'utf8'))

const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

const links = sponsors
  .filter((s) => s.tier === 'Top Sponsor')
  .map((s) => {
    const logo = s.provider === 'github' ? logos[s.login]?.logo : undefined
    // A sent logo is used as-is (often a wide wordmark); otherwise the rounded avatar.
    const src = logo ? `${RAW}/${logo}` : `${RAW}/output/top/${s.id}.svg`
    const height = logo ? 48 : 64
    return `<a href="${escape(s.url)}"><img src="${escape(src)}" alt="${escape(s.name)}" height="${height}" /></a>`
  })

function block(centered) {
  if (!links.length) return ''
  if (centered) {
    return ['<p align="center">', '  <b>Sponsored by</b>', '  <br />', '  <br />', ...links.map((l) => `  ${l}`), '</p>'].join('\n')
  }
  return ['**Sponsored by**', '', links.join('\n')].join('\n')
}

const pattern = /(<!-- TOP-SPONSORS-START( center)? -->)[\s\S]*?(<!-- TOP-SPONSORS-END -->)/
for (const file of process.argv.slice(2)) {
  const text = readFileSync(file, 'utf8')
  const match = text.match(pattern)
  if (!match) throw new Error(`${file} has no TOP-SPONSORS markers`)
  const content = block(Boolean(match[2]))
  const updated = text.replace(pattern, `${match[1]}\n${content ? `${content}\n` : ''}${match[3]}`)
  if (updated !== text) writeFileSync(file, updated)
}
