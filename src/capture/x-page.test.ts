import { describe, expect, it } from 'vitest'
import { acceptedSectionPaths } from '../model/sync'
import { readPath, readRoute, timelineSurface, visitEntry } from './x-page'

describe('X navigation classification', () => {
  it('accepts X permalinks and rejects foreign URLs and reserved profile paths', () => {
    expect(readRoute(readPath('https://x.com/Alice/status/123?stub=1'))).toEqual({ kind: 'post', handle: 'Alice', postId: '123' })
    expect(readRoute(readPath('https://not-x.test/Alice'))).toEqual({ kind: 'other' })
    expect(readRoute('/settings')).toEqual({ kind: 'other' })
    expect(readRoute('/Alice/with_replies')).toEqual({ kind: 'profile', handle: 'Alice', section: 'with_replies' })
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
})
