import { avatarUrlSchema, fromHandle, handleKey, normalizeHandle, sameHandle } from '../model/types'
import type { Account, CapturedSignal, FollowState, Surface, VisitEntry } from '../model/types'

export const postSelector = 'article[data-testid="tweet"]'
const reserved = new Set(['account','bookmarks','communities','compose','download','explore','hashtag','home','i','intent',
  'lists','login','logout','messages','notifications','oauth','premium','privacy','search','settings','signup','tos'])

export interface ParsedPost { author: Account; postId: string; at?: string; repostedBy?: Account }
export interface ContactDetails { account: Account; followsViewer: boolean; followedByViewer: boolean }
export type Route =
  | { kind: 'home' | 'list' | 'customTimeline' | 'search' | 'mentions' | 'notifications' | 'bookmarks' | 'likes' | 'other' }
  | { kind: 'profile'; handle: string; section?: string }
  | { kind: 'post'; handle: string; postId: string }

export function xPath(value: string): string {
  const url = new URL(value, 'https://x.com/')
  if (url.hostname !== 'x.com' || url.protocol !== 'https:') return ''
  return url.pathname
}

export function readRoute(rawPath: string): Route {
  const path = rawPath.replace(/\/$/, '')
  if (path === '/home') return { kind: 'home' }
  if (path === '/i/timeline') return { kind: 'customTimeline' }
  if (path === '/search' || /^\/explore(?:\/t[ab].*)?$/.test(path)) return { kind: 'search' }
  if (path === '/notifications/mentions') return { kind: 'mentions' }
  if (path === '/notifications' || path === '/notifications/verified') return { kind: 'notifications' }
  if (path === '/i/bookmarks' || path === '/i/history') return { kind: 'bookmarks' }
  if (path === '/i/history/likes') return { kind: 'likes' }
  if (/^\/i\/lists\/\d+(?:\/members)?$/.test(path)) return { kind: 'list' }
  const post = /^\/([a-z0-9_]+)\/status\/(\d+)(?:\/(?:photo|video)\/\d+)?$/i.exec(path)
  if (post?.[1] && post[2]) {
    const handle = normalizeHandle(post[1])
    if (handle && !reserved.has(handleKey(handle)!)) return { kind: 'post', handle, postId: post[2] }
  }
  const profile = /^\/([a-z0-9_]+)(?:\/(with_replies|replies|reposts|media|highlights|articles|likes|verified_followers|followers_you_follow|followers|following))?$/i.exec(path)
  const handle = profile?.[1] && normalizeHandle(profile[1])
  return handle && !reserved.has(handleKey(handle)!) ? { kind: 'profile', handle, ...(profile[2] ? { section: profile[2].toLowerCase() } : {}) } : { kind: 'other' }
}

export function readSearchTarget(search: string): string | undefined {
  if (!search) return undefined
  const q = new URLSearchParams(search).get('q')?.trim() || ''
  if (!q) return undefined
  const direct = /(?:^|\s)(?:from|to):@?([A-Za-z0-9_]{1,15})(?:\s|$)/i.exec(q)
    || /^@([A-Za-z0-9_]{1,15})$/.exec(q)
  if (!direct?.[1]) return undefined
  const handle = normalizeHandle(direct[1])
  return handle && !reserved.has(handleKey(handle)!) ? handle : undefined
}

export function readPath(value: string): string {
  try { return xPath(value) } catch { return '' }
}

function parseBackgroundUrl(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined
  const match = /url\(\s*(['"]?)(https:\/\/[^'")\s]+)\1\s*\)/i.exec(raw)
  if (!match?.[2]) return undefined
  const upgraded = match[2].replace(/_normal\.(jpg|jpeg|png)$/i, '_bigger.$1')
  const parsed = avatarUrlSchema.safeParse(upgraded)
  return parsed.success ? parsed.data : undefined
}

export function extractAvatar(
  root: ParentNode | Element | null | undefined,
  expectedHandle?: string,
  strictExpected = false,
): string | undefined {
  if (!root) return undefined
  const containers = [...root.querySelectorAll('[data-testid^="UserAvatar-Container-"]')]
    .filter((el) => {
      const raw = el.getAttribute('data-testid')?.slice('UserAvatar-Container-'.length).trim().toLowerCase()
      return Boolean(raw && raw !== 'unknown')
    })
  const matched = expectedHandle
    ? containers.find((el) => sameHandle(el.getAttribute('data-testid')?.slice('UserAvatar-Container-'.length), expectedHandle))
    : undefined
  const target = matched || (strictExpected ? undefined : containers[0] || (typeof Element !== 'undefined' && root instanceof Element ? root : undefined))
  if (!target) return undefined

  for (const node of [target, ...target.querySelectorAll('[style*="background-image"]')]) {
    const url = parseBackgroundUrl(node.getAttribute('style'))
    if (url) return url
  }
  for (const img of target.querySelectorAll('img[src]')) {
    const src = img.getAttribute('src') || ''
    if (src.startsWith('https://') && !src.includes('/emoji/')) {
      const upgraded = src.replace(/_normal\.(jpg|jpeg|png)$/i, '_bigger.$1')
      const parsed = avatarUrlSchema.safeParse(upgraded)
      if (parsed.success) return parsed.data
    }
  }
  const win = target.ownerDocument?.defaultView
  if (win) {
    for (const node of target.querySelectorAll('div')) {
      const bg = win.getComputedStyle(node).backgroundImage
      if (bg && bg !== 'none') {
        const url = parseBackgroundUrl(bg)
        if (url) return url
      }
    }
  }
  return undefined
}

function avatarContainerHandle(root: ParentNode | Element | null | undefined, expected?: string): string | undefined {
  if (!root) return undefined
  const containers = [...root.querySelectorAll('[data-testid^="UserAvatar-Container-"]')]
  for (const node of containers) {
    const raw = node.getAttribute('data-testid')?.slice('UserAvatar-Container-'.length)
    if (!raw || raw.trim().toLowerCase() === 'unknown') continue
    const handle = normalizeHandle(raw)
    if (handle && (!expected || sameHandle(handle, expected))) return handle
  }
  return undefined
}

export function readOwner(root: ParentNode): string | undefined {
  return readViewer(root)?.handle
}

export function readViewer(root: ParentNode): Account | undefined {
  const profileLink = root.querySelector('a[data-testid="AppTabBar_Profile_Link"]')
  const switcher = root.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]')
  const href = profileLink?.getAttribute('href')
  const route = readRoute(href ? readPath(href) : '')
  const displayed = displayedHandle(switcher)
  const avatarHandle = avatarContainerHandle(switcher) || avatarContainerHandle(profileLink)
  const readViewerAvatar = (handle: string) =>
    extractAvatar(switcher, handle) || extractAvatar(profileLink, handle) || extractAvatar(root, handle, true)
  if (route.kind === 'profile') {
    const handle = sameHandle(displayed, route.handle) ? displayed!
      : sameHandle(avatarHandle, route.handle) ? avatarHandle! : route.handle
    return fromHandle(handle, headerName(switcher, handle), readViewerAvatar(handle))
  }
  const fallback = displayed || avatarHandle
  return fallback ? fromHandle(fallback, headerName(switcher, fallback), readViewerAvatar(fallback)) : undefined
}

function displayedHandle(root: Element | null | undefined, expected?: string): string | undefined {
  const values = [...(root?.querySelectorAll('span,small') || [])].map((node) => node.textContent?.trim() || '')
  return values.flatMap((value) => /^@[A-Za-z0-9_]{1,15}$/.test(value) ? [value.slice(1)] : [])
    .find((handle) => !expected || sameHandle(handle, expected))
}

function headerName(link: Element | null | undefined, handle: string): string {
  const values = [...(link?.querySelectorAll('span') || [])]
    .filter((part) => !part.querySelector('span') && !part.closest('[data-testid="userFollowIndicator"]'))
    .map((part) => part.textContent?.trim() || '')
  return values.find((value) => value && !value.startsWith('@') && value.length <= 100) || handle
}

export interface ProfileFollowState {
  peer: Account
  outgoing: FollowState
  incoming: FollowState
}

function parseCompactCount(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined
  const text = raw.replace(/,/g, '').trim()
  const match = /^(\d+(?:\.\d+)?)\s*([KkMm万亿]?)/.exec(text)
  if (!match?.[1]) return undefined
  const num = Number(match[1])
  if (!Number.isFinite(num)) return undefined
  const unit = match[2]?.toLowerCase()
  const mult = unit === 'k' ? 1_000 : unit === 'm' ? 1_000_000 : unit === '万' ? 10_000 : unit === '亿' ? 100_000_000 : 1
  return Math.round(num * mult)
}

export function readProfileCounts(root: ParentNode, handle: string): { following?: number; followers?: number } {
  const primary = root.querySelector('[data-testid="primaryColumn"]') || root
  const links = [...primary.querySelectorAll('a[href]')]
  let following: number | undefined
  let followers: number | undefined
  for (const link of links) {
    const route = readRoute(readPath(link.getAttribute('href') || ''))
    if (route.kind !== 'profile' || !sameHandle(route.handle, handle)) continue
    if (route.section === 'following' && following === undefined) {
      following = parseCompactCount(link.textContent)
    } else if ((route.section === 'followers' || route.section === 'verified_followers') && followers === undefined) {
      followers = parseCompactCount(link.textContent)
    }
  }
  return { ...(following !== undefined ? { following } : {}), ...(followers !== undefined ? { followers } : {}) }
}

export function readProfileFollow(root: ParentNode, handle: string): ProfileFollowState | undefined {
  const primary = root.querySelector('[data-testid="primaryColumn"]') || root
  const userName = primary.querySelector('[data-testid="UserName"]')
  if (!userName) return undefined
  const canonical = displayedHandle(userName, handle)
  if (!canonical) return undefined

  const headerButtons = [...primary.querySelectorAll('[data-testid="placementTracking"] button[data-testid], button[data-testid]')]
    .filter((btn) => !btn.closest('[data-testid="UserCell"], article[data-testid="tweet"]'))
  let platformId: string | undefined
  let outgoing: FollowState = 'unknown'
  let buttonLabel = ''

  for (const btn of headerButtons) {
    const testId = btn.getAttribute('data-testid') || ''
    const match = /^(\d{1,30})-(unfollow|follow)$/.exec(testId)
    if (!match?.[1]) continue
    const label = btn.getAttribute('aria-label') || btn.textContent || ''
    // If aria-label mentions another handle, ignore stale header during SPA transition.
    const labelHandle = /@([A-Za-z0-9_]{1,15})/.exec(label)?.[1]
    if (labelHandle && !sameHandle(labelHandle, canonical)) continue
    platformId = match[1]
    outgoing = match[2] === 'unfollow' ? 'yes' : 'no'
    buttonLabel = label
    break
  }

  if (!platformId || outgoing === 'unknown') return undefined
  const hasIndicator = Boolean(
    userName.querySelector('[data-testid="userFollowIndicator"]')
    || primary.querySelector('[data-testid="userFollowIndicator"]'),
  )
  const followBackText = /(?:follow back|回关|回追|フォローバック)/i.test(buttonLabel)
  const incoming: FollowState = hasIndicator || followBackText ? 'yes' : 'no'
  const base = fromHandle(canonical, headerName(userName, canonical), extractAvatar(primary, canonical))
  const peer: Account = { ...base, id: `x:${platformId}`, platformId }
  return { peer, outgoing, incoming }
}

export function profileFromPage(root: ParentNode, handle: string): Account {
  const header = root.querySelector('[data-testid="UserName"]')
  const canonical = displayedHandle(header, handle) || avatarContainerHandle(root, handle)
  const primary = root.querySelector('[data-testid="primaryColumn"]') || root
  if (header && canonical) {
    return fromHandle(canonical, headerName(header, canonical), extractAvatar(primary, canonical))
  }
  const links = [...root.querySelectorAll('[data-testid="User-Name"] a[href]')]
  const link = links.find((candidate) => sameHandle(readPath(candidate.getAttribute('href') || '').slice(1), handle))
  const card = link?.closest(postSelector)
  const found = displayedHandle(link?.closest('[data-testid="User-Name"]'), handle) || canonical || handle
  return fromHandle(found, headerName(link, found), extractAvatar(card || primary, found))
}

function inNestedQuote(node: Element, card: Element): boolean {
  const quote = node.closest('[data-testid="quoteTweet"], [role="link"]')
  if (!quote || quote === card || !card.contains(quote)) return false
  return Boolean(quote.querySelector('[data-testid="User-Name"]'))
}

const repostContext = /(?:reposted|retweeted|已转帖|转帖了|已轉發|轉發了|已轉貼|轉貼了|リポスト)/i
const selfRepostContext = /(?:you reposted|you retweeted|你已转帖|你已轉發|你已轉貼|你转帖了|リポスト済み)/i

function readRepostedBy(card: Element, ownerHandle?: string): Account | undefined {
  const context = card.querySelector('[data-testid="socialContext"]')
  if (!context || context.closest(postSelector) !== card || inNestedQuote(context, card)) return undefined
  const text = context.textContent || ''
  if (!repostContext.test(text)) return undefined
  const link = context.closest('a[href]') || context.querySelector('a[href]')
  if (!link) {
    return ownerHandle && selfRepostContext.test(text) ? fromHandle(ownerHandle, ownerHandle) : undefined
  }
  const route = readRoute(readPath(link.getAttribute('href') || ''))
  if (route.kind !== 'profile' || route.section) return undefined
  const rawName = headerName(context, route.handle)
    .replace(/\s*(?:reposted|retweeted|已转帖|转帖了|已轉發|轉發了|已轉貼|轉貼了|リポスト)\s*$/i, '').trim()
  return fromHandle(route.handle, rawName || route.handle)
}

export function readPost(element: Element, ownerHandle?: string): ParsedPost | undefined {
  const authorContainer = element.querySelector('[data-testid="User-Name"]')
  // The timestamp permalink for this card is more specific than a link in quoted content.
  const candidates = [...(authorContainer?.querySelectorAll('a[href*="/status/"]') || []),
    ...element.querySelectorAll('a[href*="/status/"]')]
  for (const link of new Set(candidates)) {
    const clock = link.querySelector('time')
    if (!clock || link.closest(postSelector) !== element || inNestedQuote(link, element)) continue
    const route = readRoute(readPath(link.getAttribute('href') || ''))
    if (route.kind !== 'post') continue
    const profileLink = [...(authorContainer?.querySelectorAll('a[href]') || [])]
      .find((candidate) => sameHandle(readPath(candidate.getAttribute('href') || '').slice(1), route.handle))
    const handle = displayedHandle(authorContainer, route.handle)
      || avatarContainerHandle(element, route.handle) || route.handle
    const avatarScope = [...element.querySelectorAll('[data-testid="Tweet-User-Avatar"]')]
      .find((node) => !inNestedQuote(node, element))
    const avatarUrl = extractAvatar(avatarScope || element, handle)
    const time = Date.parse(clock.getAttribute('datetime') || '')
    const repostedBy = readRepostedBy(element, ownerHandle)
    return {
      postId: route.postId,
      author: fromHandle(handle, headerName(profileLink, handle), avatarUrl),
      ...(Number.isFinite(time) ? { at: new Date(time).toISOString() } : {}),
      ...(repostedBy ? { repostedBy } : {}),
    }
  }
}

export function timelineSurface(root: ParentNode, route: Route): Surface {
  if (route.kind === 'list') return 'list'
  if (route.kind !== 'home') return 'unknown'
  const tabEl = root.querySelector('[data-testid="primaryColumn"] [role="tab"][aria-selected="true"], [role="tab"][aria-selected="true"]')
  const active = tabEl?.textContent?.trim().toLowerCase()
  switch (active) {
    case 'for you': case '为你推荐': case '为你': case '為你推薦': case '為你': case 'おすすめ': return 'forYou'
    case 'following': case '正在关注': case '关注': case '正在跟隨': case '跟隨中': case 'フォロー中': return 'following'
    default: {
      if (!active) return 'unknown'
      const href = tabEl?.getAttribute('href') || ''
      const tabCount = root.querySelectorAll('[data-testid="primaryColumn"] [role="tab"], [role="tablist"] [role="tab"]').length
      return /^\/i\/lists\/\d+/i.test(href) || tabCount >= 3 ? 'list' : 'unknown'
    }
  }
}

export function visitEntry(previous: Route | undefined, directStart: boolean, clicked = false): VisitEntry {
  if (previous?.kind === 'home' || previous?.kind === 'list' || previous?.kind === 'customTimeline') return 'timeline'
  if (previous?.kind === 'search' || (!previous && directStart) || clicked) return 'intentional'
  return 'unknown'
}

export function readContactDetails(cell: Element): ContactDetails | undefined {
  const links = [...cell.querySelectorAll('a[href]')].map((element) => ({
    element,
    route: readRoute(readPath(element.getAttribute('href') || '')),
    text: element.textContent?.trim() || '',
  }))
  const avatarHandle = avatarContainerHandle(cell)
  const atLink = links.find(({ route, text }) => route.kind === 'profile' && !route.section
    && /^@[A-Za-z0-9_]{1,15}$/.test(text) && sameHandle(text.slice(1), route.handle))
  const profile = (avatarHandle
    ? links.find(({ route }) => route.kind === 'profile' && !route.section && sameHandle(route.handle, avatarHandle))
    : undefined) || atLink || links.find(({ route }) => route.kind === 'profile' && !route.section)
  if (profile?.route.kind !== 'profile') return undefined

  const handle = atLink && sameHandle(atLink.text.slice(1), profile.route.handle)
    ? atLink.text.slice(1)
    : avatarHandle && sameHandle(avatarHandle, profile.route.handle)
      ? avatarHandle
      : displayedHandle(cell, profile.route.handle) || profile.route.handle
  const names = links.filter(({ route }) => route.kind === 'profile' && !route.section && sameHandle(route.handle, handle))
    .map(({ element }) => headerName(element, handle))
  const account = fromHandle(handle, names.find((name) => !sameHandle(name, handle)) || handle, extractAvatar(cell, handle))

  const followControls = [...cell.querySelectorAll('[data-testid]')].flatMap((node) => {
    const match = /^(\d{1,30})-(unfollow|follow)$/.exec(node.getAttribute('data-testid') || '')
    return match?.[1] ? [{ id: match[1], kind: match[2] }] : []
  })
  const uniqueIds = [...new Set(followControls.map((item) => item.id))]
  const resolved = uniqueIds.length === 1 && uniqueIds[0]
    ? { ...account, id: `x:${uniqueIds[0]}`, platformId: uniqueIds[0] } : account

  return {
    account: resolved,
    followsViewer: Boolean(cell.querySelector('[data-testid="userFollowIndicator"]')),
    followedByViewer: followControls.some((item) => item.kind === 'unfollow'),
  }
}

export function readContact(cell: Element): Account | undefined {
  return readContactDetails(cell)?.account
}

const replyHeading = /^(?:replying to\b|in reply to\b|正在回复|正在回覆|回复|回覆|返信先[:：])/i

function structuralReplyBox(card: Element): Element | undefined {
  const userName = card.querySelector('[data-testid="User-Name"]')
  const tweetText = card.querySelector('[data-testid="tweetText"]')
  if (!userName || !tweetText || inNestedQuote(userName, card) || inNestedQuote(tweetText, card)) return undefined
  const headerBlock = userName.parentElement
  const contentCol = headerBlock?.parentElement
  if (!contentCol || !contentCol.contains(tweetText)) return undefined
  const children = [...contentCol.children]
  const headerIdx = children.indexOf(headerBlock)
  const textIdx = children.findIndex((child) => child === tweetText || child.contains(tweetText))
  if (headerIdx < 0 || textIdx <= headerIdx + 1) return undefined
  for (let idx = headerIdx + 1; idx < textIdx; idx++) {
    const candidate = children[idx]
    if (!candidate || candidate.querySelector('[data-testid]')) continue
    const text = candidate.textContent?.trim() || ''
    if (text.length <= 155 && (replyHeading.test(text) || /@[A-Za-z0-9_]{1,15}/.test(text))
      && candidate.querySelector('a[href]')) {
      return candidate
    }
  }
  return undefined
}

function explicitRecipients(card: Element): Account[] {
  const candidates = new Set<Element>([
    ...card.querySelectorAll('[data-testid="replyingTo"], [data-testid="replyingToUser"], [dir="ltr"]'),
  ])
  const structural = structuralReplyBox(card)
  if (structural) candidates.add(structural)

  const labels = [...candidates]
    .filter((node) => node.closest(postSelector) === card
      && !node.closest('[data-testid="User-Name"], [data-testid="socialContext"], [data-testid="tweetText"], [data-testid="quoteTweet"], [data-testid="card.wrapper"], [role="group"]')
      && !inNestedQuote(node, card))
    .filter((node) => {
      if (node === structural || node.matches('[data-testid="replyingTo"], [data-testid="replyingToUser"]')) return true
      const text = node.textContent?.trim() || ''
      return text.length <= 155 && replyHeading.test(text)
    })

  const recipients = new Map<string, Account>()
  for (const node of labels) {
    const links = node.matches('a[href]') ? [node] : [...node.querySelectorAll('a[href]')]
    for (const link of links) {
      const route = readRoute(readPath(link.getAttribute('href') || ''))
      if (route.kind === 'profile' && !route.section) {
        const handle = displayedHandle(link, route.handle) || route.handle
        recipients.set(handleKey(handle)!, fromHandle(handle, headerName(link, handle)))
      }
    }
  }
  return [...recipients.values()]
}

function hasDownwardThreadLine(card: Element): boolean {
  const avatar = [...card.querySelectorAll('[data-testid="Tweet-User-Avatar"]')]
    .find((node) => !inNestedQuote(node, card))
  if (!avatar) return false
  for (let node: Element | null = avatar; node && node !== card; node = node.parentElement) {
    const next = node.nextElementSibling
    if (next && !next.textContent?.trim() && next.querySelectorAll('*').length === 0
      && next.parentElement?.children.length === 2) {
      return true
    }
  }
  return false
}

export function readReply(
  card: Element,
  owner: string,
  post = readPost(card),
  threadContext?: { parentAuthor?: Account; threadId?: string },
): CapturedSignal | undefined {
  if (!post?.at) return undefined
  const explicit = explicitRecipients(card).filter((account) => !sameHandle(account.handle, post.author.handle))
  const outgoing = sameHandle(owner, post.author.handle)
  let target: Account | undefined
  if (explicit.length >= 1 && explicit.length <= 4) {
    target = outgoing
      ? explicit[0]
      : explicit.find((account) => sameHandle(account.handle, owner))
  } else if (explicit.length === 0 && threadContext?.parentAuthor && !sameHandle(threadContext.parentAuthor.handle, post.author.handle)) {
    target = threadContext.parentAuthor
  } else {
    return undefined
  }
  if (!target) return undefined

  if (!outgoing && !sameHandle(owner, target.handle)) return undefined
  const domThread = card.closest('[data-conversation-id]')?.getAttribute('data-conversation-id')
  const threadId = (domThread && /^\d+$/.test(domThread) ? domThread : undefined) || threadContext?.threadId
  return {
    type: 'reply',
    direction: outgoing ? 'outgoing' : 'incoming',
    peer: outgoing ? target : post.author,
    postId: post.postId,
    at: post.at,
    ...(threadId ? { threadId } : {}),
  }
}

export function readTweetExtras(card: Element, owner: string, post = readPost(card), atIso = new Date().toISOString()): CapturedSignal[] {
  if (!post || !sameHandle(post.author.handle, owner)) return []
  const out: CapturedSignal[] = []
  const at = post.at

  // 1. Owner's nested quote tweet
  const quoteBox = [...card.querySelectorAll('[data-testid="quoteTweet"], [role="link"]')]
    .find((node) => node !== card && card.contains(node) && Boolean(node.querySelector('[data-testid="User-Name"]')))
  if (quoteBox) {
    const qUser = quoteBox.querySelector('[data-testid="User-Name"]')
    const qLinks = [...(qUser?.querySelectorAll('a[href]') || [])]
    const qRoute = qLinks.map((a) => readRoute(readPath(a.getAttribute('href') || ''))).find((r) => r.kind === 'profile' && !r.section)
    const qHandle = qRoute?.kind === 'profile'
      ? (displayedHandle(qUser, qRoute.handle) || qRoute.handle)
      : displayedHandle(qUser)
    if (qHandle && !sameHandle(qHandle, owner)) {
      const qPeer = fromHandle(qHandle, headerName(qUser, qHandle), extractAvatar(quoteBox, qHandle))
      out.push({
        type: 'quote',
        direction: 'outgoing',
        peer: qPeer,
        postId: post.postId,
        ...(at ? { at } : { observedAt: atIso }),
      })
    }
  }

  // 2. Explicit @mentions inside own tweet body
  const textBox = card.querySelector('[data-testid="tweetText"]')
  if (textBox && !inNestedQuote(textBox, card)) {
    const replyTargets = new Set(explicitRecipients(card).map((r) => handleKey(r.handle)).filter(Boolean))
    const handles = new Map<string, string>()
    for (const link of textBox.querySelectorAll('a[href]')) {
      const text = link.textContent?.trim() || ''
      if (!text.startsWith('@')) continue
      const route = readRoute(readPath(link.getAttribute('href') || ''))
      if (route.kind !== 'profile' || route.section) continue
      const key = handleKey(route.handle)!
      if (sameHandle(route.handle, owner) || replyTargets.has(key)) continue
      handles.set(key, normalizeHandle(text.slice(1)) || route.handle)
    }
    const entries = [...handles.values()]
    if (entries.length > 0 && entries.length <= 12) {
      for (const h of entries) {
        const peer = fromHandle(h)
        out.push({
          type: 'mention',
          direction: 'outgoing',
          peer,
          postId: `${post.postId}:${peer.id}`,
          batchSize: entries.length,
          ...(at ? { at } : { observedAt: atIso }),
        })
      }
    }
  }
  return out
}

export function readProfileSharedFollowers(
  root: ParentNode,
  target: Account,
  ownerHandle?: string,
  atIso = new Date().toISOString(),
): { signals: CapturedSignal[]; sharedCount?: number } {
  const primary = root.querySelector('[data-testid="primaryColumn"]') || root
  const link = [...primary.querySelectorAll('a[href]')].find((el) => {
    const route = readRoute(readPath(el.getAttribute('href') || ''))
    return route.kind === 'profile' && route.section === 'followers_you_follow' && sameHandle(route.handle, target.handle)
  })
  if (!link) return { signals: [] }
  const text = link.textContent?.trim() || ''
  const othersMatch = /(?:另外|其他|and|ほか)\s*(\d[\d,]*)\s*(?:位|人|others)/i.exec(text)
  const avatarHandles = [...link.querySelectorAll('[data-testid^="UserAvatar-Container-"]')]
    .map((el) => el.getAttribute('data-testid')?.slice('UserAvatar-Container-'.length).trim() || '')
    .filter((raw) => raw.toLowerCase() !== 'unknown')
    .map((raw) => normalizeHandle(raw))
    .filter((h): h is string => Boolean(h) && !sameHandle(h, ownerHandle) && !sameHandle(h, target.handle))
  const uniqueHandles = [...new Set(avatarHandles)]
  const others = othersMatch?.[1] ? Number(othersMatch[1].replace(/,/g, '')) : 0
  const sharedCount = uniqueHandles.length + (Number.isFinite(others) ? others : 0)
  const signals: CapturedSignal[] = uniqueHandles.map((h) => ({
    type: 'peerLink',
    peer: target,
    knownPeer: fromHandle(h, h, extractAvatar(link, h)),
    at: atIso,
    ...(sharedCount > 0 ? { sharedCount } : {}),
  }))
  return { signals, ...(sharedCount > 0 ? { sharedCount } : {}) }
}

const notifLikeText = /(?:liked your|liked a|点赞了你的|喜欢了你的|赞了你的|喜歡你的|いいねしました)/i
const notifRepostText = /(?:reposted your|retweeted your|reposted a|转发了你的|转帖了你的|轉發了你的|轉貼了你的|リポストしました)/i
const notifFollowText = /(?:followed you|关注了你|跟隨了你|フォローされました)/i

export function readNotificationItems(root: ParentNode, owner: string, atIso = new Date().toISOString()): CapturedSignal[] {
  const column = root.querySelector('[data-testid="primaryColumn"]') || root
  const out: CapturedSignal[] = []
  for (const card of column.querySelectorAll('article[data-testid="notification"]')) {
    const text = card.textContent || ''
    const kind: 'like' | 'repost' | 'follow' | undefined =
      notifLikeText.test(text) ? 'like'
        : notifRepostText.test(text) ? 'repost'
          : notifFollowText.test(text) ? 'follow'
            : undefined
    if (!kind) continue
    const rawTime = card.querySelector('time[datetime]')?.getAttribute('datetime')
    const parsedTime = rawTime ? Date.parse(rawTime) : Number.NaN
    const eventAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : undefined
    const stampIso = eventAt || atIso
    const statusLink = [...card.querySelectorAll('a[href*="/status/"]')]
      .map((a) => readRoute(readPath(a.getAttribute('href') || '')))
      .find((r): r is Extract<Route, { kind: 'post' }> => r.kind === 'post')
    const actorAvatarKeys = new Set(
      [...card.querySelectorAll('[data-testid^="UserAvatar-Container-"]')]
        .map((el) => el.getAttribute('data-testid')?.slice('UserAvatar-Container-'.length).trim() || '')
        .filter((raw) => raw.toLowerCase() !== 'unknown')
        .map((raw) => handleKey(raw))
        .filter((key): key is string => Boolean(key)),
    )
    const peerLinks = [...card.querySelectorAll('a[href]')].flatMap((a) => {
      const route = readRoute(readPath(a.getAttribute('href') || ''))
      if (route.kind !== 'profile' || route.section || sameHandle(route.handle, owner)) return []
      const key = handleKey(route.handle)
      if (actorAvatarKeys.size > 0 && (!key || !actorAvatarKeys.has(key))) return []
      return [fromHandle(route.handle, headerName(a, route.handle), extractAvatar(card, route.handle))]
    })
    const uniquePeers = [...new Map(peerLinks.map((p) => [handleKey(p.handle)!, p])).values()]
    for (const peer of uniquePeers.slice(0, 5)) {
      if (kind === 'follow') {
        out.push({ type: 'follow', peer, at: stampIso, outgoing: 'unknown', incoming: 'yes' })
      } else {
        const baseId = statusLink?.postId || `notif-${handleKey(peer.handle)}-${dayStamp(stampIso)}`
        out.push({
          type: kind,
          direction: 'incoming',
          peer,
          postId: `${baseId}:${peer.id}`,
          ...(eventAt ? { at: eventAt } : { observedAt: atIso }),
        })
      }
    }
  }
  return out
}

function dayStamp(iso: string): string {
  return iso.slice(0, 10)
}

export interface CardWithReply {
  element: Element
  post: ParsedPost
  reply?: CapturedSignal
  threadId?: string
}

export function scanTimelineCards(root: ParentNode, owner?: string, focalThreadId?: string): CardWithReply[] {
  const results: CardWithReply[] = []
  let prevCell: Element | null = null
  let prevPost: ParsedPost | undefined
  let prevHasLine = false
  let chainRootId: string | undefined

  for (const element of root.querySelectorAll(postSelector)) {
    if (element.parentElement?.closest(postSelector)) continue
    const post = readPost(element, owner)
    if (!post) {
      prevCell = null
      prevPost = undefined
      prevHasLine = false
      chainRootId = undefined
      continue
    }

    const cell = element.closest('[data-testid="cellInnerDiv"]')
    const connected = Boolean(cell && prevCell && prevCell.nextElementSibling === cell && prevHasLine)
    const threadRoot = connected ? (chainRootId || prevPost?.postId) : undefined
    const threadId = threadRoot || (focalThreadId && connected ? focalThreadId : undefined)
    const reply = owner
      ? readReply(element, owner, post, connected ? { parentAuthor: prevPost?.author, threadId } : focalThreadId ? { threadId: focalThreadId } : undefined)
      : undefined

    results.push({ element, post, ...(reply ? { reply } : {}), ...(threadId ? { threadId } : {}) })

    prevCell = cell
    prevPost = post
    prevHasLine = hasDownwardThreadLine(element)
    chainRootId = prevHasLine ? (connected ? threadRoot : post.postId) : undefined
  }
  return results
}
