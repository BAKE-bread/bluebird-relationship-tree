import { describe, expect, it } from 'vitest'
import { extractGraphqlUser, parseGraphqlResponse } from './x-graphql'

const atIso = '2026-11-29T10:00:00Z'

function makeUserNode(opts: {
  id: string
  handle: string
  name: string
  following?: boolean
  followedBy?: boolean
  friendsCount?: number
  followersCount?: number
}) {
  return {
    __typename: 'User',
    rest_id: opts.id,
    core: { screen_name: opts.handle, name: opts.name },
    avatar: { image_url: `https://pbs.twimg.com/profile_images/${opts.id}/avatar_normal.jpg` },
    relationship_perspectives: {
      ...(opts.following !== undefined ? { following: opts.following } : {}),
      ...(opts.followedBy !== undefined ? { followed_by: opts.followedBy } : {}),
    },
    legacy: {
      ...(opts.friendsCount !== undefined ? { friends_count: opts.friendsCount } : {}),
      ...(opts.followersCount !== undefined ? { followers_count: opts.followersCount } : {}),
    },
  }
}

describe('parseGraphqlResponse', () => {
  it('extracts owner totals and peer follow perspectives from UserByScreenName', () => {
    const ownerRes = parseGraphqlResponse(
      'UserByScreenName',
      {
        data: {
          user: {
            result: makeUserNode({
              id: '1',
              handle: 'OwnerUser',
              name: 'Owner',
              friendsCount: 142,
              followersCount: 88,
            }),
          },
        },
      },
      'owneruser',
      atIso,
    )
    expect(ownerRes.signals).toEqual([])
    expect(ownerRes.ownerTotals).toEqual({ following: 142, followers: 88 })
    expect(ownerRes.ownerAccount).toEqual({
      id: 'x:1',
      platformId: '1',
      handle: 'OwnerUser',
      name: 'Owner',
      avatarUrl: 'https://pbs.twimg.com/profile_images/1/avatar_bigger.jpg',
      followersCount: 88,
    })

    const peerRes = parseGraphqlResponse(
      'UserByScreenName',
      {
        data: {
          user: {
            result: makeUserNode({
              id: '205',
              handle: 'TargetDev',
              name: 'Target Dev',
              following: true,
              followedBy: true,
            }),
          },
        },
      },
      'owneruser',
      atIso,
    )
    expect(peerRes.signals).toEqual([
      {
        type: 'follow',
        at: atIso,
        outgoing: 'yes',
        incoming: 'yes',
        peer: {
          id: 'x:205',
          platformId: '205',
          handle: 'TargetDev',
          name: 'Target Dev',
          avatarUrl: 'https://pbs.twimg.com/profile_images/205/avatar_bigger.jpg',
        },
      },
    ])
  })

  it('unwraps UserWithVisibilityResults and ignores invalid avatar URLs', () => {
    const parsed = extractGraphqlUser({
      __typename: 'UserWithVisibilityResults',
      user: {
        rest_id: '309',
        legacy: {
          screen_name: 'lin',
          name: 'Lin',
          profile_image_url_https: 'javascript:alert(1)',
          following: false,
          followed_by: true,
        },
      },
    })
    expect(parsed).toEqual({
      account: { id: 'x:309', platformId: '309', handle: 'lin', name: 'Lin' },
      outgoing: 'no',
      incoming: 'yes',
    })
  })

  it('extracts Following, Followers, HomeTimeline while skipping promoted ads', () => {
    const followers = parseGraphqlResponse(
      'Followers',
      {
        data: {
          user: {
            result: {
              timeline: {
                timeline: {
                  instructions: [
                    {
                      entries: [
                        { content: { itemContent: { user_results: { result: makeUserNode({ id: '1', handle: 'owner', name: 'Owner' }) } } } },
                        { content: { itemContent: { user_results: { result: makeUserNode({ id: '50', handle: 'kai', name: 'Kai', following: true }) } } } },
                      ],
                    },
                  ],
                },
              },
            },
          },
        },
      },
      'owner',
      atIso,
    )
    expect(followers.signals).toHaveLength(1)
    expect(followers.signals[0]).toMatchObject({
      type: 'follow',
      outgoing: 'yes',
      incoming: 'yes',
      peer: { handle: 'kai' },
    })

    const home = parseGraphqlResponse(
      'HomeTimeline',
      {
        data: {
          home: {
            home_timeline_urt: {
              instructions: [
                {
                  entries: [
                    {
                      content: {
                        itemContent: {
                          promotedMetadata: { adId: 'ad-1' },
                          tweet_results: {
                            result: {
                              __typename: 'Tweet',
                              rest_id: '9001',
                              core: { user_results: { result: makeUserNode({ id: '999', handle: 'sponsor', name: 'Ad' }) } },
                              legacy: { id_str: '9001', created_at: 'Sun Nov 29 09:00:00 +0000 2026' },
                            },
                          },
                        },
                      },
                    },
                    {
                      content: {
                        itemContent: {
                          tweet_results: {
                            result: {
                              __typename: 'TweetWithVisibilityResults',
                              tweet: {
                                __typename: 'Tweet',
                                rest_id: '9002',
                                core: { user_results: { result: makeUserNode({ id: '77', handle: 'sora', name: 'Sora', following: false }) } },
                                legacy: { id_str: '9002', created_at: 'Sun Nov 29 09:30:00 +0000 2026' },
                              },
                            },
                          },
                        },
                      },
                    },
                  ],
                },
              ],
            },
          },
        },
      },
      'owner',
      atIso,
    )

    expect(home.signals.some((s) => s.peer.handle === 'sponsor')).toBe(false)
    expect(home.signals).toEqual([
      {
        type: 'follow',
        at: atIso,
        outgoing: 'no',
        incoming: 'unknown',
        peer: expect.objectContaining({ handle: 'sora' }),
      },
      {
        type: 'impression',
        postId: '9002',
        at: atIso,
        surface: 'forYou',
        exposure: 'shown',
        peer: expect.objectContaining({ handle: 'sora' }),
      },
    ])
  })

  it('extracts replies with threadId and Likes/Bookmarks while skipping self tweets', () => {
    const replies = parseGraphqlResponse(
      'UserRepliesTimeline',
      {
        data: {
          tweets: [
            {
              __typename: 'Tweet',
              rest_id: '8001',
              core: { user_results: { result: makeUserNode({ id: '1', handle: 'owner', name: 'Owner' }) } },
              legacy: {
                id_str: '8001',
                created_at: 'Sun Nov 29 08:00:00 +0000 2026',
                in_reply_to_screen_name: 'mei',
                in_reply_to_user_id_str: '88',
                conversation_id_str: '8000',
              },
            },
          ],
        },
      },
      'owner',
      atIso,
    )
    expect(replies.signals).toEqual([
      {
        type: 'reply',
        direction: 'outgoing',
        postId: '8001',
        threadId: '8000',
        at: '2026-11-29T08:00:00.000Z',
        peer: { id: 'x:88', platformId: '88', handle: 'mei', name: 'mei' },
      },
    ])

    const bookmarks = parseGraphqlResponse(
      'Bookmarks',
      {
        data: {
          items: [
            {
              __typename: 'Tweet',
              rest_id: '8100',
              core: { user_results: { result: makeUserNode({ id: '1', handle: 'owner', name: 'Owner' }) } },
              legacy: { id_str: '8100', created_at: 'Sun Nov 29 08:00:00 +0000 2026' },
            },
            {
              __typename: 'Tweet',
              rest_id: '8101',
              core: { user_results: { result: makeUserNode({ id: '89', handle: 'ken', name: 'Ken' }) } },
              legacy: { id_str: '8101', created_at: 'Sun Nov 29 08:05:00 +0000 2026' },
            },
          ],
        },
      },
      'owner',
      atIso,
    )
    expect(bookmarks.signals).toEqual([
      {
        type: 'bookmark',
        direction: 'outgoing',
        postId: '8101',
        observedAt: atIso,
        peer: expect.objectContaining({ handle: 'ken', id: 'x:89' }),
      },
    ])
  })

  it('guards non-owner Following lists and parses quotes, mentions, v2 notifications, FollowersYouKnow, and ListMembers', () => {
    // Non-owner Following page must NOT pollute owner's follows
    const otherFollowing = parseGraphqlResponse(
      'Following',
      { data: { users: [makeUserNode({ id: '99', handle: 'stranger', name: 'Stranger' })] } },
      'owner',
      atIso,
      { pathname: '/someone_else/following', variables: { userId: '9999' }, ownerId: '1' },
    )
    expect(otherFollowing.signals).toEqual([])

    // FollowersYouKnow emits peerLink edges
    const fyk = parseGraphqlResponse(
      'FollowersYouKnow',
      { data: { users: [makeUserNode({ id: '50', handle: 'kai', name: 'Kai', following: true })] } },
      'owner',
      atIso,
      { pathname: '/target_dev/followers_you_follow', variables: { userId: '205' } },
    )
    expect(fyk.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'peerLink',
        peer: expect.objectContaining({ handle: 'target_dev', platformId: '205' }),
        knownPeer: expect.objectContaining({ handle: 'kai', platformId: '50' }),
      }),
    ]))

    // UserTweets extracts quote, mention, and owner's own repost
    const userTweets = parseGraphqlResponse(
      'UserTweets',
      {
        data: {
          tweets: [
            {
              __typename: 'Tweet',
              rest_id: '8201',
              core: { user_results: { result: makeUserNode({ id: '1', handle: 'owner', name: 'Owner' }) } },
              quoted_status_result: {
                result: {
                  __typename: 'Tweet',
                  rest_id: '7001',
                  core: { user_results: { result: makeUserNode({ id: '60', handle: 'quoted_peer', name: 'Quoted' }) } },
                  legacy: { id_str: '7001', created_at: 'Sun Nov 29 07:00:00 +0000 2026' },
                },
              },
              legacy: {
                id_str: '8201',
                created_at: 'Sun Nov 29 08:00:00 +0000 2026',
                entities: {
                  user_mentions: [{ id_str: '61', screen_name: 'mentioned_peer', name: 'Mentioned' }],
                },
              },
            },
          ],
        },
      },
      'owner',
      atIso,
    )
    expect(userTweets.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'quote', direction: 'outgoing', peer: expect.objectContaining({ handle: 'quoted_peer' }) }),
      expect.objectContaining({ type: 'mention', direction: 'outgoing', peer: expect.objectContaining({ handle: 'mentioned_peer' }) }),
    ]))

    // V2 notifications extract incoming like and follow
    const notif = parseGraphqlResponse(
      'NotificationsV2All',
      {
        globalObjects: {
          users: {
            '70': { id_str: '70', screen_name: 'fan_user', name: 'Fan User', following: false, followed_by: true },
          },
          notifications: {
            n1: {
              id: 'n1',
              timestampMs: '1795946400000',
              icon: { id: 'heart_icon' },
              template: {
                aggregateUserActionsV1: {
                  fromUsers: [{ user: { id: '70' } }],
                  targetObjects: [{ tweet: { id: '9999' } }],
                },
              },
            },
          },
        },
      },
      'owner',
      atIso,
    )
    expect(notif.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'like', direction: 'incoming', peer: expect.objectContaining({ handle: 'fan_user' }) }),
    ]))

    // ListMembers distinguishes owned vs subscribed
    const listMembers = parseGraphqlResponse(
      'ListMembers',
      {
        data: {
          list: {
            id_str: '444',
            name: '常看名单',
            user_results: { result: makeUserNode({ id: '1', handle: 'owner', name: 'Owner' }) },
            members: [makeUserNode({ id: '80', handle: 'list_member', name: 'List Member' })],
          },
        },
      },
      'owner',
      atIso,
    )
    expect(listMembers.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'list', listId: '444', listName: '常看名单', owned: true, peer: expect.objectContaining({ handle: 'list_member' }) }),
    ]))
  })

  it('supports Dec 2026 relationship_counts, ISO notification timestamps, UserOriginals/Reposts, and FriendsFollowingList', () => {
    const ownerNode = {
      __typename: 'User',
      rest_id: '1',
      core: { screen_name: 'OwnerUser', name: 'Owner' },
      avatar: { image_url: 'https://pbs.twimg.com/profile_images/1/avatar_normal.jpg' },
      relationship_counts: { following: 1261, followers: 213 },
    }
    const ownerRes = parseGraphqlResponse('UserByScreenName', { data: { user: { result: ownerNode } } }, 'owneruser', atIso)
    expect(ownerRes.ownerTotals).toEqual({ following: 1261, followers: 213 })

    // Nested quote on HomeTimeline must not create an extra impression for quoted author
    const homeWithQuote = parseGraphqlResponse(
      'HomeTimeline',
      {
        data: {
          entries: [
            {
              __typename: 'Tweet',
              rest_id: '9501',
              core: { user_results: { result: makeUserNode({ id: '20', handle: 'outer_peer', name: 'Outer' }) } },
              quoted_status_result: {
                result: {
                  __typename: 'Tweet',
                  rest_id: '9502',
                  core: { user_results: { result: makeUserNode({ id: '21', handle: 'quoted_only', name: 'Quoted Only' }) } },
                  legacy: { id_str: '9502', created_at: 'Sun Dec 13 01:00:00 +0000 2026' },
                },
              },
              legacy: { id_str: '9501', created_at: 'Sun Dec 13 02:00:00 +0000 2026' },
            },
          ],
        },
      },
      'owneruser',
      atIso,
    )
    expect(homeWithQuote.signals.some((s) => s.peer.handle === 'quoted_only')).toBe(false)

    // UserOriginalsTimeline + UserRepostsTimeline
    const originals = parseGraphqlResponse(
      'UserOriginalsTimeline',
      {
        data: {
          tweets: [
            {
              __typename: 'Tweet',
              rest_id: '9601',
              core: { user_results: { result: ownerNode } },
              legacy: {
                id_str: '9601',
                created_at: 'Sun Dec 13 03:00:00 +0000 2026',
                entities: { user_mentions: [{ id_str: '30', screen_name: 'orig_mention', name: 'Orig Mention' }] },
              },
            },
          ],
        },
      },
      'owneruser',
      atIso,
    )
    expect(originals.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'mention', direction: 'outgoing', peer: expect.objectContaining({ handle: 'orig_mention' }) }),
    ]))

    const reposts = parseGraphqlResponse(
      'UserRepostsTimeline',
      {
        data: {
          tweets: [
            {
              __typename: 'Tweet',
              rest_id: '9602',
              core: { user_results: { result: ownerNode } },
              legacy: {
                id_str: '9602',
                created_at: 'Sun Dec 13 03:30:00 +0000 2026',
                retweeted_status_result: {
                  result: {
                    __typename: 'Tweet',
                    rest_id: '9600',
                    core: { user_results: { result: makeUserNode({ id: '31', handle: 'repost_src', name: 'Repost Src' }) } },
                    legacy: { id_str: '9600', created_at: 'Sun Dec 13 01:00:00 +0000 2026' },
                  },
                },
              },
            },
          ],
        },
      },
      'owneruser',
      atIso,
    )
    expect(reposts.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'repost', direction: 'outgoing', postId: '9600', peer: expect.objectContaining({ handle: 'repost_src' }) }),
    ]))

    // NotificationsTimeline ISO timestamp_ms string
    const gqlNotif = parseGraphqlResponse(
      'NotificationsTimeline',
      {
        data: {
          entries: [
            {
              __typename: 'TimelineNotification',
              id: 'notif-1',
              notification_icon: 'heart_icon',
              timestamp_ms: '2026-12-10T04:05:06.000Z',
              template: {
                from_users: [{ user_results: { result: makeUserNode({ id: '32', handle: 'liker', name: 'Liker' }) } }],
                target_objects: [{ tweet_results: { result: { rest_id: '9700' } } }],
              },
            },
          ],
        },
      },
      'owneruser',
      atIso,
    )
    expect(gqlNotif.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'like', direction: 'incoming', at: '2026-12-10T04:05:06.000Z', peer: expect.objectContaining({ handle: 'liker' }) }),
    ]))

    // FriendsFollowingList extracts peer facepile mutuals & guards owner requests
    const facepile = parseGraphqlResponse(
      'FriendsFollowingList',
      {
        total_count: 8,
        users: [
          { id_str: '51', screen_name: 'LikidProwerMK2', name: 'Likid', following: true, followed_by: true, profile_image_url_https: 'https://pbs.twimg.com/profile_images/51/a_normal.jpg' },
        ],
      },
      'owneruser',
      atIso,
      { pathname: '/Kiseplatinyl', ownerId: '1', variables: { userId: '1805' }, targetProfile: { id: 'x:1805', platformId: '1805', handle: 'Kiseplatinyl', name: 'Kisechan' } },
    )
    expect(facepile.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'peerLink', peer: expect.objectContaining({ handle: 'Kiseplatinyl', platformId: '1805' }), knownPeer: expect.objectContaining({ handle: 'LikidProwerMK2' }), sharedCount: 8 }),
      expect.objectContaining({ type: 'follow', outgoing: 'yes', incoming: 'yes', peer: expect.objectContaining({ handle: 'LikidProwerMK2' }) }),
    ]))

    const ownListIgnored = parseGraphqlResponse(
      'FriendsFollowingList',
      { total_count: 100, users: [{ id_str: '52', screen_name: 'someone', name: 'Someone' }] },
      'owneruser',
      atIso,
      { pathname: '/owneruser/following', ownerId: '1', variables: { userId: '1' } },
    )
    expect(ownListIgnored.signals).toEqual([])
  })
})
