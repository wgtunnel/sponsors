// Receives Ko-fi payment webhooks and forwards feature-funding payments to wgtunnel/sponsors.
// Only the transaction ID, amount, currency, time and referenced issue are forwarded:
// never the donor's name, email or message.

const REPOS = ['android', 'desktop', 'core']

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

    // One-time donations, and the first payment of a monthly donation, can fund a feature.
    // Renewals are general support.
    const counts =
      data.type === 'Donation' || (data.type === 'Subscription' && data.is_first_subscription_payment)
    if (!counts || !data.kofi_transaction_id) return new Response('OK')

    const res = await fetch('https://api.github.com/repos/wgtunnel/sponsors/dispatches', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'wgtunnel-kofi-worker',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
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
    // A failure makes Ko-fi see an error, so the payment isn't silently lost.
    return res.ok ? new Response('OK') : new Response('Forwarding failed', { status: 502 })
  },
}
