import '@testing-library/jest-dom/vitest'

// jsdom doesn't implement these; Radix + our layout use them.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
;(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub
window.HTMLElement.prototype.scrollIntoView = () => {}
window.HTMLElement.prototype.hasPointerCapture = () => false
window.HTMLElement.prototype.releasePointerCapture = () => {}

// Saved view state lives in a module-level store; every test starts with nothing remembered.
import { afterEach } from 'vitest'
import { usePreferenceStore } from '@/lib/preferences/store'
afterEach(() => {
  usePreferenceStore.setState({ userId: null, ready: false, hasCache: false, entries: {}, pending: {} })
})
