// Receives Ko-fi payment webhooks and forwards feature-funding payments to wgtunnel/sponsors.
// Only the transaction ID, amount, currency, time and referenced issue are forwarded:
// never the donor's name, email or message.

const REPOS = ['android', 'desktop', 'core']
const GITHUB_API = 'https://api.github.com'
const GITHUB_HEADERS = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'wgtunnel-kofi-worker',
  'X-GitHub-Api-Version': '2022-11-28',
}

function parseIssue(message) {
  if (!message) return null
  const match =
    message.match(/github\.com\/wgtunnel\/(android|desktop|core)\/issues\/(\d+)/i) ??
    message.match(/\b(android|desktop|core)\s*#(\d+)\b/i)
  if (!match) return null
  const repo = match[1].toLowerCase()
  return REPOS.includes(repo) ? { repo, number: Number(match[2]) } : null
}

function tokensMatch(a, b) {
  const encoder = new TextEncoder()
  const left = encoder.encode(String(a ?? ''))
  const right = encoder.encode(String(b ?? ''))
  return left.byteLength === right.byteLength && crypto.subtle.timingSafeEqual(left, right)
}

const base64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// Signs a short-lived app JWT with the bot's private key (PKCS#8 PEM).
async function appJwt(clientId, privateKeyPem) {
  const der = Uint8Array.from(atob(privateKeyPem.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, [
    'sign',
  ])
  const now = Math.floor(Date.now() / 1000)
  const encode = (value) => base64url(new TextEncoder().encode(JSON.stringify(value)))
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iat: now - 60, exp: now + 540, iss: clientId })}`
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  return `${unsigned}.${base64url(signature)}`
}

// A one-hour bot token limited to wgtunnel/sponsors, enough to send a repository_dispatch.
async function botToken(env) {
  const jwt = await appJwt(env.GITHUB_APP_CLIENT_ID, env.GITHUB_APP_PRIVATE_KEY)
  const headers = { ...GITHUB_HEADERS, Authorization: `Bearer ${jwt}` }
  const installation = await fetch(`${GITHUB_API}/repos/wgtunnel/sponsors/installation`, { headers })
  if (!installation.ok) throw new Error(`installation lookup failed: ${installation.status}`)
  const { id } = await installation.json()
  const res = await fetch(`${GITHUB_API}/app/installations/${id}/access_tokens`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ repositories: ['sponsors'], permissions: { contents: 'write' } }),
  })
  if (!res.ok) throw new Error(`token request failed: ${res.status}`)
  return (await res.json()).token
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('Not found', { status: 404 })

    let data
    try {
      data = JSON.parse((await request.formData()).get('data'))
    } catch {
      return new Response('Bad request', { status: 400 })
    }
    if (!env.KOFI_VERIFICATION_TOKEN || !tokensMatch(data.verification_token, env.KOFI_VERIFICATION_TOKEN)) {
      return new Response('Unauthorized', { status: 401 })
    }

    // One-time tips, and the first payment of a monthly donation, can fund a feature.
    // Renewals are general support. Ko-fi used to call tips "Donation".
    const counts =
      data.type === 'Tip' ||
      data.type === 'Donation' ||
      (data.type === 'Subscription' && data.is_first_subscription_payment)
    if (!counts || !data.kofi_transaction_id) {
      console.log(`ignored: type=${data.type} transaction=${Boolean(data.kofi_transaction_id)}`)
      return new Response('OK')
    }

    let token
    try {
      token = await botToken(env)
    } catch (error) {
      console.error(String(error))
      return new Response('Forwarding failed', { status: 502 })
    }
    const res = await fetch(`${GITHUB_API}/repos/wgtunnel/sponsors/dispatches`, {
      method: 'POST',
      headers: { ...GITHUB_HEADERS, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_type: 'kofi-payment',
        client_payload: {
          id: data.kofi_transaction_id,
          amount: data.amount,
          currency: data.currency,
          issue: parseIssue(data.message),
          at: data.timestamp,
        },
      }),
    })
    console.log(`forwarded: type=${data.type} status=${res.status}`)
    // A failure makes Ko-fi see an error, so the payment isn't silently lost.
    return res.ok ? new Response('OK') : new Response('Forwarding failed', { status: 502 })
  },
}
