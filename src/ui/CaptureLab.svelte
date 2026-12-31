<script lang="ts">
  import { ArrowDown, ArrowLeft, ArrowRight, Bookmark, CalendarArrowUp, Eye, FlaskConical, Heart, MessageCircle, MousePointer2, Repeat2, RotateCcw, Search } from '@lucide/svelte'
  import { onMount, tick } from 'svelte'
  import { startObserver } from '../capture/observer'
  import { practiceOwner, practicePeople } from '../model/examples'
  import { practiceSamples } from '../capture/practice-samples'
  import { dayKey, timeZone } from '../model/dates'
  import type { PageSample } from '../model/sync'
  import type { CapturedSignal, Snapshot } from '../model/types'
  import { fullDate, t } from './i18n'
  import Avatar from './Avatar.svelte'

  let { record, practiceSample, now, advance, openTree, resetLab, data, simDate }: {
    record: (signal: CapturedSignal) => void; now: () => Date; advance: () => void
    openTree: () => void; resetLab?: () => void; data: Snapshot; simDate: Date; practiceSample: (sample: PageSample) => Promise<void>
  } = $props()

  let fixture: HTMLElement
  let route = $state('/home')
  let page = $state<'feed' | 'search' | 'profile' | 'post'>('feed')
  let tab = $state<'forYou' | 'following'>('forYou')
  let selected = $state(practicePeople.sora)
  let selectedPost = $state('701')
  let searchQuery = $state('')
  let observer: ReturnType<typeof startObserver> | undefined
  let toggled = $state<Record<string, boolean>>({})
  let recentLogs = $state<string[]>([])

  $effect(() => {
    const next: Record<string, boolean> = {}
    for (const ev of data.events) {
      if ('direction' in ev && ev.direction === 'outgoing') {
        if (ev.type === 'like') next[`${ev.postId}-like`] = true
        if (ev.type === 'repost') next[`${ev.postId}-repost`] = true
        if (ev.type === 'bookmark') next[`${ev.postId}-bookmark`] = true
      }
    }
    for (const [k, v] of Object.entries(next)) {
      if (toggled[k] === undefined) toggled[k] = v
    }
  })

  const signalText: Record<CapturedSignal['type'], string> = {
    visit: t('labSignalVisit'),
    impression: t('labSignalImpression'),
    open: t('labSignalOpen'),
    reply: t('labSignalReply'),
    quote: t('historyQuote'),
    mention: t('historyMention'),
    like: t('labSignalLike'),
    repost: t('labSignalRepost'),
    bookmark: t('labSignalBookmark'),
    follow: t('connections'),
    peerLink: t('sharedCircleLabel'),
    exclusion: '过滤名单',
    list: t('lists'),
  }
  function handleSignal(signal: CapturedSignal) {
    const label = signal.type === 'impression' && signal.exposure === 'dwelled' ? t('labSignalDwell') : signalText[signal.type]
    const handle = signal.peer.handle ? `@${signal.peer.handle}` : signal.peer.name
    const ref = 'postId' in signal ? ` #${signal.postId}` : ''
    recentLogs = [`${label} · ${handle}${ref}`, ...recentLogs].slice(0, 4)
    record(signal)
  }
  const items = [
    { id: '701', author: practicePeople.sora, label: '设计笔记', text: '试了几个关系图的布局。把同一类关系放在同一分支后，长用户名也没那么容易挤在一起。', follow: true },
    { id: '702', author: practicePeople.min, label: '作品进度', text: '今天把纸上草图转成了最终稿。最喜欢的是没加阴影的那一版。', follow: true },
    { id: '703', author: practicePeople.neko, label: '开发记录', text: '写了一个只按活跃日期记数的查询。同一天刷新很多次，结果不会飙升。', follow: false },
    { id: '704', author: practicePeople.sora, label: '阅读摘录', text: '读完一篇关于曝光偏差的文章。记录哪些内容真正出现过，比直接统计点了几个赞更有帮助。', follow: true },
    { id: '705', author: practicePeople.jun, label: '工具收藏', text: '整理了几篇关于浏览器本地存储的文档，准备挑一个小项目试试。', follow: false },
    { id: '706', author: practicePeople.rei, label: '界面实验', text: '粉色和冰蓝放在一起时，少量深色文字就能把层级拉开。', follow: true },
  ]
  const zone = timeZone()
  let shown = $derived(items.filter((item) => tab === 'forYou' || item.follow))
  let searchResults = $derived(Object.values(practicePeople).filter((account) => {
    const q = searchQuery.trim().replace(/^@/, '').toLowerCase()
    return !q || account.name.toLowerCase().includes(q) || account.handle?.toLowerCase().includes(q)
  }))
  let counts = $derived({
    visit: new Set(data.events.flatMap((event) => event.type === 'visit' && event.entry !== 'unknown'
      ? [event.peerId + '/' + dayKey(event.at, zone)] : [])).size,
    impression: data.events.filter((event) => event.type === 'impression').length,
    dwell: data.events.filter((event) => event.type === 'impression' && event.exposure !== 'shown').length,
    open: data.events.filter((event) => event.type === 'open').length,
    actions: data.events.filter((event) => 'direction' in event).length,
  })

  onMount(() => {
    observer = startObserver({ root: fixture, path: () => route, active: () => true,
      viewer: () => practiceOwner.handle, emit: handleSignal, now })
    if (!data.coverage.sync) for (const sample of practiceSamples(now())) void practiceSample(sample)
    return () => observer?.stop()
  })

  async function navigate(next: typeof page, path: string) {
    page = next
    route = path
    await tick()
    observer?.refresh()
  }

  function openProfile(account: typeof selected) {
    selected = account
    void navigate('profile', `/${account.handle}`)
  }

  async function jumpDay() {
    advance()
    await tick()
    observer?.restartDwell()
  }

  function handleReset() {
    toggled = {}
    recentLogs = []
    resetLab?.()
  }
</script>

<section class="lab" aria-labelledby="lab-title">
  <div class="lab-hero">
    <div><h1 id="lab-title">{t('labTitle')}</h1><p>{t('labDesc')}</p></div>
    <button class="button primary" onclick={openTree}>{t('labTree')} <ArrowRight size={17} aria-hidden="true" /></button>
  </div>

  <div class="lab-grid">
    <div class="panel fixture" bind:this={fixture}>
      <div class="fixture-head">
        <div class="fixture-tabs" aria-label={t('labTimeline')}>
          <button class:active={page === 'feed'} onclick={() => navigate('feed', '/home')}>{t('labTimeline')}</button>
          <button class:active={page === 'search'} onclick={() => navigate('search', '/search')}><Search size={16} aria-hidden="true" />{t('labSearch')}</button>
        </div>
        <span class="lab-badge" title={t('labTitle')} aria-label={t('labTitle')}><FlaskConical size={19} aria-hidden="true" /></span>
      </div>

      {#if page === 'feed'}
        <div class="surface-tabs" role="tablist" aria-label={t('sourceFilter')}>
          <button role="tab" aria-selected={tab === 'forYou'} onclick={() => tab = 'forYou'}>{t('forYou')}</button>
          <button role="tab" aria-selected={tab === 'following'} onclick={() => tab = 'following'}>{t('following')}</button>
        </div>
        <div class="feed">
          {#each shown as item (item.id)}
            <article class="post" data-testid="tweet">
              <div class="post-top" data-testid="User-Name">
                <Avatar account={item.author} />
                <div>
                  <a href={`/${item.author.handle}`} onclick={(event) => { event.preventDefault(); openProfile(item.author) }}>
                    <span>{item.author.name}</span><small>@{item.author.handle}</small>
                  </a>
                </div>
                <a class="post-ref" href={`/${item.author.handle}/status/${item.id}`} onclick={(event) => {
                  event.preventDefault()
                  selected = item.author
                  selectedPost = item.id
                  void navigate('post', `/${item.author.handle}/status/${item.id}`)
                }}><time>{`#${item.id}`}</time></a>
              </div>
              <div class="post-body"><span>{item.label}</span><p>{item.text}</p></div>
              <div class="post-actions">
                <button class="button text compact" onclick={() => {
                  selected = item.author
                  selectedPost = item.id
                  void navigate('post', `/${item.author.handle}/status/${item.id}`)
                }}>{t('labOpen')}<ArrowRight size={14} aria-hidden="true" /></button>
                <button class="button text compact icon" data-testid={toggled[`${item.id}-like`] ? 'unlike' : 'like'}
                  aria-label={t(toggled[`${item.id}-like`] ? 'labLiked' : 'historyLike')} aria-pressed={Boolean(toggled[`${item.id}-like`])}
                  onclick={() => toggled[`${item.id}-like`] = !toggled[`${item.id}-like`]}><Heart size={16} aria-hidden="true" /></button>
                <button class="button text compact icon" data-testid={toggled[`${item.id}-repost`] ? 'unretweet' : 'retweet'}
                  aria-label={t(toggled[`${item.id}-repost`] ? 'labReposted' : 'labRepost')} aria-pressed={Boolean(toggled[`${item.id}-repost`])}
                  onclick={() => toggled[`${item.id}-repost`] = !toggled[`${item.id}-repost`]}><Repeat2 size={16} aria-hidden="true" /></button>
                <button class="button text compact icon" data-testid={toggled[`${item.id}-bookmark`] ? 'removeBookmark' : 'bookmark'}
                  aria-label={t(toggled[`${item.id}-bookmark`] ? 'labBookmarked' : 'labBookmark')} aria-pressed={Boolean(toggled[`${item.id}-bookmark`])}
                  onclick={() => toggled[`${item.id}-bookmark`] = !toggled[`${item.id}-bookmark`]}><Bookmark size={16} aria-hidden="true" /></button>
              </div>
            </article>
          {/each}
        </div>
      {:else if page === 'search'}
        <div class="subpage">
          <h2>{t('labSearch')}</h2><p>{t('labSearchHint')}</p>
          <input class="field lab-search-box" aria-label={t('search')} placeholder={t('search')} bind:value={searchQuery} />
          <div class="results">
            {#each searchResults as account (account.id)}
              <button class="result" onclick={() => openProfile(account)}>
                <Avatar {account} size={36} /><span><strong>{account.name}</strong><small>@{account.handle}</small></span>
                <span class="result-action">{t('labProfile')}</span><ArrowRight size={16} aria-hidden="true" />
              </button>
            {:else}
              <p>{t('emptySearch')}</p>
            {/each}
          </div>
        </div>
      {:else}
        <div class="subpage">
          <button class="button compact back" onclick={() => navigate('feed', '/home')}><ArrowLeft size={15} aria-hidden="true" />{t('labBack')}</button>
          <h2>{t(page === 'profile' ? 'labProfileTitle' : 'labPost')}</h2>
          {#if page === 'post'}
            {@const currentPost = items.find((item) => item.id === selectedPost)}
            <article class="post" data-testid="tweet">
              <div class="post-top" data-testid="User-Name">
                <Avatar account={selected} size={42} />
                <div>
                  <a href={`/${selected.handle}`} onclick={(event) => { event.preventDefault(); openProfile(selected) }}>
                    <span>{selected.name}</span><small>@{selected.handle}</small>
                  </a>
                </div>
                <a class="post-ref" href={`/${selected.handle}/status/${selectedPost}`} onclick={(e) => e.preventDefault()}><time>{`#${selectedPost}`}</time></a>
              </div>
              <div class="post-body"><p>{currentPost?.text}</p></div>
              <div class="post-actions">
                <button class="button text compact icon" data-testid={toggled[`${selectedPost}-like`] ? 'unlike' : 'like'}
                  aria-label={t(toggled[`${selectedPost}-like`] ? 'labLiked' : 'historyLike')} aria-pressed={Boolean(toggled[`${selectedPost}-like`])}
                  onclick={() => toggled[`${selectedPost}-like`] = !toggled[`${selectedPost}-like`]}><Heart size={16} aria-hidden="true" /></button>
                <button class="button text compact icon" data-testid={toggled[`${selectedPost}-repost`] ? 'unretweet' : 'retweet'}
                  aria-label={t(toggled[`${selectedPost}-repost`] ? 'labReposted' : 'labRepost')} aria-pressed={Boolean(toggled[`${selectedPost}-repost`])}
                  onclick={() => toggled[`${selectedPost}-repost`] = !toggled[`${selectedPost}-repost`]}><Repeat2 size={16} aria-hidden="true" /></button>
                <button class="button text compact icon" data-testid={toggled[`${selectedPost}-bookmark`] ? 'removeBookmark' : 'bookmark'}
                  aria-label={t(toggled[`${selectedPost}-bookmark`] ? 'labBookmarked' : 'labBookmark')} aria-pressed={Boolean(toggled[`${selectedPost}-bookmark`])}
                  onclick={() => toggled[`${selectedPost}-bookmark`] = !toggled[`${selectedPost}-bookmark`]}><Bookmark size={16} aria-hidden="true" /></button>
              </div>
            </article>
          {:else}
            <div class="result lab-account" data-testid="UserName">
              <Avatar account={selected} size={49} /><span><span class="lab-person-name">{selected.name}</span><small>@{selected.handle}</small></span>
            </div>
          {/if}
        </div>
      {/if}
    </div>

    <aside class="panel lab-control">
      <div class="date-label"><span>{t('labClock')}</span><strong>{fullDate(simDate)}</strong></div>
      <div class="lab-btn-stack">
        <button class="button soft" onclick={jumpDay}><CalendarArrowUp size={17} aria-hidden="true" />{t('nextDay')}</button>
        {#if resetLab}
          <button class="button compact" onclick={handleReset}><RotateCcw size={14} aria-hidden="true" />{t('labResetBtn')}</button>
        {/if}
      </div>
      <h2>{t('labMetric')}</h2>
      <div class="lab-stat"><MousePointer2 size={17} aria-hidden="true" />{t('visits')}<b data-testid="lab-visits">{counts.visit}</b></div>
      <div class="lab-stat"><Eye size={17} aria-hidden="true" />{t('exposure')}<b data-testid="lab-impressions">{counts.impression}</b></div>
      <div class="lab-stat"><Eye size={17} aria-hidden="true" />{t('labDwell')}<b data-testid="lab-dwell">{counts.dwell}</b></div>
      <div class="lab-stat"><ArrowDown size={17} aria-hidden="true" />{t('historyOpen')}<b data-testid="lab-opens">{counts.open}</b></div>
      <div class="lab-stat"><MessageCircle size={17} aria-hidden="true" />{t('labActions')}<b data-testid="lab-actions">{counts.actions}</b></div>
      {#if recentLogs.length}
        <div class="lab-log" aria-live="polite">
          <span>{t('labRecentSignals')}</span>
          {#each recentLogs as line}<p>{line}</p>{/each}
        </div>
      {/if}
      <ul>
        <li>{t('labInstructions')}</li><li>{t('labDayHint')}</li><li>{t('labSyncHint')}</li>
      </ul>
    </aside>
  </div>
</section>

<style>
  .lab { max-width: 1080px; margin: 0 auto; }
  .lab-hero { display: flex; align-items: end; justify-content: space-between; gap: 18px; margin: 5px 0 20px; }
  h1 { color: var(--strong); font-size: clamp(26px, 3.6vw, 34px); letter-spacing: -.035em; }
  .lab-hero p { margin-top: 6px; color: var(--muted); font-size: var(--fs-base); line-height: 1.6; }
  .lab-grid { display: grid; grid-template-columns: minmax(0, 1fr) 304px; gap: 16px; align-items: start; }
  .fixture { overflow: hidden; }
  .fixture-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 17px; border-bottom: 1px solid var(--border); background: var(--surface-subtle); color: var(--muted); }
  .fixture-tabs, .surface-tabs { display: flex; gap: 7px; }
  .fixture-tabs button, .surface-tabs button { display: flex; align-items: center; gap: 6px; color: var(--muted); background: transparent; border: 0; border-radius: var(--radius-btn); padding: 7px 10px; font-size: 13px; font-weight: 660; }
  .fixture-tabs .active, .surface-tabs [aria-selected='true'] { background: var(--accent-soft); color: var(--accent-ink); }
  .surface-tabs { padding: 12px 17px 5px; }
  .feed { display: grid; gap: 12px; padding: 12px 17px 17px; }
  .post { border: 1px solid var(--border); border-radius: var(--radius-card); padding: 12px; background: var(--paper); }
  .post-top { display: flex; align-items: center; gap: 10px; }
  .post-top a { display: grid; gap: 2px; font-size: 14px; font-weight: 700; text-decoration: none; color: var(--strong); }
  .post-top small, .result small { color: var(--muted); font-size: 11.5px; font-weight: 500; }
  .post-top .post-ref { margin-left: auto; color: var(--muted); font-size: 11.5px; }
  .post-body { margin: 9px 0; padding: 9px 11px; border-radius: var(--radius-btn); background: var(--surface-subtle); }
  .post-body span { color: var(--accent-ink); font-size: 11.5px; font-weight: 680; }
  .post-body p, .subpage p { font-size: 13px; color: var(--ink); line-height: 1.6; margin-top: 4px; }
  .post .button { min-height: 30px; padding-block: 2px; margin-inline: -4px; color: var(--strong); }
  .post-actions { display: flex; align-items: center; gap: 8px; }
  .post-actions button[aria-pressed='true'] { background: var(--accent-soft); color: var(--accent-ink); }
  .lab-control { padding: 17px; position: sticky; top: 16px; }
  .date-label { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; color: var(--muted); font-size: 12px; }
  .date-label strong { color: var(--ink); font-size: 13px; }
  .lab-btn-stack { display: grid; gap: 7px; }
  .lab-control .button { width: 100%; }
  .lab-control h2 { font-size: 14px; color: var(--strong); margin: 16px 0 5px; }
  .lab-stat { display: flex; align-items: center; gap: 8px; padding: 7px 0; color: var(--muted); font-size: 12.5px; }
  .lab-stat :global(svg) { color: var(--accent-ink); }
  .lab-stat b { margin-left: auto; color: var(--strong); font-variant-numeric: tabular-nums; }
  .lab-log { margin-top: 10px; padding: 8px 10px; border-radius: var(--radius-btn); background: var(--surface-subtle); border: 1px solid var(--border); display: grid; gap: 3px; }
  .lab-log span { font-size: 11px; font-weight: 680; color: var(--strong); }
  .lab-log p { font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  ul { padding-left: 16px; margin: 11px 0 0; color: var(--muted); font-size: 11.5px; line-height: 1.7; }
  li { padding-bottom: 4px; }
  .subpage { padding: 18px; min-height: 360px; }
  .subpage h2 { font-size: 20px; color: var(--strong); margin-bottom: 6px; }
  .subpage .back { margin-bottom: 11px; }
  .lab-search-box { margin-top: 10px; }
  .results { display: grid; gap: 8px; margin-top: 12px; }
  .result { display: flex; gap: 9px; align-items: center; padding: 9px; text-align: left; min-width: 0; border: 1px solid var(--border); border-radius: var(--radius-card); background: var(--paper); }
  .result:hover { border-color: var(--border-strong); }
  .result span:not(.result-action) { display: grid; gap: 3px; }
  .result strong { font-size: 14px; }
  .result-action { margin-left: auto; padding-left: 4px; color: var(--accent-ink); font-size: 12px; }
  .lab-person-name { font-size: 17px; font-weight: 720; }
  .lab-account { background: var(--surface-subtle); margin: 8px 0; }
  @media (max-width: 755px) { .lab-grid { grid-template-columns: minmax(0, 1fr); } .lab-control { position: static; grid-row: 1; } }
  @media (max-width: 520px) { .lab-hero { display: grid; justify-items: start; } }
</style>
