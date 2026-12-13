import { browser } from 'wxt/browser'
import { defineBackground } from 'wxt/utils/define-background'
import { z } from 'zod'
import { createDataStore } from '../src/data/store'
import type { CaptureSettings } from '../src/data/store'
import { captureSettingsKey, contentScriptId, X_MATCH } from '../src/data/ports'
import { accountSchema, capturedSchema, handleSchema, listSchema, sameHandle, snapshotSchema } from '../src/model/types'
import type { Account, CapturedSignal } from '../src/model/types'
import {
  acceptedSectionPaths, emptyPage, pageSampleSchema, scanPresetLimits, scanPresetSchema,
  sectionPath, sections, sectionSchema, syncTimeoutMs,
} from '../src/model/sync'
import type { PageSample, ScanPreset, SyncSection, SyncState } from '../src/model/sync'
import { practiceOwner } from '../src/model/examples'

const tapScriptId = 'x-tree-graphql-tap'
const scriptPath = '/content-scripts/x-page.js'
const tapScriptPath = '/content-scripts/x-tap.js'
const site = 'https://x.com'
const cooldown = 12 * 60 * 60 * 1000
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const messageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tree.ping') }),
  z.object({ type: z.literal('tree.settings') }),
  z.object({ type: z.literal('tree.loadSnapshot'), scope: z.enum(['local', 'practice']) }),
  z.object({ type: z.literal('tree.saveImport'), snapshot: snapshotSchema }),
  z.object({ type: z.literal('tree.saveList'), scope: z.enum(['local', 'practice']), owner: accountSchema, list: listSchema, people: z.array(accountSchema) }),
  z.object({ type: z.literal('tree.deleteList'), scope: z.enum(['local', 'practice']), owner: accountSchema, listId: z.string().min(1).max(180) }),
  z.object({ type: z.literal('tree.openX') }),
  z.object({ type: z.literal('tree.openSetup') }),
  z.object({ type: z.literal('tree.configure'), handle: handleSchema.optional(), preset: scanPresetSchema.optional(), autoScan: z.boolean().optional() }),
  z.object({ type: z.literal('tree.stop') }),
  z.object({ type: z.literal('tree.sync'), switchAccount: z.boolean().optional(), preset: scanPresetSchema.optional(), sections: z.array(sectionSchema).min(1).max(10).optional() }),
  z.object({ type: z.literal('tree.clearLocal') }),
  z.object({ type: z.literal('tree.clearScope'), scope: z.enum(['local', 'practice']) }),
  z.object({ type: z.literal('tree.capture'), owner: handleSchema, signals: z.array(capturedSchema).max(100), fromTap: z.boolean().optional() }),
  z.object({ type: z.literal('tree.ownerTotals'), owner: handleSchema, totals: z.object({ following: z.number().int().nonnegative().optional(), followers: z.number().int().nonnegative().optional() }), profile: accountSchema.optional() }),
  z.object({ type: z.literal('tree.identity'), viewer: accountSchema }),
  z.object({ type: z.literal('tree.practice'), signal: capturedSchema }),
  z.object({ type: z.literal('tree.practiceSample'), sample: pageSampleSchema }),
])

export default defineBackground(() => {
  const store = createDataStore(true)
  const dashboardUrl = browser.runtime.getURL('/dashboard.html')
  let currentJob: Promise<void> | undefined
  let syncTab: number | undefined
  let revision = 0

  browser.action.onClicked.addListener(() => {
    void browser.tabs.query({ url: dashboardUrl }).then(([tab]) =>
      tab?.id !== undefined ? browser.tabs.update(tab.id, { active: true }) : browser.tabs.create({ url: dashboardUrl }))
      .catch(() => browser.tabs.create({ url: dashboardUrl })).catch(() => {})
  })

  async function settings(): Promise<CaptureSettings> {
    return (await browser.storage.local.get(captureSettingsKey))[captureSettingsKey] as CaptureSettings || { enabled: false }
  }

  async function write(current: CaptureSettings) {
    await browser.storage.local.set({ [captureSettingsKey]: current })
  }

  async function register() {
    const existing = await browser.scripting.getRegisteredContentScripts({ ids: [contentScriptId, tapScriptId] })
    const byId = new Map(existing.map((item) => [item.id, item]))
    const toRegister = []
    const toUpdate = []

    const pageSpec = { id: contentScriptId, matches: [X_MATCH], js: [scriptPath],
      world: 'ISOLATED' as const, runAt: 'document_start' as const, persistAcrossSessions: true }
    const tapSpec = { id: tapScriptId, matches: [X_MATCH], js: [tapScriptPath],
      world: 'MAIN' as const, runAt: 'document_start' as const, persistAcrossSessions: true }

    for (const spec of [pageSpec, tapSpec]) {
      const prev = byId.get(spec.id)
      if (!prev) toRegister.push(spec)
      else if (prev.runAt !== spec.runAt || prev.world !== spec.world) toUpdate.push(spec)
    }
    if (toRegister.length) await browser.scripting.registerContentScripts(toRegister)
    if (toUpdate.length) await browser.scripting.updateContentScripts(toUpdate)
  }

  async function injectOpenTabs() {
    const tabs = await browser.tabs.query({ url: X_MATCH })
    await Promise.allSettled(tabs.flatMap((tab) => tab.id === undefined ? [] : [
      browser.scripting.executeScript({ target: { tabId: tab.id }, files: [tapScriptPath], world: 'MAIN' }),
      browser.scripting.executeScript({ target: { tabId: tab.id }, files: [scriptPath] }),
    ]))
  }

  async function stop() {
    revision++
    const current = await settings()
    const { sync, ...rest } = current
    await write({ ...rest, enabled: false, ...(sync?.status === 'syncing' ? {} : { sync }) })
    const scripts = await browser.scripting.getRegisteredContentScripts({ ids: [contentScriptId, tapScriptId] })
    if (scripts.length) await browser.scripting.unregisterContentScripts({ ids: scripts.map((s) => s.id) })
  }

  async function openXTab() {
    const [tab] = await browser.tabs.query({ url: X_MATCH, currentWindow: true })
    if (tab?.id !== undefined) {
      await browser.tabs.update(tab.id, { active: true })
    } else {
      const created = await browser.tabs.create({ url: 'about:blank', active: true })
      if (created.id !== undefined) await browser.tabs.update(created.id, { url: `${site}/home` })
    }
  }

  async function probeOpenTabViewer(): Promise<Account | 'login' | undefined> {
    const tabs = await browser.tabs.query({ url: X_MATCH })
    const active = tabs.find((tab) => tab.active) || tabs[0]
    if (active?.id === undefined) return undefined
    return await identify(active.id)
  }

  async function enable(handle?: string, preset?: ScanPreset, autoScan = false) {
    if (!await browser.permissions.contains({ origins: [X_MATCH] })) return { enabled: false, needsPermission: true }
    await register()
    const current = await settings()
    const selected = handle || current.handle
    const previous = !handle || sameHandle(selected, current.handle)
    const owner = previous ? current.handle || selected : selected
    const chosenPreset = preset || current.preset || 'standard'
    await write({
      enabled: true,
      handle: owner,
      name: previous ? current.name : undefined,
      avatarUrl: previous ? current.avatarUrl : undefined,
      preset: chosenPreset,
      since: previous && current.since ? current.since : new Date().toISOString(),
      sync: { status: 'connected', at: new Date().toISOString(), completed: current.sync?.completed || 0, preset: chosenPreset },
    })
    await injectOpenTabs().catch(() => {})
    if (autoScan) {
      launch(true, true, chosenPreset)
    } else {
      // Passive identity probe on already-open X tabs without creating or flashing tabs.
      void probeOpenTabViewer().then(async (found) => {
        const latest = await settings()
        if (!latest.enabled) return
        if (found === 'login') {
          await write({ ...latest, sync: { status: 'login', at: new Date().toISOString(), completed: 0, preset: chosenPreset } })
        } else if (found && found.handle && (!latest.handle || sameHandle(latest.handle, found.handle))) {
          await write({
            ...latest,
            handle: found.handle,
            name: !sameHandle(found.name, found.handle) ? found.name : latest.name,
            avatarUrl: found.avatarUrl || latest.avatarUrl,
            sync: { status: 'connected', at: new Date().toISOString(), completed: latest.sync?.completed || 0, preset: chosenPreset },
          })
        }
      }).catch(() => {})
    }
    return { enabled: true }
  }

  function launch(force: boolean, probeWithoutTab: boolean, preset?: ScanPreset, wantedSections?: SyncSection[]) {
    if (currentJob) return
    const ticket = revision
    currentJob = runSync(ticket, force, probeWithoutTab, preset, wantedSections).catch(async () => {
      const current = await settings()
      if (current.enabled && ticket === revision && current.sync?.status === 'syncing') {
        await write({ ...current, sync: { ...current.sync, status: 'unavailable' } })
      }
    }).finally(() => { currentJob = undefined })
    void currentJob.catch(() => {})
  }

  async function ask(tabId: number, data: object, expectedPaths?: string[], responseTimeoutMs = 11_000): Promise<unknown> {
    const loadDeadline = Date.now() + 12_000
    while (Date.now() < loadDeadline) {
      try {
        const tab = await browser.tabs.get(tabId)
        const url = tab.url ? new URL(tab.url) : undefined
        const pathname = url?.pathname.toLowerCase().replace(/\/$/, '') || ''
        if (tab.status === 'complete' && url?.origin === site
          && (!expectedPaths?.length || expectedPaths.includes(pathname))) {
          let timeout: number | undefined
          try {
            const response: unknown = await Promise.race([
              browser.tabs.sendMessage(tabId, data, { frameId: 0 }),
              new Promise<undefined>((resolve) => { timeout = setTimeout(resolve, responseTimeoutMs) }),
            ])
            if (response !== undefined) return response
          } finally {
            clearTimeout(timeout)
          }
        }
      } catch {
        // Navigation can replace the content-script port before the new page is ready.
      }
      await delay(250)
    }
    return undefined
  }

  async function identify(tabId: number): Promise<Account | 'login' | undefined> {
    let fallback: Account | undefined
    for (let repeat = 0; repeat < 5; repeat++) {
      const response = await ask(tabId, { type: 'tree.readViewer' }) as { viewer?: unknown; login?: boolean } | undefined
      const parsed = accountSchema.safeParse(response?.viewer)
      if (parsed.success && parsed.data.handle) {
        fallback = {
          ...fallback,
          ...parsed.data,
          name: !sameHandle(parsed.data.name, parsed.data.handle) ? parsed.data.name : (fallback?.name || parsed.data.name),
          avatarUrl: parsed.data.avatarUrl || fallback?.avatarUrl,
        }
        // If handle is ready but sidebar avatar hasn't hydrated yet, allow one brief retry.
        if (fallback.avatarUrl || repeat >= 2) return fallback
        await delay(550)
        continue
      }
      if (response?.login) return 'login'
      if (!response) break
      await delay(650)
    }
    return fallback
  }

  function signalDedupKey(signal: CapturedSignal): string {
    if (signal.type === 'follow') return `follow:${signal.peer.id}`
    if ('postId' in signal) return `${signal.type}:${'direction' in signal ? signal.direction + ':' : ''}${signal.postId}`
    return `${signal.type}:${signal.peer.id}`
  }

  async function collectSingle(
    tabId: number,
    section: SyncSection,
    viewer: Account,
    preset: ScanPreset,
    subSection?: 'originals' | 'reposts',
  ) {
    const lower = viewer.handle!.toLowerCase()
    const path = subSection === 'originals' ? `/${viewer.handle!}`
      : subSection === 'reposts' ? `/${viewer.handle!}/reposts`
        : sectionPath(section, viewer.handle!)
    const allowed = subSection === 'originals' ? [`/${lower}`]
      : subSection === 'reposts' ? [`/${lower}/reposts`]
        : acceptedSectionPaths(section, viewer.handle!)
    await browser.tabs.update(tabId, { url: site + path })
    const sectionTimeout = subSection
      ? (preset === 'deep' ? 28_000 : 16_000)
      : (preset === 'deep' ? 65_000 : preset === 'standard' ? 42_000 : 28_000)
    const parsed = pageSampleSchema.safeParse(await ask(
      tabId,
      { type: 'tree.readSection', section, ...(subSection ? { subSection } : {}), viewer, preset },
      allowed,
      sectionTimeout,
    ))
    return parsed.success && sameHandle(parsed.data.owner.handle, viewer.handle) && parsed.data.section === section
      ? parsed.data : emptyPage(viewer, section, scanPresetLimits[preset][section])
  }

  async function collect(
    tabId: number,
    section: SyncSection,
    viewer: Account,
    preset: ScanPreset,
    stillActive: () => Promise<boolean>,
  ) {
    const primary = await collectSingle(tabId, section, viewer, preset)
    if (section !== 'replies') return primary

    let latestOwner = primary.owner
    const mergedSignals = new Map<string, CapturedSignal>()
    for (const sig of primary.signals) mergedSignals.set(signalDedupKey(sig), sig)
    let status: PageSample['status'] = primary.status
    let truncated = Boolean(primary.truncated)
    const cap = primary.cap || scanPresetLimits[preset][section]

    for (const sub of ['originals', 'reposts'] as const) {
      if (!await stillActive()) break
      const extra = await collectSingle(tabId, section, latestOwner, preset, sub)
      if (sameHandle(extra.owner.handle, latestOwner.handle)) {
        latestOwner = {
          ...latestOwner,
          name: !sameHandle(extra.owner.name, extra.owner.handle) ? extra.owner.name : latestOwner.name,
          avatarUrl: extra.owner.avatarUrl || latestOwner.avatarUrl,
          platformId: extra.owner.platformId || latestOwner.platformId,
        }
      }
      for (const sig of extra.signals) {
        const k = signalDedupKey(sig)
        if (!mergedSignals.has(k)) mergedSignals.set(k, sig)
      }
      if (extra.status === 'sampled') status = 'sampled'
      else if (extra.status === 'empty' && status === 'unavailable') status = 'empty'
      if (extra.truncated) truncated = true
    }

    const signals = [...mergedSignals.values()].slice(0, 500)
    return {
      ...primary,
      owner: latestOwner,
      signals,
      status: signals.length ? 'sampled' as const : status,
      ...(truncated || mergedSignals.size > 500 ? { truncated: true } : {}),
      cap,
    }
  }

  async function runSync(
    ticket: number,
    force: boolean,
    probeWithoutTab: boolean,
    requestedPreset?: ScanPreset,
    wantedSections?: SyncSection[],
  ) {
    const current = await settings()
    if (!current.enabled || !await browser.permissions.contains({ origins: [X_MATCH] })) return
    const preset: ScanPreset = requestedPreset || current.preset || 'standard'
    const targetSections = wantedSections?.length ? wantedSections : [...sections]
    const age = Date.now() - Date.parse(current.sync?.at || '')
    const minimum = current.sync?.status === 'ready' || current.sync?.status === 'partial' ? cooldown
      : current.sync?.status === 'syncing' ? syncTimeoutMs : 10 * 60 * 1000
    if (!force && Number.isFinite(age) && age < minimum) return
    const tabs = await browser.tabs.query({ url: X_MATCH })
    if (!tabs.length && !probeWithoutTab) return
    const at = new Date().toISOString()
    let completed = 0

    async function progress(status: SyncState['status'], viewer?: Account, currentSection?: SyncSection) {
      const latest = await settings()
      if (!latest.enabled || ticket !== revision) return false
      const identity = viewer?.handle && (!latest.handle || sameHandle(latest.handle, viewer.handle))
        && status !== 'mismatch' ? {
          handle: viewer.handle,
          name: !sameHandle(viewer.name, viewer.handle) ? viewer.name : latest.name,
          avatarUrl: viewer.avatarUrl || latest.avatarUrl,
        } : {}
      await write({
        ...latest,
        ...identity,
        preset,
        sync: {
          status,
          at,
          completed,
          totalSections: targetSections.length,
          preset,
          ...(currentSection ? { currentSection } : {}),
        },
      })
      return latest.enabled && revision === ticket
    }

    if (!await progress('syncing')) return
    try {
      const active = tabs.find((tab) => tab.active) || tabs[0]
      let viewer = active?.id === undefined ? undefined : await identify(active.id)
      if (viewer === undefined) {
        if (ticket !== revision) return
        const tab = await browser.tabs.create({ url: 'about:blank', active: false })
        syncTab = tab.id
        if (syncTab !== undefined) {
          await browser.tabs.update(syncTab, { url: site + '/home' })
          viewer = await identify(syncTab)
        }
      }
      if (viewer === 'login' || !viewer?.handle) {
        await progress(viewer === 'login' ? 'login' : 'unavailable')
        return
      }
      if (current.handle && !sameHandle(current.handle, viewer.handle)) {
        await progress('mismatch')
        return
      }
      if (!await progress('syncing', viewer)) return
      if (syncTab === undefined) {
        syncTab = (await browser.tabs.create({ url: 'about:blank', active: false })).id
      }
      if (syncTab === undefined) {
        await progress('unavailable')
        return
      }
      for (const section of targetSections) {
        if (ticket !== revision || !(await settings()).enabled) return
        if (!await progress('syncing', viewer, section)) return
        const sample = await collect(
          syncTab,
          section,
          viewer,
          preset,
          async () => ticket === revision && Boolean((await settings()).enabled),
        )
        if (ticket !== revision || !(await settings()).enabled) return
        if (sameHandle(sample.owner.handle, viewer.handle)) {
          viewer = {
            ...viewer,
            handle: viewer.handle,
            name: !sameHandle(sample.owner.name, sample.owner.handle) ? sample.owner.name : viewer.name,
            avatarUrl: sample.owner.avatarUrl || viewer.avatarUrl,
            platformId: sample.owner.platformId || viewer.platformId,
          }
        }
        if (sample.status !== 'unavailable' && viewer.handle) {
          await store.saveSample('local', viewer.handle, sample)
          completed++
        }
        if (!await progress('syncing', viewer, section)) return
      }
      await progress(completed === targetSections.length ? 'ready' : completed ? 'partial' : 'unavailable', viewer)
    } finally {
      if (syncTab !== undefined) await browser.tabs.remove(syncTab).catch(() => {})
      syncTab = undefined
    }
  }

  browser.runtime.onInstalled.addListener(() => {
    void settings().then(async (current) => {
      if (current.enabled && await browser.permissions.contains({ origins: [X_MATCH] })) {
        await register()
        await injectOpenTabs()
      }
    }).catch(() => {})
  })

  browser.permissions.onRemoved.addListener(() => {
    void browser.permissions.contains({ origins: [X_MATCH] }).then((granted) => granted ? undefined : stop()).catch(() => {})
  })

  browser.runtime.onMessage.addListener((raw, sender, respond) => {
    const parsed = messageSchema.safeParse(raw)
    if (!parsed.success || sender.id !== browser.runtime.id) return false
    const message = parsed.data
    const dashboard = sender.url?.split(/[?#]/, 1)[0] === dashboardUrl
    const bridgeApp = sender.frameId === 0 && Boolean(sender.url
      && /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)|^https:\/\/[^/]+\.(?:pages\.dev|github\.io|vercel\.app)(?:\/|$)/i.test(sender.url))
    const xPage = sender.frameId === 0 && sender.url?.startsWith(site + '/')
    const appClient = dashboard || bridgeApp
    const xOnly = message.type === 'tree.capture' || message.type === 'tree.identity' || message.type === 'tree.ownerTotals'
    if (xOnly ? !xPage : !appClient) return false

    async function handleMessage() {
      switch (message.type) {
        case 'tree.ping': return { ok: true, version: '0.7.2', hasPermission: await browser.permissions.contains({ origins: [X_MATCH] }) }
        case 'tree.settings': return await settings()
        case 'tree.loadSnapshot': return await store.load(message.scope, message.scope === 'local' ? await settings() : undefined)
        case 'tree.saveImport': await store.saveImport(message.snapshot); return { ok: true }
        case 'tree.saveList': await store.saveList(message.scope, message.owner, message.list, message.people); return { ok: true }
        case 'tree.deleteList': await store.deleteList(message.scope, message.owner, message.listId); return { ok: true }
        case 'tree.clearScope': await store.clear(message.scope); return { ok: true }
        case 'tree.openX': await openXTab(); return { ok: true }
        case 'tree.openSetup': {
          const setupUrl = `${dashboardUrl}?grant=1`
          await browser.tabs.create({ url: setupUrl, active: true })
          return { ok: true }
        }
        case 'tree.configure': return await enable(message.handle, message.preset, message.autoScan)
        case 'tree.stop': await stop(); return { enabled: false }
        case 'tree.sync': {
          const current = await settings()
          if (message.switchAccount && current.enabled && !currentJob) {
            await write({ enabled: true, preset: message.preset || current.preset, since: current.since })
          }
          launch(true, true, message.preset, message.sections)
          return { started: true }
        }
        case 'tree.identity': {
          if (sender.tab?.id === syncTab && syncTab !== undefined) return { recognized: false }
          const current = await settings()
          const viewer = message.viewer
          if (!current.enabled || !viewer.handle) return { recognized: false }
          if (current.handle && !sameHandle(current.handle, viewer.handle)) return { recognized: false }
          const last = current.sync
          if (viewer.handle !== current.handle || (!current.name && !sameHandle(viewer.name, viewer.handle))
            || (viewer.avatarUrl && viewer.avatarUrl !== current.avatarUrl) || last?.status === 'login') {
            await write({
              ...current,
              handle: viewer.handle,
              name: !sameHandle(viewer.name, viewer.handle) ? viewer.name : current.name,
              avatarUrl: viewer.avatarUrl || current.avatarUrl,
              ...(last?.status === 'login' ? { sync: { ...last, status: 'connected', at: new Date().toISOString() } } : {}),
            })
          }
          if (last?.status === 'login') launch(true, false, last.preset)
          return { recognized: true }
        }
        case 'tree.ownerTotals': {
          const current = await settings()
          if (!current.enabled || !sameHandle(current.handle, message.owner)) return { ok: false }
          const profile = message.profile && sameHandle(message.profile.handle, current.handle) ? message.profile : undefined
          const nextTotals = message.totals.following !== undefined || message.totals.followers !== undefined
            ? { ...current.ownerTotals, ...message.totals }
            : current.ownerTotals
          await write({
            ...current,
            ...(nextTotals ? { ownerTotals: nextTotals } : {}),
            ...(profile ? {
              name: !sameHandle(profile.name, profile.handle) ? profile.name : current.name,
              avatarUrl: profile.avatarUrl || current.avatarUrl,
            } : {}),
          })
          return { ok: true }
        }
        case 'tree.clearLocal': {
          await store.clear('local')
          const current = await settings()
          if (current.sync) {
            await write({
              ...current,
              ownerTotals: undefined,
              sync: current.enabled ? { status: 'connected', at: new Date().toISOString(), completed: 0, preset: current.preset } : undefined,
            })
          }
          return { ok: true }
        }
        case 'tree.practice': return { saved: await store.record('practice', practiceOwner.handle!, [message.signal]) }
        case 'tree.practiceSample':
          await store.saveSample('practice', practiceOwner.handle!, message.sample)
          return { saved: true }
        case 'tree.capture': {
          const isSyncTab = sender.tab?.id === syncTab && syncTab !== undefined
          if (isSyncTab && !message.fromTap) return { saved: 0 }
          const current = await settings()
          if (!current.enabled || !sameHandle(current.handle, message.owner)) return { saved: 0 }
          const signals = isSyncTab
            ? message.signals.filter((s) => s.type !== 'visit' && s.type !== 'open' && s.type !== 'impression')
            : message.signals
          if (!signals.length) return { saved: 0 }
          return { saved: await store.record('local', message.owner, signals, isSyncTab ? 'sync' : 'browser') }
        }
      }
    }

    void handleMessage().then(respond, () => respond({ error: true }))
    return true
  })
})
