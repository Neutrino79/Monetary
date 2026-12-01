/** Preferences against the real backend: saved by one session of the app, restored by the next from the server. */
import { describe, it, expect, beforeAll } from 'vitest'
import { useAuthStore } from '@/store/authStore'
import { queryClient } from '@/lib/queryClient'
import { preferencesService } from '@/lib/api/services/preferencesService'
import { usePreferenceStore } from '@/lib/preferences/store'
import { ApiError } from '@/lib/api/errors'

// the owner's password at the end of 02-ledger-flows (see 03-accounts-and-admin)
const OWNER_EMAIL = 'asha@example.com'
const OWNER_PASSWORD = 'brand-new-pass-9' // pragma: allowlist secret

let userId: number

beforeAll(async () => {
  localStorage.clear()
  queryClient.clear()
  await useAuthStore.getState().login(OWNER_EMAIL, OWNER_PASSWORD)
  userId = useAuthStore.getState().user!.id
  await preferencesService.resetAll()
})

describe('saved preferences', () => {
  it('survive a new session: saved by one, read back from the server by the next', async () => {
    const store = usePreferenceStore.getState()
    await store.bind(userId)
    expect(usePreferenceStore.getState().entries).toEqual({})

    const view = { v: 1, data: { range: { mode: 'custom', from: '2026-03-05', to: '2026-03-09' }, sortKey: 'amount' } }
    usePreferenceStore.getState().set('view.transactions', view)
    usePreferenceStore.getState().set('ui.landing', { v: 1, data: { landing: 'last' } })
    await usePreferenceStore.getState().flush()
    expect(usePreferenceStore.getState().pending).toEqual({})

    // a different browser: no cache of the saved values (the sign-in token stays)
    usePreferenceStore.getState().unbind()
    localStorage.removeItem(`emx_prefs:${userId}`)
    await usePreferenceStore.getState().bind(userId)
    expect(usePreferenceStore.getState().entries['view.transactions']).toEqual(view)
    expect(usePreferenceStore.getState().entries['ui.landing']).toEqual({ v: 1, data: { landing: 'last' } })
  })

  it('can be reset one at a time and all at once', async () => {
    await usePreferenceStore.getState().bind(userId) // the store is emptied between tests
    usePreferenceStore.getState().remove('ui.landing')
    await usePreferenceStore.getState().flush()
    expect((await preferencesService.list()).map((p) => p.key)).toEqual(['view.transactions'])
    await usePreferenceStore.getState().removeAll()
    expect(await preferencesService.list()).toEqual([])
    usePreferenceStore.getState().unbind()
  })

  it('are checked by the server: a bad key or an oversized value is refused', async () => {
    await expect(preferencesService.save('Bad Key', { v: 1, data: {} })).rejects.toMatchObject({ status: 422 })
    const tooBig = preferencesService.save('view.big', { v: 1, data: 'x'.repeat(20000) })
    await expect(tooBig).rejects.toSatisfy((e: unknown) => ApiError.isApiError(e) && e.status === 422)
    expect(await preferencesService.list()).toEqual([])
  })
})
