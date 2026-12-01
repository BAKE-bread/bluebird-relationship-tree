<script lang="ts">
  import { CircleHelp, ExternalLink, Eye, History, ListPlus, MessageCircle, MousePointer2, PanelRight } from '@lucide/svelte'
  import type { PeerScore, SnapshotSlot } from '../model/snapshot'
  import type { PeerEvidence, SourceFilter } from '../model/tree'
  import type { Snapshot, Surface } from '../model/types'
  import { shortDate, t } from './i18n'
  import { displayHandle, followLabel, showUnknownReverse, surfaceLabels } from './presentation'
  import Avatar from './Avatar.svelte'

  let {
    peer,
    score,
    slot,
    branches = [],
    surface = 'all',
    coverage,
    showExternalLink = false,
    add,
    openHistory,
    backToTree,
  }: {
    peer?: PeerEvidence
    score?: PeerScore
    slot?: SnapshotSlot
    branches?: string[]
    surface?: SourceFilter
    coverage: Snapshot['coverage']
    showExternalLink?: boolean
    add: () => void
    openHistory?: () => void
    backToTree?: () => void
  } = $props()

  const days = (count: number) => t('countDays', { count })
  const followFactSet = new Set(['互相关注', '你已关注', '关注了你'])
  let knownSamples = $derived(peer ? peer.samples - (peer.surfaces.unknown || 0) : 0)
  let sources = $derived(Object.entries(peer?.surfaces || {}).sort((a, b) => b[1] - a[1]))
  let slotFacts = $derived.by(() => {
    if (!slot) return []
    const filtered = slot.facts.filter((fact) => !followFactSet.has(fact))
    return filtered.length ? filtered : slot.facts
  })
  let orderedRows = $derived.by(() => {
    if (!peer) return [] as ('visits' | 'exposure' | 'replies')[]
    const entries: { id: 'visits' | 'exposure' | 'replies'; active: number }[] = [
      { id: 'replies', active: peer.replyDays > 0 || peer.sent > 0 || peer.received > 0 ? 1 : 0 },
      { id: 'visits', active: peer.visitDays > 0 ? 1 : 0 },
      { id: 'exposure', active: peer.exposureDays > 0 || peer.samples > 0 || peer.matchedOpens > 0 || peer.unmatchedOpens > 0 ? 1 : 0 },
    ]
    return entries.sort((a, b) => b.active - a.active).map((entry) => entry.id)
  })
  let hasExtras = $derived(Boolean(peer && (
    peer.likes || peer.undatedLikes || peer.incomingLikes || peer.reposts || peer.incomingReposts
    || peer.quotesOut || peer.quotesIn || peer.mentionsOut >= 1 || peer.mentionsIn >= 1
    || peer.bookmarks || peer.undatedBookmarks || peer.sharedFollowersCount || peer.follow?.observedAt
  )))
</script>

<aside id="peer-details" class="panel detail-panel" aria-label={t('detail')} aria-live="polite">
  <div class="detail-head">
    <h2><PanelRight size={16} aria-hidden="true" />{t('detail')}</h2>
    {#if backToTree}
      <button class="back-tree-btn" onclick={backToTree}>{t('backToTreeBtn')}</button>
    {/if}
  </div>

  {#if peer}
    <div class="profile-card">
      <Avatar account={peer.account} size={44} />
      <div class="profile-copy">
        <strong title={peer.account.name}>{peer.account.name}</strong>
        <small title={displayHandle(peer.account)}>{displayHandle(peer.account)}</small>
      </div>
      {#if showExternalLink && peer.account.handle}
        <a class="button compact icon profile-link" href={`https://x.com/${peer.account.handle}`} target="_blank" rel="noreferrer"
          title={t('openProfileOnX')} aria-label={t('openProfileOnX')}><ExternalLink size={14} aria-hidden="true" /></a>
      {/if}
    </div>
    <div class="badges">
      <span>{t(followLabel(peer.follow))}</span>
      {#if showUnknownReverse(peer.follow)}<span>{t('followDirectionUnknown')}</span>{/if}
      {#if score && !slot}<span class="score-tag" title={t('scoreTooltip')}>{t('modeledScoreLabel')} {Math.round(score.total)}</span>{/if}
      {#if peer.excluded}<span class="muted-tag">{peer.account.blocked ? '已拉黑' : '已静音'}</span>{/if}
      {#each peer.lists as list}<span class="list-tag">{list}</span>{/each}
    </div>

    {#if slot}
      <div class="slot-card" aria-label={slot.explanation}>
        <div class="slot-head">
          <strong>{slot.roleLabel}</strong>
          <span class="slot-score mono-number" title={t('scoreTooltip')}>{t('modeledScoreLabel')} {Math.round(slot.score.total)}</span>
        </div>
        <div class="fact-list">
          {#each slotFacts as fact}<span class="fact-chip">{fact}</span>{/each}
        </div>
      </div>
    {:else if branches.length}
      <div class="slot-card">
        <div class="slot-head">
          <strong>{t('appearsInBranches')}</strong>
        </div>
        <div class="fact-list">
          {#each branches as label}<span class="fact-chip">{label}</span>{/each}
        </div>
      </div>
    {/if}

    <h3>
      {t('evidence')}
      {#if surface !== 'all'}<span class="surface-badge">· {t(surface)}</span>{/if}
    </h3>
    <div class="observed">
      {#each orderedRows as rowId (rowId)}
        {#if rowId === 'visits'}
          <div class="evidence-row tone-focus" class:quiet={peer.visitDays === 0}>
            <span class="signal-icon"><MousePointer2 size={16} aria-hidden="true" /></span>
            <div>
              <div class="stat"><strong>{t('visits')}</strong><b>{peer.visitDays || coverage.browser !== 'unknown' ? days(peer.visitDays) : t('unknownRecord')}</b></div>
              {#if peer.lastVisit}<p>{t('latestVisit')} {shortDate(peer.lastVisit)}</p>{/if}
              {#if peer.directVisitDays}<p>{t('directVisits', { count: peer.directVisitDays })}</p>{/if}
              {#if peer.deepVisitDays}<p>{t('deepVisitSummary', { count: peer.deepVisitDays })}</p>{/if}
              {#if peer.timelineVisitDays}<p>{t('visitViaFeed', { count: peer.timelineVisitDays })}</p>{/if}
            </div>
          </div>
        {:else if rowId === 'exposure'}
          <div class="evidence-row tone-timeline" class:quiet={peer.exposureDays === 0 && peer.samples === 0 && peer.matchedOpens === 0 && peer.unmatchedOpens === 0}>
            <span class="signal-icon"><Eye size={16} aria-hidden="true" /></span>
            <div>
              <div class="stat"><strong>{t('exposure')}</strong><b>{peer.exposureDays || coverage.browser !== 'unknown' ? days(peer.exposureDays) : t('unknownRecord')}</b></div>
              {#if peer.samples}<p>{t('shownDwell', { shown: peer.samples, dwell: peer.dwellSamples })}</p>{/if}
              {#if sources.length}<p>{sources.map(([scope, count]) => `${t(surfaceLabels[scope as Surface])} ${count}`).join(' · ')}</p>{/if}
              {#if knownSamples >= 5}<p>{t('clickRate', { open: peer.matchedOpens, samples: knownSamples })}</p>
              {:else if peer.matchedOpens}<p>{t('openCount', { count: peer.matchedOpens })}</p>{/if}
              {#if peer.unmatchedOpens}<p>{t('openStandalone', { count: peer.unmatchedOpens })}</p>{/if}
            </div>
          </div>
        {:else}
          <div class="evidence-row tone-core" class:quiet={peer.replyDays === 0 && peer.sent === 0 && peer.received === 0}>
            <span class="signal-icon"><MessageCircle size={16} aria-hidden="true" /></span>
            <div>
              <div class="stat"><strong>{t('publicReplies')}</strong><b>{peer.replyDays || coverage.replies !== 'unknown' ? days(peer.replyDays) : t('unknownRecord')}</b></div>
              {#if coverage.replies === 'outgoing-only'}<p>{t('replyOutgoing', { sent: peer.sent })}</p>
              {:else if coverage.replies === 'incoming-only'}<p>{t('incomingOnly')} · {t('countItems', { count: peer.received })}</p>
              {:else if peer.replyDays}<p>{t('replyDirections', { sent: peer.sent, received: peer.received })}</p>{/if}
              {#if peer.twoWayThreads}<p>{t('exchanges', { count: peer.twoWayThreads })}</p>{/if}
            </div>
          </div>
        {/if}
      {/each}
    </div>
    {#if hasExtras}
      {@const totalLikes = peer.likes + peer.undatedLikes}
      {@const totalBookmarks = peer.bookmarks + peer.undatedBookmarks}
      <div class="extra-card" aria-label={t('interactionSummary')}>
        {#if peer.quotesOut || peer.quotesIn}<p class="extra">{t('quoteSummary', { out: peer.quotesOut, inCount: peer.quotesIn })}</p>{/if}
        {#if peer.mentionsOut >= 1 || peer.mentionsIn >= 1}<p class="extra">{t('mentionSummary', { out: Math.round(peer.mentionsOut), inCount: Math.round(peer.mentionsIn) })}</p>{/if}
        {#if peer.incomingLikes + peer.incomingReposts > 0}<p class="extra">{t('incomingSupportSummary', { count: peer.incomingLikes + peer.incomingReposts })}</p>{/if}
        {#if totalLikes}<p class="extra">{t('likeCount', { count: totalLikes })}</p>{/if}
        {#if peer.reposts}<p class="extra">{t('reposts', { count: peer.reposts })}</p>{/if}
        {#if totalBookmarks}<p class="extra">{t('savedBookmarks', { count: totalBookmarks })}</p>{/if}
        {#if peer.sharedFollowersCount > 0}
          <p class="extra">
            {t('sharedCircleSummary', { count: peer.sharedFollowersCount })}
            {#if peer.sharedFollowers.length}（{peer.sharedFollowers.slice(0, 3).join('、')}）{/if}
          </p>
        {/if}
        {#if peer.follow?.observedAt}<p class="extra">{t('followChecked', { date: shortDate(peer.follow.observedAt) })}</p>{/if}
      </div>
    {/if}
    <button class="button full" onclick={add}><ListPlus size={15} aria-hidden="true" />{t('addSelected')}</button>
  {:else}
    <div class="empty-detail"><CircleHelp size={20} strokeWidth={1.6} aria-hidden="true" /><p>{t('detailEmpty')}</p></div>
  {/if}
</aside>

<style>
  .detail-panel { padding: 16px; align-self: start; position: sticky; top: 14px; scroll-margin-top: 136px; }
  .detail-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
  h2 { display: flex; align-items: center; gap: 7px; font-size: var(--fs-md); font-weight: 720; color: var(--strong); }
  .back-tree-btn {
    display: none; border: 1px solid var(--border); background: var(--surface-subtle);
    border-radius: var(--radius-btn); padding: 4px 10px; font-size: var(--fs-xs); font-weight: 650; color: var(--accent-ink);
  }
  h3 { display: flex; align-items: center; gap: 5px; font-size: var(--fs-xs); color: var(--muted); font-weight: 680; margin: 14px 0 8px; }
  .surface-badge { color: var(--accent-ink); font-weight: 680; }
  .profile-card { display: flex; align-items: center; gap: 10px; padding: 10px 11px; border-radius: var(--radius-card); background: var(--surface-subtle); border: 1px solid var(--border); }
  .profile-copy { display: grid; gap: 1px; min-width: 0; flex: 1; }
  .profile-copy strong { color: var(--strong); font-size: var(--fs-md); font-weight: 720; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .profile-copy small { color: var(--muted); font-size: var(--fs-xs); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .profile-link { flex-shrink: 0; text-decoration: none; }
  .badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  .badges span { border-radius: 6px; padding: 3px 8px; font-size: var(--fs-xs); font-weight: 640; background: var(--surface-subtle); color: var(--ink); border: 1px solid var(--border); white-space: nowrap; }
  .badges .score-tag { background: var(--accent-soft); color: var(--accent-ink); border-color: var(--accent-border); }
  .badges .list-tag { background: var(--tone-list-tint); color: var(--tone-list-ink); border-color: var(--tone-list-border); }
  .badges .muted-tag { background: var(--danger-tint); color: var(--danger-ink); border-color: var(--danger-border); }
  .slot-card { margin-top: 10px; padding: 10px 11px; border-radius: var(--radius-card); background: var(--surface-subtle); border: 1px solid var(--border); display: grid; gap: 8px; }
  .slot-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .slot-head strong { font-size: var(--fs-sm); font-weight: 700; color: var(--strong); }
  .slot-score { font-size: var(--fs-xs); font-weight: 680; color: var(--accent-ink); white-space: nowrap; }
  .fact-list { display: flex; flex-wrap: wrap; gap: 6px; }
  .fact-chip {
    display: inline-flex; align-items: center; padding: 3px 8px; border-radius: 6px;
    background: var(--paper); border: 1px solid var(--border);
    font-size: var(--fs-xs); font-weight: 600; color: var(--ink); line-height: 1.35;
    white-space: nowrap; flex-shrink: 0;
  }

  .observed { display: grid; gap: 8px; }
  .evidence-row { display: grid; grid-template-columns: 34px minmax(0, 1fr); gap: 10px; align-items: start; padding: 10px; border-radius: var(--radius-card); border: 1px solid var(--border); background: var(--paper); }
  .evidence-row.quiet { opacity: .66; padding: 7px 10px; background: var(--surface-subtle); }
  .evidence-row.quiet .signal-icon { width: 28px; height: 28px; }
  .signal-icon { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 8px; }
  .tone-focus .signal-icon { background: var(--tone-focus-tint); color: var(--tone-focus-ink); }
  .tone-timeline .signal-icon { background: var(--tone-timeline-tint); color: var(--tone-timeline-ink); }
  .tone-core .signal-icon { background: var(--tone-core-tint); color: var(--tone-core-ink); }
  .stat { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
  .stat strong { font-size: var(--fs-sm); font-weight: 680; color: var(--strong); }
  .stat b { font-size: var(--fs-sm); font-weight: 720; color: var(--strong); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .evidence-row p { margin-top: 3px; font-size: var(--fs-xs); color: var(--muted); line-height: 1.5; }
  .extra-card { margin-top: 10px; padding: 10px 11px; border-radius: var(--radius-card); border: 1px solid var(--border); background: var(--surface-subtle); display: grid; gap: 5px; }
  .extra { font-size: var(--fs-xs); color: var(--ink); line-height: 1.5; }
  .full { width: 100%; margin-top: 12px; }
  .empty-detail { display: grid; justify-items: center; gap: 9px; padding: 26px 14px; text-align: center; color: var(--muted); font-size: var(--fs-sm); border: 1px dashed var(--border-strong); border-radius: var(--radius-card); background: var(--surface-subtle); }
  @media (max-width: 1120px) {
    .detail-panel { position: static; }
    .back-tree-btn { display: inline-flex; align-items: center; }
  }
</style>
