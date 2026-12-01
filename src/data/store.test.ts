import { describe, expect, it } from 'vitest'
import { createDataStore } from './store'
import { emptySnapshot, fromHandle } from '../model/types'

describe('local records', () => {
  it('deduplicates across batches and preserves the first exposure', async () => {
    const store = createDataStore(false)
    const peer = fromHandle('peer')
    const event = { type: 'impression', peer, surface: 'forYou', postId: '101', at: '2026-11-27T09:00:00Z' } as const
    await store.record('practice', 'tree_lab', [event])
    await store.record('practice', 'tree_lab', [{ ...event, at: '2026-11-27T09:01:00Z' }, event])
    const data = await store.load('practice')
    expect(data.events).toHaveLength(1)
    expect(data.events[0]?.at).toBe(event.at)
  })

  it('isolates a different bound account and the practice workspace', async () => {
    const store = createDataStore(false)
    const peer = fromHandle('peer')
    const visit = { type: 'visit', peer, entry: 'intentional', at: '2026-11-27T09:00:00Z' } as const
    await store.record('practice', 'tree_lab', [visit])
    await store.record('local', 'one', [visit])
    expect((await store.load('local', { enabled: true, handle: 'one' })).events).toHaveLength(1)
    expect((await store.load('local', { enabled: true, handle: 'two' })).events).toHaveLength(0)
    expect((await store.load('practice')).events).toHaveLength(1)
  })

  it('upgrades an exposure in place without adding a second row or changing the first time', async () => {
    const store = createDataStore(false)
    const first = { type: 'impression', peer: fromHandle('Mixed_Case'), surface: 'forYou', postId: '42',
      at: '2026-11-28T02:00:00Z', exposure: 'shown' } as const
    await store.record('local', 'Owner', [first])
    await store.record('local', 'OWNER', [{ ...first, at: '2026-11-28T02:00:01Z', exposure: 'dwelled' }])
    const data = await store.load('local', { enabled: true, handle: 'owner' })
    expect(data.events).toHaveLength(1)
    expect(data.events[0]).toMatchObject({ at: first.at, exposure: 'dwelled' })
    expect(data.accounts[0]).toMatchObject({ id: 'handle:mixed_case', handle: 'Mixed_Case' })
  })

  it('does not mistake feed exposure or sampled list absences for proof of a relationship', async () => {
    const store = createDataStore(false)
    const root = fromHandle('Me')
    const incoming = fromHandle('Follow_Me')
    const outgoing = fromHandle('My_Follow')
    const timing = { at: '2026-11-28T02:00:00Z', status: 'sampled', owner: root } as const
    await store.saveSample('local', 'me', { ...timing, section: 'following', people: [outgoing], signals: [] })
    await store.saveSample('local', 'ME', { ...timing, section: 'followers', people: [incoming], signals: [] })
    await store.record('local', 'me', [{ type: 'impression', peer: fromHandle('Only_In_Feed'),
      surface: 'following', postId: '15', at: timing.at, exposure: 'shown' }])
    const data = await store.load('local', { enabled: true, handle: 'me' })
    expect(data.follows).toEqual([
      { peerId: outgoing.id, outgoing: 'yes', incoming: 'unknown', observedAt: timing.at },
      { peerId: incoming.id, outgoing: 'unknown', incoming: 'yes', observedAt: timing.at },
    ])
  })

  it('joins the archive identity to its one known handle and allows a local list outside the archive', async () => {
    const store = createDataStore(false)
    const root = fromHandle('me')
    const data = emptySnapshot(root)
    data.accounts = [{ id: 'x:42', platformId: '42', handle: 'peer', name: 'peer' }]
    await store.saveImport(data)
    await store.record('local', 'me', [{ type: 'visit', entry: 'intentional', peer: fromHandle('peer', 'Peer'), at: '2026-11-27T09:00:00Z' }])
    const external = fromHandle('outside')
    await store.saveList('local', root, { id: 'test', name: '附近的例子', memberIds: [external.id], origin: 'local' }, [external])
    const out = await store.load('local')
    expect(out.events[0]?.peerId).toBe('x:42')
    expect(out.lists[0]?.memberIds).toEqual([external.id])
    expect(out.accounts).toHaveLength(2)
  })

  it('preserves avatar URLs and reciprocal follow badges from sampled lists', async () => {
    const store = createDataStore(false)
    const root = fromHandle('Owner_Case', 'Owner', 'https://pbs.twimg.com/profile_images/1/owner.png')
    const peerNoAvatar = fromHandle('Alice_Case', 'Alice_Case')
    const peerWithAvatar = fromHandle('Alice_Case', 'Alice Display', 'https://pbs.twimg.com/profile_images/2/alice.jpg')
    const at = '2026-11-29T05:00:00Z'
    await store.record('local', 'owner_case', [{ type: 'visit', entry: 'intentional', peer: peerNoAvatar, at }])
    await store.saveSample('local', 'owner_case', {
      owner: root,
      section: 'following',
      at,
      people: [peerWithAvatar],
      reciprocalIds: [peerWithAvatar.id],
      signals: [],
      status: 'sampled',
    })
    const loaded = await store.load('local', { enabled: true, handle: 'Owner_Case', name: 'Owner', avatarUrl: root.avatarUrl })
    expect(loaded.owner.avatarUrl).toBe(root.avatarUrl)
    expect(loaded.accounts[0]).toMatchObject({
      handle: 'Alice_Case',
      name: 'Alice Display',
      avatarUrl: peerWithAvatar.avatarUrl,
    })
    expect(loaded.follows[0]).toMatchObject({ peerId: peerWithAvatar.id, outgoing: 'yes', incoming: 'yes' })
  })

  it('records follow observations and audited section coverage with ownerTotals', async () => {
    const store = createDataStore(false)
    const peer = fromHandle('profile_peer', 'Profile Peer', 'https://pbs.twimg.com/profile_images/9/peer.jpg')
    const at = '2026-11-29T06:00:00Z'

    await store.record('local', 'owner', [
      { type: 'follow', peer, at, outgoing: 'yes', incoming: 'yes' },
    ])
    await store.saveSample('local', 'owner', {
      owner: fromHandle('owner', 'Owner'),
      section: 'following',
      at,
      people: [peer],
      signals: [],
      status: 'sampled',
      cap: 80,
      totalAvailable: 210,
      truncated: true,
    })

    const loaded = await store.load('local', {
      enabled: true,
      handle: 'owner',
      name: 'Owner',
      ownerTotals: { following: 210, followers: 95 },
    })
    expect(loaded.follows).toEqual([
      expect.objectContaining({ peerId: peer.id, outgoing: 'yes', incoming: 'yes' }),
    ])
    expect(loaded.coverage.ownerTotals).toEqual({ following: 210, followers: 95 })
    expect(loaded.coverage.sync?.following).toMatchObject({
      count: 1,
      cap: 80,
      total: 210,
      truncated: true,
    })
  })

  it('backfills unknown follow direction across timestamps and projects peerLinks, exclusions, lists, and clear()', async () => {
    const store = createDataStore(false)
    const alice = fromHandle('alice_link', 'Alice', 'https://pbs.twimg.com/profile_images/1/a.jpg')
    const bob = fromHandle('bob_target', 'Bob')

    // Earlier GraphQL follow knows incoming='yes', later /following sample only knows outgoing='yes'
    await store.record('local', 'owner', [
      { type: 'follow', peer: alice, at: '2026-11-29T05:00:00Z', outgoing: 'yes', incoming: 'yes' },
      { type: 'peerLink', peer: bob, knownPeer: alice, at: '2026-11-29T05:10:00Z', sharedCount: 4 },
      { type: 'list', peer: alice, at: '2026-11-29T05:15:00Z', listId: '55', listName: '核心好友', owned: true },
      { type: 'exclusion', peer: bob, at: '2026-11-29T05:20:00Z', muted: true },
    ])
    await store.saveSample('local', 'owner', {
      owner: fromHandle('owner', 'Owner'),
      section: 'following',
      at: '2026-11-29T06:00:00Z',
      people: [fromHandle('alice_link', 'Alice')],
      signals: [],
      status: 'sampled',
    })

    const loaded = await store.load('local', { enabled: true, handle: 'owner', name: 'Owner' })
    expect(loaded.follows.find((f) => f.peerId === alice.id)).toMatchObject({ outgoing: 'yes', incoming: 'yes' })
    expect(loaded.accounts.find((a) => a.id === alice.id)?.avatarUrl).toBe(alice.avatarUrl)
    expect(loaded.accounts.find((a) => a.id === bob.id)?.muted).toBe(true)
    expect(loaded.accounts.find((a) => a.id === bob.id)?.knownFollowersCount).toBe(4)
    expect(loaded.peerLinks).toEqual([expect.objectContaining({ fromPeerId: alice.id, toPeerId: bob.id })])
    expect(loaded.lists).toEqual([expect.objectContaining({ id: 'x-list:55', name: '核心好友', origin: 'x-owned' })])

    await store.clear('local')
    const cleared = await store.load('local', { enabled: true, handle: 'owner', name: 'Owner' })
    expect(cleared.accounts).toEqual([])
    expect(cleared.events).toEqual([])
  })

  it('deletes both overlay lists and imported base lists cleanly', async () => {
    const store = createDataStore(false)
    const owner = fromHandle('owner', 'Owner')
    const peer = fromHandle('peer_one', 'Peer One')
    await store.saveImport({
      schemaVersion: 1,
      owner,
      accounts: [peer],
      events: [],
      follows: [],
      lists: [{ id: 'imported-list', name: '导入分组', memberIds: [peer.id], origin: 'import' }],
      coverage: { replies: 'unknown', follows: 'unknown', browser: 'unknown' },
    })
    await store.saveList('local', owner, { id: 'local-list', name: '本地分组', memberIds: [peer.id], origin: 'local' }, [peer])
    expect((await store.load('local')).lists.map((l) => l.id)).toEqual(['imported-list', 'local-list'])

    await store.deleteList('local', owner, 'local-list')
    expect((await store.load('local')).lists.map((l) => l.id)).toEqual(['imported-list'])

    await store.deleteList('local', owner, 'imported-list')
    expect((await store.load('local')).lists).toEqual([])
  })
})
