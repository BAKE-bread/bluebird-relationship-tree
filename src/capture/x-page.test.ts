import { describe, expect, it } from 'vitest'
import { acceptedSectionPaths } from '../model/sync'
import { readNotificationItems, readPath, readPost, readProfileSharedFollowers, readRoute, timelineSurface, visitEntry } from './x-page'

describe('X navigation classification', () => {
  it('accepts X permalinks and rejects foreign URLs and reserved profile paths', () => {
    expect(readRoute(readPath('https://x.com/Alice/status/123?stub=1'))).toEqual({ kind: 'post', handle: 'Alice', postId: '123' })
    expect(readRoute(readPath('https://not-x.test/Alice'))).toEqual({ kind: 'other' })
    expect(readRoute('/settings')).toEqual({ kind: 'other' })
    expect(readRoute('/Alice/with_replies')).toEqual({ kind: 'profile', handle: 'Alice', section: 'with_replies' })
    expect(readRoute('/Alice/reposts')).toEqual({ kind: 'profile', handle: 'Alice', section: 'reposts' })
    expect(readRoute('/i/timeline')).toEqual({ kind: 'customTimeline' })
    expect(readRoute('/i/history')).toEqual({ kind: 'bookmarks' })
    expect(readRoute('/i/history/likes')).toEqual({ kind: 'likes' })
  })

  it('recognizes redirected likes and bookmarks history routes during sync', () => {
    expect(acceptedSectionPaths('likes', 'Alice_99')).toEqual(['/alice_99/likes', '/i/history/likes'])
    expect(acceptedSectionPaths('bookmarks', 'Alice_99')).toEqual(['/i/bookmarks', '/i/history'])
    expect(acceptedSectionPaths('following', 'Alice_99')).toEqual(['/alice_99/following'])
  })

  it('keeps the actual entry channel for a profile navigation and classifies home pinned list tabs', () => {
    expect(visitEntry(readRoute('/home'), false)).toBe('timeline')
    expect(visitEntry(readRoute('/i/lists/33'), false)).toBe('timeline')
    expect(visitEntry(readRoute('/i/timeline'), false)).toBe('timeline')
    expect(visitEntry(readRoute('/search'), false)).toBe('intentional')
    expect(visitEntry(undefined, true)).toBe('intentional')
    expect(visitEntry(undefined, false)).toBe('unknown')
    expect(visitEntry(readRoute('/Bob/status/123'), false, true)).toBe('intentional')

    const pinnedTab = {
      textContent: '画师列表',
      getAttribute: (attr: string) => attr === 'href' ? '/i/lists/998' : null,
    }
    const mockRoot = {
      querySelector: () => pinnedTab,
      querySelectorAll: () => [{}, {}, pinnedTab],
    } as unknown as ParentNode
    expect(timelineSurface(mockRoot, { kind: 'home' })).toBe('list')
    expect(timelineSurface(mockRoot, { kind: 'customTimeline' })).toBe('unknown')
  })

  it('ignores unknown facepile containers, handles linkless self reposts, and parses notification dates', () => {
    const mockFacepileLink = {
      getAttribute: (attr: string) => attr === 'href' ? '/Kiseplatinyl/followers_you_follow' : null,
      textContent: 'Likid、Akari_Rinka 和你关注的另外 6 人关注了此账号',
      querySelectorAll: (sel: string) => sel.includes('UserAvatar-Container-')
        ? ['unknown', 'unknown', 'unknown'].map((suffix) => ({ getAttribute: () => `UserAvatar-Container-${suffix}` }))
        : [],
    }
    const mockRoot = {
      querySelector: () => null,
      querySelectorAll: (sel: string) => sel === 'a[href]' ? [mockFacepileLink] : [],
    } as unknown as ParentNode
    const shared = readProfileSharedFollowers(mockRoot, { id: 'x:1805', handle: 'Kiseplatinyl', name: 'Kisechan' }, 'LichtSein_ATR')
    expect(shared.signals).toEqual([])
    expect(shared.sharedCount).toBe(6)

    const mockCard = {
      textContent: '你已转帖',
      closest: () => mockCard,
      querySelector: (sel: string) => {
        if (sel === '[data-testid="User-Name"]') {
          const timeEl = { getAttribute: (a: string) => a === 'datetime' ? '2026-12-10T01:00:00.000Z' : null }
          const postAnchor = {
            getAttribute: () => '/Fox_Kikumi/status/2071838903',
            closest: (s: string) => s === 'article[data-testid="tweet"]' ? mockCard : null,
            querySelector: (q: string) => q === 'time' ? timeEl : null,
          }
          return {
            querySelectorAll: (q: string) => q.includes('/status/') ? [postAnchor] : [],
          }
        }
        if (sel === '[data-testid="socialContext"]') {
          return {
            textContent: '你已转帖',
            closest: (s: string) => s === 'article[data-testid="tweet"]' ? mockCard : null,
            querySelector: () => null,
          }
        }
        return null
      },
      querySelectorAll: () => [],
    } as unknown as Element
    const parsed = readPost(mockCard, 'LichtSein_ATR')
    expect(parsed?.author.handle).toBe('Fox_Kikumi')
    expect(parsed?.repostedBy?.handle).toBe('LichtSein_ATR')

    const mockNotifCard = {
      textContent: 'Arona 点赞了你的帖子·12月9日',
      querySelector: (sel: string) => sel === 'time[datetime]'
        ? { getAttribute: () => '2026-12-08T15:01:39.122Z' }
        : null,
      querySelectorAll: (sel: string) => sel === 'a[href]'
        ? [{ getAttribute: () => '/BLUESTARS114514', querySelectorAll: () => [] }]
        : [],
    }
    const notifRoot = {
      querySelector: () => null,
      querySelectorAll: (sel: string) => sel === 'article[data-testid="notification"]' ? [mockNotifCard] : [],
    } as unknown as ParentNode
    expect(readNotificationItems(notifRoot, 'LichtSein_ATR', '2026-12-13T00:00:00.000Z')).toEqual([
      expect.objectContaining({
        type: 'like',
        direction: 'incoming',
        at: '2026-12-08T15:01:39.122Z',
        postId: 'notif-bluestars114514-2026-12-08:handle:bluestars114514',
      }),
    ])

    const notifWithMentionedBody = {
      textContent: 'chinyu_ouo 点赞了你的 2 个帖子·12月28日抱抱模式与战斗模式 ：@Nya_Moooon',
      querySelector: (sel: string) => sel === 'time[datetime]'
        ? { getAttribute: () => '2026-12-28T14:04:35.416Z' }
        : null,
      querySelectorAll: (sel: string) => {
        if (sel === '[data-testid^="UserAvatar-Container-"]') {
          return [{ getAttribute: () => 'UserAvatar-Container-chinyu_ouo', querySelectorAll: () => [] }]
        }
        if (sel === 'a[href]') {
          return [
            { getAttribute: () => '/chinyu_ouo', querySelectorAll: () => [] },
            { getAttribute: () => '/Nya_Moooon', querySelectorAll: () => [] },
          ]
        }
        return []
      },
    }
    const mentionNotifRoot = {
      querySelector: () => null,
      querySelectorAll: (sel: string) => sel === 'article[data-testid="notification"]' ? [notifWithMentionedBody] : [],
    } as unknown as ParentNode
    const parsedMentionNotif = readNotificationItems(mentionNotifRoot, 'LichtSein_ATR', '2026-12-31T00:00:00.000Z')
    expect(parsedMentionNotif).toHaveLength(1)
    expect(parsedMentionNotif[0]?.peer.handle).toBe('chinyu_ouo')
  })
})
