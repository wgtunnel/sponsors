# WG Tunnel Sponsors

Sponsor data and feature funding for [WG Tunnel](https://wgtunnel.com).

<p align="center">
  <a href="https://github.com/sponsors/zaneschepke">
    <img src="https://raw.githubusercontent.com/wgtunnel/sponsors/master/output/sponsors.svg" alt="WG Tunnel sponsors">
  </a>
</p>

## Sponsoring

WG Tunnel is free and open source, built and maintained by one developer. You can support it on [GitHub Sponsors](https://github.com/sponsors/zaneschepke), [Ko-fi](https://ko-fi.com/zaneschepke) or [Liberapay](https://liberapay.com/zaneschepke).

Monthly GitHub sponsors and Liberapay patrons are recognized automatically, if their support is public. Every public Liberapay patron is listed at least as a Supporter:

| Tier | Recognition |
|---|---|
| 🌱 Supporter, $3/month | Your name on the wgtunnel.com sponsors list |
| ⭐ Backer, $10/month | Your avatar in the WG Tunnel READMEs and on wgtunnel.com |
| 🚀 Sponsor, $25/month | A larger avatar, plus a thank-you in release notes |
| 🏆 Top Sponsor, $100/month | Your logo and link at the top of the READMEs and wgtunnel.com, plus a thank-you in release notes |

## Feature funding

Want a specific feature sooner? You can put a one-time donation toward its issue.

- **GitHub Sponsors:** make a one-time sponsorship, then comment `/fund` on the feature's issue.
- **Ko-fi:** write the issue in your donation message, like `desktop#120` or the issue link.

Your donation is added to that feature's funding total, shown in a comment on the issue. Features are prioritized once they reach their funding goal. Funding helps decide what gets worked on next, but isn't a guarantee or a timeline.

Monthly sponsorships and Liberapay donations count as general support. If you forgot to name an issue, contact support@wgtunnel.com.

Funding totals are public. Who paid, and how much each person gave, are not.

## How it works

- `sponsors.yml` runs daily with [sponsorkit](https://github.com/made-in-common/sponsorkit), reading GitHub Sponsors and public Liberapay patrons, and commits `output/sponsors.svg` (for READMEs) and `output/sponsors.json` (for the website and release notes). When either changes, it triggers a website rebuild.
- `funding.yml` handles feature-funding events and keeps `funding/funding.json`, the issue labels and the issue status comments in sync. Sponsors and payments are stored only as salted hashes.
- `kofi-worker/` is a Cloudflare Worker that receives Ko-fi webhooks and forwards the payment ID, amount and referenced issue. It never forwards names, emails or messages.
- `top-sponsors.mjs` keeps the `TOP-SPONSORS` block in each app README current, through a bot pull request.
- `templates/funding-commands.yml` is copied into each app repo to forward issue comments here.

### Top Sponsor logos

Add the logo to `logos/` and map the sponsor's GitHub login in `logos.json`:

```json
{
  "example-login": { "logo": "logos/example.svg", "url": "https://example.com" }
}
```

### Maintainer commands

Comment these on an issue in android, desktop or core:

| Command | Effect |
|---|---|
| `/funding-goal 400` | Sets the funding goal (`/funding-goal none` removes it) |
| `/assign kofi:<transaction id>` | Assigns a Ko-fi payment that didn't name an issue |
| `/unfund kofi:<transaction id>` | Removes a Ko-fi payment from the issue |
| `/unfund @login` | Removes a GitHub sponsor's payments from the issue, so they can `/fund` another one |

Labels: `funding-open` (goal set), `has-funding` (money received) and `funded` (goal reached).
