export const viewer = { handle: 'Fixture_User', name: 'Fixture User', id: '101' }
export const mainPeer = { handle: 'Visited_Lab', name: 'Visited Lab', id: '102' }
const out = { handle: 'OneWay_Out', name: 'One Way Out', id: '103' }
const incoming = { handle: 'OneWay_In', name: 'One Way In', id: '104' }
const fast = { handle: 'Fast_Pass', name: 'Fast Pass', id: '105' }
type Person = typeof viewer

const anchor = (person: Person) => `<a href="/${person.handle.toLowerCase()}"><span>${person.name}</span><span>@${person.handle}</span></a>`
const cell = (person: Person) => `<div data-testid="UserCell">${anchor(person)}<button data-testid="${person.id}-unfollow">Following</button></div>`
const card = (author: Person, id: string, at: string, targets: Person[] = [], content = '') =>
  `<article data-testid="tweet" data-conversation-id="810" id="tweet-${id}"><div data-testid="User-Name">${anchor(author)} <a href="/${author.handle.toLowerCase()}/status/${id}" class="post-link"><time datetime="${at}">Today</time></a></div>
   ${targets.length ? `<div data-testid="replyingTo">Replying to ${targets.map(anchor).join(' and ')}</div>` : ''}${content}</article>`

export function fakeX(path: string, signedIn = true) {
  if (!signedIn) return '<!doctype html><title>X sign-in fixture</title><button data-testid="loginButton">Sign in</button>'
  const at = new Date().toISOString()
  const controls = '<button data-testid="like">Like</button><button data-testid="retweet">Repost</button><button data-testid="bookmark">Bookmark</button>'
  const html = {
    '/home': `<button role="tab" aria-selected="true">For you</button>${card(mainPeer, '812', at, [], controls)}
      ${card(incoming, '817', at, [], '<button data-testid="like" data-rollback>Failed like</button>')}
      <div style="height: 1420px"></div>${card(fast, '813', at)}<div style="height: 900px"></div>`,
    '/search': '<button id="visit-peer">Visit profile</button>',
    '/visited_lab': '<h1 data-testid="UserName"><span>Visited Lab</span><span>@Visited_Lab</span></h1><button data-testid="102-unfollow" aria-label="Following @Visited_Lab">Following</button>',
    '/visited_lab/with_replies': '<h1 data-testid="UserName"><span>Visited Lab</span><span>@Visited_Lab</span></h1>',
    '/visited_lab/status/812': card(mainPeer, '812', at),
    '/fixture_user/following': `<a href="/fixture_user/following">2 Following</a><a href="/fixture_user/verified_followers">2 Followers</a>${cell(mainPeer)}${cell(out)}`,
    '/fixture_user/followers': `<a href="/fixture_user/following">2 Following</a><a href="/fixture_user/verified_followers">2 Followers</a>${cell(mainPeer)}${cell(incoming)}`,
    '/fixture_user/with_replies': card(viewer, '822', at, [mainPeer]) + card(viewer, '823', at, [mainPeer, incoming]),
    '/notifications/mentions': card(mainPeer, '824', at, [viewer]) + card(incoming, '825', at, [viewer, mainPeer]),
    '/notifications': `<article data-testid="notification">${anchor(mainPeer)} liked your post <a href="/fixture_user/status/822">1h</a></article>`,
    '/fixture_user/likes': card(out, '826', at),
    '/i/bookmarks': card(incoming, '827', at),
  }
  const wrongHome = card(fast, '913', at)
  return `<!doctype html><meta charset="utf-8">
<style>body{margin:24px;font:16px sans-serif}article{width:540px;height:165px;margin:16px 0;background:#edf2ff;padding:14px}nav{display:flex;gap:10px;position:sticky;top:0;background:white;z-index:2;padding:6px}</style>
<nav><a data-testid="AppTabBar_Profile_Link" href="/fixture_user">Fixture owner</a>
<button data-testid="SideNav_AccountSwitcher_Button"><span>Fixture User</span><span>@Fixture_User</span></button>
<button id="home">Home</button><button id="search">Search</button><button id="wrong">Switch account</button></nav>
<main id="view" data-testid="primaryColumn">${html[path.toLowerCase() as keyof typeof html] || ''}</main>
<script>
const pages = ${JSON.stringify(html)};
const view = document.getElementById('view');
const profile = document.querySelector('[data-testid="AppTabBar_Profile_Link"]');
const account = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
function show(path) {
  history.pushState({}, '', path);
  view.innerHTML = pages[path.toLowerCase()] || '';
  scrollTo(0, 0);
}
document.getElementById('home').onclick = () => show('/home');
document.getElementById('search').onclick = () => show('/search');
document.getElementById('wrong').onclick = () => {
  profile.href = '/Wrong_Owner';
  account.innerHTML = '<span>@Wrong_Owner</span>';
  history.pushState({}, '', '/home');
  view.innerHTML = ${JSON.stringify(wrongHome)};
};
view.addEventListener('click', (event) => {
  const target = event.target.closest('a,button');
  if (!target) return;
  if (target.tagName === 'A') { event.preventDefault(); show(target.getAttribute('href')); return; }
  if (target.id === 'visit-peer') { show('/visited_lab'); return; }
  const type = target.dataset.testid;
  const flipped = { like: 'unlike', retweet: 'unretweet', bookmark: 'removeBookmark' }[type];
  if (!flipped) return;
  target.dataset.testid = flipped;
  if (target.hasAttribute('data-rollback')) setTimeout(() => { target.dataset.testid = type; }, 130);
});
</script>`
}

export function fakeRealX2026(path: string) {
  const at = new Date().toISOString()
  const avatar = (handle: string) => `https://x.com/avatar/${handle.toLowerCase()}.png`
  const userAvatar = (handle: string) =>
    `<div data-testid="Tweet-User-Avatar"><div data-testid="UserAvatar-Container-${handle}"><div style="filter: brightness(1); background-image: url(&quot;${avatar(handle)}&quot;);"></div><img alt="" src=""></div></div>`
  const userCellAvatar = (handle: string) =>
    `<div data-testid="UserAvatar-Container-${handle}"><div style="filter: brightness(1); background-image: url(&quot;${avatar(handle)}&quot;);"></div></div>`
  const header = (name: string, handle: string, id?: string) =>
    `<div data-testid="User-Name"><a href="/${handle}" role="link"><span>${name}</span></a><a href="/${handle}" role="link"><span>@${handle}</span></a>${id ? `<a href="/${handle}/status/${id}" class="post-link"><time datetime="${at}">1小时</time></a>` : ''}</div>`
  const threadLine = '<div class="thread-line"></div>'
  const cell = (inner: string) => `<div data-testid="cellInnerDiv">${inner}</div>`
  const tweetCard = (inner: string, id?: string) => `<article data-testid="tweet"${id ? ` id="tweet-${id}"` : ''}>${inner}</article>`

  const viewer = { handle: 'LichtSein_ATR', name: '星中', id: '201' }
  const alice = { handle: 'Alice_Real', name: '爱丽丝', id: '202' }
  const reposter = { handle: 'Reposter_Peer', name: '转发朋友', id: '203' }
  const quoted = { handle: 'Quoted_Peer', name: '被引用者', id: '204' }
  const original = { handle: 'Original_Author', name: '原作者', id: '205' }
  const distractor = { handle: 'Bio_Mention', name: '简介提及', id: '206' }
  const likedAuthor = { handle: 'Liked_Author', name: '赞过作者', id: '207' }
  const bookmarkedAuthor = { handle: 'Book_Author', name: '书签作者', id: '208' }
  const newMutual = { handle: 'New_Mutual', name: '新互关主页', id: '209' }
  const newUnfollowed = { handle: 'New_Unfollowed', name: '未关注主页', id: '210' }
  const mentionedFriend = { handle: 'Mention_Peer', name: '提及好友', id: '211' }
  const fanSupporter = { handle: 'Fan_Supporter', name: '铁杆读者', id: '212' }

  const followingCell = (person: typeof viewer, followsBack = false, bio = '') => `<div data-testid="UserCell">${userCellAvatar(person.handle)}
    <div><a href="/${person.handle}"><span>${person.name}</span></a><a href="/${person.handle}"><span>@${person.handle}</span></a>
    ${followsBack ? '<div data-testid="userFollowIndicator">关注了你</div>' : ''}
    <div><span>${bio}</span></div></div>
    <button data-testid="${person.id}-unfollow">正在关注</button></div>`

  const rootThreadCell = cell(tweetCard(
    `<div><div><div></div></div><div><div>${userAvatar(viewer.handle)}${threadLine}</div><div>${header(viewer.name, viewer.handle, '899')}<div data-testid="tweetText">我的原帖，顺便提一下 <a href="/${mentionedFriend.handle}">@${mentionedFriend.handle}</a></div></div></div></div>`,
    '899',
  ))
  const ownOriginalCell = cell(tweetCard(
    `<div><div><div></div></div><div><div>${userAvatar(viewer.handle)}</div><div>${header(viewer.name, viewer.handle, '898')}<div data-testid="tweetText">原创推文 <a href="/${reposter.handle}">@${reposter.handle}</a></div></div></div></div>`,
    '898',
  ))
  const ownLinklessRepostCell = cell(tweetCard(
    `<div><div><div><span data-testid="socialContext">你已转帖</span></div></div><div><div>${userAvatar(fanSupporter.handle)}</div><div>${header(fanSupporter.name, fanSupporter.handle, '897')}<div data-testid="tweetText">本人转帖页的内容</div></div></div></div>`,
    '897',
  ))
  const parentThreadCell = cell(tweetCard(
    `<div><div><div class="top-connector"></div></div><div><div>${userAvatar(alice.handle)}${threadLine}</div><div>${header(alice.name, alice.handle, '900')}<div data-testid="tweetText">对方线程回复</div></div></div></div>`,
    '900',
  ))
  const childReplyCell = cell(tweetCard(
    `<div><div><div class="top-connector"></div></div><div><div>${userAvatar(viewer.handle)}</div><div>${header(viewer.name, viewer.handle, '901')}<div data-testid="tweetText">我的线程回复</div></div></div></div>`,
    '901',
  ))

  const structuralMentionCell = cell(tweetCard(
    `<div><div><div></div></div><div><div>${userAvatar(alice.handle)}</div><div><div>${header(alice.name, alice.handle, '902')}</div><div dir="ltr" style="color: rgb(83, 100, 113);">回复 <div><a dir="ltr" href="/${viewer.handle}" role="link"><span>@${viewer.handle}</span></a></div></div><div data-testid="tweetText">收到你的回复了</div></div></div></div>`,
    '902',
  ))

  const adCard = tweetCard(
    `<div><div><div></div></div><div><div>${userAvatar(distractor.handle)}</div><div>${header('广告账号', distractor.handle)}<div data-testid="tweetText">推广广告内容</div></div></div></div>`,
    'ad-1',
  )
  const quoteWrapper = `<div role="link" tabindex="0"><div data-testid="Tweet-User-Avatar"><div data-testid="UserAvatar-Container-${quoted.handle}"></div></div>${header(quoted.name, quoted.handle)}<div data-testid="tweetText">被引用正文</div><time datetime="${at}">2小时</time></div>`
  const quotedCard = tweetCard(
    `<div><div><div></div></div><div><div>${userAvatar(alice.handle)}</div><div>${header(alice.name, alice.handle, '903')}<div data-testid="tweetText">转发评论</div>${quoteWrapper}</div></div></div>`,
    '903',
  )
  const repeatAliceCard = tweetCard(
    `<div><div><div></div></div><div><div>${userAvatar(alice.handle)}</div><div>${header(alice.name, alice.handle, '907')}<div data-testid="tweetText">同日再次刷到</div></div></div></div>`,
    '907',
  )
  const repostedCard = tweetCard(
    `<div><div><div><a href="/${reposter.handle}" role="link"><span data-testid="socialContext"><span>${reposter.name}</span> 已转帖</span></a></div></div><div><div>${userAvatar(original.handle)}</div><div>${header(original.name, original.handle, '904')}<div data-testid="tweetText">原帖正文</div></div></div></div>`,
    '904',
  )

  const profilePage = (person: typeof viewer, following: boolean, followsBack: boolean, withShared = false) => `
    <div data-testid="UserName"><span>${person.name}</span><span>@${person.handle}</span>
      ${followsBack ? '<div data-testid="userFollowIndicator"><span>关注了你</span></div>' : ''}
    </div>
    <div data-testid="placementTracking">
      <button data-testid="${person.id}-${following ? 'unfollow' : 'follow'}" aria-label="${following ? '正在关注' : '关注'} @${person.handle}">${following ? '正在关注' : '关注'}</button>
    </div>
    ${userAvatar(person.handle)}
    <a href="/${person.handle}/following"><span>12</span> 正在关注</a>
    <a href="/${person.handle}/verified_followers"><span>34</span> 关注者</a>
    ${withShared ? `<a href="/${person.handle}/followers_you_follow">${userCellAvatar('unknown')} <span>Likid、Akari_Rinka 和你关注的另外 3 位关注者</span></a>` : ''}
  `

  const html: Record<string, string> = {
    '/home': `<button role="tab" aria-selected="true"><span>为你推荐</span></button><button role="tab" aria-selected="false"><span>正在关注</span></button>${adCard}${quotedCard}${repeatAliceCard}${repostedCard}`,
    '/lichtsein_atr': `<a href="/${viewer.handle}/following"><span>120</span> 正在关注</a><a href="/${viewer.handle}/verified_followers"><span>45</span> 关注者</a>${ownOriginalCell}`,
    '/lichtsein_atr/reposts': ownLinklessRepostCell,
    '/lichtsein_atr/following': `<a href="/${viewer.handle}/following"><span>120</span> 正在关注</a><a href="/${viewer.handle}/verified_followers"><span>45</span> 关注者</a>${followingCell(alice, true, `关注好友 <a href="/${distractor.handle}">@${distractor.handle}</a>`)}`,
    '/lichtsein_atr/followers': `<a href="/${viewer.handle}/following"><span>120</span> 正在关注</a><a href="/${viewer.handle}/verified_followers"><span>45</span> 关注者</a><div data-testid="emptyState">还没有关注者</div>`,
    '/lichtsein_atr/with_replies': rootThreadCell + parentThreadCell + childReplyCell,
    '/notifications/mentions': structuralMentionCell,
    '/notifications': `<article data-testid="notification"><a href="/${fanSupporter.handle}"><span>${fanSupporter.name}</span></a> 赞了你的帖子 <a href="/${viewer.handle}/status/899">1小时</a></article>`,
    '/i/history/likes': tweetCard(`<div><div><div></div></div><div><div>${userAvatar(likedAuthor.handle)}</div><div>${header(likedAuthor.name, likedAuthor.handle, '905')}<div data-testid="tweetText">赞过</div></div></div></div>`),
    '/i/history': tweetCard(`<div><div><div></div></div><div><div>${userAvatar(bookmarkedAuthor.handle)}</div><div>${header(bookmarkedAuthor.name, bookmarkedAuthor.handle, '906')}<div data-testid="tweetText">收藏</div></div></div></div>`),
    '/new_mutual': profilePage(newMutual, true, true, true),
    '/new_unfollowed': profilePage(newUnfollowed, false, false, false),
  }
  // Simulate X firing its own Following GraphQL request and peer FriendsFollowingList REST request
  const lower = path.toLowerCase()
  const redirectTo = lower === '/lichtsein_atr/likes' ? '/i/history/likes' : lower === '/i/bookmarks' ? '/i/history' : ''
  const content = html[redirectTo || lower] || ''
  const bgGraphqlTrigger = lower === '/lichtsein_atr/following'
    ? `<script>window.addEventListener('load', () => { fetch('/i/api/graphql/q999/Following?variables=' + encodeURIComponent(JSON.stringify({ userId: '201' }))).catch(() => {}); });</script>`
    : lower === '/new_mutual'
      ? `<script>window.addEventListener('load', () => { fetch('/i/api/1.1/friends/following/list.json?user_id=209&count=3&with_total_count=true').catch(() => {}); });</script>`
      : ''

  return `<!doctype html><meta charset="utf-8">
<style>body{margin:24px;font:16px sans-serif}article{width:540px;height:195px;margin:16px 0;background:#edf2ff;padding:14px}</style>
${redirectTo ? `<script>history.replaceState({}, '', ${JSON.stringify(redirectTo)});</script>` : ''}
${bgGraphqlTrigger}
<nav><a data-testid="AppTabBar_Profile_Link" href="/${viewer.handle}" aria-label="个人资料"></a>
<button data-testid="SideNav_AccountSwitcher_Button" aria-label="账号菜单">${userCellAvatar(viewer.handle)}</button></nav>
<main id="view" data-testid="primaryColumn">${content}</main>`
}
