import { describe, expect, it } from 'vitest'
import {
  clearLoginCodeFailures,
  isLoginCodeLocked,
  MAX_LOGIN_CODE_FAILURES,
  recordLoginCodeFailure,
} from '~/server/services/login-code-failures'
import './helpers/setup-integration'

const recordFailures = async (email: string, ipHash: string | null, times: number) => {
  for (let i = 0; i < times; i++) await recordLoginCodeFailure(email, ipHash)
}

describe('compteur des mauvais codes de connexion', () => {
  it('verrouille le couple e-mail / IP au-delà du plafond, sans toucher aux autres IP', async () => {
    await recordFailures('Gestion@Bailleur.fr', 'ip-a', MAX_LOGIN_CODE_FAILURES - 1)
    expect(await isLoginCodeLocked('gestion@bailleur.fr', 'ip-a')).toBe(false)

    await recordLoginCodeFailure('gestion@bailleur.fr ', 'ip-a')
    expect(await isLoginCodeLocked('gestion@bailleur.fr', 'ip-a')).toBe(true)
    // Un tiers qui saisit de faux codes ne verrouille que sa propre IP.
    expect(await isLoginCodeLocked('gestion@bailleur.fr', 'ip-b')).toBe(false)
  })

  it('compte à part les requêtes sans IP connue', async () => {
    await recordFailures('sans-ip@bailleur.fr', null, MAX_LOGIN_CODE_FAILURES)
    expect(await isLoginCodeLocked('sans-ip@bailleur.fr', null)).toBe(true)
    expect(await isLoginCodeLocked('sans-ip@bailleur.fr', 'ip-a')).toBe(false)
  })

  it('remet le compteur à zéro après une connexion réussie', async () => {
    await recordFailures('reussite@bailleur.fr', 'ip-a', MAX_LOGIN_CODE_FAILURES)
    await clearLoginCodeFailures('REUSSITE@bailleur.fr')
    expect(await isLoginCodeLocked('reussite@bailleur.fr', 'ip-a')).toBe(false)
  })
})
