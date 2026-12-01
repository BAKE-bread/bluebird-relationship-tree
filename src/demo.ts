import { mount } from 'svelte'
import App from './ui/App.svelte'
import './ui/theme.css'
import { createDataStore } from './data/store'
import type { CaptureSettings, DataStore } from './data/store'
import type { AppPorts, SyncRequest } from './data/ports'
import { practiceOwner } from './model/examples'
import type { Snapshot } from './model/types'

function createBridgeClient() {
  let seq = 0
  const pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  const subscribers = new Set<() => void>()

  if (typeof window !== 'undefined') {
    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return
      const msg = event.data as { source?: string; type?: string; id?: string; result?: unknown; error?: string } | undefined
      if (!msg || msg.source !== 'x-tree-bridge') return
      if (msg.type === 'bridge.ready' || msg.type === 'bridge.changed') {
        for (const cb of subscribers) cb()
        return
      }
      if (msg.type === 'bridge.response' && msg.id) {
        const entry = pending.get(msg.id)
        if (!entry) return
        pending.delete(msg.id)
        if (msg.error) entry.reject(new Error(msg.error))
        else entry.resolve(msg.result)
      }
    })
  }

  const ready = () => typeof document !== 'undefined' && Boolean(document.documentElement.dataset.xTreeBridge)

  function call<T>(payload: Record<string, unknown>, timeoutMs = 6000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = `req_${++seq}_${Date.now()}`
      const timer = window.setTimeout(() => {
        pending.delete(id)
        reject(new Error('bridge_timeout'))
      }, timeoutMs)
      pending.set(id, {
        resolve: (value) => { window.clearTimeout(timer); resolve(value as T) },
        reject: (err) => { window.clearTimeout(timer); reject(err) },
      })
      window.postMessage({ source: 'x-tree-web', id, payload }, window.location.origin)
    })
  }

  return { ready, call, subscribe: (cb: () => void) => { subscribers.add(cb); return () => subscribers.delete(cb) } }
}

const canPersistWeb = typeof indexedDB !== 'undefined' && typeof location !== 'undefined'
  && (location.protocol === 'http:' || location.protocol === 'https:')
const localWebStore = createDataStore(canPersistWeb)
const bridge = createBridgeClient()

const bridgedStore: DataStore = {
  load(scope, settings) {
    return bridge.ready() ? bridge.call<Snapshot>({ type: 'tree.loadSnapshot', scope }) : localWebStore.load(scope, settings)
  },
  saveImport(snapshot) {
    return bridge.ready() ? bridge.call({ type: 'tree.saveImport', snapshot }).then(() => undefined) : localWebStore.saveImport(snapshot)
  },
  saveList(scope, owner, list, people) {
    return bridge.ready() ? bridge.call({ type: 'tree.saveList', scope, owner, list, people }).then(() => undefined) : localWebStore.saveList(scope, owner, list, people)
  },
  deleteList(scope, owner, listId) {
    return bridge.ready() ? bridge.call({ type: 'tree.deleteList', scope, owner, listId }).then(() => undefined) : localWebStore.deleteList(scope, owner, listId)
  },
  record: (scope, owner, signals, source) => localWebStore.record(scope, owner, signals, source),
  saveSample: (scope, owner, sample) => localWebStore.saveSample(scope, owner, sample),
  clear(scope) {
    if (!bridge.ready()) return localWebStore.clear(scope)
    return scope === 'local'
      ? bridge.call({ type: 'tree.clearLocal' }).then(() => undefined)
      : bridge.call({ type: 'tree.clearScope', scope }).then(() => undefined)
  },
  subscribe(callback) {
    const offLocal = localWebStore.subscribe(callback)
    const offBridge = bridge.subscribe(callback)
    return () => { offLocal(); offBridge() }
  },
}

const ports: AppPorts = {
  store: bridgedStore,
  get extension() { return bridge.ready() },
  get bridge() { return bridge.ready() },
  async settings() {
    if (!bridge.ready()) return { enabled: false }
    return await bridge.call<CaptureSettings>({ type: 'tree.settings' })
  },
  async enable(handle, preset) {
    if (!bridge.ready()) return false
    const res = await bridge.call<{ enabled?: boolean; needsPermission?: boolean }>({ type: 'tree.configure', handle, preset, autoScan: false })
    if (res?.needsPermission) {
      await bridge.call({ type: 'tree.openSetup' }).catch(() => {})
      return 'setup'
    }
    return res?.enabled === true
  },
  async disable() {
    if (bridge.ready()) await bridge.call({ type: 'tree.stop' })
  },
  async synchronize(options) {
    if (!bridge.ready()) return
    const req: SyncRequest = typeof options === 'boolean' ? { switchAccount: options } : (options || {})
    await bridge.call({ type: 'tree.sync', ...req })
  },
  async openX() {
    if (bridge.ready()) await bridge.call({ type: 'tree.openX' })
  },
  async clearLocal() {
    if (bridge.ready()) await bridge.call({ type: 'tree.clearLocal' })
    else await localWebStore.clear('local')
  },
  practice: (signal) => bridge.ready()
    ? bridge.call<{ saved?: number }>({ type: 'tree.practice', signal }).then((r) => r?.saved || 0)
    : localWebStore.record('practice', practiceOwner.handle!, [signal]),
  practiceSample: (sample) => bridge.ready()
    ? bridge.call({ type: 'tree.practiceSample', sample }).then(() => undefined)
    : localWebStore.saveSample('practice', practiceOwner.handle!, sample),
  subscribe: bridgedStore.subscribe,
}

mount(App, { target: document.getElementById('app')!, props: { ports } })
