// Faux Brevo des tests e2e : accepte les envois transactionnels et les garde en mémoire, pour que les
// specs lisent le lien ou le code reçu par un destinataire (GET /emails?to=…).
import { createServer } from 'node:http'

process.loadEnvFile('.env.e2e')
const { port, pathname: sendPath } = new URL(process.env.BREVO_API_URL)

const emails = []

const readBody = (request) =>
  new Promise((resolve, reject) => {
    let body = ''
    request.on('data', (chunk) => {
      body += chunk
    })
    request.on('end', () => resolve(body))
    request.on('error', reject)
  })

const json = (response, status, payload) => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(payload))
}

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost')

  if (request.method === 'POST' && url.pathname === sendPath) {
    const payload = JSON.parse((await readBody(request)) || '{}')
    for (const { email } of payload.to ?? []) {
      emails.push({ to: email.toLowerCase(), templateId: payload.templateId, params: payload.params ?? {}, receivedAt: Date.now() })
    }
    return json(response, 201, { messageId: `<e2e-${emails.length}@mail-sink>` })
  }

  if (request.method === 'GET' && url.pathname === '/emails') {
    const to = url.searchParams.get('to')?.toLowerCase()
    return json(
      response,
      200,
      emails.filter((email) => email.to === to),
    )
  }

  if (url.pathname === '/health') return json(response, 200, { ok: true })

  json(response, 404, { error: 'not found' })
}).listen(Number(port), '127.0.0.1', () => {
  console.log(`[mail-sink] faux Brevo sur le port ${port}`)
})
