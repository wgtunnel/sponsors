import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { defineConfig, tierPresets } from 'sponsorkit'

const RAW = 'https://raw.githubusercontent.com/wgtunnel/sponsors/master'

// Top Sponsor logos: { "<github login>": { "logo": "logos/<file>", "url": "https://..." } }
const logos = JSON.parse(readFileSync(new URL('./logos.json', import.meta.url), 'utf8'))
const logoOf = (s) => (s.provider === 'github' ? logos[s.sponsor.login] : undefined)

// Must match the monthly tiers on GitHub Sponsors. Liberapay patrons are placed by monthly amount.
const TIERS = [
  { name: 'Top Sponsor', min: 100 },
  { name: 'Sponsor', min: 25 },
  { name: 'Backer', min: 10 },
  { name: 'Supporter', min: 3 },
]

const tierOf = (dollars) => TIERS.find((t) => dollars >= t.min)?.name
const isMonthly = (s) => !s.isOneTime && s.monthlyDollars > 0
const isPublic = (s) => s.privacyLevel !== 'PRIVATE'
const isNameless = (sponsor) => sponsor.login.startsWith('~') && sponsor.name === sponsor.login
// Logins are only unique per platform, so non-GitHub files are prefixed with theirs.
const fileId = (s) => (s.provider === 'github' ? s.sponsor.login : `${s.provider}-${s.sponsor.login}`).toLowerCase()

// A rounded, self-contained avatar for the Top Sponsors block in the READMEs.
const roundedAvatar = (buffer) => `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">
  <clipPath id="c"><rect width="120" height="120" rx="24"/></clipPath>
  <image width="120" height="120" clip-path="url(#c)" href="data:image/webp;base64,${buffer.toString('base64')}"/>
</svg>
`

export default defineConfig({
  github: { login: 'zaneschepke', type: 'user' },
  // Only patrons who chose to be public on Liberapay are listed.
  liberapay: { login: 'zaneschepke' },
  outputDir: 'output',
  cacheFile: '.cache/sponsorkit.json',

  name: 'sponsors',
  formats: ['svg'],
  renderer: 'tiers',
  width: 800,

  replaceAvatars: [(s) => logoOf(s)?.logo && `${RAW}/${logoOf(s).logo}`],
  // Top Sponsors link to their website rather than their GitHub profile.
  replaceLinks: [(s) => logoOf(s)?.url || (s.monthlyDollars >= 100 && s.sponsor.websiteUrl)],

  // Avatars in the READMEs start at Backer; Supporters are listed by name on the website.
  filter: (s) => isMonthly(s) && s.monthlyDollars >= 10,
  tiers: [
    { title: 'Backers', preset: tierPresets.base },
    { title: 'Sponsors', monthlyDollars: 25, preset: tierPresets.large },
    { title: 'Top Sponsors', monthlyDollars: 100, preset: tierPresets.xl },
  ],

  // Every public Liberapay patron is listed at least as a Supporter, including small and
  // hidden ("private") amounts. Weekly amounts are converted to monthly (x4.345), so rounding
  // keeps someone at $2.30/week ($9.99) in the tier they picked.
  onSponsorsFetched(sponsors, provider) {
    if (provider !== 'liberapay') return sponsors
    return sponsors.map((s) => ({
      ...s,
      // Accounts with no username or display name only have a "~<id>" placeholder.
      sponsor: isNameless(s.sponsor) ? { ...s.sponsor, name: 'Liberapay patron' } : s.sponsor,
      monthlyDollars: Number.isFinite(s.monthlyDollars) ? Math.max(3, Math.round(s.monthlyDollars)) : 3,
    }))
  },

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
        provider: s.provider,
        id: fileId(s),
        ...(s.provider === 'liberapay' && s.sponsor.login.startsWith('~') && s.sponsor.name === 'Liberapay patron' && { anonymous: true }),
      }))
    mkdirSync('output', { recursive: true })
    rmSync('output/top', { recursive: true, force: true })
    mkdirSync('output/top', { recursive: true })
    for (const s of sponsors) {
      if (isPublic(s) && isMonthly(s) && s.monthlyDollars >= 100 && s.sponsor.avatarBuffer) {
        writeFileSync(`output/top/${fileId(s)}.svg`, roundedAvatar(s.sponsor.avatarBuffer))
      }
    }
    writeFileSync(
      'output/sponsors.json',
      `${JSON.stringify({ tiers: TIERS.map((t) => t.name), sponsors: list }, null, 2)}\n`,
    )
  },
})
