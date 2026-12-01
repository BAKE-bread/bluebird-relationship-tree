import { moveDays } from './dates'
import { emptySnapshot, fromHandle } from './types'
import type { Account, RelationshipEvent, Snapshot, Surface } from './types'

const anchor = '2026-11-28T12:00:00+09:00'
const demoOwner = fromHandle('Aoi_Notes', '青羽 Aoi')
const catalog = {
  lin: fromHandle('linbuilds', '林野 Lin'),
  mika: fromHandle('mika_archive', 'Mika'),
  haru: fromHandle('haru_dev', 'Haru'),
  peach: fromHandle('peach_proto', '桃子 Peach'),
  yuzu: fromHandle('yuzu_pixel', '柚子 Yuzu'),
  nami: fromHandle('nami_journal', 'Nami'),
  ao: fromHandle('studio_ao', 'Studio Ao'),
  lulu: fromHandle('lulu_daily', 'Lulu'),
  arata: fromHandle('arata_log', 'Arata'),
  old: fromHandle('orbit_2019', 'Orbit'),
  sawa: fromHandle('sawa_sketch', 'Sawa'),
  ren: fromHandle('ren_pix', 'Ren'),
}

export const demoSelectedId = catalog.haru.id

export function exampleSnapshot(): Snapshot {
  const events: RelationshipEvent[] = []
  const at = (days: number) => moveDays(anchor, -days)
  const anchorIso = new Date(anchor).toISOString()

  function replies(account: Account, offsets: number[], incoming: boolean) {
    for (const [index, offset] of offsets.entries()) {
      const postId = `demo-reply-${account.handle}-${index}`
      events.push({ id: postId, source: 'demo', type: 'reply', peerId: account.id, at: at(offset),
        postId, threadId: `demo-thread-${account.handle}-${Math.floor(index / 2)}`,
        direction: incoming && index % 2 ? 'incoming' : 'outgoing' })
    }
  }

  function visits(account: Account, offsets: number[]) {
    for (const offset of offsets) {
      events.push({ id: `demo-visit-${account.handle}-${offset}`, source: 'demo', type: 'visit',
        peerId: account.id, at: at(offset), entry: 'intentional' })
    }
  }

  function impressions(account: Account, offsets: number[], surface: Surface, openDays: number[]) {
    for (const offset of offsets) {
      const postId = `demo-post-${account.handle}-${surface}-${offset}`
      const exposure = at(offset)
      events.push({ id: `show-${postId}`, source: 'demo', type: 'impression', peerId: account.id,
        at: exposure, surface, postId })
      if (openDays.includes(offset)) {
        events.push({ id: `open-${postId}`, source: 'demo', type: 'open', peerId: account.id,
          at: new Date(Date.parse(exposure) + (offset ? 45_000 : 0)).toISOString(), surface, postId })
      }
    }
  }

  replies(catalog.haru, [0, 2, 4, 7, 11, 17], true)
  replies(catalog.peach, [1, 5, 13, 21], true)
  replies(catalog.lin, [3, 16, 45], false)
  replies(catalog.old, [171], true)
  visits(catalog.yuzu, [0, 2, 4, 6, 7, 11, 15, 20, 28])
  visits(catalog.nami, [1, 3, 7, 11, 18, 25])
  visits(catalog.arata, [7, 16, 32, 60])
  visits(catalog.sawa, [43, 61, 75])
  impressions(catalog.ao, [0, 1, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24], 'forYou', [0, 4, 10, 18])
  impressions(catalog.lulu, [0, 2, 4, 7, 9, 12, 15, 23, 27], 'following', [2, 4, 9, 27])
  impressions(catalog.yuzu, [2, 6, 11], 'forYou', [6])
  impressions(catalog.nami, [5, 8, 17], 'list', [8, 17])
  impressions(catalog.ren, [18, 22, 24], 'forYou', [])
  for (const offset of [0, 2, 4, 7, 9, 12, 15, 23]) {
    const postId = `demo-post-lulu_daily-following-${offset}`
    events.push({ id: `like-${postId}`, source: 'demo', type: 'like', peerId: catalog.lulu.id,
      at: at(offset), direction: 'outgoing', postId })
  }

  return {
    schemaVersion: 1,
    owner: demoOwner,
    accounts: Object.values(catalog),
    events,
    lists: [
      { id: 'demo-list-build', name: '设计与开发', memberIds: [catalog.lin.id, catalog.peach.id], origin: 'local' },
      { id: 'demo-list-read', name: '优先阅读', memberIds: [catalog.mika.id, catalog.yuzu.id], origin: 'local' },
    ].map((list) => ({ ...list, origin: 'local' })),
    follows: [
      { peerId: catalog.lin.id, incoming: 'yes', outgoing: 'yes' },
      { peerId: catalog.haru.id, incoming: 'yes', outgoing: 'yes' },
      { peerId: catalog.peach.id, incoming: 'yes', outgoing: 'no' },
      { peerId: catalog.yuzu.id, incoming: 'unknown', outgoing: 'yes' },
      { peerId: catalog.nami.id, incoming: 'no', outgoing: 'yes' },
      { peerId: catalog.lulu.id, incoming: 'no', outgoing: 'yes' },
      { peerId: catalog.old.id, incoming: 'yes', outgoing: 'yes' },
    ],
    coverage: { replies: 'observed-both', follows: 'partial', browser: 'observed', browserSince: at(64) },
    asOf: anchorIso,
  }
}

export const practiceOwner = fromHandle('tree_lab', '演练账号')
export const practicePeople = {
  sora: fromHandle('Sora_Lab', 'Sora'),
  min: fromHandle('Min_Prints', 'Min'),
  neko: fromHandle('neko_lab', 'Neko'),
  rei: fromHandle('rei_notes', 'Rei'),
  jun: fromHandle('jun_reads', 'Jun'),
}

export function practiceSnapshot(): Snapshot {
  return {
    ...emptySnapshot(practiceOwner),
    accounts: Object.values(practicePeople),
    lists: [{ id: 'practice-list', name: '稍后阅读', memberIds: [practicePeople.min.id], origin: 'local' }],
  }
}
