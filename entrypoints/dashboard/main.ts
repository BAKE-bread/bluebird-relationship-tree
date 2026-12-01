import { mount } from 'svelte'
import { browser } from 'wxt/browser'
import App from '../../src/ui/App.svelte'
import '../../src/ui/theme.css'
import { createDataStore } from '../../src/data/store'
import type { CaptureSettings } from '../../src/data/store'
import { captureSettingsKey, X_MATCH } from '../../src/data/ports'
import type { AppPorts, SyncRequest } from '../../src/data/ports'

const store = createDataStore(true)
const ports: AppPorts = {
  store,
  extension: true,
  async settings() {
    return (await browser.storage.local.get(captureSettingsKey))[captureSettingsKey] as CaptureSettings || { enabled: false }
  },
  async enable(handle, preset) {
    const granted = await browser.permissions.request({ origins: [X_MATCH] })
    if (!granted) return false
    const result = await browser.runtime.sendMessage({ type: 'tree.configure', handle, preset, autoScan: false }) as { enabled?: boolean; error?: boolean }
    if (result?.error) throw new Error('capture_configuration')
    return result?.enabled === true
  },
  async disable() {
    const result = await browser.runtime.sendMessage({ type: 'tree.stop' }) as { error?: boolean }
    if (result?.error) throw new Error('capture_configuration')
  },
  async synchronize(options) {
    const req: SyncRequest = typeof options === 'boolean' ? { switchAccount: options } : (options || {})
    const result = await browser.runtime.sendMessage({ type: 'tree.sync', ...req }) as { error?: boolean }
    if (result?.error) throw new Error('synchronization')
  },
  async openX() {
    const [tab] = await browser.tabs.query({ url: X_MATCH, currentWindow: true })
    if (tab?.id !== undefined) await browser.tabs.update(tab.id, { active: true })
    else {
      const created = await browser.tabs.create({ url: 'about:blank', active: true })
      if (created.id !== undefined) await browser.tabs.update(created.id, { url: 'https://x.com/home' })
    }
  },
  async clearLocal() {
    const result = await browser.runtime.sendMessage({ type: 'tree.clearLocal' }) as { error?: boolean }
    if (result?.error) throw new Error('clear_failed')
  },
  async practice(signal) {
    const result = await browser.runtime.sendMessage({ type: 'tree.practice', signal }) as { saved?: number; error?: boolean }
    if (result?.error) throw new Error('capture_write')
    return result?.saved || 0
  },
  async practiceSample(sample) {
    const result = await browser.runtime.sendMessage({ type: 'tree.practiceSample', sample }) as { error?: boolean }
    if (result?.error) throw new Error('capture_write')
  },
  subscribe(callback) {
    const dispose = store.subscribe(callback)
    const watch = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && Object.hasOwn(changes, captureSettingsKey)) callback()
    }
    browser.storage.onChanged.addListener(watch)
    return () => {
      dispose()
      browser.storage.onChanged.removeListener(watch)
    }
  },
}

mount(App, { target: document.getElementById('app')!, props: { ports } })
