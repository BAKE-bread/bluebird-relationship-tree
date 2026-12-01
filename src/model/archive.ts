import { z } from 'zod'
import { emptySnapshot, fromHandle, normalizeHandle, sameHandle, snapshotSchema } from './types'
import type { Account, Follow, Snapshot } from './types'

export interface SourceFile { name: string; text: string }
const numericId = z.string().regex(/^\d{1,30}$/)
const rootRow = z.object({ account: z.object({
  username: z.string(), accountId: numericId, accountDisplayName: z.string().optional(),
}) })
const mentionEntity = z.object({
  screen_name: z.string().optional(),
  name: z.string().optional(),
  id_str: numericId.optional(),
})
const urlEntity = z.object({
  expanded_url: z.string().optional(),
})
const tweetRow = z.object({ tweet: z.object({
  id_str: numericId,
  created_at: z.string(),
  full_text: z.string().optional(),
  in_reply_to_user_id_str: numericId.optional(),
  in_reply_to_screen_name: z.string().optional(),
  conversation_id_str: numericId.optional(),
  quoted_status_id_str: numericId.optional(),
  entities: z.object({
    user_mentions: z.array(mentionEntity).optional(),
    urls: z.array(urlEntity).optional(),
  }).optional(),
}) })
const noteTweetRow = z.object({ noteTweet: z.object({
  noteTweetId: numericId.optional(),
  createdAt: z.string().optional(),
  core: z.object({ text: z.string().optional() }).optional(),
}) })
const likeRow = z.object({ like: z.object({ tweetId: numericId, expandedUrl: z.string().optional(),
  authorId: numericId.optional(), authorScreenName: z.string().optional() }) })
const archiveFile = /^(account|tweets?|note-tweets?|following|followers?|likes?|blocks?|mutes?)(?:-part\d+)?\.js$/i
const ytdPrefix = /^\s*window\.YTD\.[a-z0-9_]+\.part\d+\s*=\s*/i
const statusUrlPattern = /^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d+)(?:[/?#]|$)/i

export class ImportError extends Error {
  constructor(public readonly reason: 'invalid' | 'missing-account' | 'mixed' | 'unsupported' | 'oversize' | 'empty-zip') {
    super(reason)
  }
}

export function recognizedArchiveFile(name: string): boolean {
  return archiveFile.test(name)
}

function archiveRows(input: string): unknown[] {
  const clean = input.replace(/^\uFEFF/, '').trim()
  if (!ytdPrefix.test(clean)) throw new ImportError('invalid')
  const rows: unknown = JSON.parse(clean.replace(ytdPrefix, '').replace(/;\s*$/, ''))
  if (!Array.isArray(rows)) throw new ImportError('invalid')
  return rows
}

export function parseImport(files: SourceFile[]): Snapshot {
  if (!files.length) throw new ImportError('unsupported')
  try {
    if (files.some((file) => /\.json$/i.test(file.name))) {
      if (files.length !== 1 || !files[0]) throw new ImportError('mixed')
      return snapshotSchema.parse(JSON.parse(files[0].text.replace(/^\uFEFF/, '')))
    }

    const recognized = files.flatMap((file) => {
      const match = archiveFile.exec(file.name)
      return match?.[1] ? [{ name: match[1].toLowerCase(), rows: archiveRows(file.text) }] : []
    })
    if (!recognized.length) throw new ImportError('unsupported')
    const accounts = recognized.filter((file) => file.name === 'account').flatMap((file) => file.rows)
    if (!accounts.length) throw new ImportError('missing-account')
    const root = rootRow.parse(accounts[0]).account
    if (accounts.some((row) => rootRow.parse(row).account.accountId !== root.accountId)) throw new ImportError('mixed')

    const handle = normalizeHandle(root.username)
    if (!handle) throw new ImportError('invalid')
    const snapshot = emptySnapshot({ id: `x:${root.accountId}`, platformId: root.accountId, handle,
      name: root.accountDisplayName?.trim().slice(0, 100) || handle })
    const peers = new Map<string, Account>()
    const follows = new Map<string, Follow>()
    const hasOutgoing = recognized.some((file) => file.name === 'following')
    const hasIncoming = recognized.some((file) => file.name.startsWith('follower'))

    function getPeer(platformId: string, rawHandle = '', rawName = ''): Account {
      const peerHandle = normalizeHandle(rawHandle)
      const cleanName = rawName.trim().slice(0, 100)
      const current = peers.get(platformId)
      if (current) {
        if (!current.handle && peerHandle) current.handle = peerHandle
        if (cleanName && (!current.name || sameHandle(current.name, current.handle) || current.name.startsWith('X ID '))) {
          current.name = cleanName
        }
        return current
      }
      const next: Account = {
        id: `x:${platformId}`,
        platformId,
        ...(peerHandle ? { handle: peerHandle } : {}),
        name: cleanName || peerHandle || `X ID ${platformId}`,
      }
      peers.set(platformId, next)
      return next
    }

    function getPeerByHandle(rawHandle: string): Account | undefined {
      const peerHandle = normalizeHandle(rawHandle)
      if (!peerHandle || sameHandle(peerHandle, handle)) return undefined
      const found = [...peers.values()].filter((account) => sameHandle(account.handle, peerHandle))
      if (found.length > 1) return undefined
      if (found[0]) return found[0]
      const created = fromHandle(peerHandle)
      peers.set(created.id, created)
      return created
    }

    for (const file of recognized) {
      if (file.name === 'account' || file.name.startsWith('like') || file.name.startsWith('note-tweet')
        || file.name.startsWith('block') || file.name.startsWith('mute')) continue
      if (file.name.startsWith('tweet')) {
        for (const row of file.rows) {
          const parsed = tweetRow.safeParse(row)
          if (!parsed.success) continue
          const tweet = parsed.data.tweet
          const atMs = Date.parse(tweet.created_at)
          if (!Number.isFinite(atMs)) continue
          const atIso = new Date(atMs).toISOString()
          const text = tweet.full_text || ''
          const mentions = tweet.entities?.user_mentions || []

          // 1. Historical Retweet (RT @handle:)
          const rtMatch = /^RT @([A-Za-z0-9_]{1,15}):/i.exec(text)
          if (rtMatch?.[1]) {
            const rtEntity = mentions.find((m) => sameHandle(m.screen_name, rtMatch[1])) || mentions[0]
            if (rtEntity?.id_str && rtEntity.id_str !== root.accountId && !sameHandle(rtEntity.screen_name, handle)) {
              const peer = getPeer(rtEntity.id_str, rtEntity.screen_name || rtMatch[1], rtEntity.name || '')
              snapshot.events.push({
                id: `repost:${tweet.id_str}`,
                type: 'repost',
                direction: 'outgoing',
                peerId: peer.id,
                postId: tweet.id_str,
                at: atIso,
                source: 'archive',
              })
            } else {
              const peer = getPeerByHandle(rtMatch[1])
              if (peer) {
                snapshot.events.push({
                  id: `repost:${tweet.id_str}`,
                  type: 'repost',
                  direction: 'outgoing',
                  peerId: peer.id,
                  postId: tweet.id_str,
                  at: atIso,
                  source: 'archive',
                })
              }
            }
            continue
          }

          // 2. Direct Reply
          if (tweet.in_reply_to_user_id_str && tweet.in_reply_to_user_id_str !== root.accountId) {
            const peer = getPeer(tweet.in_reply_to_user_id_str, tweet.in_reply_to_screen_name)
            snapshot.events.push({
              id: `reply:${tweet.id_str}`,
              type: 'reply',
              peerId: peer.id,
              postId: tweet.id_str,
              threadId: tweet.conversation_id_str,
              direction: 'outgoing',
              at: atIso,
              source: 'archive',
            })
          }

          // 3. Quote Tweet via embedded status URL
          const quotedTargets = new Set<string>()
          for (const urlItem of tweet.entities?.urls || []) {
            const match = urlItem.expanded_url ? statusUrlPattern.exec(urlItem.expanded_url) : null
            if (!match?.[1] || !match[2] || sameHandle(match[1], handle)) continue
            const peer = getPeerByHandle(match[1])
            if (!peer || quotedTargets.has(peer.id)) continue
            quotedTargets.add(peer.id)
            snapshot.events.push({
              id: `quote:${tweet.id_str}:${match[2]}`,
              type: 'quote',
              direction: 'outgoing',
              peerId: peer.id,
              postId: tweet.id_str,
              at: atIso,
              source: 'archive',
            })
          }

          // 4. Explicit @mentions in own tweets (excluding self & primary reply target)
          const validMentions = mentions.filter((m) =>
            m.id_str !== root.accountId
            && !sameHandle(m.screen_name, handle)
            && m.id_str !== tweet.in_reply_to_user_id_str
            && !sameHandle(m.screen_name, tweet.in_reply_to_screen_name),
          )
          const batchSize = validMentions.length
          if (batchSize > 0 && batchSize <= 12) {
            const seenMention = new Set<string>()
            for (const m of validMentions) {
              const peer = m.id_str
                ? getPeer(m.id_str, m.screen_name || '', m.name || '')
                : m.screen_name ? getPeerByHandle(m.screen_name) : undefined
              if (!peer || seenMention.has(peer.id)) continue
              seenMention.add(peer.id)
              snapshot.events.push({
                id: `mention:${tweet.id_str}:${peer.id}`,
                type: 'mention',
                direction: 'outgoing',
                peerId: peer.id,
                postId: `${tweet.id_str}:${peer.id}`,
                at: atIso,
                batchSize,
                source: 'archive',
              })
            }
          }
        }
        continue
      }

      const outgoing = file.name === 'following'
      const rowKey = outgoing ? 'following' : 'follower'
      const rowSchema = z.object({ [rowKey]: z.object({ accountId: numericId, userLink: z.string().optional() }) })
      for (const record of file.rows) {
        const row = rowSchema.parse(record)[rowKey]
        if (!row) throw new ImportError('invalid')
        if (row.accountId === root.accountId) continue
        const peer = getPeer(row.accountId)
        const follow = follows.get(peer.id) || { peerId: peer.id, outgoing: 'unknown', incoming: 'unknown' }
        follow[outgoing ? 'outgoing' : 'incoming'] = 'yes'
        follows.set(peer.id, follow)
      }
    }

    // Long-form note-tweet.js mentions
    for (const file of recognized.filter((item) => item.name.startsWith('note-tweet'))) {
      for (const row of file.rows) {
        const parsed = noteTweetRow.safeParse(row)
        if (!parsed.success) continue
        const note = parsed.data.noteTweet
        const atMs = note.createdAt ? Date.parse(note.createdAt) : NaN
        const text = note.core?.text || ''
        if (!Number.isFinite(atMs) || !text) continue
        const foundHandles = [...new Set([...text.matchAll(/(?:^|[^A-Za-z0-9_])@([A-Za-z0-9_]{1,15})\b/g)].map((m) => m[1]!))]
          .filter((h) => !sameHandle(h, handle))
        if (!foundHandles.length || foundHandles.length > 12) continue
        const atIso = new Date(atMs).toISOString()
        const baseId = note.noteTweetId || String(atMs)
        for (const h of foundHandles) {
          const peer = getPeerByHandle(h)
          if (!peer) continue
          snapshot.events.push({
            id: `mention:note:${baseId}:${peer.id}`,
            type: 'mention',
            direction: 'outgoing',
            peerId: peer.id,
            postId: `note:${baseId}:${peer.id}`,
            at: atIso,
            batchSize: foundHandles.length,
            source: 'archive',
          })
        }
      }
    }

    // Block & Mute exclusions
    for (const file of recognized.filter((item) => item.name.startsWith('block') || item.name.startsWith('mute'))) {
      const isBlock = file.name.startsWith('block')
      const key = isBlock ? 'blocking' : 'muting'
      const schema = z.object({ [key]: z.object({ accountId: numericId }) })
      for (const record of file.rows) {
        const parsed = schema.safeParse(record)
        if (!parsed.success) continue
        const accountId = parsed.data[key]?.accountId
        if (!accountId || accountId === root.accountId) continue
        const peer = getPeer(accountId)
        if (isBlock) peer.blocked = true
        else peer.muted = true
      }
    }

    for (const file of recognized.filter((item) => item.name.startsWith('like'))) {
      for (const row of file.rows) {
        const parsed = likeRow.safeParse(row)
        if (!parsed.success) continue
        const like = parsed.data.like
        const url = like.expandedUrl?.match(statusUrlPattern)
        const rawHandle = like.authorScreenName || (url?.[2] === like.tweetId ? url?.[1] : undefined)
        const peerHandle = rawHandle && normalizeHandle(rawHandle)
        if ((!peerHandle && !like.authorId) || sameHandle(peerHandle || undefined, handle) || like.authorId === root.accountId) continue
        let peer: Account
        if (like.authorId) peer = getPeer(like.authorId, peerHandle || '')
        else {
          const resolved = peerHandle ? getPeerByHandle(peerHandle) : undefined
          if (!resolved) continue
          peer = resolved
        }
        snapshot.events.push({ id: `like:${like.tweetId}`, type: 'like', direction: 'outgoing',
          peerId: peer.id, postId: like.tweetId, source: 'archive' })
      }
    }

    snapshot.accounts = [...peers.values()]
    snapshot.events = [...new Map(snapshot.events.map((event) => [event.id, event])).values()]
    snapshot.follows = [...follows.values()]
    snapshot.coverage.replies = recognized.some((file) => file.name.startsWith('tweet')) ? 'outgoing-only' : 'unknown'
    snapshot.coverage.follows = hasIncoming && hasOutgoing ? 'snapshot' : hasIncoming || hasOutgoing ? 'partial' : 'unknown'
    return snapshotSchema.parse(snapshot)
  } catch (error) {
    if (error instanceof ImportError) throw error
    throw new ImportError('invalid')
  }
}
