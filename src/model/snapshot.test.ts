import { describe, expect, it } from 'vitest'
import { buildSnapshotModel, formatTimelineReason } from './snapshot'
import { buildTree } from './tree'
import { emptySnapshot } from './types'

describe('buildSnapshotModel', () => {
  it('highlights same-day repeat timeline frequency before multi-day summaries', () => {
    expect(formatTimelineReason({
      exposureDays: 1,
      samples: 4,
      dwellSamples: 2,
    } as Parameters<typeof formatTimelineReason>[0])).toBe('今日刷到 4 次 · 停留 2 次')

    expect(formatTimelineReason({
      exposureDays: 1,
      samples: 3,
      dwellSamples: 0,
    } as Parameters<typeof formatTimelineReason>[0])).toBe('今日刷到 3 次')

    expect(formatTimelineReason({
      exposureDays: 2,
      samples: 5,
      dwellSamples: 1,
    } as Parameters<typeof formatTimelineReason>[0])).toBe('2 天刷到 5 次')
  })

  it('produces curated semantic branches and disjoint evidence-driven family roles', () => {
    const alice = { id: 'x:10', platformId: '10', handle: 'alice', name: 'Alice' }
    const bob = { id: 'x:11', platformId: '11', handle: 'bob', name: 'Bob' }
    const carol = { id: 'x:12', platformId: '12', handle: 'carol', name: 'Carol' }
    const dave = { id: 'x:13', platformId: '13', handle: 'dave', name: 'Dave' }
    const erin = { id: 'x:14', platformId: '14', handle: 'erin', name: 'Erin' }
    const frank = { id: 'x:15', platformId: '15', handle: 'frank', name: 'Frank' }

    const data = emptySnapshot({
      id: 'x:1',
      platformId: '1',
      handle: 'owner',
      name: 'Owner',
    })
    data.accounts = [alice, bob, carol, dave, erin, frank]
    data.asOf = '2026-11-29T12:00:00Z'
    data.coverage = { replies: 'observed-both', follows: 'snapshot', browser: 'observed' }

    data.follows = [
      { peerId: alice.id, outgoing: 'yes', incoming: 'yes', observedAt: '2026-11-29T08:00:00Z' },
      { peerId: bob.id, outgoing: 'yes', incoming: 'yes', observedAt: '2026-11-29T08:00:00Z' },
      { peerId: carol.id, outgoing: 'yes', incoming: 'no', observedAt: '2026-11-29T08:00:00Z' },
      { peerId: erin.id, outgoing: 'no', incoming: 'yes', observedAt: '2026-11-29T08:00:00Z' },
    ]

    data.events = [
      { id: 'r1', type: 'reply', direction: 'outgoing', peerId: alice.id, postId: 'r1', at: '2026-11-29T07:00:00Z', threadId: 't1', source: 'browser' },
      { id: 'r2', type: 'reply', direction: 'incoming', peerId: alice.id, postId: 'r2', at: '2026-11-29T07:05:00Z', threadId: 't1', source: 'browser' },
      { id: 'r3', type: 'reply', direction: 'outgoing', peerId: alice.id, postId: 'r3', at: '2026-11-28T12:00:00Z', threadId: 't2', source: 'browser' },
      { id: 'r4', type: 'reply', direction: 'outgoing', peerId: bob.id, postId: 'r4', at: '2026-11-29T06:00:00Z', threadId: 't3', source: 'browser' },
      { id: 'r5', type: 'reply', direction: 'incoming', peerId: bob.id, postId: 'r5', at: '2026-11-29T06:10:00Z', threadId: 't3', source: 'browser' },
      { id: 'r6', type: 'reply', direction: 'incoming', peerId: erin.id, postId: 'r6', at: '2026-11-29T05:00:00Z', threadId: 't4', source: 'browser' },
      { id: 'v1', type: 'visit', peerId: alice.id, at: '2026-11-29T08:10:00Z', entry: 'intentional', source: 'browser' },
      { id: 'v2', type: 'visit', peerId: carol.id, at: '2026-11-29T08:20:00Z', entry: 'intentional', source: 'browser' },
      { id: 'v3', type: 'visit', peerId: carol.id, at: '2026-11-28T08:20:00Z', entry: 'intentional', source: 'browser' },
      { id: 'l1', type: 'like', direction: 'outgoing', peerId: frank.id, postId: 'p1', observedAt: '2026-11-29T08:30:00Z', source: 'sync' },
      { id: 'b1', type: 'bookmark', direction: 'outgoing', peerId: dave.id, postId: 'p2', observedAt: '2026-11-29T08:31:00Z', source: 'sync' },
      { id: 'b2', type: 'bookmark', direction: 'outgoing', peerId: frank.id, postId: 'p3', observedAt: '2026-11-29T08:32:00Z', source: 'sync' },
      { id: 'i1', type: 'impression', peerId: dave.id, postId: 'd1', at: '2026-11-29T01:00:00Z', surface: 'forYou', exposure: 'dwelled', source: 'browser' },
      { id: 'i2', type: 'impression', peerId: dave.id, postId: 'd2', at: '2026-11-29T03:00:00Z', surface: 'forYou', exposure: 'dwelled', source: 'browser' },
      { id: 'i3', type: 'impression', peerId: dave.id, postId: 'd3', at: '2026-11-29T05:00:00Z', surface: 'forYou', exposure: 'shown', source: 'browser' },
      { id: 'i4', type: 'impression', peerId: dave.id, postId: 'd4', at: '2026-11-29T07:00:00Z', surface: 'following', exposure: 'shown', source: 'browser' },
    ]

    const tree = buildTree(data, 30, 'all', '2026-11-29T12:00:00Z', 'UTC')
    const snapshot = buildSnapshotModel(tree, '2026-11-29T12:00:00Z')

    const byId = Object.fromEntries(snapshot.semantic.map((branch) => [branch.id, branch.items]))
    expect(byId.core?.map((item) => item.peer.account.handle)).toEqual(['alice', 'bob'])
    expect(byId.focus?.map((item) => item.peer.account.handle)).toContain('carol')
    expect(byId.timeline?.[0]?.peer.account.handle).toBe('dave')
    expect(byId.timeline?.[0]?.reason).toBe('今日刷到 4 次 · 停留 2 次')
    expect(byId.recent?.map((item) => item.peer.account.handle)).toContain('erin')
    for (const branch of snapshot.semantic) {
      expect(branch.items.length).toBeLessThanOrEqual(3)
    }

    expect(snapshot.family.partner?.peer.account.handle).toBe('alice')
    expect(snapshot.family.mentors.map((item) => item.peer.account.handle)).toContain('dave')
    expect(snapshot.family.siblings.map((item) => item.peer.account.handle)).toContain('bob')
    expect(snapshot.family.proteges.map((item) => item.peer.account.handle)).toContain('carol')

    const familyIds = [
      snapshot.family.partner?.peer.account.id,
      ...snapshot.family.mentors.map((item) => item.peer.account.id),
      ...snapshot.family.siblings.map((item) => item.peer.account.id),
      ...snapshot.family.proteges.map((item) => item.peer.account.id),
    ].filter((id): id is string => Boolean(id))

    expect(new Set(familyIds).size).toBe(familyIds.length)
  })

  it('filters muted/blocked accounts from snapshot slots and clusters peerLinks into circles', () => {
    const alice = { id: 'x:10', platformId: '10', handle: 'alice', name: 'Alice' }
    const bob = { id: 'x:11', platformId: '11', handle: 'bob', name: 'Bob', followersCount: 300 }
    const carol = { id: 'x:12', platformId: '12', handle: 'carol', name: 'Carol', followersCount: 400 }
    const mutedPeer = { id: 'x:13', platformId: '13', handle: 'muted_one', name: 'Muted One', muted: true }

    const data = emptySnapshot({ id: 'x:1', platformId: '1', handle: 'owner', name: 'Owner' })
    data.accounts = [alice, bob, carol, mutedPeer]
    data.asOf = '2026-11-29T12:00:00Z'
    data.follows = [
      { peerId: alice.id, outgoing: 'yes', incoming: 'yes' },
      { peerId: mutedPeer.id, outgoing: 'yes', incoming: 'yes' },
    ]
    data.events = [
      { id: 'r1', type: 'reply', direction: 'outgoing', peerId: mutedPeer.id, postId: 'r1', at: '2026-11-29T07:00:00Z', source: 'browser' },
      { id: 'r2', type: 'reply', direction: 'incoming', peerId: mutedPeer.id, postId: 'r2', at: '2026-11-29T07:05:00Z', source: 'browser' },
      { id: 'q1', type: 'quote', direction: 'outgoing', peerId: alice.id, postId: 'q1', at: '2026-11-29T08:00:00Z', source: 'browser' },
      { id: 'l1', type: 'like', direction: 'incoming', peerId: bob.id, postId: 'l1', at: '2026-11-29T09:00:00Z', source: 'sync' },
    ]
    data.peerLinks = [
      { fromPeerId: alice.id, toPeerId: bob.id, observedAt: '2026-11-29T08:00:00Z' },
      { fromPeerId: alice.id, toPeerId: carol.id, observedAt: '2026-11-29T08:00:00Z' },
    ]

    const tree = buildTree(data, 30, 'all', '2026-11-29T12:00:00Z', 'UTC')
    const snapshot = buildSnapshotModel(tree, '2026-11-29T12:00:00Z')
    expect(snapshot.excludedCount).toBe(1)
    const allShown = snapshot.semantic.flatMap((b) => b.items.map((i) => i.peer.account.handle))
    expect(allShown).not.toContain('muted_one')
    expect(snapshot.circles).toHaveLength(1)
    expect(snapshot.circles[0]?.anchor.account.handle).toBe('alice')
    expect(snapshot.circles[0]?.members.map((m) => m.account.handle)).toEqual(['bob', 'carol'])
  })
})
