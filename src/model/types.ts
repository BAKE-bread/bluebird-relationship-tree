import { z } from 'zod'

export const handleSchema = z.string().trim().regex(/^[A-Za-z0-9_]{1,15}$/)
const date = z.iso.datetime({ offset: true })
const id = z.string().min(1).max(180)

export const avatarUrlSchema = z.string().trim().url().max(500).refine((value) => value.startsWith('https://'), {
  message: 'https_avatar_required',
})

export const accountSchema = z.object({
  id,
  handle: handleSchema.optional(),
  name: z.string().trim().min(1).max(100),
  platformId: z.string().regex(/^\d{1,30}$/).optional(),
  avatarUrl: avatarUrlSchema.optional(),
  followersCount: z.number().int().nonnegative().optional(),
  knownFollowersCount: z.number().int().nonnegative().optional(),
  muted: z.boolean().optional(),
  blocked: z.boolean().optional(),
})

export const surfaceSchema = z.enum(['forYou', 'following', 'list', 'unknown'])
const direction = z.enum(['outgoing', 'incoming'])
export const entrySchema = z.enum(['intentional', 'timeline', 'unknown'])
export const followStateSchema = z.enum(['yes', 'no', 'unknown'])
const impression = { surface: surfaceSchema, postId: id, exposure: z.enum(['shown', 'dwelled']).optional() }
const reply = { at: date, direction, postId: id, threadId: id.optional() }
const action = { direction, postId: id, at: date.optional(), observedAt: date.optional() }
const mention = { ...action, batchSize: z.number().int().positive().max(100).optional() }

export const capturedSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('visit'), peer: accountSchema, at: date, entry: entrySchema, deep: z.boolean().optional() }),
  z.object({ type: z.literal('impression'), peer: accountSchema, at: date, ...impression }),
  z.object({ type: z.literal('open'), peer: accountSchema, at: date, surface: surfaceSchema, postId: id }),
  z.object({ type: z.literal('reply'), peer: accountSchema, ...reply }),
  z.object({ type: z.literal('like'), peer: accountSchema, ...action }),
  z.object({ type: z.literal('repost'), peer: accountSchema, ...action }),
  z.object({ type: z.literal('quote'), peer: accountSchema, ...action }),
  z.object({ type: z.literal('mention'), peer: accountSchema, ...mention }),
  z.object({ type: z.literal('bookmark'), peer: accountSchema, ...action }),
  z.object({ type: z.literal('follow'), peer: accountSchema, at: date, outgoing: followStateSchema, incoming: followStateSchema }),
  z.object({
    type: z.literal('peerLink'),
    peer: accountSchema,
    knownPeer: accountSchema,
    at: date,
    sharedCount: z.number().int().nonnegative().optional(),
  }),
  z.object({
    type: z.literal('exclusion'),
    peer: accountSchema,
    at: date,
    muted: z.boolean().optional(),
    blocked: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('list'),
    peer: accountSchema,
    at: date,
    listId: id,
    listName: z.string().trim().min(1).max(60),
    owned: z.boolean(),
  }),
])

const common = { id, peerId: id, source: z.enum(['demo', 'practice', 'browser', 'archive', 'import', 'sync']) }
export const eventSchema = z.discriminatedUnion('type', [
  z.object({ ...common, type: z.literal('visit'), at: date, entry: entrySchema, deep: z.boolean().optional() }),
  z.object({ ...common, type: z.literal('impression'), at: date, ...impression }),
  z.object({ ...common, type: z.literal('open'), at: date, surface: surfaceSchema, postId: id }),
  z.object({ ...common, type: z.literal('reply'), ...reply }),
  z.object({ ...common, type: z.literal('like'), ...action }),
  z.object({ ...common, type: z.literal('repost'), ...action }),
  z.object({ ...common, type: z.literal('quote'), ...action }),
  z.object({ ...common, type: z.literal('mention'), ...mention }),
  z.object({ ...common, type: z.literal('bookmark'), ...action }),
])

export const listSchema = z.object({
  id,
  name: z.string().trim().min(1).max(60),
  memberIds: z.array(id),
  origin: z.enum(['local', 'import', 'x-owned', 'x-subscribed']),
})

export const followSchema = z.object({
  peerId: id,
  outgoing: followStateSchema,
  incoming: followStateSchema,
  observedAt: date.optional(),
})

export const peerLinkSchema = z.object({
  fromPeerId: id,
  toPeerId: id,
  observedAt: date.optional(),
})

const syncEntrySchema = z.object({
  at: date,
  count: z.number().int().nonnegative(),
  cap: z.number().int().positive().optional(),
  total: z.number().int().nonnegative().optional(),
  truncated: z.boolean().optional(),
})

const coverageSchema = z.object({
  replies: z.enum(['observed-both', 'outgoing-only', 'incoming-only', 'unknown']),
  follows: z.enum(['snapshot', 'partial', 'unknown']),
  browser: z.enum(['observed', 'unknown']),
  browserSince: date.optional(),
  scanPreset: z.enum(['lite', 'standard', 'deep']).optional(),
  ownerTotals: z.object({
    following: z.number().int().nonnegative().optional(),
    followers: z.number().int().nonnegative().optional(),
  }).optional(),
  sync: z.partialRecord(
    z.enum(['following', 'followers', 'replies', 'mentions', 'notifications', 'likes', 'bookmarks', 'home']),
    syncEntrySchema,
  ).optional(),
})

export const snapshotSchema = z.object({
  schemaVersion: z.literal(1),
  owner: accountSchema,
  accounts: z.array(accountSchema).max(150_000),
  events: z.array(eventSchema).max(300_000),
  follows: z.array(followSchema).max(150_000),
  lists: z.array(listSchema).max(1_000),
  peerLinks: z.array(peerLinkSchema).max(50_000).optional(),
  coverage: coverageSchema,
  asOf: date.optional(),
}).superRefine((snapshot, ctx) => {
  const ids = new Set<string>()
  for (const [index, account] of snapshot.accounts.entries()) {
    if (ids.has(account.id) || account.id === snapshot.owner.id) {
      ctx.addIssue({ code: 'custom', path: ['accounts', index, 'id'], message: 'duplicate_account' })
    }
    ids.add(account.id)
  }
  const eventIds = new Set<string>()
  for (const [index, event] of snapshot.events.entries()) {
    if (eventIds.has(event.id)) ctx.addIssue({ code: 'custom', path: ['events', index, 'id'], message: 'duplicate_event' })
    eventIds.add(event.id)
  }
  const references = [
    ...snapshot.events.map((event, index) => ({ id: event.peerId, path: ['events', index, 'peerId'] })),
    ...snapshot.follows.map((follow, index) => ({ id: follow.peerId, path: ['follows', index, 'peerId'] })),
    ...snapshot.lists.flatMap((list, index) => list.memberIds.map((memberId, member) => ({ id: memberId, path: ['lists', index, 'memberIds', member] }))),
    ...(snapshot.peerLinks || []).flatMap((link, index) => [
      { id: link.fromPeerId, path: ['peerLinks', index, 'fromPeerId'] },
      { id: link.toPeerId, path: ['peerLinks', index, 'toPeerId'] },
    ]),
  ]
  for (const reference of references) {
    if (!ids.has(reference.id)) {
      ctx.addIssue({ code: 'custom', path: reference.path, message: 'unknown_account' })
    }
  }
})

export type Account = z.infer<typeof accountSchema>
export type Snapshot = z.infer<typeof snapshotSchema>
export type RelationshipEvent = z.infer<typeof eventSchema>
export type LocalList = z.infer<typeof listSchema>
export type Follow = z.infer<typeof followSchema>
export type PeerLink = z.infer<typeof peerLinkSchema>
export type FollowState = z.infer<typeof followStateSchema>
export type Surface = z.infer<typeof surfaceSchema>
export type VisitEntry = z.infer<typeof entrySchema>
export type CapturedSignal = z.infer<typeof capturedSchema>
export type Dataset = 'demo' | 'local' | 'practice'
export type Period = 7 | 30 | 90

export function normalizeHandle(value: string): string | undefined {
  const result = handleSchema.safeParse(value.trim().replace(/^@/, ''))
  return result.success ? result.data : undefined
}

export function handleKey(value: string | undefined): string | undefined {
  return value?.toLowerCase()
}

export function sameHandle(one: string | undefined, other: string | undefined): boolean {
  return Boolean(one && other && handleKey(one) === handleKey(other))
}

export function fromHandle(handle: string, name = handle, avatarUrl?: string): Account {
  const validAvatar = avatarUrl ? avatarUrlSchema.safeParse(avatarUrl) : undefined
  return {
    id: `handle:${handleKey(handle)}`,
    handle,
    name: name.trim().slice(0, 100) || handle,
    ...(validAvatar?.success ? { avatarUrl: validAvatar.data } : {}),
  }
}

export function emptySnapshot(owner: Account): Snapshot {
  return {
    schemaVersion: 1,
    owner,
    accounts: [], events: [], follows: [], lists: [], peerLinks: [],
    coverage: { replies: 'unknown', follows: 'unknown', browser: 'unknown' },
  }
}
