import { samplePage } from './sample-page'
import { moveDays } from '../model/dates'
import { practiceOwner, practicePeople } from '../model/examples'
import { sections } from '../model/sync'
import type { SyncSection } from '../model/sync'
import type { Account } from '../model/types'

const { sora, min, neko, rei, jun } = practicePeople

function accountLink(account: Account) {
  return `<a href="/${account.handle}"><span>${account.name}</span><small>@${account.handle}</small></a>`
}

function userCell(account: Account) {
  return `<div data-testid="UserCell">${accountLink(account)}</div>`
}

function post(author: Account, postId: string, at: string, recipients: Account[] = []) {
  const context = recipients.length ? `<div data-testid="replyingTo">Replying to ${recipients.map(accountLink).join(' and ')}</div>` : ''
  return `<article data-testid="tweet" data-conversation-id="640"><div data-testid="User-Name">${accountLink(author)}<a href="/${author.handle}/status/${postId}"><time datetime="${at}">Today</time></a></div>${context}</article>`
}

export function practiceSamples(now: Date) {
  const at = moveDays(now, -1)
  const fixtures: Record<SyncSection, string> = {
    following: [sora, min, jun].map(userCell).join(''),
    followers: [sora, rei].map(userCell).join(''),
    replies: post(practiceOwner, '642', at, [sora]) + post(practiceOwner, '645', at, [min, rei]),
    mentions: post(sora, '643', at, [practiceOwner]) + post(rei, '647', at, [practiceOwner, min]),
    notifications: `<article data-testid="notification"><a href="/${sora.handle}"><span>${sora.name}</span></a> 赞了你的帖子</article>`,
    likes: post(min, '650', at),
    bookmarks: post(neko, '651', at),
    home: post(sora, '652', at) + post(sora, '653', at),
  }
  return sections.map((section) => samplePage(new DOMParser().parseFromString(fixtures[section], 'text/html'),
    section, practiceOwner, now.toISOString()))
}
