import { dayKey, timeZone } from '../model/dates'
import { sameHandle } from '../model/types'
import type { Account, CapturedSignal, Surface } from '../model/types'
import {
  postSelector, profileFromPage, readContact, readNotificationItems, readPath, readPost, readProfileFollow,
  readProfileSharedFollowers, readRoute, readSearchTarget, readTweetExtras, scanTimelineCards,
  timelineSurface, visitEntry,
} from './x-page'
import type { ParsedPost, Route } from './x-page'

export const dwellTimeMs = 900
const actionConfirmationMs = 600

type ObservablePage = {
  root: Document | HTMLElement
  path: () => string
  active: () => boolean
  viewer?: () => string | undefined
  emit: (signal: CapturedSignal) => void
  now?: () => Date
  initialPreviousPath?: string
  directStart?: boolean
  ignoreInitial?: boolean
}

type WatchedPost = { post: ParsedPost; timer?: number }
type Destination = Extract<Route, { kind: 'profile' | 'post' }>
type ClickSource = { destination: Destination; route: Route; surface: Surface; timestamp: number; peer?: Account }
type PendingEnrichment =
  | { kind: 'visit'; route: Extract<Route, { kind: 'profile' }>; entry: 'intentional' | 'timeline' | 'unknown'; at: string; signature: string }
  | { kind: 'open'; route: Extract<Route, { kind: 'post' }>; surface: Surface; at: string; signature: string }

const actions = {
  like: { type: 'like', confirmed: 'unlike' },
  retweet: { type: 'repost', confirmed: 'unretweet' },
  bookmark: { type: 'bookmark', confirmed: 'removeBookmark' },
} as const
type PendingAction = (typeof actions)[keyof typeof actions] & {
  card: Element; post: ParsedPost; started: number; confirmedSince?: number
}

const isFeed = (route: Route | undefined) => route?.kind === 'home' || route?.kind === 'list' || route?.kind === 'customTimeline'
const deepSections = new Set(['reposts', 'media', 'highlights', 'articles'])
const profileVisit = (route: Route | undefined) => route?.kind === 'profile'
  && (!route.section || (!route.section.endsWith('followers') && route.section !== 'following' && route.section !== 'followers_you_follow'))
const sameDestination = (a: Destination, b: Destination) => a.kind === b.kind && sameHandle(a.handle, b.handle)
  && (a.kind !== 'post' || (b.kind === 'post' && a.postId === b.postId))

function peerSignature(account: Account): string {
  return `${account.handle || ''}|${account.name}|${account.avatarUrl || ''}`
}

function mergePeer(clicked: Account | undefined, resolved: Account): Account {
  if (!clicked || !sameHandle(clicked.handle, resolved.handle)) return resolved
  return {
    ...resolved,
    name: !sameHandle(resolved.name, resolved.handle) ? resolved.name : clicked.name,
    ...(resolved.avatarUrl || clicked.avatarUrl ? { avatarUrl: resolved.avatarUrl || clicked.avatarUrl } : {}),
  }
}

export function startObserver(page: ObservablePage) {
  const document = page.root instanceof Document ? page.root : page.root.ownerDocument
  const window = document.defaultView!
  const zone = timeZone()
  const watched = new Map<Element, WatchedPost>()
  const emitted = new Map<string, 'shown' | 'dwelled'>()
  const recordedReplies = new Set<string>()
  const pendingActions = new Map<string, PendingAction>()
  let exposureDay = ''
  let lastPath: string | undefined
  let lastRoute = page.initialPreviousPath ? readRoute(page.initialPreviousPath) : undefined
  let lastSurface: Surface = 'unknown'
  let lastClick: ClickSource | undefined
  let restoredPath: string | undefined
  let enrichment: PendingEnrichment | undefined
  let lastFollowSig = ''
  let lastSharedSig = ''
  let lastSearchSig = ''
  const recordedPeerLinks = new Set<string>()
  const recordedNotifications = new Set<string>()
  let frame = 0
  let scrollFrame = 0
  let scrollSettleTimer = 0

  const foreground = () => document.visibilityState === 'visible' && document.hasFocus()
  const enabled = () => foreground() && page.active()
  const instant = () => (page.now?.() || new Date()).toISOString()

  function cancel(watch: WatchedPost) {
    if (watch.timer !== undefined) window.clearTimeout(watch.timer)
    watch.timer = undefined
  }

  function clearPosts() {
    for (const [element, watch] of watched) {
      cancel(watch)
      intersection.unobserve(element)
    }
    watched.clear()
  }

  function mark(post: ParsedPost, surface: Surface, exposure: 'shown' | 'dwelled') {
    const peer = post.repostedBy && !sameHandle(post.repostedBy.handle, page.viewer?.()) ? post.repostedBy : post.author
    if (sameHandle(peer.handle, page.viewer?.())) return
    const at = instant()
    const day = dayKey(at, zone)
    if (day !== exposureDay || emitted.size > 6000) {
      exposureDay = day
      emitted.clear()
    }
    const id = [surface, peer.id, post.postId].join('/')
    const old = emitted.get(id)
    if (old === 'dwelled' || old === exposure) return
    emitted.set(id, exposure)
    page.emit({ type: 'impression', peer, postId: post.postId, at, surface, exposure })
  }

  function measure(element: Element, watch: WatchedPost) {
    const box = element.getBoundingClientRect()
    const left = Math.max(0, box.left)
    const right = Math.min(window.innerWidth, box.right)
    const top = Math.max(0, box.top)
    const bottom = Math.min(window.innerHeight, box.bottom)
    const height = bottom - top
    const width = right - left
    if (box.width <= 0 || box.height <= 0 || height < Math.min(44, box.height * 0.25)
      || width < box.width * 0.5 || !element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))) {
      cancel(watch)
      return
    }

    mark(watch.post, lastSurface, 'shown')
    if (height < Math.min(180, box.height * 0.5)) {
      cancel(watch)
      return
    }
    if (watch.timer !== undefined) return
    const path = lastPath
    const surface = lastSurface
    watch.timer = window.setTimeout(() => {
      if (enabled() && element.isConnected && page.path() === path && lastPath === path
        && surface === lastSurface && timelineSurface(page.root, readRoute(path || '')) === surface
        && watched.get(element) === watch && readPost(element)?.postId === watch.post.postId) {
        const rect = element.getBoundingClientRect()
        const x1 = Math.max(0, rect.left)
        const x2 = Math.min(window.innerWidth, rect.right)
        const y1 = Math.max(0, rect.top)
        const y2 = Math.min(window.innerHeight, rect.bottom)
        if (y2 - y1 >= Math.min(180, rect.height * 0.5) && x2 - x1 >= rect.width * 0.5
          && element.contains(document.elementFromPoint((x1 + x2) / 2, (y1 + y2) / 2))) mark(watch.post, surface, 'dwelled')
      }
      watch.timer = undefined
    }, dwellTimeMs)
  }

  const intersection = new IntersectionObserver((entries) => {
    if (!enabled() || page.path() !== lastPath || !isFeed(lastRoute)) return
    for (const entry of entries) {
      const watch = watched.get(entry.target)
      if (watch) {
        if (entry.isIntersecting) measure(entry.target, watch)
        else cancel(watch)
      }
    }
  }, { threshold: [0, 0.08, 0.22, 0.5] })

  function probe() {
    if (!enabled() || page.path() !== lastPath || !isFeed(lastRoute)) return
    for (const [element, watch] of watched) measure(element, watch)
  }

  function onScroll() {
    if (!scrollFrame) scrollFrame = window.requestAnimationFrame(() => { scrollFrame = 0; probe() })
    if (scrollSettleTimer) window.clearTimeout(scrollSettleTimer)
    scrollSettleTimer = window.setTimeout(() => {
      scrollSettleTimer = 0
      schedule()
    }, 220)
  }

  function checkActions() {
    const now = performance.now()
    for (const [id, action] of pendingActions) {
      if (now - action.started > 10_000 || !action.card.isConnected || readPost(action.card)?.postId !== action.post.postId) {
        pendingActions.delete(id)
        continue
      }
      if (!action.card.querySelector('[data-testid="' + action.confirmed + '"]')) {
        action.confirmedSince = undefined
        continue
      }
      action.confirmedSince ??= now
      if (now - action.confirmedSince < actionConfirmationMs) continue
      page.emit({ type: action.type, at: instant(), peer: action.post.author, postId: action.post.postId, direction: 'outgoing' })
      pendingActions.delete(id)
    }
  }

  function click(event: MouseEvent) {
    if (!event.isTrusted || !enabled() || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (!(event.target instanceof Element)) return
    const target = event.target
    const href = target.closest('a[href]')?.getAttribute('href')
    const destination = href ? readRoute(readPath(href)) : undefined
    const route = readRoute(page.path())
    const surface = timelineSurface(page.root, route)
    const card = target.closest(postSelector)
    if (destination?.kind === 'profile' || destination?.kind === 'post') {
      const cell = target.closest('[data-testid="UserCell"]')
      const clickedPeer = card ? readPost(card)?.author : cell ? readContact(cell) : undefined
      const peer = clickedPeer && sameHandle(clickedPeer.handle, destination.handle) ? clickedPeer : undefined
      lastClick = { destination, route, surface, timestamp: performance.now(), ...(peer ? { peer } : {}) }
    }
    const actionName = target.closest('[data-testid="like"], [data-testid="retweet"], [data-testid="bookmark"]')?.getAttribute('data-testid')
    const action = actionName && Object.hasOwn(actions, actionName) ? actions[actionName as keyof typeof actions] : undefined
    if (card && action) {
      const post = readPost(card)
      if (post && !sameHandle(post.author.handle, page.viewer?.())) {
        pendingActions.set(actionName + '/' + post.postId, { ...action, card, post, started: performance.now() })
      }
    }
  }

  function checkEnrichment(route: Route) {
    if (!enrichment) return
    if (enrichment.kind === 'visit' && route.kind === 'profile' && sameHandle(route.handle, enrichment.route.handle)) {
      const resolved = profileFromPage(page.root, route.handle)
      const sig = peerSignature(resolved)
      if (sig !== enrichment.signature && (!sameHandle(resolved.name, resolved.handle) || resolved.avatarUrl)) {
        enrichment.signature = sig
        page.emit({ type: 'visit', at: enrichment.at, peer: resolved, entry: enrichment.entry })
      }
    } else if (enrichment.kind === 'open' && route.kind === 'post' && route.postId === enrichment.route.postId) {
      const resolved = profileFromPage(page.root, route.handle)
      const sig = peerSignature(resolved)
      if (sig !== enrichment.signature && (!sameHandle(resolved.name, resolved.handle) || resolved.avatarUrl)) {
        enrichment.signature = sig
        page.emit({ type: 'open', at: enrichment.at, peer: resolved, postId: route.postId, surface: enrichment.surface })
      }
    } else {
      enrichment = undefined
    }
  }

  function sync() {
    if (!enabled()) {
      clearPosts()
      pendingActions.clear()
      return
    }
    const path = page.path()
    const route = readRoute(path)
    const surface = timelineSurface(page.root, route)
    if (path !== lastPath) {
      const first = lastPath === undefined
      const previous = lastRoute
      clearPosts()
      enrichment = undefined
      if ((!first || !page.ignoreInitial) && restoredPath !== path && (route.kind === 'profile' || route.kind === 'post')) {
        const clicked = lastClick && performance.now() - lastClick.timestamp < 4000
          && sameDestination(lastClick.destination, route) ? lastClick : undefined
        if (route.kind === 'profile' && profileVisit(route)) {
          const isDeepTab = Boolean(route.section && deepSections.has(route.section))
          const isSamePeer = previous?.kind === 'profile' && sameHandle(previous.handle, route.handle)
          if (!isSamePeer || isDeepTab) {
            const entry = isSamePeer ? 'intentional' : visitEntry(clicked?.route || previous, first && Boolean(page.directStart), Boolean(clicked))
            const at = instant()
            const peer = mergePeer(clicked?.peer, profileFromPage(page.root, route.handle))
            page.emit({ type: 'visit', at, peer, entry, ...(isDeepTab ? { deep: true } : {}) })
            enrichment = { kind: 'visit', route, entry, at, signature: peerSignature(peer) }
          }
        } else if (route.kind === 'post' && (previous?.kind !== 'post' || previous.postId !== route.postId)) {
          const visitSurface = isFeed(clicked?.route || previous) ? clicked?.surface || lastSurface : 'unknown'
          const at = instant()
          const peer = mergePeer(clicked?.peer, profileFromPage(page.root, route.handle))
          page.emit({ type: 'open', at, peer, postId: route.postId, surface: visitSurface })
          enrichment = { kind: 'open', route, surface: visitSurface, at, signature: peerSignature(peer) }
        }
      }
      lastClick = undefined
      lastPath = path
      lastRoute = route
    } else {
      checkEnrichment(route)
      if (surface !== lastSurface) clearPosts()
    }
    restoredPath = undefined
    lastSurface = surface
    checkActions()

    if (route.kind === 'search') {
      const targetHandle = readSearchTarget(window.location.search)
      const searchKey = targetHandle ? `${dayKey(instant(), zone)}|${targetHandle.toLowerCase()}` : ''
      if (targetHandle && !sameHandle(targetHandle, page.viewer?.()) && searchKey !== lastSearchSig) {
        lastSearchSig = searchKey
        page.emit({
          type: 'visit',
          at: instant(),
          peer: profileFromPage(page.root, targetHandle),
          entry: 'intentional',
          deep: true,
        })
      }
    }

    if (route.kind === 'profile' && !sameHandle(route.handle, page.viewer?.())) {
      const follow = readProfileFollow(page.root, route.handle)
      if (follow) {
        const sig = `${follow.peer.id}|${follow.outgoing}|${follow.incoming}`
        if (sig !== lastFollowSig) {
          lastFollowSig = sig
          page.emit({ type: 'follow', peer: follow.peer, at: instant(), outgoing: follow.outgoing, incoming: follow.incoming })
        }
      }
      const targetPeer = follow?.peer || profileFromPage(page.root, route.handle)
      const shared = readProfileSharedFollowers(page.root, targetPeer, page.viewer?.(), instant())
      if (shared.signals.length) {
        const sig = `${targetPeer.id}|${shared.sharedCount || 0}|${shared.signals.length}`
        if (sig !== lastSharedSig) {
          lastSharedSig = sig
          for (const s of shared.signals) page.emit(s)
        }
      }
      if (route.section === 'followers_you_follow') {
        const column = page.root.querySelector('[data-testid="primaryColumn"]') || page.root
        for (const cell of column.querySelectorAll('[data-testid="UserCell"]')) {
          const known = readContact(cell)
          if (!known || sameHandle(known.handle, page.viewer?.()) || sameHandle(known.handle, targetPeer.handle)) continue
          const linkKey = `${known.id}->${targetPeer.id}`
          if (recordedPeerLinks.has(linkKey)) continue
          if (recordedPeerLinks.size >= 4000) recordedPeerLinks.clear()
          recordedPeerLinks.add(linkKey)
          page.emit({ type: 'peerLink', peer: targetPeer, knownPeer: known, at: instant() })
        }
      }
    } else {
      lastFollowSig = ''
      lastSharedSig = ''
    }

    const owner = page.viewer?.()
    if (route.kind === 'notifications' && owner) {
      for (const notif of readNotificationItems(page.root, owner, instant())) {
        const key = 'postId' in notif ? `notif:${notif.type}:${notif.postId}` : `notif:${notif.type}:${notif.peer.id}`
        if (recordedNotifications.has(key)) continue
        if (recordedNotifications.size >= 4000) recordedNotifications.clear()
        recordedNotifications.add(key)
        page.emit(notif)
      }
    }
    const feed = isFeed(route)
    const replies = owner && (feed || route.kind === 'post' || route.kind === 'mentions' || route.kind === 'notifications'
      || (route.kind === 'profile' && (!route.section || route.section === 'with_replies' || route.section === 'reposts')))
    if (!feed && !replies) return

    const focalThreadId = route.kind === 'post' ? route.postId : undefined
    const cards = scanTimelineCards(page.root, replies ? owner : undefined, focalThreadId)
    const seen = new Set<Element>()
    for (const { element, post, reply } of cards) {
      if (reply && reply.type === 'reply' && !recordedReplies.has(reply.postId)) {
        if (recordedReplies.size >= 5000) recordedReplies.clear()
        recordedReplies.add(reply.postId)
        page.emit(reply)
      }
      if (owner && sameHandle(post.author.handle, owner)) {
        for (const extra of readTweetExtras(element, owner, post, instant())) {
          const extraKey = `${extra.type}:${'postId' in extra ? extra.postId : extra.peer.id}`
          if (!recordedReplies.has(extraKey)) {
            if (recordedReplies.size >= 5000) recordedReplies.clear()
            recordedReplies.add(extraKey)
            page.emit(extra)
          }
        }
      }
      if (!feed) continue
      seen.add(element)
      const watch = watched.get(element)
      if (watch?.post.postId === post.postId && watch.post.author.id === post.author.id) continue
      if (watch) {
        cancel(watch)
        intersection.unobserve(element)
      }
      watched.set(element, { post })
      intersection.observe(element)
    }
    for (const [element, watch] of watched) {
      if (seen.has(element)) continue
      cancel(watch)
      intersection.unobserve(element)
      watched.delete(element)
    }
    if (feed) probe()
  }

  function schedule() {
    if (!frame) frame = window.requestAnimationFrame(() => { frame = 0; sync() })
  }

  const mutation = new MutationObserver(schedule)
  mutation.observe(page.root, { subtree: true, childList: true, attributes: true,
    attributeFilter: ['href', 'aria-selected', 'data-testid'] })
  const checkPath = window.setInterval(() => {
    if (page.path() !== lastPath || pendingActions.size) schedule()
  }, 200)
  function restartVisibility() {
    clearPosts()
    schedule()
  }
  function restoreHistory() {
    restoredPath = page.path()
    schedule()
  }
  const navigation = (window as Window & { navigation?: EventTarget }).navigation
  navigation?.addEventListener('navigatesuccess', schedule)
  document.addEventListener('visibilitychange', restartVisibility)
  page.root.addEventListener('click', click as EventListener, true)
  window.addEventListener('scroll', onScroll, { passive: true, capture: true })
  window.addEventListener('focus', restartVisibility)
  window.addEventListener('blur', restartVisibility)
  window.addEventListener('popstate', restoreHistory)
  schedule()

  return {
    refresh: sync,
    restartDwell: restartVisibility,
    stop() {
      window.cancelAnimationFrame(frame)
      window.cancelAnimationFrame(scrollFrame)
      if (scrollSettleTimer) window.clearTimeout(scrollSettleTimer)
      window.clearInterval(checkPath)
      mutation.disconnect()
      clearPosts()
      intersection.disconnect()
      navigation?.removeEventListener('navigatesuccess', schedule)
      document.removeEventListener('visibilitychange', restartVisibility)
      page.root.removeEventListener('click', click as EventListener, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('focus', restartVisibility)
      window.removeEventListener('blur', restartVisibility)
      window.removeEventListener('popstate', restoreHistory)
    },
  }
}
