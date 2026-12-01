<script lang="ts">
  import { ChevronDown, ChevronRight, Crosshair, GitBranch, Plus } from '@lucide/svelte'
  import { tick } from 'svelte'
  import { branchIds } from '../model/tree'
  import type { BranchId, SourceFilter, TreeModel } from '../model/tree'
  import type { Account, Snapshot } from '../model/types'
  import { t } from './i18n'
  import { branchMeta, branchReason, displayHandle } from './presentation'
  import Avatar from './Avatar.svelte'

  let { model, owner, coverage, selected, surface, selectPeer, changeSurface, editLists }: {
    model: TreeModel; owner: Account; coverage: Snapshot['coverage']; selected?: string; surface: SourceFilter
    selectPeer: (id: string) => void; changeSurface: (value: SourceFilter) => void; editLists: () => void
  } = $props()

  const previewLimit = 3
  const tallPreviewLimit = 7
  const tallTiePriority: Record<BranchId, number> = { connections: 5, timeline: 4, visits: 3, replies: 2, lists: 1 }
  const filters = ['all', 'forYou', 'following', 'list'] as const
  let limits: Partial<Record<BranchId, number>> = $state({})
  let rootEl: HTMLElement

  let tallBranch = $derived.by<BranchId>(() => {
    let best: BranchId = 'connections'
    let bestLen = -1
    for (const id of branchIds) {
      const len = model.branches[id].length
      if (len > bestLen || (len === bestLen && tallTiePriority[id] > tallTiePriority[best])) {
        best = id
        bestLen = len
      }
    }
    return best
  })

  let columns = $derived.by<BranchId[][]>(() => {
    const compact = branchIds.filter((id) => id !== tallBranch)
    return [
      compact.filter((_, idx) => idx % 2 === 0),
      compact.filter((_, idx) => idx % 2 === 1),
      [tallBranch],
    ]
  })

  function emptyMessage(branch: BranchId, fallback: Parameters<typeof t>[0]): string {
    if (branch === 'replies' && coverage.replies === 'unknown') return t('noRepliesSource')
    if ((branch === 'visits' || branch === 'timeline') && coverage.browser === 'unknown') return t('noBrowserSource')
    if (branch === 'timeline' && surface !== 'all') return t('emptyTimelineFiltered', { surface: t(surface) })
    return t(fallback)
  }

  async function locateSelected(branch: BranchId) {
    if (!selected) return
    const peers = model.branches[branch]
    const idx = peers.findIndex((p) => p.account.id === selected)
    if (idx < 0) return
    const baseLimit = branch === tallBranch ? tallPreviewLimit : previewLimit
    limits[branch] = Math.max(limits[branch] || baseLimit, idx + 2)
    await tick()
    const card = rootEl?.querySelector(`[data-branch="${branch}"] [data-peer-card="${CSS.escape(selected)}"]`)
    card?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
</script>

{#snippet branchBlock(branch: BranchId)}
  {@const isTall = branch === tallBranch}
  {@const baseLimit = isTall ? tallPreviewLimit : previewLimit}
  {@const info = branchMeta[branch]}
  {@const peers = model.branches[branch]}
  {@const limit = limits[branch] || baseLimit}
  {@const remaining = peers.length - limit}
  {@const step = remaining > 30 ? 24 : 12}
  {@const hiddenSelected = Boolean(selected && peers.slice(limit).some((peer) => peer.account.id === selected))}
  <section class="branch" class:tall-col={isTall} data-branch={branch} style={`--branch-tint:${info.tint};--branch-ink:${info.ink}`} aria-label={t(info.title)}>
    <div class="branch-heading">
      <span class="branch-symbol"><info.Icon size={16} strokeWidth={1.85} aria-hidden="true" /></span>
      <div><h3>{t(info.title)}</h3><p>{t(info.hint)}</p></div>
      <span class="tally mono-number">{peers.length}</span>
    </div>

    <div class="branch-items">
      {#each peers.slice(0, limit) as peer (peer.account.id)}
        <button class="person-card" data-peer-card={peer.account.id} class:chosen={selected === peer.account.id} aria-pressed={selected === peer.account.id}
          onclick={() => selectPeer(peer.account.id)}>
          <span class="person-top">
            <Avatar account={peer.account} size={38} />
            <span class="person-copy">
              <strong title={peer.account.name}>{peer.account.name}</strong>
              <small title={displayHandle(peer.account)}>{displayHandle(peer.account)}</small>
            </span>
            <ChevronRight class="person-arrow" size={14} aria-hidden="true" />
          </span>
          <span class="reason"><span class="reason-dot"></span>{branchReason(branch, peer)}</span>
        </button>
      {:else}
        {#if branch === 'lists'}
          <button class="empty branch-add" onclick={editLists}><Plus size={14} aria-hidden="true" />{t('emptyLists')}</button>
        {:else}
          <div class="empty">{emptyMessage(branch, info.empty)}</div>
        {/if}
      {/each}
    </div>

    <div class="branch-controls">
      {#if remaining > 0}
        <button class="expand" onclick={() => limits[branch] = limit + step}>
          {t('showMore', { count: remaining })}
          {#if hiddenSelected}<span class="selected-hint">{t('selectedInBranch')}</span>{/if}
          <ChevronDown size={13} aria-hidden="true" />
        </button>
      {/if}
      {#if hiddenSelected}
        <button class="expand locate-btn" onclick={() => locateSelected(branch)}>
          <Crosshair size={13} aria-hidden="true" />{t('jumpToSelected')}
        </button>
      {/if}
      {#if limit > baseLimit}
        <button class="expand" onclick={() => limits[branch] = baseLimit}>{t('showLess')}</button>
      {/if}
    </div>
  </section>
{/snippet}

<section class="panel graph-panel" aria-labelledby="graph-title" bind:this={rootEl}>
  <div class="graph-toolbar">
    <div>
      <h2 id="graph-title">{t('graph')}</h2>
      <p>{t('graphHint')}</p>
    </div>
    <div class="graph-actions">
      <label class="graph-filter">
        <span class="sr-only">{t('sourceFilter')}</span>
        <select name="logs-surface" value={surface} onchange={(event) => changeSurface(event.currentTarget.value as SourceFilter)}>
          {#each filters as filter}<option value={filter}>{t(filter)}</option>{/each}
        </select>
        <ChevronDown size={13} aria-hidden="true" />
      </label>
      <button class="button compact" onclick={editLists}><Plus size={14} aria-hidden="true" /> {t('manageLists')}</button>
    </div>
  </div>

  <div class="tree-canvas">
    <div class="owner-stage">
      <div class="owner-node">
        <Avatar account={owner} size={44} primary />
        <div class="owner-copy">
          <span class="owner-label">{t('owner')}</span>
          <strong>{owner.handle || owner.platformId ? owner.name : t('ownerEmpty')}</strong>
          <small>{displayHandle(owner) || t('ownerUnset')}</small>
        </div>
      </div>
    </div>

    <div class="branches">
      {#each columns as colBranches, colIdx (colIdx)}
        <div class="branch-col">
          {#each colBranches as branch (branch)}
            {@render branchBlock(branch)}
          {/each}
        </div>
      {/each}
    </div>
  </div>

  <footer class="graph-footer"><GitBranch size={14} aria-hidden="true" />{t('graphFoot')}</footer>
</section>

<style>
  .graph-panel { min-width: 0; overflow: hidden; }
  .graph-toolbar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; padding: 14px 18px; }
  h2 { color: var(--strong); font-size: var(--fs-lg); font-weight: 720; letter-spacing: -.015em; }
  .graph-toolbar p { font-size: var(--fs-xs); color: var(--muted); margin-top: 2px; }
  .graph-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .graph-filter { position: relative; }
  .graph-filter select {
    appearance: none; cursor: pointer; min-height: 34px; padding: 0 28px 0 11px;
    border: 1px solid var(--border); border-radius: var(--radius-btn); color: var(--ink); background: var(--paper); font-size: var(--fs-xs); font-weight: 620;
  }
  .graph-filter :global(svg) { position: absolute; right: 9px; top: 10px; color: var(--muted); pointer-events: none; }
  .tree-canvas {
    border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); padding: 20px 18px 16px;
    background-image: radial-gradient(var(--canvas-dot) .95px, transparent .95px), var(--canvas-glow);
    background-size: 18px 18px, 100% 100%; background-color: var(--canvas-bg);
  }
  .owner-stage { display: flex; justify-content: center; padding-bottom: 20px; }
  .owner-node {
    display: flex; align-items: center; gap: 12px; position: relative; z-index: 1;
    min-width: 220px; padding: 11px 16px 11px 12px;
    background: var(--owner-bg); border: 1.5px solid var(--owner-border);
    border-radius: var(--radius-card); box-shadow: var(--shadow);
  }
  .owner-copy { display: grid; gap: 2px; min-width: 0; }
  .owner-copy strong { color: var(--strong); font-size: var(--fs-md); font-weight: 720; max-width: 210px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .owner-label { font-size: 11px; font-weight: 680; color: var(--owner-label); }
  .owner-copy small { color: var(--muted); font-size: var(--fs-xs); }

  .branches { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: start; gap: 14px; }
  .branch-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  .branch { min-width: 0; position: relative; }
  .branch-heading { display: flex; align-items: center; border-radius: var(--radius-card); padding: 9px 10px; gap: 8px; min-height: 54px; background: var(--branch-tint); color: var(--branch-ink); }
  .branch-symbol { display: grid; place-items: center; flex: 0 0 28px; height: 28px; border-radius: 7px; background: rgba(255, 255, 255, 0.78); }
  .branch-heading h3 { font-size: 13.5px; font-weight: 720; color: inherit; white-space: nowrap; }
  .branch-heading p { font-size: 11.5px; margin-top: 1px; opacity: .88; line-height: 1.3; }
  .tally { margin-left: auto; font-size: var(--fs-xs); font-weight: 740; border-radius: 6px; padding: 2px 7px; background: rgba(255, 255, 255, 0.8); }
  .branch-items { display: grid; gap: 9px; margin-top: 9px; }

  .person-card {
    display: grid; width: 100%; min-width: 0; text-align: left; gap: 8px; padding: 10px 11px;
    border: 1px solid var(--border); background: var(--paper); border-radius: var(--radius-card); box-shadow: var(--shadow);
    transition: border-color .14s, background-color .14s;
  }
  .person-card:hover { border-color: var(--border-strong); }
  .person-card.chosen { border-color: var(--selected-border); box-shadow: 0 0 0 1.5px var(--selected-border); background: var(--selected-bg); }
  .person-top { display: flex; align-items: center; min-width: 0; gap: 9px; }
  .person-copy { display: grid; gap: 1px; min-width: 0; flex: 1; }
  .person-copy strong, .person-copy small, .reason { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .person-copy strong { font-size: var(--fs-base); font-weight: 700; color: var(--strong); }
  .person-copy small { font-size: var(--fs-xs); color: var(--muted); }
  .person-top :global(.person-arrow) { color: var(--muted); opacity: .65; }
  .reason { display: block; justify-self: start; max-width: 100%; border-radius: 6px; padding: 3px 7px; font-size: var(--fs-xs); font-weight: 640; background: var(--branch-tint); color: var(--branch-ink); }
  .reason-dot { display: inline-block; width: 5px; height: 5px; margin-right: 5px; vertical-align: .1em; border-radius: 50%; background: currentColor; }
  .empty { display: flex; align-items: center; justify-content: center; gap: 5px; min-height: 74px; padding: 12px; text-align: center; color: var(--muted); font-size: var(--fs-xs); background: rgba(255, 255, 255, 0.78); border: 1px dashed var(--border-strong); border-radius: var(--radius-card); }
  .branch-add { width: 100%; color: var(--branch-ink); }
  .branch-add:hover { background: var(--paper); border-color: var(--branch-ink); }
  .branch-controls { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .expand { display: inline-flex; align-items: center; gap: 4px; width: 100%; justify-content: center; border: 1px solid var(--border); background: var(--paper); border-radius: var(--radius-btn); padding: 7px 9px; font-size: var(--fs-xs); font-weight: 640; color: var(--muted); }
  .expand:hover { border-color: var(--border-strong); color: var(--strong); }
  .locate-btn { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent-ink); }
  .selected-hint { padding: 1px 6px; border-radius: 99px; background: var(--accent-soft); color: var(--accent-ink); font-size: 11px; }
  .graph-footer { display: flex; align-items: center; gap: 7px; padding: 11px 18px; font-size: var(--fs-xs); color: var(--muted); }

  @media (max-width: 960px) {
    .branches { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .branch-col { display: contents; }
    .branch.tall-col { grid-column: 1 / -1; }
    .owner-stage { justify-content: flex-start; padding-bottom: 14px; }
  }
  @media (max-width: 600px) {
    .graph-toolbar { padding-inline: 14px; }
    .tree-canvas { padding: 14px 12px; }
    .branches { grid-template-columns: minmax(0, 1fr); }
    .branch.tall-col { grid-column: auto; }
  }
</style>
