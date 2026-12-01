import Dexie from 'dexie'
import type { Table } from 'dexie'
import { dayKey, timeZone } from '../model/dates'
import { practiceSnapshot } from '../model/examples'
import { emptySnapshot, fromHandle, handleKey, sameHandle } from '../model/types'
import type { Account, CapturedSignal, Follow, LocalList, PeerLink, RelationshipEvent, Snapshot } from '../model/types'
import type { PageSample, ScanPreset, SyncState } from '../model/sync'

export type Workspace = 'local' | 'practice'
export type CaptureSettings = {
  enabled: boolean
  handle?: string
  name?: string
  avatarUrl?: string
  since?: string
  preset?: ScanPreset
  ownerTotals?: { following?: number; followers?: number }
  sync?: SyncState
}
type Observation = { id: string; scope: Workspace; owner: string; signal: CapturedSignal; source?: 'sync' | 'browser' }
type ListEntry = { key: string; scope: Workspace; owner: string; list: LocalList; people: Account[] }
type ImportedSnapshot = { key: 'base'; snapshot: Snapshot }
type SavedSample = { key: string; scope: Workspace; owner: string; sample: PageSample }

class RelationshipDb extends Dexie {
  imported!: Table<ImportedSnapshot, string>
  observations!: Table<Observation, string>
  lists!: Table<ListEntry, string>
  samples!: Table<SavedSample, string>

  constructor() {
    super('x-relationship-tree-v1')
    this.version(1).stores({ imported: '&key', observations: '&id,[scope+owner]', lists: '&key,[scope+owner]' })
    this.version(2).stores({ samples: '&key,[scope+owner]' })
  }
}

export interface DataStore {
  load(scope: Workspace, settings?: CaptureSettings): Promise<Snapshot>
  saveImport(snapshot: Snapshot): Promise<void>
  saveList(scope: Workspace, owner: Account, list: LocalList, people: Account[]): Promise<void>
  deleteList(scope: Workspace, owner: Account, listId: string): Promise<void>
  record(scope: Workspace, owner: string, signals: CapturedSignal[], source?: Observation['source']): Promise<number>
  saveSample(scope: Workspace, owner: string, sample: PageSample): Promise<void>
  clear(scope: Workspace): Promise<void>
  subscribe(callback: () => void): () => void
}

function ownerKey(owner: Account): string {
  return handleKey(owner.handle) || owner.id
}

function mergeAccountMeta(previous: Account, next: Account): Account {
  return {
    ...previous,
    ...next,
    name: !sameHandle(next.name, next.handle) && !next.name.startsWith('X ID ') ? next.name : previous.name,
    handle: next.handle || previous.handle,
    avatarUrl: next.avatarUrl || previous.avatarUrl,
    platformId: next.platformId || previous.platformId,
    followersCount: next.followersCount ?? previous.followersCount,
    knownFollowersCount: next.knownFollowersCount ?? previous.knownFollowersCount,
    muted: next.muted ?? previous.muted,
    blocked: next.blocked ?? previous.blocked,
  }
}

function makeObservation(scope: Workspace, owner: string, signal: CapturedSignal, zone: string, source?: Observation['source']): Observation {
  let parts: string[]
  if ('direction' in signal) {
    parts = [signal.direction, signal.postId]
  } else if (signal.type === 'follow' || signal.type === 'exclusion') {
    parts = [handleKey(signal.peer.handle) || signal.peer.id]
  } else if (signal.type === 'peerLink') {
    parts = [
      handleKey(signal.knownPeer.handle) || signal.knownPeer.id,
      handleKey(signal.peer.handle) || signal.peer.id,
    ]
  } else if (signal.type === 'list') {
    parts = [signal.listId, handleKey(signal.peer.handle) || signal.peer.id]
  } else {
    parts = [
      handleKey(signal.peer.handle) || signal.peer.id,
      dayKey(signal.at, zone),
      ...(signal.type === 'visit' ? [signal.entry] : [signal.surface, signal.postId]),
    ]
  }
  const id = JSON.stringify([scope, owner, signal.type, ...parts])
  return { id, scope, owner, signal, source }
}

function observationUpdate(candidate: Observation, old?: Observation): Observation | undefined {
  if (!old) return candidate
  const next = candidate.signal
  const previous = old.signal
  const richerPeer = Boolean((next.peer.avatarUrl && next.peer.avatarUrl !== previous.peer.avatarUrl)
    || (next.peer.platformId && !previous.peer.platformId)
    || (next.peer.followersCount !== undefined && next.peer.followersCount !== previous.peer.followersCount)
    || (next.peer.knownFollowersCount !== undefined && next.peer.knownFollowersCount !== previous.peer.knownFollowersCount)
    || (!sameHandle(next.peer.name, next.peer.handle) && sameHandle(previous.peer.name, previous.peer.handle)))

  if (next.type === 'follow' && previous.type === 'follow') {
    const newer = Date.parse(next.at) > Date.parse(previous.at)
    const outgoing = newer
      ? (next.outgoing !== 'unknown' ? next.outgoing : previous.outgoing)
      : (previous.outgoing !== 'unknown' ? previous.outgoing : next.outgoing)
    const incoming = newer
      ? (next.incoming !== 'unknown' ? next.incoming : previous.incoming)
      : (previous.incoming !== 'unknown' ? previous.incoming : next.incoming)
    if (!newer && !richerPeer && outgoing === previous.outgoing && incoming === previous.incoming) return undefined
    return {
      ...candidate,
      signal: {
        ...next,
        at: newer ? next.at : previous.at,
        outgoing,
        incoming,
        peer: mergeAccountMeta(previous.peer, next.peer),
      },
    }
  }

  if (next.type === 'exclusion' && previous.type === 'exclusion') {
    const newer = Date.parse(next.at) > Date.parse(previous.at)
    const muted = next.muted ?? previous.muted
    const blocked = next.blocked ?? previous.blocked
    if (!newer && !richerPeer && muted === previous.muted && blocked === previous.blocked) return undefined
    return {
      ...candidate,
      signal: { ...next, at: newer ? next.at : previous.at, muted, blocked, peer: mergeAccountMeta(previous.peer, next.peer) },
    }
  }

  if (next.type === 'peerLink' && previous.type === 'peerLink') {
    const newer = Date.parse(next.at) > Date.parse(previous.at)
    const sharedCount = next.sharedCount ?? previous.sharedCount
    if (!newer && !richerPeer && sharedCount === previous.sharedCount) return undefined
    return {
      ...candidate,
      signal: {
        ...next,
        at: newer ? next.at : previous.at,
        ...(sharedCount !== undefined ? { sharedCount } : {}),
        peer: mergeAccountMeta(previous.peer, next.peer),
        knownPeer: mergeAccountMeta(previous.knownPeer, next.knownPeer),
      },
    }
  }

  if (next.type === 'list' && previous.type === 'list') {
    const newer = Date.parse(next.at) > Date.parse(previous.at)
    if (!newer && !richerPeer && next.listName === previous.listName && next.owned === previous.owned) return undefined
    return {
      ...candidate,
      signal: { ...next, at: newer ? next.at : previous.at, peer: mergeAccountMeta(previous.peer, next.peer) },
    }
  }

  if (next.type === 'visit' && previous.type === 'visit') {
    const newer = Date.parse(next.at) > Date.parse(previous.at)
    const deep = Boolean(previous.deep || next.deep)
    if (!newer && !richerPeer && deep === Boolean(previous.deep)) return undefined
    return {
      ...candidate,
      signal: {
        ...next,
        at: newer ? next.at : previous.at,
        ...(deep ? { deep: true } : {}),
        peer: mergeAccountMeta(previous.peer, next.peer),
      },
    }
  }

  if (next.type === 'impression' && previous.type === 'impression') {
    const earlier = Date.parse(next.at) < Date.parse(previous.at)
    const upgrade = previous.exposure === 'shown' && next.exposure !== 'shown'
    if (!earlier && !upgrade && !richerPeer) return undefined
    return { ...candidate, signal: { ...next, at: earlier ? next.at : previous.at,
      peer: mergeAccountMeta(previous.peer, next.peer),
      exposure: previous.exposure === 'shown' && next.exposure === 'shown' ? 'shown' : 'dwelled' } }
  }
  if (next.at && (!previous.at || Date.parse(next.at) > Date.parse(previous.at))) {
    return { ...candidate, signal: { ...next, peer: mergeAccountMeta(previous.peer, next.peer) } }
  }
  if (next.type === 'reply' && previous.type === 'reply' && next.threadId && !previous.threadId) {
    return { ...candidate, signal: { ...next, peer: mergeAccountMeta(previous.peer, next.peer) } }
  }
  if (richerPeer) {
    return { ...old, signal: { ...previous, peer: mergeAccountMeta(previous.peer, next.peer) } }
  }
  return undefined
}

function project(
  base: Snapshot,
  captured: Observation[],
  overlays: ListEntry[],
  samples: SavedSample[],
  settings?: CaptureSettings,
): Snapshot {
  const data = structuredClone(base)
  if (settings?.preset) data.coverage.scanPreset = settings.preset
  if (settings?.ownerTotals) {
    data.coverage.ownerTotals = { ...data.coverage.ownerTotals, ...settings.ownerTotals }
  }
  const people = new Map(data.accounts.map((account) => [account.id, account]))
  const byHandle = new Map<string, Account>()
  const ambiguous = new Set<string>()
  for (const person of people.values()) {
    const key = handleKey(person.handle)
    if (key) {
      if (byHandle.has(key)) ambiguous.add(key)
      else byHandle.set(key, person)
    }
  }

  const follows = new Map(data.follows.map((follow) => [follow.peerId, follow]))
  for (const { sample } of samples) {
    if (sample.status === 'unavailable') continue
    data.coverage.sync ||= {}
    const count = sample.people.length + sample.signals.length
    const truncated = Boolean(sample.truncated
      || (sample.cap !== undefined && count >= sample.cap)
      || (sample.totalAvailable !== undefined && sample.totalAvailable > count))
    data.coverage.sync[sample.section] = {
      at: sample.at,
      count,
      ...(sample.cap ? { cap: sample.cap } : {}),
      ...(sample.totalAvailable !== undefined ? { total: sample.totalAvailable } : {}),
      ...(truncated ? { truncated: true } : {}),
    }
    if (sample.totalAvailable !== undefined && (sample.section === 'following' || sample.section === 'followers')) {
      data.coverage.ownerTotals ||= {}
      data.coverage.ownerTotals[sample.section] = sample.totalAvailable
    }
    if (sample.section !== 'following' && sample.section !== 'followers') continue
    const reciprocal = new Set(sample.reciprocalIds || [])
    for (const person of sample.people) {
      if (sameHandle(person.handle, data.owner.handle)) continue
      const peer = addPerson(person)
      const follow: Follow = follows.get(peer.id) || { peerId: peer.id, outgoing: 'unknown', incoming: 'unknown' }
      follow[sample.section === 'following' ? 'outgoing' : 'incoming'] = 'yes'
      if (reciprocal.has(person.id) || (person.handle && reciprocal.has(handleKey(person.handle)!))) {
        if (sample.section === 'following') follow.incoming = 'yes'
        if (sample.section === 'followers') follow.outgoing = 'yes'
      }
      if (!follow.observedAt || Date.parse(sample.at) > Date.parse(follow.observedAt)) follow.observedAt = sample.at
      follows.set(peer.id, follow)
    }
  }

  for (const item of captured) {
    if (item.signal.type !== 'follow') continue
    const { peer, at, outgoing, incoming } = item.signal
    if (peer.id === data.owner.id || sameHandle(peer.handle, data.owner.handle)) continue
    const saved = addPerson(peer)
    const follow: Follow = follows.get(saved.id) || { peerId: saved.id, outgoing: 'unknown', incoming: 'unknown' }
    const isNewer = !follow.observedAt || Date.parse(at) >= Date.parse(follow.observedAt)
    // Always fill missing 'unknown' directions even if another source recorded a slightly newer partial sample.
    if (outgoing !== 'unknown' && (isNewer || follow.outgoing === 'unknown')) follow.outgoing = outgoing
    if (incoming !== 'unknown' && (isNewer || follow.incoming === 'unknown')) follow.incoming = incoming
    if (isNewer) follow.observedAt = at
    follows.set(saved.id, follow)
  }

  data.follows = [...follows.values()]
  if ((data.coverage.sync?.following || data.coverage.sync?.followers || captured.some((item) => item.signal.type === 'follow'))
    && data.coverage.follows === 'unknown') {
    data.coverage.follows = 'partial'
  }
  const replyOut = data.coverage.replies === 'outgoing-only' || data.coverage.replies === 'observed-both'
    || data.coverage.sync?.replies || captured.some(({ signal }) => signal.type === 'reply' && signal.direction === 'outgoing')
  const replyIn = data.coverage.replies === 'incoming-only' || data.coverage.replies === 'observed-both'
    || data.coverage.sync?.mentions || data.coverage.sync?.notifications
    || captured.some(({ signal }) => signal.type === 'reply' && signal.direction === 'incoming')
  data.coverage.replies = replyOut ? replyIn ? 'observed-both' : 'outgoing-only' : replyIn ? 'incoming-only' : 'unknown'

  const localLists = new Map(data.lists.map((list) => [list.id, list]))
  for (const overlay of overlays) {
    const ids = new Map<string, string>()
    for (const person of overlay.people) ids.set(person.id, addPerson(person).id)
    localLists.set(overlay.list.id, {
      ...overlay.list,
      memberIds: [...new Set(overlay.list.memberIds.map((id) => ids.get(id) || id))].filter((id) => people.has(id)),
    })
  }

  for (const item of captured) {
    if (item.signal.type === 'list') {
      const { peer, listId, listName, owned } = item.signal
      if (peer.id === data.owner.id || sameHandle(peer.handle, data.owner.handle)) continue
      const saved = addPerson(peer)
      const id = `x-list:${listId}`
      const existing = localLists.get(id)
      const members = new Set(existing?.memberIds || [])
      members.add(saved.id)
      localLists.set(id, {
        id,
        name: listName || existing?.name || 'X 列表',
        memberIds: [...members],
        origin: owned ? 'x-owned' : 'x-subscribed',
      })
    } else if (item.signal.type === 'exclusion') {
      const { peer, muted, blocked } = item.signal
      if (peer.id === data.owner.id || sameHandle(peer.handle, data.owner.handle)) continue
      const saved = addPerson(peer)
      if (muted !== undefined) saved.muted = muted
      if (blocked !== undefined) saved.blocked = blocked
    }
  }
  data.lists = [...localLists.values()]

  const peerLinks = new Map<string, PeerLink>()
  for (const link of data.peerLinks || []) {
    peerLinks.set(`${link.fromPeerId}->${link.toPeerId}`, link)
  }
  for (const item of captured) {
    if (item.signal.type !== 'peerLink') continue
    const { peer, knownPeer, at, sharedCount } = item.signal
    if (peer.id === data.owner.id || sameHandle(peer.handle, data.owner.handle)) continue
    const target = addPerson(peer)
    if (sharedCount !== undefined) {
      target.knownFollowersCount = Math.max(target.knownFollowersCount || 0, sharedCount)
    }
    if (knownPeer.id === data.owner.id || sameHandle(knownPeer.handle, data.owner.handle)) continue
    const sourcePeer = addPerson(knownPeer)
    if (sourcePeer.id === target.id) continue
    const key = `${sourcePeer.id}->${target.id}`
    const prev = peerLinks.get(key)
    if (!prev || !prev.observedAt || Date.parse(at) > Date.parse(prev.observedAt)) {
      peerLinks.set(key, { fromPeerId: sourcePeer.id, toPeerId: target.id, observedAt: at })
    }
  }
  data.peerLinks = [...peerLinks.values()]

  const events = new Map(data.events.map((event) => [event.id, event]))
  let lastCaptured: string | undefined
  let firstCaptured: string | undefined
  for (const item of captured) {
    if (item.signal.type === 'follow' || item.signal.type === 'peerLink'
      || item.signal.type === 'exclusion' || item.signal.type === 'list') continue
    const { peer, ...signal } = item.signal
    if (peer.id === data.owner.id || sameHandle(peer.handle, data.owner.handle)) continue
    const saved = addPerson(peer)
    const event: RelationshipEvent = { ...signal, peerId: saved.id, id: item.id,
      source: item.scope === 'practice' ? 'practice' : item.source || 'browser' }
    events.set(event.id, event)
    if (event.at && (!lastCaptured || event.at > lastCaptured)) lastCaptured = event.at
    if ((event.type === 'visit' || event.type === 'impression' || event.type === 'open')
      && (!firstCaptured || event.at < firstCaptured)) firstCaptured = event.at
  }

  data.accounts = [...people.values()]
  data.events = [...events.values()]
  if (firstCaptured) {
    const earlier = data.coverage.browserSince && Date.parse(data.coverage.browserSince) < Date.parse(firstCaptured)
    data.coverage.browser = 'observed'
    data.coverage.browserSince = earlier ? data.coverage.browserSince : firstCaptured
  }
  if (lastCaptured && data.asOf && Date.parse(lastCaptured) > Date.parse(data.asOf)) data.asOf = lastCaptured
  return data

  function addPerson(person: Account): Account {
    const key = handleKey(person.handle)
    const handleMatch = key && !ambiguous.has(key) ? byHandle.get(key) : undefined
    const differentIds = handleMatch?.platformId && person.platformId && handleMatch.platformId !== person.platformId
    if (differentIds && key) ambiguous.add(key)
    const existing = people.get(person.id) || (differentIds ? undefined : handleMatch)
    if (existing) {
      if ((!existing.handle || sameHandle(existing.name, existing.handle) || existing.name.startsWith('X ID '))
        && !sameHandle(person.name, person.handle) && !person.name.startsWith('X ID ')) existing.name = person.name
      if (person.handle && (!existing.handle || (/[A-Z]/.test(person.handle) && !/[A-Z]/.test(existing.handle)))) existing.handle = person.handle
      if (person.avatarUrl) existing.avatarUrl = person.avatarUrl
      if (person.platformId && !existing.platformId) existing.platformId = person.platformId
      if (person.followersCount !== undefined) existing.followersCount = person.followersCount
      if (person.knownFollowersCount !== undefined) {
        existing.knownFollowersCount = Math.max(existing.knownFollowersCount || 0, person.knownFollowersCount)
      }
      if (person.muted !== undefined) existing.muted = person.muted
      if (person.blocked !== undefined) existing.blocked = person.blocked
      if (existing.handle) {
        const openedKey = handleKey(existing.handle)!
        if (!ambiguous.has(openedKey)) byHandle.set(openedKey, existing)
      }
      return existing
    }
    const saved = { ...person }
    people.set(saved.id, saved)
    if (key && !ambiguous.has(key)) byHandle.set(key, saved)
    return saved
  }
}

export function createDataStore(persistent: boolean): DataStore {
  const db = persistent ? new RelationshipDb() : undefined
  const observations = new Map<string, Observation>()
  const lists = new Map<string, ListEntry>()
  const samples = new Map<string, SavedSample>()
  const callbacks = new Set<() => void>()
  let imported: Snapshot | undefined
  let channel: BroadcastChannel | undefined

  function changed() {
    for (const callback of callbacks) callback()
  }

  function publish() {
    changed()
    if (persistent && typeof BroadcastChannel === 'function') {
      if (channel) channel.postMessage('change')
      else {
        const sender = new BroadcastChannel('x-relationship-tree-changes')
        sender.postMessage('change')
        sender.close()
      }
    }
  }

  async function writeObservations(scope: Workspace, owner: string, signals: CapturedSignal[], source?: Observation['source']) {
    const zone = timeZone()
    const unique = new Map<string, Observation>()
    for (const signal of signals) {
      if (sameHandle(signal.peer.handle, owner)) continue
      const item = makeObservation(scope, owner, signal, zone, source)
      const update = observationUpdate(item, unique.get(item.id))
      if (update) unique.set(item.id, update)
    }
    const entries = [...unique.values()]
    if (!entries.length) return 0
    if (db) {
      const old = await db.observations.bulkGet(entries.map((item) => item.id))
      const updates = entries.flatMap((item, index) => observationUpdate(item, old[index]) || [])
      if (updates.length) await db.observations.bulkPut(updates)
      return updates.length
    }
    return entries.filter((item) => {
      const update = observationUpdate(item, observations.get(item.id))
      if (!update) return false
      observations.set(item.id, update)
      return true
    }).length
  }

  return {
    async load(scope, settings) {
      const saved = scope === 'local' ? (db ? (await db.imported.get('base'))?.snapshot : imported) : undefined
      const matchingArchive = saved && (!settings?.enabled || !settings.handle || sameHandle(saved.owner.handle, settings.handle)) ? saved : undefined
      const base = scope === 'practice' ? practiceSnapshot() : matchingArchive || emptySnapshot(
        settings?.handle ? fromHandle(settings.handle, settings.name, settings.avatarUrl) : { id: 'local-owner', name: '我的账号' },
      )
      const actualBase = scope === 'local' && settings?.handle && sameHandle(base.owner.handle, settings.handle)
        ? { ...base, owner: { ...base.owner, handle: settings.handle, name: settings.name || base.owner.name,
          avatarUrl: settings.avatarUrl || base.owner.avatarUrl } } : base
      const key = ownerKey(base.owner)
      const [captured, overlays, observed] = db ? await Promise.all([
        db.observations.where('[scope+owner]').equals([scope, key]).toArray(),
        db.lists.where('[scope+owner]').equals([scope, key]).toArray(),
        db.samples.where('[scope+owner]').equals([scope, key]).toArray(),
      ]) : [
        [...observations.values()].filter((item) => item.scope === scope && item.owner === key),
        [...lists.values()].filter((item) => item.scope === scope && item.owner === key),
        [...samples.values()].filter((item) => item.scope === scope && item.owner === key),
      ]
      return project(actualBase, captured, overlays, observed, scope === 'local' ? settings : undefined)
    },

    async saveImport(snapshot) {
      if (db) await db.imported.put({ key: 'base', snapshot })
      else imported = structuredClone(snapshot)
      publish()
    },

    async saveList(scope, owner, list, people) {
      const key = ownerKey(owner)
      const entry: ListEntry = { key: JSON.stringify([scope, key, list.id]), scope, owner: key, list, people }
      if (db) await db.lists.put(entry)
      else lists.set(entry.key, structuredClone(entry))
      publish()
    },

    async deleteList(scope, owner, listId) {
      const key = ownerKey(owner)
      const entryKey = JSON.stringify([scope, key, listId])
      if (db) {
        await db.transaction('rw', [db.imported, db.lists], async () => {
          await db.lists.delete(entryKey)
          if (scope === 'local') {
            const base = await db.imported.get('base')
            if (base?.snapshot.lists.some((item) => item.id === listId)) {
              await db.imported.put({
                key: 'base',
                snapshot: { ...base.snapshot, lists: base.snapshot.lists.filter((item) => item.id !== listId) },
              })
            }
          }
        })
      } else {
        lists.delete(entryKey)
        if (scope === 'local' && imported?.lists.some((item) => item.id === listId)) {
          imported = { ...imported, lists: imported.lists.filter((item) => item.id !== listId) }
        }
      }
      publish()
    },

    async saveSample(scope, owner, sample) {
      if (sample.status === 'unavailable' || !sameHandle(owner, sample.owner.handle)) return
      const scoped = handleKey(owner)!
      const entry: SavedSample = { key: JSON.stringify([scope, scoped, sample.section]), scope, owner: scoped, sample }
      if (db) await db.transaction('rw', [db.observations, db.samples], async () => {
        await writeObservations(scope, scoped, sample.signals, 'sync')
        await db.samples.put(entry)
      })
      else {
        await writeObservations(scope, scoped, sample.signals, 'sync')
        samples.set(entry.key, structuredClone(entry))
      }
      publish()
    },

    async record(scope, owner, signals, source) {
      const scoped = handleKey(owner)!
      const save = () => writeObservations(scope, scoped, signals, source)
      const saved = db ? await db.transaction('rw', db.observations, save) : await save()
      if (saved) publish()
      return saved
    },

    async clear(scope) {
      if (db) {
        await db.transaction('rw', [db.imported, db.observations, db.lists, db.samples], async () => {
          if (scope === 'local') await db.imported.delete('base')
          await db.observations.filter((item) => item.scope === scope).delete()
          await db.lists.filter((item) => item.scope === scope).delete()
          await db.samples.filter((item) => item.scope === scope).delete()
        })
      } else {
        if (scope === 'local') imported = undefined
        for (const [k, v] of observations) if (v.scope === scope) observations.delete(k)
        for (const [k, v] of lists) if (v.scope === scope) lists.delete(k)
        for (const [k, v] of samples) if (v.scope === scope) samples.delete(k)
      }
      publish()
    },

    subscribe(callback) {
      callbacks.add(callback)
      if (persistent && typeof BroadcastChannel === 'function' && !channel) {
        channel = new BroadcastChannel('x-relationship-tree-changes')
        channel.onmessage = changed
      }
      return () => {
        callbacks.delete(callback)
        if (!callbacks.size) {
          channel?.close()
          channel = undefined
        }
      }
    },
  }
}
