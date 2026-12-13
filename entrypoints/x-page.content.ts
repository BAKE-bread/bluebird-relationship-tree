import { browser } from 'wxt/browser'
import { defineContentScript } from 'wxt/utils/define-content-script'
import { startObserver } from '../src/capture/observer'
import { parseGraphqlResponse, trackedOperations } from '../src/capture/x-graphql'
import { readPath, readProfileCounts, readRoute, readViewer } from '../src/capture/x-page'
import { readBoundedPage } from '../src/capture/sample-page'
import type { SyncSubSection, TapBatch, TapFeed } from '../src/capture/sample-page'
import { captureSettingsKey, X_MATCH } from '../src/data/ports'
import type { CaptureSettings } from '../src/data/store'
import { accountSchema, handleKey, sameHandle } from '../src/model/types'
import type { Account, CapturedSignal } from '../src/model/types'
import { scanPresetSchema, sectionSchema } from '../src/model/sync'
import type { SyncSection } from '../src/model/sync'

interface RawTapEvent {
  operation: string
  variables?: Record<string, unknown>
  pathname: string
  payload: unknown
  atIso: string
}

export default defineContentScript({
  matches: [X_MATCH],
  registration: 'runtime',
  runAt: 'document_start',
  async main(ctx) {
    let settings: CaptureSettings | undefined
    try {
      if (!browser?.storage?.local) return
      settings = (await browser.storage.local.get(captureSettingsKey))[captureSettingsKey] as CaptureSettings | undefined
    } catch {
      return
    }
    if (ctx.isInvalid) return

    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    const freshNavigation = !navigation || navigation.type === 'navigate'
    let pending: CapturedSignal[] = []
    let pendingTap: CapturedSignal[] = []
    let earlyTapQueue: RawTapEvent[] = []
    let timer: number | undefined
    let tapTimer: number | undefined
    let lastIdentity = ''
    let lastAnnouncement = 0
    let readingSection: SyncSection | undefined
    let readingOwner: string | undefined
    let ownerId: string | undefined
    let sectionTapBuffer: TapBatch | undefined
    const profileHints = new Map<string, Account>()

    const enabled = () => !ctx.isInvalid && Boolean(settings?.enabled && settings.handle && sameHandle(readViewer(document)?.handle, settings.handle))
    const activeOwnerHandle = () => ctx.isInvalid ? undefined : (readingOwner || (enabled() ? settings?.handle : undefined))

    async function safeSendMessage<T>(payload: Record<string, unknown>): Promise<T | undefined> {
      if (ctx.isInvalid) return undefined
      try {
        const runtime = browser?.runtime
        if (!runtime?.id || typeof runtime.sendMessage !== 'function') return undefined
        return await runtime.sendMessage(payload).catch(() => undefined) as T | undefined
      } catch {
        return undefined
      }
    }

    const notifyIdentity = () => {
      if (ctx.isInvalid || !settings?.enabled || document.visibilityState !== 'visible') return
      const viewer = readViewer(document)
      if (!viewer?.handle) return
      const sig = `${viewer.handle}|${viewer.name}|${viewer.avatarUrl || ''}`
      if (lastIdentity === sig && Date.now() - lastAnnouncement < 30 * 60_000) return
      lastIdentity = sig
      lastAnnouncement = Date.now()
      void safeSendMessage({ type: 'tree.identity', viewer }).then((res) => {
        if (res === undefined) lastIdentity = ''
      })
    }

    function flush() {
      if (timer !== undefined) window.clearTimeout(timer)
      timer = undefined
      if (!settings?.handle || !enabled() || !pending.length) {
        pending = []
        return
      }
      const signals = pending.splice(0, 100)
      void deliver(settings.handle, signals, false)
      if (pending.length) timer = window.setTimeout(flush, 120)
    }

    function flushTap() {
      if (tapTimer !== undefined) window.clearTimeout(tapTimer)
      tapTimer = undefined
      const owner = activeOwnerHandle()
      if (!owner || !pendingTap.length) {
        pendingTap = []
        return
      }
      const signals = pendingTap.splice(0, 100)
      void deliver(owner, signals, true)
      if (pendingTap.length) tapTimer = window.setTimeout(flushTap, 120)
    }

    async function deliver(owner: string, signals: CapturedSignal[], fromTap: boolean) {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!fromTap && (!enabled() || !sameHandle(settings?.handle, owner))) return
        if (fromTap && !sameHandle(activeOwnerHandle(), owner)) return
        const response = await safeSendMessage<{ saved?: number }>({ type: 'tree.capture', owner, signals, fromTap })
        if (typeof response?.saved === 'number' || attempt === 2) return
        await new Promise((resolve) => window.setTimeout(resolve, 250 * (attempt + 1)))
      }
    }

    function enqueue(signal: CapturedSignal) {
      if (!settings?.handle || sameHandle(signal.peer.handle, settings.handle)) return
      pending.push(signal)
      if (pending.length >= 100) flush()
      else timer ??= window.setTimeout(flush, 120)
    }

    function enqueueTap(signal: CapturedSignal, owner: string) {
      if (sameHandle(signal.peer.handle, owner)) return
      pendingTap.push(signal)
      if (pendingTap.length >= 100) flushTap()
      else tapTimer ??= window.setTimeout(flushTap, 120)
    }

    function feedActiveSection(
      section: SyncSection,
      operation: string,
      parsed: ReturnType<typeof parseGraphqlResponse>,
    ) {
      if (!sectionTapBuffer) return
      if (parsed.ownerAccount) sectionTapBuffer.ownerAccount = parsed.ownerAccount
      if (parsed.ownerTotals) {
        const total = section === 'following' ? parsed.ownerTotals.following
          : section === 'followers' ? parsed.ownerTotals.followers : undefined
        if (total !== undefined) sectionTapBuffer.totalAvailable = total
      }
      if (section === 'following' && operation === 'Following') {
        for (const sig of parsed.signals) {
          if (sig.type !== 'follow') continue
          sectionTapBuffer.people.push(sig.peer)
          if (sig.incoming === 'yes') {
            sectionTapBuffer.reciprocalIds.push(sig.peer.id)
            if (sig.peer.handle) sectionTapBuffer.reciprocalIds.push(handleKey(sig.peer.handle)!)
          }
        }
      } else if (section === 'followers' && operation === 'Followers') {
        for (const sig of parsed.signals) {
          if (sig.type !== 'follow') continue
          sectionTapBuffer.people.push(sig.peer)
          if (sig.outgoing === 'yes') {
            sectionTapBuffer.reciprocalIds.push(sig.peer.id)
            if (sig.peer.handle) sectionTapBuffer.reciprocalIds.push(handleKey(sig.peer.handle)!)
          }
        }
      } else if (section === 'likes' && operation === 'Likes') {
        for (const sig of parsed.signals) if (sig.type === 'like') sectionTapBuffer.signals.push(sig)
      } else if (section === 'bookmarks' && operation === 'Bookmarks') {
        for (const sig of parsed.signals) if (sig.type === 'bookmark') sectionTapBuffer.signals.push(sig)
      } else if (section === 'replies' && (
        operation === 'UserTweetsAndReplies'
        || operation === 'UserRepliesTimeline'
        || operation === 'UserTweets'
        || operation === 'UserOriginalsTimeline'
        || operation === 'UserRepostsTimeline'
      )) {
        for (const sig of parsed.signals) {
          if (sig.type === 'reply' || sig.type === 'quote' || sig.type === 'mention' || sig.type === 'repost') {
            sectionTapBuffer.signals.push(sig)
          }
        }
      } else if (section === 'mentions' && (operation === 'NotificationsV2Mentions' || operation === 'NotificationsTimeline')) {
        for (const sig of parsed.signals) {
          if ((sig.type === 'reply' || sig.type === 'mention') && sig.direction === 'incoming') {
            sectionTapBuffer.signals.push(sig)
          }
        }
      } else if (section === 'notifications' && (operation === 'NotificationsV2All' || operation === 'NotificationsTimeline')) {
        for (const sig of parsed.signals) {
          if (sig.type !== 'exclusion') sectionTapBuffer.signals.push(sig)
        }
      } else if (section === 'home' && (operation === 'HomeTimeline' || operation === 'HomeLatestTimeline')) {
        for (const sig of parsed.signals) if (sig.type === 'impression') sectionTapBuffer.signals.push(sig)
      }
    }

    function processTapEvent(item: RawTapEvent, owner: string) {
      const route = readRoute(item.pathname)
      const targetProfile = route.kind === 'profile' ? profileHints.get(route.handle.toLowerCase()) : undefined
      const parsed = parseGraphqlResponse(item.operation, item.payload, owner, item.atIso, {
        pathname: item.pathname,
        variables: item.variables,
        ownerId,
        targetProfile,
      })
      if (parsed.ownerId) ownerId = parsed.ownerId
      if (parsed.targetProfile?.handle) {
        if (profileHints.size >= 50) profileHints.clear()
        profileHints.set(parsed.targetProfile.handle.toLowerCase(), parsed.targetProfile)
      }
      if (readingSection) feedActiveSection(readingSection, item.operation, parsed)
      for (const signal of parsed.signals) enqueueTap(signal, owner)
      const hasTotals = Boolean(parsed.ownerTotals && (parsed.ownerTotals.following !== undefined || parsed.ownerTotals.followers !== undefined))
      if (hasTotals || parsed.ownerAccount) {
        void safeSendMessage({
          type: 'tree.ownerTotals',
          owner,
          totals: parsed.ownerTotals || {},
          ...(parsed.ownerAccount ? { profile: parsed.ownerAccount } : {}),
        })
      }
    }

    function drainEarlyTapQueue(owner: string) {
      if (!earlyTapQueue.length) return
      const queued = earlyTapQueue
      earlyTapQueue = []
      for (const item of queued) processTapEvent(item, owner)
    }

    const observer = startObserver({
      root: document,
      path: () => location.pathname,
      viewer: () => settings?.handle,
      initialPreviousPath: document.referrer ? readPath(document.referrer) || undefined : undefined,
      directStart: !document.referrer && freshNavigation,
      ignoreInitial: !freshNavigation,
      active: () => !readingSection && enabled(),
      emit: enqueue,
    })

    const onTapMessage = (event: MessageEvent) => {
      if (ctx.isInvalid || event.source !== window || event.origin !== window.location.origin) return
      const msg = event.data as {
        source?: string
        operation?: string
        variables?: Record<string, unknown>
        pathname?: string
        payload?: unknown
      } | undefined
      if (!msg || msg.source !== 'x-tree-tap' || typeof msg.operation !== 'string' || !trackedOperations.has(msg.operation)) return
      const item: RawTapEvent = {
        operation: msg.operation,
        variables: msg.variables,
        pathname: msg.pathname || location.pathname,
        payload: msg.payload,
        atIso: new Date().toISOString(),
      }
      const owner = activeOwnerHandle()
      if (!owner) {
        // Early GraphQL responses during document_start before viewer DOM mounts: buffer briefly.
        const currentViewer = readViewer(document)
        if (currentViewer?.handle && settings?.handle && !sameHandle(currentViewer.handle, settings.handle)) {
          earlyTapQueue = []
          return
        }
        if (settings?.enabled && earlyTapQueue.length < 40) earlyTapQueue.push(item)
        return
      }
      drainEarlyTapQueue(owner)
      processTapEvent(item, owner)
    }

    const onSettings = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (ctx.isInvalid || area !== 'local' || !Object.hasOwn(changes, captureSettingsKey)) return
      const next = changes[captureSettingsKey]?.newValue as CaptureSettings | undefined
      const changed = settings?.enabled !== next?.enabled || settings?.handle !== next?.handle
      if (changed) { flush(); flushTap() }
      settings = next
      if (changed) {
        lastIdentity = ''
        notifyIdentity()
        observer.restartDwell()
      }
    }

    const listen = (raw: unknown, sender: { id?: string; tab?: unknown }, respond: (response: unknown) => void) => {
      if (ctx.isInvalid) return false
      let runtimeId: string | undefined
      try {
        runtimeId = browser?.runtime?.id
      } catch {
        return false
      }
      if (!runtimeId || sender.id !== runtimeId || sender.tab || !raw || typeof raw !== 'object') return false
      const message = raw as { type?: string; section?: unknown; subSection?: unknown; viewer?: unknown; preset?: unknown }
      if (message.type === 'tree.readViewer') {
        respond({ viewer: readViewer(document), login: location.pathname.startsWith('/i/flow/login')
          || location.pathname === '/login'
          || Boolean(document.querySelector('[data-testid="loginButton"], a[href="/login"], a[href="/i/flow/login"]')) })
        return false
      }
      if (message.type !== 'tree.readSection') return false
      const section = sectionSchema.safeParse(message.section)
      const owner = accountSchema.safeParse(message.viewer)
      const preset = scanPresetSchema.safeParse(message.preset)
      const subSection: SyncSubSection | undefined = message.subSection === 'originals' || message.subSection === 'reposts'
        ? message.subSection : undefined
      if (!section.success || !owner.success || readingSection) return false
      readingSection = section.data
      readingOwner = owner.data.handle
      sectionTapBuffer = { people: [], reciprocalIds: [], signals: [] }
      if (readingOwner) drainEarlyTapQueue(readingOwner)
      const tapFeed: TapFeed = {
        drain() {
          const current = sectionTapBuffer || { people: [], reciprocalIds: [], signals: [] }
          sectionTapBuffer = { people: [], reciprocalIds: [], signals: [] }
          return current
        },
      }
      observer.restartDwell()
      void readBoundedPage(document, section.data, owner.data, () => Boolean(settings?.enabled), preset.success ? preset.data : 'standard', tapFeed, subSection)
        .then((res) => {
          flushTap()
          if (subSection === 'originals' && owner.data.handle) {
            const totals = readProfileCounts(document, owner.data.handle)
            if (totals.following !== undefined || totals.followers !== undefined) {
              void safeSendMessage({ type: 'tree.ownerTotals', owner: owner.data.handle, totals })
            }
          }
          respond(res)
        }, () => respond(undefined))
        .finally(() => { flushTap(); readingSection = undefined; readingOwner = undefined; sectionTapBuffer = undefined; observer.restartDwell() })
      return true
    }

    let runtimeListenerAttached = false
    let storageListenerAttached = false
    try {
      if (ctx.isInvalid || !browser?.runtime?.id || !browser.runtime.onMessage) return
      browser.runtime.onMessage.addListener(listen)
      runtimeListenerAttached = true
      if (browser?.storage?.onChanged) {
        browser.storage.onChanged.addListener(onSettings)
        storageListenerAttached = true
      }
    } catch {
      return
    }
    const onPageHide = () => { flush(); flushTap() }
    window.addEventListener('message', onTapMessage)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('focus', notifyIdentity)
    const identify = window.setInterval(() => {
      if (ctx.isInvalid) return
      notifyIdentity()
      const owner = activeOwnerHandle()
      if (owner && earlyTapQueue.length) drainEarlyTapQueue(owner)
    }, 900)
    notifyIdentity()
    ctx.onInvalidated(() => {
      window.clearInterval(identify)
      if (timer !== undefined) window.clearTimeout(timer)
      if (tapTimer !== undefined) window.clearTimeout(tapTimer)
      observer.stop()
      window.removeEventListener('message', onTapMessage)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('focus', notifyIdentity)
      // Chrome removes `chrome.runtime` / `chrome.storage` in open tabs when the extension reloads.
      try {
        if (runtimeListenerAttached) browser?.runtime?.onMessage?.removeListener(listen)
      } catch {
        // Ignore invalidated extension context during teardown.
      }
      try {
        if (storageListenerAttached) browser?.storage?.onChanged?.removeListener(onSettings)
      } catch {
        // Ignore invalidated extension storage during teardown.
      }
    })
  },
})
