// Handles feature-funding events sent to this repo as repository_dispatch:
//   funding-command: a /fund, /funding-goal, /assign or /unfund comment on an app issue
//   kofi-payment:    a Ko-fi payment forwarded by the Ko-fi Worker
// State lives in funding/funding.json. It is public, so sponsors and payments are stored
// only as salted hashes, never as logins, names or Ko-fi transaction IDs.

import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const MAINTAINER = 'zaneschepke'
const ORG = 'wgtunnel'
const REPOS = ['android', 'desktop', 'core']
// Only one-time sponsorships made after feature funding launched can be assigned.
const FUNDING_START = '2026-11-29T00:00:00Z'
const HOW_IT_WORKS = 'https://github.com/wgtunnel/sponsors#feature-funding'
const MARKER = '<!-- wgtunnel-funding -->'
const LABELS = {
  'funding-open': { color: 'fbca04', description: 'Has a funding goal and accepts feature funding' },
  'has-funding': { color: '0e8a16', description: 'Has received feature funding' },
  funded: { color: '5319e7', description: 'Reached its funding goal' },
}

const STATE_FILE = new URL('../funding/funding.json', import.meta.url)
const { GITHUB_EVENT_PATH, GH_TOKEN, SPONSORS_READ_TOKEN, FUNDING_SALT } = process.env
if (!FUNDING_SALT) throw new Error('FUNDING_SALT is not set')

const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'))
const state = JSON.parse(readFileSync(STATE_FILE, 'utf8'))

const hash = (...parts) =>
  createHash('sha256').update([FUNDING_SALT, ...parts].join(':')).digest('hex').slice(0, 24)
const round = (n) => Math.round(n * 100) / 100
const money = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`
const issueKey = (repo, number) => `${repo}#${number}`
const save = () => writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`)
const totalFor = (key) =>
  round(Object.values(state.payments).filter((p) => p.issue === key).reduce((sum, p) => sum + p.amount, 0))

async function gh(path, { method = 'GET', body } = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  })
  if (!res.ok) {
    const error = new Error(`${method} ${path} failed: ${res.status}`)
    error.status = res.status
    throw error
  }
  return res.status === 204 ? null : res.json()
}

// One-time GitHub sponsorships from `login`. Needs the maintainer's token, since only the
// sponsored account can read its sponsors' activity, private sponsorships included.
async function oneTimeSponsorships(login) {
  const query = `query($after: String, $since: DateTime) {
    viewer {
      sponsorsActivities(period: ALL, since: $since, actions: [NEW_SPONSORSHIP], first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          timestamp
          sponsor { ... on User { login } ... on Organization { login } }
          sponsorsTier { isOneTime monthlyPriceInDollars }
        }
      }
    }
  }`
  const found = []
  let after = null
  do {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${SPONSORS_READ_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { after, since: FUNDING_START } }),
    })
    const { data, errors } = await res.json()
    if (!data || errors?.length) throw new Error(`Sponsors query failed: ${errors?.[0]?.message ?? res.status}`)
    const page = data.viewer.sponsorsActivities
    for (const node of page.nodes) {
      if (node.sponsorsTier?.isOneTime && node.sponsor?.login?.toLowerCase() === login.toLowerCase()) {
        found.push(node)
      }
    }
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
  } while (after)
  return found
}

async function getIssue(repo, number) {
  try {
    const issue = await gh(`/repos/${ORG}/${repo}/issues/${number}`)
    return issue.pull_request ? null : issue
  } catch (error) {
    if (error.status === 404) return null
    throw error
  }
}

async function ensureLabel(repo, name) {
  try {
    await gh(`/repos/${ORG}/${repo}/labels`, { method: 'POST', body: { name, ...LABELS[name] } })
  } catch (error) {
    if (error.status !== 422) throw error // 422: already exists
  }
}

function statusBody(total, goal) {
  let progress
  if (goal == null) progress = `**${money(total)}** contributed so far. A funding goal hasn't been set yet.`
  else if (total >= goal) progress = `**Funded!** ${money(total)} of ${money(goal)} 🎉`
  else progress = `**${money(total)}** of **${money(goal)}** (${Math.floor((total / goal) * 100)}%)`
  return [MARKER, '### 🛠️ Feature funding', '', progress, '', `Want this sooner? [How feature funding works](${HOW_IT_WORKS})`].join('\n')
}

// Brings an issue's labels and status comment in line with funding.json.
async function syncIssue(key) {
  const [repo, number] = key.split('#')
  const info = (state.issues[key] ??= { goal: null, commentId: null })
  const total = totalFor(key)
  const funded = info.goal != null && total >= info.goal
  const wanted = new Set()
  if (info.goal != null && !funded) wanted.add('funding-open')
  if (total > 0 && !funded) wanted.add('has-funding')
  if (funded) wanted.add('funded')

  const issue = await gh(`/repos/${ORG}/${repo}/issues/${number}`)
  const current = new Set(issue.labels.map((l) => l.name))
  for (const name of Object.keys(LABELS)) {
    if (wanted.has(name) && !current.has(name)) {
      await ensureLabel(repo, name)
      await gh(`/repos/${ORG}/${repo}/issues/${number}/labels`, { method: 'POST', body: { labels: [name] } })
    } else if (!wanted.has(name) && current.has(name)) {
      await gh(`/repos/${ORG}/${repo}/issues/${number}/labels/${encodeURIComponent(name)}`, { method: 'DELETE' })
    }
  }

  const body = statusBody(total, info.goal)
  if (info.commentId) {
    try {
      await gh(`/repos/${ORG}/${repo}/issues/comments/${info.commentId}`, { method: 'PATCH', body: { body } })
      return
    } catch (error) {
      if (error.status !== 404) throw error // deleted: post a new one
    }
  }
  const comment = await gh(`/repos/${ORG}/${repo}/issues/${number}/comments`, { method: 'POST', body: { body } })
  info.commentId = comment.id
}

const react = (repo, commentId, content) =>
  gh(`/repos/${ORG}/${repo}/issues/comments/${commentId}/reactions`, { method: 'POST', body: { content } }).catch(
    () => {},
  )
const reply = (repo, number, text) =>
  gh(`/repos/${ORG}/${repo}/issues/${number}/comments`, { method: 'POST', body: { body: text } })

async function fund({ repo, issue, comment_id, author }) {
  const key = issueKey(repo, issue)
  const sponsor = hash('github-sponsor', author.toLowerCase())
  let assigned = 0
  let already = 0
  for (const activity of await oneTimeSponsorships(author)) {
    const payment = (state.payments[hash('github', activity.id)] ??= {
      source: 'github',
      sponsor,
      amount: round(activity.sponsorsTier.monthlyPriceInDollars),
      issue: null,
      at: activity.timestamp,
    })
    if (payment.issue === null) {
      payment.issue = key
      assigned++
    } else if (payment.issue === key) {
      already++
    }
  }
  if (!assigned && !already) {
    await reply(
      repo,
      issue,
      `@${author} I couldn't find a one-time sponsorship from you that isn't already assigned to a feature. ` +
        `It can take a few minutes to show up after paying. Monthly sponsorships count as general support. ` +
        `[How feature funding works](${HOW_IT_WORKS})`,
    )
    return
  }
  save()
  await syncIssue(key)
  await react(repo, comment_id, '+1')
}

async function handleCommand(payload) {
  const { repo, issue, comment_id, author, body } = payload
  if (!REPOS.includes(repo) || !Number.isInteger(issue)) return
  if (!(await getIssue(repo, issue))) return
  const key = issueKey(repo, issue)
  const line = String(body ?? '').trim().split('\n')[0].trim()
  const isMaintainer = author === MAINTAINER
  let match

  if (/^\/fund$/i.test(line)) return fund(payload)
  if (!isMaintainer) return

  if ((match = line.match(/^\/funding-goal\s+(?:\$?(\d+(?:\.\d+)?)|(none))$/i))) {
    ;(state.issues[key] ??= { goal: null, commentId: null }).goal = match[2] ? null : round(Number(match[1]))
    await syncIssue(key)
    return react(repo, comment_id, 'rocket')
  }

  if ((match = line.match(/^\/assign\s+kofi:(\S+)$/i))) {
    const payment = state.payments[hash('kofi', match[1])]
    if (!payment) return reply(repo, issue, `No Ko-fi payment with that ID has been received.`)
    const previous = payment.issue
    payment.issue = key
    await syncIssue(key)
    if (previous && previous !== key) await syncIssue(previous)
    return react(repo, comment_id, 'rocket')
  }

  if ((match = line.match(/^\/unfund\s+(?:kofi:(\S+)|@([\w-]+))$/i))) {
    const matches = match[1]
      ? (p) => p === state.payments[hash('kofi', match[1])]
      : (p) => p.sponsor === hash('github-sponsor', match[2].toLowerCase())
    const removed = Object.values(state.payments).filter((p) => p.issue === key && matches(p))
    if (!removed.length) return reply(repo, issue, `No matching payment is assigned to this issue.`)
    for (const p of removed) p.issue = null
    await syncIssue(key)
    return react(repo, comment_id, 'rocket')
  }
}

async function handleKofi({ id, amount, currency, issue, at }) {
  const paymentId = hash('kofi', id)
  if (state.payments[paymentId]) return // Ko-fi retry
  let key = null
  if (issue && REPOS.includes(issue.repo) && (await getIssue(issue.repo, issue.number))) {
    key = issueKey(issue.repo, issue.number)
  }
  state.payments[paymentId] = { source: 'kofi', amount: round(Number(amount)), currency, issue: key, at }
  if (key) await syncIssue(key)
}

try {
  if (event.action === 'funding-command') await handleCommand(event.client_payload)
  else if (event.action === 'kofi-payment') await handleKofi(event.client_payload)
} finally {
  save()
}
