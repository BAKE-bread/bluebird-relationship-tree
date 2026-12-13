import { acceptedSectionPaths, emptyPage, scanPresetLimits } from '../model/sync'
import type { PageSample, ScanPreset, SyncSection } from '../model/sync'
import { handleKey, sameHandle } from '../model/types'
import type { Account, CapturedSignal } from '../model/types'
import {
  postSelector, readContactDetails, readNotificationItems, readPost, readProfileCounts,
  readTweetExtras, readViewer, scanTimelineCards, timelineSurface,
} from './x-page'

const defaultCap = 140
const emptyText = /(?:nothing to see|hasn.t .* yet|no (?:one|likes|bookmarks|followers|replies)|you haven.t|还没有|暂无|尚无|沒有|まだ|ありません)/i

function mergeSamplePerson(prev: Account | undefined, next: Account): Account {
  if (!prev) return next
  return {
    ...prev,
    ...next,
    name: !sameHandle(next.name, next.handle) ? next.name : prev.name,
    avatarUrl: next.avatarUrl || prev.avatarUrl,
    platformId: next.platformId || prev.platformId,
    followersCount: next.followersCount ?? prev.followersCount,
  }
}

function signalKey(signal: CapturedSignal): string {
  if (signal.type === 'follow') return `follow:${signal.peer.id}`
  if ('postId' in signal) return `${signal.type}:${'direction' in signal ? signal.direction + ':' : ''}${signal.postId}`
  return `${signal.type}:${signal.peer.id}`
}

export type SyncSubSection = 'originals' | 'reposts'

export function samplePage(
  root: ParentNode,
  section: SyncSection,
  owner: Account,
  at = new Date().toISOString(),
  cap = defaultCap,
  subSection?: SyncSubSection,
): PageSample {
  const column = root.querySelector('[data-testid="primaryColumn"]') || root
  const people = new Map<string, Account>()
  const reciprocalIds = new Set<string>()
  const signals = new Map<string, CapturedSignal>()

  if (section === 'following' || section === 'followers') {
    for (const cell of column.querySelectorAll('[data-testid="UserCell"]')) {
      const contact = readContactDetails(cell)
      if (contact && !sameHandle(contact.account.handle, owner.handle)) {
        const key = handleKey(contact.account.handle) || contact.account.id
        people.set(key, mergeSamplePerson(people.get(key), contact.account))
        if ((section === 'following' && contact.followsViewer) || (section === 'followers' && contact.followedByViewer)) {
          reciprocalIds.add(contact.account.id)
          if (contact.account.handle) reciprocalIds.add(handleKey(contact.account.handle)!)
        }
      }
      if (people.size >= cap) break
    }
  } else if (section === 'replies' || section === 'mentions') {
    for (const { element, post, reply } of scanTimelineCards(column, owner.handle)) {
      if (reply?.type === 'reply' && subSection !== 'reposts' && (section === 'replies' || reply.direction === 'incoming')) {
        signals.set(signalKey(reply), reply)
      }
      if (section === 'replies' && owner.handle) {
        for (const extra of readTweetExtras(element, owner.handle, post, at)) {
          signals.set(signalKey(extra), extra)
        }
        if (post.repostedBy && sameHandle(post.repostedBy.handle, owner.handle) && !sameHandle(post.author.handle, owner.handle)) {
          const rep: CapturedSignal = {
            type: 'repost',
            direction: 'outgoing',
            peer: post.author,
            postId: post.postId,
            ...(post.at ? { at: post.at } : { observedAt: at }),
          }
          signals.set(signalKey(rep), rep)
        }
      }
      if (signals.size >= cap) break
    }
  } else if (section === 'notifications') {
    if (owner.handle) {
      for (const notif of readNotificationItems(column, owner.handle, at)) {
        signals.set(signalKey(notif), notif)
        if (signals.size >= cap) break
      }
      for (const { reply } of scanTimelineCards(column, owner.handle)) {
        if (reply?.type === 'reply' && reply.direction === 'incoming') {
          signals.set(signalKey(reply), reply)
          if (signals.size >= cap) break
        }
      }
    }
  } else if (section === 'home') {
    const surface = timelineSurface(root, { kind: 'home' })
    for (const card of column.querySelectorAll(postSelector)) {
      if (card.parentElement?.closest(postSelector)) continue
      const post = readPost(card)
      if (!post || !owner.handle) continue
      const peer = post.repostedBy && !sameHandle(post.repostedBy.handle, owner.handle) ? post.repostedBy : post.author
      if (!sameHandle(peer.handle, owner.handle)) {
        const sig: CapturedSignal = { type: 'impression', peer, postId: post.postId, at, surface, exposure: 'shown' }
        signals.set(signalKey(sig), sig)
      }
      if (signals.size >= cap) break
    }
  } else {
    for (const card of column.querySelectorAll(postSelector)) {
      if (card.parentElement?.closest(postSelector)) continue
      const post = readPost(card)
      if (!post || !owner.handle) continue
      if (!sameHandle(post.author.handle, owner.handle)) {
        const sig: CapturedSignal = {
          type: section === 'likes' ? 'like' : 'bookmark',
          direction: 'outgoing',
          peer: post.author,
          postId: post.postId,
          observedAt: at,
        }
        signals.set(signalKey(sig), sig)
      }
      if (signals.size >= cap) break
    }
  }

  const totalCounts = owner.handle && (section === 'following' || section === 'followers')
    ? readProfileCounts(root, owner.handle) : undefined
  const totalAvailable = section === 'following' ? totalCounts?.following : section === 'followers' ? totalCounts?.followers : undefined
  const count = people.size + signals.size
  const knownEmpty = [...column.querySelectorAll('[data-testid="emptyState"], [data-testid="empty_state_header_text"]')]
    .some((element) => emptyText.test(element.textContent || ''))
  return {
    owner,
    section,
    at,
    people: [...people.values()],
    ...(reciprocalIds.size ? { reciprocalIds: [...reciprocalIds].slice(0, cap) } : {}),
    signals: [...signals.values()],
    cap,
    ...(totalAvailable !== undefined ? { totalAvailable } : {}),
    ...(count >= cap || (totalAvailable !== undefined && totalAvailable > count) ? { truncated: true } : {}),
    status: count ? 'sampled' : knownEmpty ? 'empty' : 'unavailable',
  }
}

export interface TapBatch {
  people: Account[]
  reciprocalIds: string[]
  signals: CapturedSignal[]
  totalAvailable?: number
  ownerAccount?: Account
}

export interface TapFeed {
  drain(): TapBatch
}

export async function readBoundedPage(
  document: Document,
  section: SyncSection,
  owner: Account,
  stillEnabled: () => boolean,
  preset: ScanPreset = 'standard',
  tapFeed?: TapFeed,
  subSection?: SyncSubSection,
): Promise<PageSample> {
  const window = document.defaultView!
  const cap = scanPresetLimits[preset][section]
  if (!owner.handle) return emptyPage(owner, section, cap)
  const lowerHandle = owner.handle.toLowerCase()
  const allowedPaths = subSection === 'originals' ? [`/${lowerHandle}`]
    : subSection === 'reposts' ? [`/${lowerHandle}/reposts`]
      : acceptedSectionPaths(section, owner.handle)
  const people = new Map<string, Account>()
  const reciprocalIds = new Set<string>()
  const signals = new Map<string, CapturedSignal>()
  let latestOwner: Account = owner
  let status: PageSample['status'] = 'unavailable'
  let totalAvailable: number | undefined
  let stale = 0
  let waitingHydration = 0
  const count = () => people.size + signals.size
  const maxAttempts = subSection
    ? (preset === 'deep' ? 24 : 12)
    : (preset === 'deep' ? 46 : preset === 'standard' ? 28 : 16)
  const emptyHydrationLimit = subSection ? 4 : 8

  const absorbTap = () => {
    const batch = tapFeed?.drain()
    if (!batch) return
    if (batch.ownerAccount && sameHandle(batch.ownerAccount.handle, latestOwner.handle)) {
      latestOwner = mergeSamplePerson(latestOwner, batch.ownerAccount)
    }
    if (batch.totalAvailable !== undefined) totalAvailable = batch.totalAvailable
    for (const person of batch.people) {
      if (sameHandle(person.handle, latestOwner.handle)) continue
      const key = handleKey(person.handle) || person.id
      people.set(key, mergeSamplePerson(people.get(key), person))
    }
    for (const id of batch.reciprocalIds) reciprocalIds.add(id)
    for (const signal of batch.signals) {
      if (sameHandle(signal.peer.handle, latestOwner.handle)) continue
      signals.set(signalKey(signal), signal)
    }
    if (batch.people.length || batch.signals.length) status = 'sampled'
  }

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const currentPath = window.location.pathname.replace(/\/$/, '').toLowerCase()
    if (!stillEnabled() || !allowedPaths.includes(currentPath)) return emptyPage(latestOwner, section, cap)
    const viewer = readViewer(document)
    if (viewer && !sameHandle(viewer.handle, latestOwner.handle)) return emptyPage(latestOwner, section, cap)
    if (viewer) latestOwner = mergeSamplePerson(latestOwner, viewer)
    const loading = Boolean(document.querySelector('[data-testid="primaryColumn"] [role="progressbar"]'))

    const previous = count()
    absorbTap()

    if (viewer) {
      const sample = samplePage(document, section, latestOwner, new Date().toISOString(), cap, subSection)
      if (sample.totalAvailable !== undefined) totalAvailable = sample.totalAvailable
      for (const person of sample.people) {
        const key = handleKey(person.handle) || person.id
        people.set(key, mergeSamplePerson(people.get(key), person))
      }
      for (const id of sample.reciprocalIds || []) reciprocalIds.add(id)
      for (const signal of sample.signals) signals.set(signalKey(signal), signal)
      if (sample.status !== 'unavailable') status = sample.status
      if (count() >= cap || sample.status === 'empty') break
      if (totalAvailable !== undefined && totalAvailable > 0 && count() >= totalAvailable) break

      if (count() === 0) {
        waitingHydration++
        if (!loading && waitingHydration >= emptyHydrationLimit) break
      } else {
        const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24
        stale = previous === count() ? stale + 1 : 0
        if (stale >= (loading || !atBottom ? 7 : 5)) break
        if (stale >= 2 && atBottom) {
          window.scrollBy({ top: -240, behavior: 'instant' })
          window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
        } else if (stale >= 1 && !atBottom) {
          window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
        } else {
          window.scrollBy({ top: Math.max(720, Math.round(window.innerHeight * 0.92)), behavior: 'instant' })
        }
      }
    }
    if (attempt < maxAttempts - 1) await new Promise<void>((resolve) => window.setTimeout(resolve, loading ? 680 : 570))
  }

  absorbTap()
  const finalViewer = readViewer(document)
  if (!stillEnabled() || !sameHandle(finalViewer?.handle, latestOwner.handle)) return emptyPage(latestOwner, section, cap)
  if (finalViewer) latestOwner = mergeSamplePerson(latestOwner, finalViewer)
  const finalCount = count()
  const reachedCap = finalCount >= cap
  const hitLimit = Boolean(reachedCap || (totalAvailable !== undefined && totalAvailable > finalCount))
  return {
    owner: latestOwner,
    section,
    at: new Date().toISOString(),
    status: finalCount ? 'sampled' : status,
    people: [...people.values()].slice(0, cap),
    ...(reciprocalIds.size ? { reciprocalIds: [...reciprocalIds].slice(0, cap) } : {}),
    signals: [...signals.values()].slice(0, cap),
    cap,
    ...(totalAvailable !== undefined ? { totalAvailable } : {}),
    ...(hitLimit ? { truncated: true } : {}),
  }
}
