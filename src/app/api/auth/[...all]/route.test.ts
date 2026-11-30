import { beforeEach, describe, expect, it, vi } from 'vitest'

const { betterAuthPost, isLocked, recordFailure, clearFailures } = vi.hoisted(() => ({
  betterAuthPost: vi.fn<(request: Request) => Promise<Response>>(),
  isLocked: vi.fn<(email: string) => Promise<boolean>>(),
  recordFailure: vi.fn<(email: string) => Promise<void>>(),
  clearFailures: vi.fn<(email: string) => Promise<void>>(),
}))

vi.mock('better-auth/next-js', () => ({ toNextJsHandler: () => ({ GET: vi.fn(), POST: betterAuthPost }) }))
vi.mock('~/services/better-auth', () => ({ auth: {} }))
vi.mock('~/server/services/login-attempts', () => ({ recordMagicLinkVerification: vi.fn() }))
vi.mock('~/server/services/login-code-failures', () => ({
  isLoginCodeLocked: isLocked,
  recordLoginCodeFailure: recordFailure,
  clearLoginCodeFailures: clearFailures,
}))

const { POST } = await import('./route')

const otpRequest = (body: unknown) =>
  new Request('http://localhost:3000/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('POST /api/auth/sign-in/email-otp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    isLocked.mockResolvedValue(false)
  })

  it('refuse sans appeler Better Auth quand l’e-mail est verrouillé', async () => {
    isLocked.mockResolvedValue(true)
    const response = await POST(otpRequest({ email: 'gestion@bailleur.fr', otp: '123456' }))
    expect(response.status).toBe(429)
    expect(await response.json()).toMatchObject({ code: 'LOGIN_CODE_LOCKED' })
    expect(betterAuthPost).not.toHaveBeenCalled()
  })

  it('compte un échec quand le code est refusé', async () => {
    betterAuthPost.mockResolvedValue(Response.json({ code: 'INVALID_OTP' }, { status: 400 }))
    await POST(otpRequest({ email: 'gestion@bailleur.fr', otp: '000000' }))
    expect(recordFailure).toHaveBeenCalledWith('gestion@bailleur.fr')
    expect(clearFailures).not.toHaveBeenCalled()
  })

  it('remet le compteur à zéro après une connexion réussie', async () => {
    betterAuthPost.mockResolvedValue(Response.json({ token: 't' }, { status: 200 }))
    await POST(otpRequest({ email: 'gestion@bailleur.fr', otp: '123456' }))
    expect(clearFailures).toHaveBeenCalledWith('gestion@bailleur.fr')
    expect(recordFailure).not.toHaveBeenCalled()
  })

  it('ne compte pas un refus du limiteur de débit comme un échec de code', async () => {
    betterAuthPost.mockResolvedValue(new Response(null, { status: 429 }))
    await POST(otpRequest({ email: 'gestion@bailleur.fr', otp: '123456' }))
    expect(recordFailure).not.toHaveBeenCalled()
  })
})

describe('POST sur les autres routes', () => {
  it('délègue directement à Better Auth', async () => {
    vi.clearAllMocks()
    betterAuthPost.mockResolvedValue(new Response(null, { status: 200 }))
    await POST(new Request('http://localhost:3000/api/auth/sign-out', { method: 'POST' }))
    expect(isLocked).not.toHaveBeenCalled()
    expect(betterAuthPost).toHaveBeenCalledOnce()
  })
})
