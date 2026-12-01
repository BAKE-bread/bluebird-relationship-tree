import { dayKey, dayNumber, timeZone } from './dates'
import type { Account, Follow, Period, RelationshipEvent, Snapshot, Surface } from './types'

export const branchIds = ['lists', 'replies', 'visits', 'timeline', 'connections'] as const
export type BranchId = typeof branchIds[number]
export type SourceFilter = 'all' | 'forYou' | 'following' | 'list'

export interface PeerEvidence {
  account: Account
  follow?: Follow
  lists: string[]
  ownedLists: string[]
  replyDays: number
  sent: number
  received: number
  twoWayThreads: number
  lastReply?: string
  visitDays: number
  directVisitDays: number
  deepVisitDays: number
  timelineVisitDays: number
  lastVisit?: string
  exposureDays: number
  samples: number
  dwellSamples: number
  matchedOpens: number
  unmatchedOpens: number
  lastExposure?: string
  likes: number
  undatedLikes: number
  incomingLikes: number
  reposts: number
  incomingReposts: number
  quotesOut: number
  quotesIn: number
  mentionsOut: number
  mentionsIn: number
  bookmarks: number
  undatedBookmarks: number
  lastOpen?: string
  surfaces: Partial<Record<Surface, number>>
  sharedFollowers: string[]
  sharedFollowersCount: number
  bridgeScore: number
  excluded: boolean
}

export interface TreeModel {
  branches: Record<BranchId, PeerEvidence[]>
  people: PeerEvidence[]
  peerLinks: { fromPeerId: string; toPeerId: string }[]
  eventCount: number
  activeDays: number
  range: { from: string; to: string }
}

interface Accumulator {
  evidence: PeerEvidence
  replyDays: Set<string>
  activeVisits: Set<string>
  deepVisits: Set<string>
  timelineVisits: Set<string>
  threads: Map<string, number>
  exposures: Map<string, { at: number; day: string; surface: Surface; dwell: boolean }>
  opens: Map<string, number>
}

function latest(previous: string | undefined, current: string): string {
  return !previous || Date.parse(current) > Date.parse(previous) ? current : previous
}

export function eventKey(event: RelationshipEvent): string {
  if ('direction' in event) return `${event.type}:${event.direction}:${event.postId}`
  return event.id
}

const nameOrder = (a: PeerEvidence, b: PeerEvidence) =>
  a.account.name.localeCompare(b.account.name, 'zh-CN') || a.account.id.localeCompare(b.account.id)
const recent = (value: string | undefined) => value ? Date.parse(value) : 0
const connected = (peer: PeerEvidence) => Number(peer.follow?.outgoing === 'yes') * 2 + Number(peer.follow?.incoming === 'yes')
const timelineScore = (peer: PeerEvidence) =>
  peer.exposureDays * 6 + peer.dwellSamples * 3.5 + peer.samples * 2 + peer.matchedOpens * 3

export function buildTree(
  snapshot: Snapshot,
  period: Period,
  surface: SourceFilter = 'all',
  asOf = snapshot.asOf || new Date().toISOString(),
  zone = timeZone(),
): TreeModel {
  const to = dayKey(asOf, zone)
  const first = dayNumber(to) - period + 1
  const from = new Date(first * 86_400_000).toISOString().slice(0, 10)
  const cutoff = Date.parse(asOf)
  const peers = new Map<string, Accumulator>()
  const days = new Set<string>()
  const distinct = new Map<string, RelationshipEvent>()
  let eventCount = 0

  for (const account of snapshot.accounts) {
    if (account.id === snapshot.owner.id) continue
    peers.set(account.id, {
      evidence: {
        account, lists: [], ownedLists: [],
        replyDays: 0, sent: 0, received: 0, twoWayThreads: 0,
        visitDays: 0, directVisitDays: 0, deepVisitDays: 0, timelineVisitDays: 0,
        exposureDays: 0, samples: 0, dwellSamples: 0, matchedOpens: 0, unmatchedOpens: 0,
        likes: 0, undatedLikes: 0, incomingLikes: 0,
        reposts: 0, incomingReposts: 0,
        quotesOut: 0, quotesIn: 0,
        mentionsOut: 0, mentionsIn: 0,
        bookmarks: 0, undatedBookmarks: 0,
        surfaces: {},
        sharedFollowers: [],
        sharedFollowersCount: account.knownFollowersCount || 0,
        bridgeScore: 0,
        excluded: Boolean(account.muted || account.blocked),
      },
      replyDays: new Set(), activeVisits: new Set(), deepVisits: new Set(), timelineVisits: new Set(),
      threads: new Map(), exposures: new Map(), opens: new Map(),
    })
  }

  const listOrder = new Map<string, number>()
  for (const list of snapshot.lists) {
    const isOwned = list.origin !== 'x-subscribed'
    for (const member of list.memberIds) {
      const peer = peers.get(member)
      if (!peer) continue
      if (!listOrder.has(member)) listOrder.set(member, listOrder.size)
      if (!peer.evidence.lists.includes(list.name)) peer.evidence.lists.push(list.name)
      if (isOwned && !peer.evidence.ownedLists.includes(list.name)) peer.evidence.ownedLists.push(list.name)
    }
  }
  for (const follow of snapshot.follows) {
    const peer = peers.get(follow.peerId)
    if (peer) peer.evidence.follow = follow
  }

  const validPeerLinks: { fromPeerId: string; toPeerId: string }[] = []
  const incomingLinks = new Map<string, Set<string>>()
  const outgoingLinks = new Map<string, number>()
  for (const link of snapshot.peerLinks || []) {
    const fromAcc = peers.get(link.fromPeerId)
    const toAcc = peers.get(link.toPeerId)
    if (!fromAcc || !toAcc || link.fromPeerId === link.toPeerId) continue
    validPeerLinks.push({ fromPeerId: link.fromPeerId, toPeerId: link.toPeerId })
    let set = incomingLinks.get(link.toPeerId)
    if (!set) { set = new Set(); incomingLinks.set(link.toPeerId, set) }
    set.add(fromAcc.evidence.account.name)
    outgoingLinks.set(link.fromPeerId, (outgoingLinks.get(link.fromPeerId) || 0) + 1)
  }

  for (const event of snapshot.events) {
    const key = eventKey(event)
    const previous = distinct.get(key)
    if (!previous || (!previous.at && event.at) || (event.type === 'reply' && previous.type === 'reply' && !previous.threadId && event.threadId)) {
      distinct.set(key, event)
    }
  }

  for (const event of distinct.values()) {
    const peer = peers.get(event.peerId)
    if (!peer) continue
    if (!event.at) {
      if (event.type === 'like') {
        if (event.direction === 'outgoing') peer.evidence.undatedLikes++
        else peer.evidence.incomingLikes++
      }
      if (event.type === 'repost' && event.direction === 'incoming') peer.evidence.incomingReposts++
      if (event.type === 'quote') {
        if (event.direction === 'outgoing') peer.evidence.quotesOut++
        else peer.evidence.quotesIn++
      }
      if (event.type === 'mention') {
        const weight = event.batchSize && event.batchSize > 4 ? 0.25 : 1
        if (event.direction === 'outgoing') peer.evidence.mentionsOut += weight
        else peer.evidence.mentionsIn += weight
      }
      if (event.type === 'bookmark' && event.direction === 'outgoing') peer.evidence.undatedBookmarks++
      continue
    }
    const eventTime = Date.parse(event.at)
    const day = dayKey(event.at, zone)
    if (eventTime > cutoff || dayNumber(day) < first) continue
    eventCount++
    days.add(day)
    const evidence = peer.evidence

    switch (event.type) {
      case 'visit':
        if (event.entry === 'intentional') {
          peer.activeVisits.add(day)
          evidence.lastVisit = latest(evidence.lastVisit, event.at)
        }
        if (event.entry === 'timeline') {
          peer.timelineVisits.add(day)
          evidence.lastVisit = latest(evidence.lastVisit, event.at)
        }
        if (event.deep) peer.deepVisits.add(day)
        break
      case 'reply':
        peer.replyDays.add(day)
        if (event.direction === 'outgoing') evidence.sent++
        else evidence.received++
        if (event.threadId) {
          const flag = event.direction === 'outgoing' ? 1 : 2
          peer.threads.set(event.threadId, (peer.threads.get(event.threadId) || 0) | flag)
        }
        evidence.lastReply = latest(evidence.lastReply, event.at)
        break
      case 'impression': {
        if (surface !== 'all' && surface !== event.surface) break
        const sample = `${day}/${event.surface}/${event.postId}`
        const previous = peer.exposures.get(sample)
        peer.exposures.set(sample, { at: Math.min(eventTime, previous?.at ?? eventTime), day, surface: event.surface,
          dwell: Boolean(previous?.dwell || event.exposure !== 'shown') })
        evidence.lastExposure = latest(evidence.lastExposure, event.at)
        break
      }
      case 'open': {
        if (surface !== 'all' && surface !== event.surface) break
        const sample = `${day}/${event.surface}/${event.postId}`
        peer.opens.set(sample, Math.max(eventTime, peer.opens.get(sample) || 0))
        evidence.lastOpen = latest(evidence.lastOpen, event.at)
        break
      }
      case 'like':
        if (event.direction === 'outgoing') evidence.likes++
        else evidence.incomingLikes++
        break
      case 'repost':
        if (event.direction === 'outgoing') evidence.reposts++
        else evidence.incomingReposts++
        break
      case 'quote':
        if (event.direction === 'outgoing') evidence.quotesOut++
        else evidence.quotesIn++
        evidence.lastReply = latest(evidence.lastReply, event.at)
        break
      case 'mention': {
        const weight = event.batchSize && event.batchSize > 4 ? 0.25 : 1
        if (event.direction === 'outgoing') evidence.mentionsOut += weight
        else evidence.mentionsIn += weight
        break
      }
      case 'bookmark':
        if (event.direction === 'outgoing') evidence.bookmarks++
        break
    }
  }

  const people = [...peers.values()].map((peer) => {
    const evidence = peer.evidence
    const exposureDays = new Set<string>()
    for (const sample of peer.exposures.values()) {
      exposureDays.add(sample.day)
      if (sample.dwell) evidence.dwellSamples++
      evidence.surfaces[sample.surface] = (evidence.surfaces[sample.surface] || 0) + 1
    }
    for (const [key, openTime] of peer.opens) {
      const impression = peer.exposures.get(key)
      if (impression && impression.surface !== 'unknown' && openTime >= impression.at) evidence.matchedOpens++
      else evidence.unmatchedOpens++
    }
    evidence.replyDays = peer.replyDays.size
    evidence.twoWayThreads = Array.from(peer.threads.values()).filter((flags) => flags === 3).length
    evidence.visitDays = new Set([...peer.activeVisits, ...peer.timelineVisits]).size
    evidence.directVisitDays = peer.activeVisits.size
    evidence.deepVisitDays = peer.deepVisits.size
    evidence.timelineVisitDays = peer.timelineVisits.size
    evidence.exposureDays = exposureDays.size
    evidence.samples = peer.exposures.size
    evidence.mentionsOut = Math.round(evidence.mentionsOut * 10) / 10
    evidence.mentionsIn = Math.round(evidence.mentionsIn * 10) / 10
    const shared = incomingLinks.get(evidence.account.id)
    evidence.sharedFollowers = shared ? [...shared].slice(0, 6) : []
    evidence.sharedFollowersCount = Math.max(evidence.sharedFollowersCount, shared?.size || 0)
    evidence.bridgeScore = outgoingLinks.get(evidence.account.id) || 0
    return evidence
  }).sort(nameOrder)

  return {
    branches: {
      lists: people.filter((peer) => peer.lists.length).sort((a, b) => listOrder.get(a.account.id)! - listOrder.get(b.account.id)!),
      replies: people.filter((peer) => peer.replyDays).sort((a, b) => b.replyDays - a.replyDays
        || b.twoWayThreads - a.twoWayThreads || recent(b.lastReply) - recent(a.lastReply) || nameOrder(a, b)),
      visits: people.filter((peer) => peer.visitDays).sort((a, b) => b.visitDays - a.visitDays
        || b.directVisitDays - a.directVisitDays || recent(b.lastVisit) - recent(a.lastVisit) || nameOrder(a, b)),
      timeline: people.filter((peer) => peer.exposureDays).sort((a, b) => timelineScore(b) - timelineScore(a)
        || b.samples - a.samples || recent(b.lastExposure) - recent(a.lastExposure) || nameOrder(a, b)),
      connections: people.filter(connected).sort((a, b) => connected(b) - connected(a) || nameOrder(a, b)),
    },
    people,
    peerLinks: validPeerLinks,
    eventCount,
    activeDays: days.size,
    range: { from, to },
  }
}
