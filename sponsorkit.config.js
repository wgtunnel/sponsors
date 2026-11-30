import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { defineConfig, tierPresets } from 'sponsorkit'

const RAW = 'https://raw.githubusercontent.com/wgtunnel/sponsors/master'

// Top Sponsor logos: { "<github login>": { "logo": "logos/<file>", "url": "https://..." } }
const logos = JSON.parse(readFileSync(new URL('./logos.json', import.meta.url), 'utf8'))

// Must match the monthly tiers on GitHub Sponsors.
const TIERS = [
  { name: 'Top Sponsor', min: 100 },
  { name: 'Sponsor', min: 25 },
  { name: 'Backer', min: 10 },
  { name: 'Supporter', min: 3 },
]

const tierOf = (dollars) => TIERS.find((t) => dollars >= t.min)?.name
const isMonthly = (s) => !s.isOneTime && s.monthlyDollars > 0
const isPublic = (s) => s.privacyLevel !== 'PRIVATE'

export default defineConfig({
  github: { login: 'zaneschepke', type: 'user' },
  outputDir: 'output',
  cacheFile: '.cache/sponsorkit.json',

  name: 'sponsors',
  formats: ['svg'],
  renderer: 'tiers',
  width: 800,

  replaceAvatars: [(s) => logos[s.sponsor.login]?.logo && `${RAW}/${logos[s.sponsor.login].logo}`],
  // Top Sponsors link to their website rather than their GitHub profile.
  replaceLinks: [(s) => logos[s.sponsor.login]?.url || (s.monthlyDollars >= 100 && s.sponsor.websiteUrl)],

  // Avatars in the READMEs start at Backer; Supporters are listed by name on the website.
  filter: (s) => isMonthly(s) && s.monthlyDollars >= 10,
  tiers: [
    { title: 'Backers', preset: tierPresets.base },
    { title: 'Sponsors', monthlyDollars: 25, preset: tierPresets.large },
    { title: 'Top Sponsors', monthlyDollars: 100, preset: tierPresets.xl },
  ],

  // Public list for the website and release notes: no amounts and no private sponsors.
  onSponsorsReady(sponsors) {
    const list = sponsors
      .filter((s) => isPublic(s) && isMonthly(s) && tierOf(s.monthlyDollars))
      .map((s) => ({
        name: s.sponsor.name || s.sponsor.login,
        login: s.sponsor.login,
        avatarUrl: s.sponsor.avatarUrl,
        url: s.sponsor.linkUrl,
        tier: tierOf(s.monthlyDollars),
      }))
    mkdirSync('output', { recursive: true })
    writeFileSync(
      'output/sponsors.json',
      `${JSON.stringify({ tiers: TIERS.map((t) => t.name), sponsors: list }, null, 2)}\n`,
    )
  },
})
