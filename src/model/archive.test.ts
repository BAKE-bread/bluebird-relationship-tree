import { describe, expect, it } from 'vitest'
import { ImportError, parseImport } from './archive'
import { exampleSnapshot } from './examples'

const file = (name: string, rows: object[]) => ({ name: `${name}.js`, text: `window.YTD.${name}.part0 = ${JSON.stringify(rows)};` })
const account = file('account', [{ account: { accountId: '1000000000000000001', username: 'ArchiveMe', accountDisplayName: '归档账号' } }])

describe('local import', () => {
  it('round-trips the versioned JSON snapshot', () => {
    const snapshot = exampleSnapshot()
    expect(parseImport([{ name: 'fixture.json', text: JSON.stringify(snapshot) }])).toEqual(snapshot)
  })

  it('reads actual reply recipients, preserves large IDs, and leaves unseen reverse edges unknown', () => {
    const outgoing = '2000000000000000002'
    const mutual = '3000000000000000003'
    const result = parseImport([
      account,
      file('tweets', [{ tweet: { id_str: '4000000000000000004', created_at: 'Fri Nov 27 09:00:00 +0000 2026',
        in_reply_to_user_id_str: outgoing, in_reply_to_screen_name: 'PeerCase' } }]),
      file('following', [{ following: { accountId: outgoing } }, { following: { accountId: mutual } }]),
      file('follower', [{ follower: { accountId: mutual } }]),
    ])
    expect(result.owner.handle).toBe('ArchiveMe')
    expect(result.accounts.find((peer) => peer.platformId === outgoing)?.handle).toBe('PeerCase')
    expect(result.events[0]).toMatchObject({ direction: 'outgoing', peerId: `x:${outgoing}` })
    expect(result.follows).toEqual([
      { peerId: `x:${outgoing}`, outgoing: 'yes', incoming: 'unknown' },
      { peerId: `x:${mutual}`, outgoing: 'yes', incoming: 'yes' },
    ])
    expect(result.coverage.replies).toBe('outgoing-only')
  })

  it('rejects executable archive input and requires an account file', () => {
    expect(() => parseImport([{ name: 'account.js', text: 'window.YTD.account.part0 = [] ; globalThis.alert(1)' }]))
      .toThrow(ImportError)
    expect(() => parseImport([file('tweets', [])])).toThrow('missing-account')
  })

  it('rejects a snapshot with a reference to a missing person', () => {
    const snapshot = exampleSnapshot()
    snapshot.accounts = []
    expect(() => parseImport([{ name: 'invalid.json', text: JSON.stringify(snapshot) }])).toThrow('invalid')
  })

  it('preserves known historical like authors without inventing like timestamps', () => {
    const result = parseImport([account, file('like', [
      { like: { tweetId: '101', expandedUrl: 'https://x.com/Keep_Case/status/101' } },
      { like: { tweetId: '102', expandedUrl: 'https://twitter.com/i/web/status/102' } },
    ])])
    expect(result.accounts[0]?.handle).toBe('Keep_Case')
    expect(result.events).toEqual([{ id: 'like:101', type: 'like', direction: 'outgoing', peerId: 'handle:keep_case',
      postId: '101', source: 'archive' }])
  })

  it('extracts mentions, quote URLs, historical retweets, and mute/block exclusions from archive', () => {
    const result = parseImport([
      { name: 'account.js', text: 'window.YTD.account.part0 = [{"account":{"accountId":"1","username":"owner"}}]' },
      {
        name: 'tweets.js',
        text: 'window.YTD.tweets.part0 = ' + JSON.stringify([
          {
            tweet: {
              id_str: '901',
              created_at: '2026-11-28T10:00:00Z',
              full_text: 'Shoutout to @friend_a and check https://x.com/quoted_b/status/777',
              entities: {
                user_mentions: [{ screen_name: 'friend_a', name: 'Friend A', id_str: '20' }],
                urls: [{ expanded_url: 'https://x.com/quoted_b/status/777' }],
              },
            },
          },
          {
            tweet: {
              id_str: '902',
              created_at: '2026-11-28T11:00:00Z',
              full_text: 'RT @rt_author: Great post',
              entities: {
                user_mentions: [{ screen_name: 'rt_author', name: 'RT Author', id_str: '30' }],
              },
            },
          },
        ]),
      },
      { name: 'mute.js', text: 'window.YTD.mute.part0 = [{"muting":{"accountId":"20"}}]' },
      { name: 'block.js', text: 'window.YTD.block.part0 = [{"blocking":{"accountId":"40"}}]' },
    ])

    expect(result.events).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'mention', direction: 'outgoing', peerId: 'x:20' }),
      expect.objectContaining({ type: 'quote', direction: 'outgoing', peerId: 'handle:quoted_b' }),
      expect.objectContaining({ type: 'repost', direction: 'outgoing', peerId: 'x:30' }),
    ]))
    expect(result.accounts.find((a) => a.id === 'x:20')?.muted).toBe(true)
    expect(result.accounts.find((a) => a.id === 'x:40')?.blocked).toBe(true)
  })
})
