import { avatarUrlSchema, fromHandle, normalizeHandle, sameHandle } from '../model/types'
import type { Account, CapturedSignal, FollowState, Surface } from '../model/types'

export const trackedOperations = new Set([
  'UserByScreenName',
  'Following',
  'Followers',
  'FollowersYouKnow',
  'FriendsFollowingList',
  'HomeTimeline',
  'HomeLatestTimeline',
  'UserTweets',
  'UserOriginalsTimeline',
  'UserRepostsTimeline',
  'UserRepliesTimeline',
  'UserTweetsAndReplies',
  'TweetDetail',
  'NotificationsTimeline',
  'NotificationsV2All',
  'NotificationsV2Mentions',
  'Likes',
  'Bookmarks',
  'ListsManagementPageTimeline',
  'ListMembers',
  'ListLatestTweetsTimeline',
  'Favoriters',
  'Retweeters',
])

type UnknownRecord = Record<string, unknown>

function asRecord(value: unknown): UnknownRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as UnknownRecord : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

function cleanAvatarUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const upgraded = raw.replace(/_normal\.(jpg|jpeg|png)$/i, '_bigger.$1')
  const parsed = avatarUrlSchema.safeParse(upgraded)
  return parsed.success ? parsed.data : undefined
}

export interface ParsedGraphqlUser {
  account: Account
  outgoing: FollowState
  incoming: FollowState
  followingCount?: number
  followersCount?: number
  muted?: boolean
  blocked?: boolean
}

export interface GraphqlContext {
  pathname?: string
  variables?: Record<string, unknown>
  ownerId?: string
  targetProfile?: Account
}

export function extractGraphqlUser(raw: unknown): ParsedGraphqlUser | undefined {
  let node = asRecord(raw)
  if (!node) return undefined
  if (node.__typename === 'UserWithVisibilityResults' && node.user) {
    node = asRecord(node.user)
  }
  if (!node) return undefined
  const platformId = asString(node.rest_id) || asString(node.id_str)
  if (!platformId || !/^\d{1,30}$/.test(platformId)) return undefined

  const core = asRecord(node.core)
  const legacy = asRecord(node.legacy)
  const avatar = asRecord(node.avatar)
  const rel = asRecord(node.relationship_perspectives)
  const counts = asRecord(node.relationship_counts)

  const rawHandle = asString(core?.screen_name) || asString(legacy?.screen_name) || asString(node.screen_name)
  const handle = rawHandle ? normalizeHandle(rawHandle) : undefined
  const name = (asString(core?.name) || asString(legacy?.name) || asString(node.name) || handle || `X ID ${platformId}`).slice(0, 100)
  const avatarUrl = cleanAvatarUrl(
    asString(avatar?.image_url) || asString(legacy?.profile_image_url_https) || asString(node.profile_image_url_https),
  )

  const followingFlag = asBoolean(rel?.following) ?? asBoolean(legacy?.following) ?? asBoolean(node.following)
  const followedByFlag = asBoolean(rel?.followed_by) ?? asBoolean(legacy?.followed_by) ?? asBoolean(node.followed_by)
  const muted = asBoolean(rel?.muting) ?? asBoolean(legacy?.muting) ?? asBoolean(node.muting)
  const blocked = asBoolean(rel?.blocking) ?? asBoolean(legacy?.blocking) ?? asBoolean(node.blocking)
  const outgoing: FollowState = followingFlag === true ? 'yes' : followingFlag === false ? 'no' : 'unknown'
  const incoming: FollowState = followedByFlag === true ? 'yes' : followedByFlag === false ? 'no' : 'unknown'

  const friendsCount = typeof counts?.following === 'number' ? counts.following
    : typeof legacy?.friends_count === 'number' ? legacy.friends_count
      : typeof node.friends_count === 'number' ? node.friends_count : undefined
  const followersCount = typeof counts?.followers === 'number' ? counts.followers
    : typeof legacy?.followers_count === 'number' ? legacy.followers_count
      : typeof node.followers_count === 'number' ? node.followers_count : undefined

  return {
    account: {
      id: `x:${platformId}`,
      platformId,
      ...(handle ? { handle } : {}),
      name,
      ...(avatarUrl ? { avatarUrl } : {}),
      ...(followersCount !== undefined ? { followersCount } : {}),
      ...(muted !== undefined ? { muted } : {}),
      ...(blocked !== undefined ? { blocked } : {}),
    },
    outgoing,
    incoming,
    ...(friendsCount !== undefined ? { followingCount: friendsCount } : {}),
    ...(followersCount !== undefined ? { followersCount } : {}),
    ...(muted !== undefined ? { muted } : {}),
    ...(blocked !== undefined ? { blocked } : {}),
  }
}

function collectNodes(value: unknown, out: UnknownRecord[], depth = 0): void {
  if (depth > 15 || !value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const item of value) collectNodes(item, out, depth + 1)
    return
  }
  const rec = value as UnknownRecord
  if (rec.promotedMetadata) return
  if (
    rec.__typename === 'User'
    || rec.__typename === 'Tweet'
    || rec.__typename === 'TweetWithVisibilityResults'
    || rec.__typename === 'TimelineNotification'
    || rec.__typename === 'Notification'
    || rec.__typename === 'TimelineTwitterList'
  ) {
    out.push(rec)
    if (rec.__typename === 'Tweet' || rec.__typename === 'TweetWithVisibilityResults') {
      return
    }
  }
  for (const child of Object.values(rec)) collectNodes(child, out, depth + 1)
}

function unwrapTweet(raw: UnknownRecord): UnknownRecord | undefined {
  if (raw.__typename === 'TweetWithVisibilityResults') return asRecord(raw.tweet)
  if (raw.__typename === 'Tweet') return raw
  return undefined
}

function userStatusSignals(user: ParsedGraphqlUser, ownerHandle: string, atIso: string): CapturedSignal[] {
  if (sameHandle(user.account.handle, ownerHandle)) return []
  const out: CapturedSignal[] = []
  if (user.outgoing !== 'unknown' || user.incoming !== 'unknown') {
    out.push({ type: 'follow', peer: user.account, at: atIso, outgoing: user.outgoing, incoming: user.incoming })
  }
  if (user.muted === true || user.blocked === true) {
    out.push({
      type: 'exclusion',
      peer: user.account,
      at: atIso,
      ...(user.muted !== undefined ? { muted: user.muted } : {}),
      ...(user.blocked !== undefined ? { blocked: user.blocked } : {}),
    })
  }
  return out
}

function parseTweetSignal(
  tweet: UnknownRecord,
  operation: string,
  ownerHandle: string,
  atIso: string,
): CapturedSignal[] {
  const legacy = asRecord(tweet.legacy)
  const core = asRecord(tweet.core)
  const userResult = asRecord(core?.user_results)?.result
  const author = extractGraphqlUser(userResult)
  const postId = asString(tweet.rest_id) || asString(legacy?.id_str)
  if (!legacy || !author || !postId) return []

  const results: CapturedSignal[] = []
  if (operation !== 'TweetDetail') {
    results.push(...userStatusSignals(author, ownerHandle, atIso))
  }

  const createdMs = Date.parse(asString(legacy.created_at) || '')
  const createdAt = Number.isFinite(createdMs) ? new Date(createdMs).toISOString() : undefined
  const isOwnerAuthor = sameHandle(author.account.handle, ownerHandle)

  if (operation === 'Likes' || operation === 'Bookmarks') {
    if (!isOwnerAuthor) {
      results.push({
        type: operation === 'Likes' ? 'like' : 'bookmark',
        direction: 'outgoing',
        peer: author.account,
        postId,
        observedAt: atIso,
      })
    }
    return results
  }

  const retweeted = asRecord(asRecord(legacy.retweeted_status_result)?.result)
  const retweetedTweet = retweeted ? unwrapTweet(retweeted) : undefined
  const retweetAuthor = retweetedTweet
    ? extractGraphqlUser(asRecord(asRecord(retweetedTweet.core)?.user_results)?.result)
    : undefined

  if (operation === 'HomeTimeline' || operation === 'HomeLatestTimeline') {
    // Feed impression attributes to the reposter (who brought it into the feed), or author otherwise.
    if (!isOwnerAuthor) {
      const surface: Surface = operation === 'HomeLatestTimeline' ? 'following' : 'forYou'
      results.push({ type: 'impression', peer: author.account, postId, at: atIso, surface, exposure: 'shown' })
    }
    if (retweetAuthor && !sameHandle(retweetAuthor.account.handle, ownerHandle)) {
      results.push(...userStatusSignals(retweetAuthor, ownerHandle, atIso))
    }
    return results
  }

  if (
    operation === 'UserTweets'
    || operation === 'UserOriginalsTimeline'
    || operation === 'UserRepostsTimeline'
    || operation === 'UserRepliesTimeline'
    || operation === 'UserTweetsAndReplies'
    || operation === 'NotificationsTimeline'
    || operation === 'NotificationsV2Mentions'
    || operation === 'TweetDetail'
  ) {
    // 1. Owner's repost of someone else
    if (isOwnerAuthor && retweetAuthor && !sameHandle(retweetAuthor.account.handle, ownerHandle)) {
      results.push(...userStatusSignals(retweetAuthor, ownerHandle, atIso))
      results.push({
        type: 'repost',
        direction: 'outgoing',
        peer: retweetAuthor.account,
        postId: asString(retweetedTweet?.rest_id) || postId,
        ...(createdAt ? { at: createdAt } : { observedAt: atIso }),
      })
      return results
    }

    // 2. Quoted tweet (outgoing if owner quotes peer; incoming if peer quotes owner)
    const quoted = asRecord(asRecord(tweet.quoted_status_result)?.result)
    const quotedTweet = quoted ? unwrapTweet(quoted) : undefined
    const quotedAuthor = quotedTweet
      ? extractGraphqlUser(asRecord(asRecord(quotedTweet.core)?.user_results)?.result)
      : undefined
    if (quotedAuthor) {
      if (isOwnerAuthor && !sameHandle(quotedAuthor.account.handle, ownerHandle)) {
        results.push(...userStatusSignals(quotedAuthor, ownerHandle, atIso))
        results.push({
          type: 'quote',
          direction: 'outgoing',
          peer: quotedAuthor.account,
          postId,
          ...(createdAt ? { at: createdAt } : { observedAt: atIso }),
        })
      } else if (!isOwnerAuthor && sameHandle(quotedAuthor.account.handle, ownerHandle)) {
        results.push(...userStatusSignals(author, ownerHandle, atIso))
        results.push({
          type: 'quote',
          direction: 'incoming',
          peer: author.account,
          postId,
          ...(createdAt ? { at: createdAt } : { observedAt: atIso }),
        })
      }
    }

    // 3. Direct reply
    const replyToHandle = normalizeHandle(asString(legacy.in_reply_to_screen_name) || '')
    const replyToId = asString(legacy.in_reply_to_user_id_str)
    const threadId = asString(legacy.conversation_id_str)
    if (createdAt) {
      if (isOwnerAuthor && (replyToHandle || replyToId) && !sameHandle(replyToHandle, ownerHandle)) {
        const target: Account = {
          id: replyToId ? `x:${replyToId}` : `handle:${replyToHandle!.toLowerCase()}`,
          ...(replyToId ? { platformId: replyToId } : {}),
          ...(replyToHandle ? { handle: replyToHandle } : {}),
          name: replyToHandle || `X ID ${replyToId}`,
        }
        results.push({ type: 'reply', direction: 'outgoing', peer: target, postId, at: createdAt, ...(threadId ? { threadId } : {}) })
      } else if (!isOwnerAuthor && replyToHandle && sameHandle(replyToHandle, ownerHandle)) {
        results.push(...userStatusSignals(author, ownerHandle, atIso))
        results.push({ type: 'reply', direction: 'incoming', peer: author.account, postId, at: createdAt, ...(threadId ? { threadId } : {}) })
      }
    }

    // 4. Explicit @mentions in tweet entities (excluding self & primary reply recipient)
    const entities = asRecord(legacy.entities)
    const rawMentions = Array.isArray(entities?.user_mentions) ? entities.user_mentions : []
    const parsedMentions = rawMentions.flatMap((item) => {
      const m = asRecord(item)
      const h = normalizeHandle(asString(m?.screen_name) || '')
      const idStr = asString(m?.id_str)
      const nm = asString(m?.name)
      if (!h && !idStr) return []
      return [{ handle: h, idStr: idStr && /^\d{1,30}$/.test(idStr) ? idStr : undefined, name: nm }]
    })

    if (isOwnerAuthor) {
      const valid = parsedMentions.filter((m) =>
        !sameHandle(m.handle, ownerHandle)
        && !sameHandle(m.handle, replyToHandle)
        && (!replyToId || m.idStr !== replyToId),
      )
      if (valid.length > 0 && valid.length <= 12) {
        for (const m of valid) {
          const target: Account = {
            id: m.idStr ? `x:${m.idStr}` : `handle:${m.handle!.toLowerCase()}`,
            ...(m.idStr ? { platformId: m.idStr } : {}),
            ...(m.handle ? { handle: m.handle } : {}),
            name: m.name || m.handle || `X ID ${m.idStr}`,
          }
          results.push({
            type: 'mention',
            direction: 'outgoing',
            peer: target,
            postId: `${postId}:${target.id}`,
            batchSize: valid.length,
            ...(createdAt ? { at: createdAt } : { observedAt: atIso }),
          })
        }
      }
    } else if (
      !sameHandle(replyToHandle, ownerHandle)
      && parsedMentions.some((m) => sameHandle(m.handle, ownerHandle))
      && parsedMentions.length <= 12
    ) {
      results.push(...userStatusSignals(author, ownerHandle, atIso))
      results.push({
        type: 'mention',
        direction: 'incoming',
        peer: author.account,
        postId: `${postId}:${author.account.id}`,
        batchSize: parsedMentions.length,
        ...(createdAt ? { at: createdAt } : { observedAt: atIso }),
      })
    }
  }
  return results
}

function isOwnerFollowContext(ownerHandle: string, context?: GraphqlContext): boolean {
  if (!context?.pathname && !context?.variables?.userId) return true
  if (context.pathname) {
    const match = /^\/([A-Za-z0-9_]{1,15})\/(following|followers|verified_followers)(?:\/|$)/i.exec(context.pathname)
    if (match?.[1]) return sameHandle(match[1], ownerHandle)
  }
  if (context.ownerId && typeof context.variables?.userId === 'string') {
    return context.variables.userId === context.ownerId
  }
  // If pathname is explicitly another user's profile, reject as non-owner follow list.
  if (context.pathname) {
    const profileMatch = /^\/([A-Za-z0-9_]{1,15})(?:\/|$)/i.exec(context.pathname)
    if (profileMatch?.[1] && !sameHandle(profileMatch[1], ownerHandle)) return false
  }
  return true
}

function parseV2Notifications(payload: UnknownRecord, ownerHandle: string, atIso: string): CapturedSignal[] {
  const globalObjects = asRecord(payload.globalObjects)
  if (!globalObjects) return []
  const notifications = asRecord(globalObjects.notifications)
  const users = asRecord(globalObjects.users)
  if (!notifications || !users) return []

  const results: CapturedSignal[] = []
  for (const rawNotif of Object.values(notifications)) {
    const notif = asRecord(rawNotif)
    if (!notif) continue
    const iconId = (asString(asRecord(notif.icon)?.id) || '').toLowerCase()
    const notifId = asString(notif.id) || ''
    const tsMs = Number(notif.timestampMs)
    const notifAt = Number.isFinite(tsMs) && tsMs > 0 ? new Date(tsMs).toISOString() : atIso
    const template = asRecord(asRecord(notif.template)?.aggregateUserActionsV1)
    const fromUsers = Array.isArray(template?.fromUsers) ? template.fromUsers : []
    const targetObjects = Array.isArray(template?.targetObjects) ? template.targetObjects : []
    const targetTweetId = targetObjects.map((t) => asString(asRecord(asRecord(t)?.tweet)?.id)).find(Boolean) || notifId

    const kind: 'like' | 'repost' | 'follow' | undefined =
      iconId.includes('heart') || iconId.includes('like') ? 'like'
        : iconId.includes('retweet') || iconId.includes('repost') ? 'repost'
          : iconId.includes('person') || iconId.includes('follow') ? 'follow'
            : undefined
    if (!kind) continue

    for (const entry of fromUsers) {
      const uid = asString(asRecord(asRecord(entry)?.user)?.id)
      if (!uid) continue
      const parsedUser = extractGraphqlUser(users[uid])
      if (!parsedUser || sameHandle(parsedUser.account.handle, ownerHandle)) continue
      if (kind === 'follow') {
        results.push({
          type: 'follow',
          peer: parsedUser.account,
          at: notifAt,
          outgoing: parsedUser.outgoing,
          incoming: 'yes',
        })
      } else if (targetTweetId) {
        results.push(...userStatusSignals(parsedUser, ownerHandle, atIso))
        results.push({
          type: kind,
          direction: 'incoming',
          peer: parsedUser.account,
          postId: `${targetTweetId}:${parsedUser.account.id}`,
          at: notifAt,
        })
      }
    }
  }
  return results
}

function parseTimestampValue(raw: unknown, fallbackIso: string): string {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return new Date(raw).toISOString()
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return fallbackIso
    const ms = /^\d+$/.test(trimmed) ? Number(trimmed) : Date.parse(trimmed)
    if (Number.isFinite(ms) && ms > 0) return new Date(ms).toISOString()
  }
  return fallbackIso
}

function parseGraphqlNotificationNode(node: UnknownRecord, ownerHandle: string, atIso: string): CapturedSignal[] {
  const icon = (asString(asRecord(node.notification_icon)?.id) || asString(node.notification_icon) || '').toLowerCase()
  const notifId = asString(node.id) || ''
  const notifAt = parseTimestampValue(node.timestamp_ms, atIso)
  const template = asRecord(asRecord(node.template)?.from_users) ? asRecord(node.template) : asRecord(node.template)
  const fromUsers = Array.isArray(template?.from_users) ? template.from_users : []
  const targetObjects = Array.isArray(template?.target_objects) ? template.target_objects : []
  const targetTweetId = targetObjects
    .map((t) => asString(asRecord(asRecord(asRecord(t)?.tweet_results)?.result)?.rest_id))
    .find(Boolean) || notifId

  const kind: 'like' | 'repost' | 'follow' | undefined =
    icon.includes('heart') || icon.includes('like') ? 'like'
      : icon.includes('retweet') || icon.includes('repost') ? 'repost'
        : icon.includes('person') || icon.includes('follow') ? 'follow'
          : undefined
  if (!kind || !fromUsers.length) return []

  const out: CapturedSignal[] = []
  for (const item of fromUsers) {
    const parsedUser = extractGraphqlUser(asRecord(asRecord(item)?.user_results)?.result || item)
    if (!parsedUser || sameHandle(parsedUser.account.handle, ownerHandle)) continue
    if (kind === 'follow') {
      out.push({ type: 'follow', peer: parsedUser.account, at: notifAt, outgoing: parsedUser.outgoing, incoming: 'yes' })
    } else if (targetTweetId) {
      out.push(...userStatusSignals(parsedUser, ownerHandle, atIso))
      out.push({
        type: kind,
        direction: 'incoming',
        peer: parsedUser.account,
        postId: `${targetTweetId}:${parsedUser.account.id}`,
        at: notifAt,
      })
    }
  }
  return out
}

export interface ParsedGraphqlPayload {
  signals: CapturedSignal[]
  ownerAccount?: Account
  targetProfile?: Account
  ownerTotals?: { following?: number; followers?: number }
  ownerId?: string
}

export function parseGraphqlResponse(
  operation: string,
  payload: unknown,
  ownerHandle: string,
  atIso = new Date().toISOString(),
  context?: GraphqlContext,
): ParsedGraphqlPayload {
  if (!trackedOperations.has(operation) || !payload || typeof payload !== 'object') return { signals: [] }

  const root = asRecord(payload)
  if (!root) return { signals: [] }

  if (operation === 'NotificationsV2All' || operation === 'NotificationsV2Mentions') {
    return { signals: parseV2Notifications(root, ownerHandle, atIso) }
  }

  if (operation === 'FriendsFollowingList') {
    const rawPath = context?.pathname?.replace(/\/$/, '') || ''
    const profileMatch = /^\/([A-Za-z0-9_]{1,15})(?:\/(with_replies|replies|reposts|media|highlights|articles|followers_you_follow))?$/i.exec(rawPath)
    const routeHandle = profileMatch?.[1] ? normalizeHandle(profileMatch[1]) : undefined
    const rawUserId = context?.variables?.userId
    const targetUserId = typeof rawUserId === 'string' && /^\d{1,30}$/.test(rawUserId) ? rawUserId : undefined
    const reserved = new Set(['home', 'explore', 'notifications', 'messages', 'bookmarks', 'lists', 'search', 'settings', 'i', 'compose', 'login', 'intent'])
    if (!routeHandle || reserved.has(routeHandle.toLowerCase()) || sameHandle(routeHandle, ownerHandle) || !targetUserId) {
      return { signals: [] }
    }
    if (context?.ownerId && targetUserId === context.ownerId) return { signals: [] }
    if (context?.targetProfile?.platformId && context.targetProfile.platformId !== targetUserId) return { signals: [] }
    const matchedProfile = context?.targetProfile && sameHandle(context.targetProfile.handle, routeHandle)
      ? context.targetProfile
      : undefined
    const targetPeer: Account = {
      ...(matchedProfile || fromHandle(routeHandle)),
      id: `x:${targetUserId}`,
      platformId: targetUserId,
    }
    const users = Array.isArray(root.users) ? root.users : []
    const sharedCount = typeof root.total_count === 'number' && root.total_count > 0 ? root.total_count : users.length
    const signals: CapturedSignal[] = []
    for (const rawUser of users) {
      const user = extractGraphqlUser(rawUser)
      if (!user || sameHandle(user.account.handle, ownerHandle) || sameHandle(user.account.handle, targetPeer.handle)) continue
      signals.push({
        type: 'peerLink',
        peer: targetPeer,
        knownPeer: user.account,
        at: atIso,
        ...(sharedCount > 0 ? { sharedCount } : {}),
      })
      for (const s of userStatusSignals(user, ownerHandle, atIso)) signals.push(s)
    }
    return { signals }
  }

  const data = asRecord(root.data) || root

  if (operation === 'UserByScreenName') {
    const user = extractGraphqlUser(asRecord(data.user)?.result)
    if (!user) return { signals: [] }
    if (sameHandle(user.account.handle, ownerHandle)) {
      return {
        signals: [],
        ownerAccount: user.account,
        ownerId: user.account.platformId,
        ownerTotals: {
          ...(user.followingCount !== undefined ? { following: user.followingCount } : {}),
          ...(user.followersCount !== undefined ? { followers: user.followersCount } : {}),
        },
      }
    }
    return {
      signals: userStatusSignals(user, ownerHandle, atIso),
      targetProfile: user.account,
    }
  }

  const nodes: UnknownRecord[] = []
  collectNodes(data, nodes)
  const signals: CapturedSignal[] = []
  const seen = new Set<string>()
  const pushUnique = (signal: CapturedSignal) => {
    const key = signal.type === 'peerLink'
      ? `peerLink:${signal.knownPeer.id}->${signal.peer.id}`
      : signal.type === 'list'
        ? `list:${signal.listId}:${signal.peer.id}`
        : `${signal.type}:${'direction' in signal ? signal.direction + ':' : ''}${'postId' in signal ? signal.postId : signal.peer.id}`
    if (!seen.has(key)) {
      seen.add(key)
      signals.push(signal)
    }
  }

  if (operation === 'Following' || operation === 'Followers') {
    const ownedList = isOwnerFollowContext(ownerHandle, context)
    if (!ownedList) {
      // Never pollute owner's follow graph with another person's followers/following list.
      return { signals: [] }
    }
    for (const node of nodes) {
      if (node.__typename !== 'User') continue
      const user = extractGraphqlUser(node)
      if (!user || sameHandle(user.account.handle, ownerHandle)) continue
      const outgoing: FollowState = operation === 'Following' ? 'yes' : user.outgoing
      const incoming: FollowState = operation === 'Followers' ? 'yes' : user.incoming
      pushUnique({ type: 'follow', peer: user.account, at: atIso, outgoing, incoming })
      if (user.muted === true || user.blocked === true) {
        pushUnique({ type: 'exclusion', peer: user.account, at: atIso, muted: user.muted, blocked: user.blocked })
      }
    }
    return { signals }
  }

  if (operation === 'FollowersYouKnow') {
    const routeMatch = context?.pathname ? /^\/([A-Za-z0-9_]{1,15})\/followers_you_follow/i.exec(context.pathname) : null
    const targetHandle = routeMatch?.[1] ? normalizeHandle(routeMatch[1]) : undefined
    const targetId = typeof context?.variables?.userId === 'string' && /^\d{1,30}$/.test(context.variables.userId)
      ? context.variables.userId : undefined
    if (!targetHandle && !targetId) return { signals: [] }
    const targetPeer: Account = targetHandle
      ? { ...fromHandle(targetHandle), ...(targetId ? { id: `x:${targetId}`, platformId: targetId } : {}) }
      : { id: `x:${targetId}`, platformId: targetId!, name: `X ID ${targetId}` }
    if (sameHandle(targetPeer.handle, ownerHandle)) return { signals: [] }

    for (const node of nodes) {
      if (node.__typename !== 'User') continue
      const user = extractGraphqlUser(node)
      if (!user || sameHandle(user.account.handle, ownerHandle)) continue
      pushUnique({ type: 'peerLink', peer: targetPeer, knownPeer: user.account, at: atIso })
      for (const s of userStatusSignals(user, ownerHandle, atIso)) pushUnique(s)
    }
    return { signals }
  }

  if (operation === 'ListMembers' || operation === 'ListLatestTweetsTimeline') {
    const listObj = asRecord(data.list)
    const listId = asString(listObj?.id_str) || asString(context?.variables?.listId)
    const listName = asString(listObj?.name) || (listId ? `X 列表 ${listId}` : '')
    const creator = extractGraphqlUser(asRecord(listObj?.user_results)?.result)
    const owned = Boolean(
      asBoolean(listObj?.is_member) === false && creator && sameHandle(creator.account.handle, ownerHandle)
      || (creator && sameHandle(creator.account.handle, ownerHandle)),
    )
    if (listId && listName) {
      for (const node of nodes) {
        if (node.__typename !== 'User') continue
        const user = extractGraphqlUser(node)
        if (!user || sameHandle(user.account.handle, ownerHandle)) continue
        pushUnique({ type: 'list', peer: user.account, at: atIso, listId, listName, owned })
        for (const s of userStatusSignals(user, ownerHandle, atIso)) pushUnique(s)
      }
    }
    return { signals }
  }

  if (operation === 'Favoriters' || operation === 'Retweeters') {
    // Only record incoming likes/reposts when viewing owner's own status page!
    const statusMatch = context?.pathname ? /^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/i.exec(context.pathname) : null
    if (!statusMatch?.[1] || !sameHandle(statusMatch[1], ownerHandle)) return { signals: [] }
    const postId = statusMatch[2]!
    for (const node of nodes) {
      if (node.__typename !== 'User') continue
      const user = extractGraphqlUser(node)
      if (!user || sameHandle(user.account.handle, ownerHandle)) continue
      for (const s of userStatusSignals(user, ownerHandle, atIso)) pushUnique(s)
      pushUnique({
        type: operation === 'Favoriters' ? 'like' : 'repost',
        direction: 'incoming',
        peer: user.account,
        postId: `${postId}:${user.account.id}`,
        observedAt: atIso,
      })
    }
    return { signals }
  }

  for (const node of nodes) {
    if (node.__typename === 'TimelineNotification' || node.__typename === 'Notification') {
      for (const s of parseGraphqlNotificationNode(node, ownerHandle, atIso)) pushUnique(s)
      continue
    }
    const tweet = unwrapTweet(node)
    if (!tweet) continue
    for (const signal of parseTweetSignal(tweet, operation, ownerHandle, atIso)) {
      pushUnique(signal)
    }
  }

  return { signals }
}
