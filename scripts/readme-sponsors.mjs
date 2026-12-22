// Rewrites the sponsor blocks between these markers in each README given as an argument:
//   <!-- TOP-SPONSORS-START -->          Top Sponsors, left-aligned under a bold label
//   <!-- TOP-SPONSORS-START center -->   Top Sponsors, centered
//   <!-- TOP-SPONSORS-END -->
//   <!-- SPONSORS-START -->              every tier from Backer up, centered, one row per tier
//   <!-- SPONSORS-END -->
// Each sponsor is its own link, since GitHub doesn't make links inside an SVG image clickable.
// Usage: node readme-sponsors.mjs <README.md>...

import { readFileSync, writeFileSync } from 'node:fs'

const RAW = 'https://raw.githubusercontent.com/wgtunnel/sponsors/master'
const root = new URL('..', import.meta.url)
const { sponsors } = JSON.parse(
  readFileSync(process.env.SPONSORS_JSON || new URL('output/sponsors.json', root), 'utf8'),
)
const logos = JSON.parse(readFileSync(new URL('logos.json', root), 'utf8'))

const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

// GitHub avatars are resized on request, so they aren't downloaded at full size
function avatar(s, size) {
  if (!s.avatarUrl) return ''
  const url = new URL(s.avatarUrl)
  if (url.hostname === 'avatars.githubusercontent.com') url.searchParams.set('s', String(size * 2))
  return url.toString()
}

function topLink(s) {
  const logo = s.provider === 'github' ? logos[s.login]?.logo : undefined
  // A sent logo is used as-is (often a wide wordmark); otherwise the rounded avatar.
  const src = logo ? `${RAW}/${logo}` : `${RAW}/output/top/${s.id}.svg`
  const height = logo ? 48 : 64
  return `<a href="${escape(s.url)}"><img src="${escape(src)}" alt="${escape(s.name)}" height="${height}" /></a>`
}

function avatarLink(s, size) {
  const name = escape(s.name)
  const src = escape(avatar(s, size))
  return `<a href="${escape(s.url)}"><img src="${src}" alt="${name}" title="${name}" width="${size}" height="${size}" /></a>`
}

const inTier = (tier) => sponsors.filter((s) => s.tier === tier)

function topBlock(centered) {
  const links = inTier('Top Sponsor').map(topLink)
  if (!links.length) return ''
  if (centered) {
    return ['<p align="center">', '  <b>Sponsored by</b>', '  <br />', '  <br />', ...links.map((l) => `  ${l}`), '</p>'].join('\n')
  }
  return ['**Sponsored by**', '', links.join('\n')].join('\n')
}

const ROWS = [
  { tier: 'Top Sponsor', label: 'Top Sponsors', link: topLink },
  { tier: 'Sponsor', label: 'Sponsors', link: (s) => avatarLink(s, 56) },
  { tier: 'Backer', label: 'Backers', link: (s) => avatarLink(s, 40) },
]

function sponsorsBlock() {
  const rows = ROWS.map((r) => ({ ...r, links: inTier(r.tier).map(r.link) })).filter((r) => r.links.length)
  return rows
    .map((r) => ['<p align="center">', `  <b>${r.label}</b>`, '  <br />', '  <br />', ...r.links.map((l) => `  ${l}`), '</p>'].join('\n'))
    .join('\n\n')
}

const BLOCKS = [
  { pattern: /(<!-- TOP-SPONSORS-START( center)? -->)[\s\S]*?(<!-- TOP-SPONSORS-END -->)/, render: (m) => topBlock(Boolean(m[2])) },
  { pattern: /(<!-- SPONSORS-START -->)[\s\S]*?(<!-- SPONSORS-END -->)/, render: () => sponsorsBlock() },
]

for (const file of process.argv.slice(2)) {
  let text = readFileSync(file, 'utf8')
  let found = false
  for (const { pattern, render } of BLOCKS) {
    const match = text.match(pattern)
    if (!match) continue
    found = true
    const content = render(match)
    const end = match[match.length - 1]
    text = text.replace(pattern, `${match[1]}\n${content ? `${content}\n` : ''}${end}`)
  }
  if (!found) throw new Error(`${file} has no sponsor markers`)
  if (text !== readFileSync(file, 'utf8')) writeFileSync(file, text)
}
