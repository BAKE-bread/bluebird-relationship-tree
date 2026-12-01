import { describe, expect, it } from 'vitest'
import { exampleSnapshot } from './examples'
import { buildTree } from './tree'
import { emptySnapshot, fromHandle, snapshotSchema } from './types'
import type { RelationshipEvent, Snapshot } from './types'

const me = fromHandle('tester')
const a = fromHandle('alice')
const b = fromHandle('bob')
const now = '2026-11-28T12:00:00.000Z'
const event = (details: Partial<RelationshipEvent> & Pick<RelationshipEvent, 'type'>) =>
  ({ source: 'import', id: crypto.randomUUID(), peerId: a.id, at: '2026-11-27T12:00:00.000Z', ...details }) as RelationshipEvent

function fixture(events: RelationshipEvent[]): Snapshot {
  return { ...emptySnapshot(me), accounts: [a, b], events, asOf: now }
}

describe('relationship tree', () => {
  it('keeps inactive mutual follows in the connection branch without treating them as recent activity', () => {
    const data = exampleSnapshot()
    expect(snapshotSchema.safeParse(data).success).toBe(true)
    const result = buildTree(data, 30, 'all', data.asOf, 'Asia/Tokyo')
    expect(result.branches.visits[0]?.account.handle).toBe('yuzu_pixel')
    expect(result.branches.visits[0]?.visitDays).toBe(9)
    expect(result.branches.timeline[0]?.exposureDays).toBe(13)
    expect(result.branches.replies[0]?.replyDays).toBe(6)
    expect(result.branches.visits[0]?.likes).toBe(0)
    expect([...result.branches.replies, ...result.branches.visits, ...result.branches.timeline]
      .some((peer) => peer.account.handle === 'orbit_2019')).toBe(false)
    expect(result.branches.connections.some((peer) => peer.account.handle === 'orbit_2019')).toBe(true)
    expect(result.people.find((peer) => peer.account.handle === 'orbit_2019')?.follow?.incoming).toBe('yes')
  })

  it('counts intentional visits once per local day and tracks timeline visits separately', () => {
    const data = fixture([
      event({ type: 'visit', entry: 'intentional', at: '2026-11-27T15:30:00.000Z' }),
      event({ type: 'visit', entry: 'intentional', at: '2026-11-28T05:30:00.000Z' }),
      event({ type: 'visit', entry: 'intentional', at: '2026-11-27T10:00:00.000Z' }),
      event({ type: 'visit', entry: 'timeline' }),
      event({ type: 'visit', entry: 'timeline', peerId: b.id }),
    ])
    const result = buildTree(data, 7, 'all', now, 'Asia/Tokyo')
    expect(result.branches.visits.map(({ account, visitDays, timelineVisitDays }) => [account.id, visitDays, timelineVisitDays]))
      .toEqual([[a.id, 2, 1], [b.id, 1, 1]])
    expect(result.branches.visits[1]?.directVisitDays).toBe(0)
  })

  it('requires replies in both directions within one thread and deduplicates a reply from two sources', () => {
    const data = fixture([
      event({ type: 'reply', direction: 'outgoing', postId: '101', threadId: 'same' }),
      event({ type: 'reply', direction: 'outgoing', postId: '101', threadId: 'same' }),
      event({ type: 'reply', direction: 'incoming', postId: '102', threadId: 'same' }),
      event({ type: 'reply', direction: 'incoming', postId: '103', threadId: 'incoming only' }),
      event({ type: 'reply', direction: 'outgoing', postId: '104', threadId: 'outgoing only' }),
    ])
    expect(buildTree(data, 30).branches.replies[0]).toMatchObject({ sent: 2, received: 2, replyDays: 1, twoWayThreads: 1 })
  })

  it('matches a point-open only after its same-day impression from the same feed source', () => {
    const data = fixture([
      event({ type: 'impression', surface: 'forYou', postId: '101' }),
      event({ type: 'impression', surface: 'forYou', postId: '101' }),
      event({ type: 'impression', surface: 'following', postId: '101' }),
      event({ type: 'impression', surface: 'unknown', postId: '102' }),
      event({ type: 'open', surface: 'forYou', postId: '101', at: '2026-11-27T13:00:00.000Z' }),
      event({ type: 'open', surface: 'following', postId: '101', at: '2026-11-27T11:00:00.000Z' }),
      event({ type: 'open', surface: 'unknown', postId: '102' }),
      event({ type: 'open', surface: 'forYou', postId: '101', at: '2026-11-28T10:00:00.000Z' }),
    ])
    expect(buildTree(data, 7, 'all', now, 'UTC').branches.timeline[0]).toMatchObject({
      exposureDays: 1, samples: 3, matchedOpens: 1, unmatchedOpens: 3,
    })
    expect(buildTree(data, 7, 'following', now, 'UTC').branches.timeline[0]).toMatchObject({
      samples: 1, matchedOpens: 0, unmatchedOpens: 1,
    })
  })

  it('does not turn a like-only account into a tree match or use an unknown like time', () => {
    const data = fixture([
      event({ type: 'like', direction: 'outgoing', postId: '101', at: undefined }),
      event({ type: 'like', direction: 'outgoing', postId: '102' }),
    ])
    const model = buildTree(data, 30)
    expect(Object.values(model.branches).flat()).toEqual([])
    expect(model.people.find((peer) => peer.account.id === a.id)).toMatchObject({ likes: 1, undatedLikes: 1 })
  })

  it('separates brief exposures from a measured dwell and prefers a known action time', () => {
    const data = fixture([
      event({ type: 'impression', surface: 'forYou', postId: '101', exposure: 'shown' }),
      event({ type: 'impression', surface: 'forYou', postId: '102', exposure: 'shown' }),
      event({ type: 'impression', surface: 'forYou', postId: '102', exposure: 'dwelled' }),
      event({ type: 'like', direction: 'outgoing', postId: '101', at: undefined }),
      event({ type: 'like', direction: 'outgoing', postId: '101' }),
    ])
    expect(buildTree(data, 7, 'all', now, 'UTC').branches.timeline[0]).toMatchObject({
      samples: 2, dwellSamples: 1, likes: 1, undatedLikes: 0,
    })
  })

  it('uses inclusive calendar days, excludes future events, and keeps lists across periods', () => {
    const data = fixture([
      event({ type: 'visit', entry: 'intentional', at: '2026-11-22T00:00:00.000Z' }),
      event({ type: 'visit', entry: 'intentional', at: '2026-11-21T23:59:59.000Z' }),
      event({ type: 'visit', entry: 'intentional', at: '2026-11-28T12:00:01.000Z' }),
    ])
    data.lists = [{ id: 'reference', name: '参考', memberIds: [b.id], origin: 'local' }]
    const model = buildTree(data, 7, 'all', now, 'UTC')
    expect(model.range).toEqual({ from: '2026-11-22', to: '2026-11-28' })
    expect(model.branches.visits[0]?.visitDays).toBe(1)
    expect(model.branches.lists[0]?.account.id).toBe(b.id)
  })
})
