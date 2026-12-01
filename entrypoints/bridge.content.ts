import { browser } from 'wxt/browser'
import { defineContentScript } from 'wxt/utils/define-content-script'
import { captureSettingsKey } from '../src/data/ports'

const BRIDGE_VERSION = '0.7.1'
const allowedHosts = ['http://localhost/*', 'http://127.0.0.1/*', 'https://*.pages.dev/*', 'https://*.github.io/*', 'https://*.vercel.app/*']

export default defineContentScript({
  matches: allowedHosts,
  runAt: 'document_idle',
  main(ctx) {
    const isOurApp = () => Boolean(
      document.querySelector('meta[name="x-relationship-tree-app"][content="1"]')
      || document.documentElement.dataset.xTreeApp === '1',
    )

    function announce() {
      if (!isOurApp()) return
      document.documentElement.dataset.xTreeBridge = BRIDGE_VERSION
      window.postMessage({ source: 'x-tree-bridge', type: 'bridge.ready', version: BRIDGE_VERSION }, window.location.origin)
    }

    const onWindowMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin || !isOurApp()) return
      const msg = event.data as { source?: string; id?: string; payload?: Record<string, unknown> } | undefined
      if (!msg || msg.source !== 'x-tree-web' || !msg.id || !msg.payload) return

      const handle = async () => {
        if (msg.payload?.type === 'bridge.requestPermission') {
          const response = await browser.runtime.sendMessage({ type: 'tree.ping' }).catch(() => undefined)
          return response || { ok: true }
        }
        return await browser.runtime.sendMessage(msg.payload)
      }

      void handle().then(
        (result) => window.postMessage({ source: 'x-tree-bridge', type: 'bridge.response', id: msg.id, result }, window.location.origin),
        (error: unknown) => window.postMessage({
          source: 'x-tree-bridge',
          type: 'bridge.response',
          id: msg.id,
          error: error instanceof Error ? error.message : 'bridge_error',
        }, window.location.origin),
      )
    }

    const onStorage = (_changes: Record<string, unknown>, area: string) => {
      if (area !== 'local' || !isOurApp()) return
      window.postMessage({ source: 'x-tree-bridge', type: 'bridge.changed' }, window.location.origin)
    }

    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('x-relationship-tree-changes') : undefined
    if (channel) {
      channel.onmessage = () => {
        if (isOurApp()) window.postMessage({ source: 'x-tree-bridge', type: 'bridge.changed' }, window.location.origin)
      }
    }

    window.addEventListener('message', onWindowMessage)
    browser.storage.onChanged.addListener(onStorage)
    const retry = window.setInterval(() => {
      if (document.documentElement.dataset.xTreeBridge !== BRIDGE_VERSION) announce()
      else window.clearInterval(retry)
    }, 300)
    announce()

    ctx.onInvalidated(() => {
      window.clearInterval(retry)
      window.removeEventListener('message', onWindowMessage)
      browser.storage.onChanged.removeListener(onStorage)
      channel?.close()
      delete document.documentElement.dataset.xTreeBridge
    })
  },
})
