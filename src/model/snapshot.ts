import type { PeerEvidence, TreeModel } from './tree'

export type SnapshotMode = 'semantic' | 'family'
export type SemanticSlotId = 'core' | 'focus' | 'timeline' | 'recent'
export type FamilyRoleId = 'partner' | 'mentors' | 'siblings' | 'proteges'

export interface PeerScore {
  total: number
  mutual: number
  conversation: number
  attention: number
  inbound: number
  timeline: number
  circle: number
  recency: number
}

export interface SnapshotSlot {
  peer: PeerEvidence
  score: PeerScore
  roleLabel: string
  reason: string
  facts: string[]
  explanation: string
}

export interface SemanticBranch {
  id: SemanticSlotId
  items: SnapshotSlot[]
}

export interface FamilyTreeSnapshot {
  partner?: SnapshotSlot
  mentors: SnapshotSlot[]
  siblings: SnapshotSlot[]
  proteges: SnapshotSlot[]
}

export interface CircleCluster {
  id: string
  anchor: PeerEvidence
  members: PeerEvidence[]
}

export interface SnapshotModel {
  scores: Map<string, PeerScore>
  semantic: SemanticBranch[]
  family: FamilyTreeSnapshot
  circles: CircleCluster[]
  totalHighlightCount: number
  excludedCount: number
}

const dayMs = 86_400_000

function latestIso(...values: (string | undefined)[]): number {
  let best = 0
  for (const val of values) {
    if (!val) continue
    const ms = Date.parse(val)
    if (Number.isFinite(ms) && ms > best) best = ms
  }
  return best
}

export function scorePeer(peer: PeerEvidence, anchorMs: number): PeerScore {
  const isMutual = peer.follow?.outgoing === 'yes' && peer.follow?.incoming === 'yes'
  const mutual = isMutual ? 24 : peer.follow?.outgoing === 'yes' ? 8 : peer.follow?.incoming === 'yes' ? 6 : 0
  const conversation = peer.twoWayThreads * 20
    + Math.min(peer.sent, peer.received) * 10
    + (peer.sent + peer.received) * 3
    + peer.replyDays * 6
    + peer.quotesOut * 8
    + peer.quotesIn * 10
    + peer.mentionsOut * 4
    + peer.mentionsIn * 5
  const attention = peer.directVisitDays * 12
    + peer.deepVisitDays * 6
    + peer.timelineVisitDays * 6
    + peer.matchedOpens * 5
    + peer.unmatchedOpens * 3
    + (peer.likes + peer.undatedLikes * 0.5) * 3
    + peer.reposts * 4
    + (peer.bookmarks + peer.undatedBookmarks * 0.6) * 4
    + peer.sent * 3
    + peer.quotesOut * 6
    + peer.mentionsOut * 3
    + (peer.ownedLists.length ? 12 : peer.lists.length ? 3 : 0)
  const inbound = peer.incomingLikes * 3.5
    + peer.incomingReposts * 5
    + peer.quotesIn * 8
    + peer.mentionsIn * 4
  const timeline = peer.exposureDays * 6
    + peer.dwellSamples * 3.5
    + peer.samples * 2
    + peer.matchedOpens * 3

  // Normalize shared followers against total followers so mega-celebrities do not dominate circles.
  const normShared = peer.sharedFollowersCount > 0
    ? peer.sharedFollowersCount / Math.log10((peer.account.followersCount || 120) + 10)
    : 0
  const circle = Math.min(12, Math.round((normShared * 3 + Math.min(peer.bridgeScore, 5) * 1.2) * 10) / 10)

  const latest = latestIso(peer.lastReply, peer.lastVisit, peer.lastOpen, peer.lastExposure)
  const ageDays = latest ? Math.max(0, (anchorMs - latest) / dayMs) : Infinity
  const recency = ageDays <= 7 ? 10 : ageDays <= 30 ? 5 : 0

  return {
    total: Math.round((mutual + conversation + attention + inbound + timeline + circle + recency) * 10) / 10,
    mutual,
    conversation: Math.round(conversation * 10) / 10,
    attention: Math.round(attention * 10) / 10,
    inbound: Math.round(inbound * 10) / 10,
    timeline: Math.round(timeline * 10) / 10,
    circle,
    recency,
  }
}

export function formatTimelineReason(peer: PeerEvidence): string {
  if (peer.exposureDays === 1 && peer.samples > 1) {
    return peer.dwellSamples
      ? `今日刷到 ${peer.samples} 次 · 停留 ${peer.dwellSamples} 次`
      : `今日刷到 ${peer.samples} 次`
  }
  if (peer.samples > peer.exposureDays) {
    return `${peer.exposureDays} 天刷到 ${peer.samples} 次`
  }
  return `${peer.exposureDays} 天刷到`
}

function summarizeCore(peer: PeerEvidence): string {
  const parts: string[] = []
  if (peer.follow?.outgoing === 'yes' && peer.follow?.incoming === 'yes') parts.push('互关')
  if (peer.twoWayThreads) parts.push(`${peer.twoWayThreads} 双向对话`)
  else if (peer.sent && peer.received) parts.push(`互回 ${peer.sent + peer.received} 次`)
  else if (peer.quotesOut + peer.quotesIn > 0) parts.push(`引用互动 ${peer.quotesOut + peer.quotesIn} 次`)
  else if (peer.replyDays) parts.push(`${peer.replyDays} 天有回复`)
  else if (peer.incomingLikes + peer.incomingReposts > 0) parts.push(`常来互动 ${peer.incomingLikes + peer.incomingReposts} 次`)
  else if (peer.directVisitDays) parts.push(`回访 ${peer.directVisitDays} 天`)
  else if (peer.likes + peer.undatedLikes > 0) parts.push(`赞过 ${peer.likes + peer.undatedLikes} 次`)
  return parts.join(' · ') || '双向互动密切'
}

function summarizeFocus(peer: PeerEvidence): string {
  if (peer.directVisitDays) {
    return peer.likes + peer.undatedLikes === 0
      ? `常看主页 ${peer.directVisitDays} 天 · 默默关注`
      : `常看主页 ${peer.directVisitDays} 天`
  }
  if (peer.ownedLists.length) return `列表 · ${peer.ownedLists[0]}`
  if (peer.quotesOut) return `引用过 ${peer.quotesOut} 次`
  if (peer.mentionsOut >= 1) return `提及过 ${Math.round(peer.mentionsOut)} 次`
  if (peer.sent) return `主动回复 ${peer.sent} 次`
  if (peer.reposts) return `转帖过 ${peer.reposts} 次`
  const likes = peer.likes + peer.undatedLikes
  const saves = peer.bookmarks + peer.undatedBookmarks
  if (likes || saves) {
    const bits: string[] = []
    if (likes) bits.push(`赞过 ${likes} 次`)
    if (saves) bits.push(`书签 ${saves} 条`)
    return bits.join(' · ')
  }
  if (peer.matchedOpens + peer.unmatchedOpens > 0) return `点开帖子 ${peer.matchedOpens + peer.unmatchedOpens} 次`
  return '单向常看'
}

function summarizeRecent(peer: PeerEvidence): string {
  if (peer.incomingLikes + peer.incomingReposts >= 2) {
    return `赞转你的帖 ${peer.incomingLikes + peer.incomingReposts} 次`
  }
  if (peer.quotesIn) return `引用过你的帖 ${peer.quotesIn} 次`
  if (peer.mentionsIn >= 1) return `提及过你 ${Math.round(peer.mentionsIn)} 次`
  if (peer.replyDays) return `近期回复 ${peer.replyDays} 天`
  if (peer.ownedLists.length) return `列表 · ${peer.ownedLists[0]}`
  if (peer.sharedFollowersCount >= 2) return `与你有 ${peer.sharedFollowersCount} 位共同关注`
  if (peer.follow?.outgoing === 'yes' && peer.follow?.incoming === 'yes') return '互关好友'
  if (peer.follow?.incoming === 'yes') return '关注了你'
  return '近期有往来'
}

function buildSlotFacts(peer: PeerEvidence): string[] {
  const facts: string[] = []
  if (peer.follow?.outgoing === 'yes' && peer.follow?.incoming === 'yes') facts.push('互相关注')
  else if (peer.follow?.outgoing === 'yes') facts.push('你已关注')
  else if (peer.follow?.incoming === 'yes') facts.push('关注了你')
  if (peer.sent || peer.received) facts.push(`回复 ${peer.sent}发/${peer.received}收`)
  if (peer.quotesOut || peer.quotesIn) facts.push(`引用 ${peer.quotesOut}发/${peer.quotesIn}收`)
  if (peer.mentionsOut >= 1 || peer.mentionsIn >= 1) facts.push(`@提及 ${Math.round(peer.mentionsOut + peer.mentionsIn)}次`)
  if (peer.incomingLikes || peer.incomingReposts) facts.push(`收到赞转 ${peer.incomingLikes + peer.incomingReposts}次`)
  if (peer.visitDays) facts.push(`访问主页 ${peer.visitDays}天`)
  if (peer.samples) facts.push(`时间线刷到 ${peer.samples}次`)
  if (peer.likes + peer.undatedLikes) facts.push(`赞过 ${peer.likes + peer.undatedLikes}次`)
  if (peer.sharedFollowersCount >= 2) facts.push(`共同关注 ${peer.sharedFollowersCount}人`)
  return facts.length ? facts : ['近期联系']
}

function makeSlot(peer: PeerEvidence, score: PeerScore, reason: string, roleLabel: string): SnapshotSlot {
  const facts = buildSlotFacts(peer)
  return {
    peer,
    score,
    roleLabel,
    reason,
    facts,
    explanation: `${roleLabel}（互动分 ${score.total}）：${facts.join(' · ')}`,
  }
}

function buildCircles(activePeople: PeerEvidence[], peerLinks: TreeModel['peerLinks']): CircleCluster[] {
  if (peerLinks.length < 2) return []
  const byId = new Map(activePeople.map((p) => [p.account.id, p]))
  const byAnchor = new Map<string, Set<string>>()
  for (const link of peerLinks) {
    if (!byId.has(link.fromPeerId) || !byId.has(link.toPeerId)) continue
    let members = byAnchor.get(link.fromPeerId)
    if (!members) { members = new Set(); byAnchor.set(link.fromPeerId, members) }
    members.add(link.toPeerId)
  }
  return [...byAnchor.entries()]
    .filter(([, members]) => members.size >= 2)
    .sort((a, b) => b[1].size - a[1].size)
    .slice(0, 3)
    .map(([anchorId, memberIds]) => ({
      id: `circle:${anchorId}`,
      anchor: byId.get(anchorId)!,
      members: [...memberIds].map((id) => byId.get(id)!).slice(0, 5),
    }))
}

export function buildSnapshotModel(model: TreeModel, asOf?: string): SnapshotModel {
  const anchorMs = asOf ? Date.parse(asOf) : Date.parse(`${model.range.to}T23:59:59Z`)
  const scores = new Map<string, PeerScore>()
  const activePeople = model.people.filter((peer) => !peer.excluded)
  const excludedCount = model.people.length - activePeople.length

  for (const peer of model.people) {
    scores.set(peer.account.id, scorePeer(peer, anchorMs))
  }
  const byTotal = [...activePeople].sort((a, b) => (scores.get(b.account.id)!.total - scores.get(a.account.id)!.total))

  // 1. Semantic modeled snapshot (4 concise branches, max 3 each)
  const usedCore = new Set<string>()
  const coreCandidates = byTotal.filter((peer) => {
    const s = scores.get(peer.account.id)!
    const isMutual = peer.follow?.outgoing === 'yes' && peer.follow?.incoming === 'yes'
    const twoWayReply = (peer.sent > 0 && peer.received > 0) || (peer.quotesOut > 0 && peer.quotesIn > 0)
    return twoWayReply || (isMutual && (peer.replyDays > 0 || s.attention >= 6 || s.inbound >= 6 || peer.ownedLists.length > 0))
  }).sort((a, b) => {
    const sa = scores.get(a.account.id)!
    const sb = scores.get(b.account.id)!
    return (sb.conversation * 1.4 + sb.mutual + sb.inbound + sb.attention + sb.recency)
      - (sa.conversation * 1.4 + sa.mutual + sa.inbound + sa.attention + sa.recency)
  }).slice(0, 3)

  const core: SnapshotSlot[] = coreCandidates.map((peer) => {
    usedCore.add(peer.account.id)
    const score = scores.get(peer.account.id)!
    return makeSlot(peer, score, summarizeCore(peer), '核心双向圈')
  })

  const usedFocus = new Set<string>(usedCore)
  const focusCandidates = byTotal.filter((peer) => {
    if (usedFocus.has(peer.account.id)) return false
    const s = scores.get(peer.account.id)!
    return s.attention > 0 || (peer.follow?.outgoing === 'yes' && (peer.sent > 0 || peer.visitDays > 0 || peer.likes + peer.undatedLikes > 0))
  }).sort((a, b) => {
    const sa = scores.get(a.account.id)!
    const sb = scores.get(b.account.id)!
    return (sb.attention + sb.recency * 0.5) - (sa.attention + sa.recency * 0.5)
  }).slice(0, 3)

  const focus: SnapshotSlot[] = focusCandidates.map((peer) => {
    usedFocus.add(peer.account.id)
    const score = scores.get(peer.account.id)!
    return makeSlot(peer, score, summarizeFocus(peer), '主动偏爱')
  })

  const timeline: SnapshotSlot[] = model.branches.timeline.filter((p) => !p.excluded).slice(0, 3).map((peer) => {
    const score = scores.get(peer.account.id)!
    return makeSlot(peer, score, formatTimelineReason(peer), '时间线常客')
  })

  const recentCandidates = byTotal.filter((peer) => {
    if (usedFocus.has(peer.account.id)) return false
    const isMutual = peer.follow?.outgoing === 'yes' && peer.follow?.incoming === 'yes'
    return peer.replyDays > 0 || peer.received > 0 || peer.incomingLikes > 0 || peer.incomingReposts > 0
      || peer.quotesIn > 0 || peer.mentionsIn >= 1 || isMutual || peer.ownedLists.length > 0 || peer.follow?.incoming === 'yes'
  }).slice(0, 3)

  const recent: SnapshotSlot[] = recentCandidates.map((peer) => {
    const score = scores.get(peer.account.id)!
    return makeSlot(peer, score, summarizeRecent(peer), '近期联系人')
  })

  // 2. Family-tree role mapping (distinct non-overlapping roles driven by interaction evidence)
  const usedFamily = new Set<string>()
  const partnerPeer = coreCandidates[0] || byTotal.find((peer) => {
    const s = scores.get(peer.account.id)!
    return s.total >= 15 && (peer.follow?.outgoing === 'yes' || peer.replyDays > 0 || peer.visitDays > 0 || s.inbound >= 7)
  })
  let partner: SnapshotSlot | undefined
  if (partnerPeer) {
    usedFamily.add(partnerPeer.account.id)
    const score = scores.get(partnerPeer.account.id)!
    partner = makeSlot(partnerPeer, score, summarizeCore(partnerPeer), '头号搭档')
  }

  const mentorPeers = [...activePeople]
    .filter((peer) => !usedFamily.has(peer.account.id))
    .filter((peer) => peer.samples > 0 || peer.likes + peer.undatedLikes > 0 || peer.bookmarks + peer.undatedBookmarks > 0 || peer.reposts > 0)
    .sort((a, b) => {
      const sa = scores.get(a.account.id)!
      const sb = scores.get(b.account.id)!
      const aContent = sa.timeline + (a.likes + a.undatedLikes) * 3 + (a.bookmarks + a.undatedBookmarks) * 3 + a.reposts * 4
      const bContent = sb.timeline + (b.likes + b.undatedLikes) * 3 + (b.bookmarks + b.undatedBookmarks) * 3 + b.reposts * 4
      return bContent - aContent || sb.total - sa.total
    }).slice(0, 2)
  const mentors: SnapshotSlot[] = mentorPeers.map((peer) => {
    usedFamily.add(peer.account.id)
    const score = scores.get(peer.account.id)!
    const reason = peer.samples ? formatTimelineReason(peer) : summarizeFocus(peer)
    return makeSlot(peer, score, reason, '内容常看')
  })

  const siblingPeers = byTotal
    .filter((peer) => !usedFamily.has(peer.account.id))
    .filter((peer) =>
      (peer.follow?.outgoing === 'yes' && peer.follow?.incoming === 'yes')
      || (peer.sent > 0 && peer.received > 0)
      || (peer.quotesOut > 0 && peer.quotesIn > 0)
      || (peer.incomingLikes + peer.incomingReposts >= 2 && peer.follow?.outgoing === 'yes'),
    )
    .sort((a, b) => {
      const sa = scores.get(a.account.id)!
      const sb = scores.get(b.account.id)!
      return (sb.total + sb.circle * 1.5) - (sa.total + sa.circle * 1.5)
    })
    .slice(0, 2)
  const siblings: SnapshotSlot[] = siblingPeers.map((peer) => {
    usedFamily.add(peer.account.id)
    const score = scores.get(peer.account.id)!
    return makeSlot(peer, score, summarizeCore(peer), '同频挚友')
  })

  const protegePeers = byTotal
    .filter((peer) => !usedFamily.has(peer.account.id))
    .filter((peer) => {
      const s = scores.get(peer.account.id)!
      return s.attention > 0 || s.inbound > 0 || peer.replyDays > 0 || peer.follow?.outgoing === 'yes' || peer.follow?.incoming === 'yes'
    })
    .slice(0, 3)
  const proteges: SnapshotSlot[] = protegePeers.map((peer) => {
    usedFamily.add(peer.account.id)
    const score = scores.get(peer.account.id)!
    const reason = peer.visitDays || peer.sent || peer.likes + peer.undatedLikes || peer.quotesOut || peer.mentionsOut >= 1
      ? summarizeFocus(peer) : summarizeRecent(peer)
    return makeSlot(peer, score, reason, '常看与近期关注')
  })

  const uniqueShown = new Set([
    ...core.map((s) => s.peer.account.id),
    ...focus.map((s) => s.peer.account.id),
    ...timeline.map((s) => s.peer.account.id),
    ...recent.map((s) => s.peer.account.id),
  ])

  return {
    scores,
    semantic: [
      { id: 'core', items: core },
      { id: 'focus', items: focus },
      { id: 'timeline', items: timeline },
      { id: 'recent', items: recent },
    ],
    family: { partner, mentors, siblings, proteges },
    circles: buildCircles(activePeople, model.peerLinks),
    totalHighlightCount: uniqueShown.size,
    excludedCount,
  }
}
