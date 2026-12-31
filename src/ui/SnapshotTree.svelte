<script lang="ts">
  import { ArrowRight, ChevronDown, FileUp, GitBranch, Network, ShieldCheck, TreePine } from '@lucide/svelte'
  import type { SnapshotMode, SnapshotModel, SnapshotSlot } from '../model/snapshot'
  import type { SourceFilter, TreeModel } from '../model/tree'
  import type { Account, Snapshot } from '../model/types'
  import { t } from './i18n'
  import { displayHandle, familyRoleMeta, semanticMeta } from './presentation'
  import Avatar from './Avatar.svelte'

  let {
    snapshotModel,
    model,
    owner,
    coverage,
    selected,
    surface,
    mode = 'family',
    changeMode,
    selectPeer,
    changeSurface,
    openDeepLogs,
    emptyLocal = false,
    onImport,
    onCompanion,
  }: {
    snapshotModel: SnapshotModel
    model: TreeModel
    owner: Account
    coverage: Snapshot['coverage']
    selected?: string
    surface: SourceFilter
    mode?: SnapshotMode
    changeMode: (next: SnapshotMode) => void
    selectPeer: (id: string) => void
    changeSurface: (value: SourceFilter) => void
    openDeepLogs: () => void
    emptyLocal?: boolean
    onImport?: () => void
    onCompanion?: () => void
  } = $props()

  const filters = ['all', 'forYou', 'following', 'list'] as const
  let hasTimelineData = $derived(model.branches.timeline.length > 0 || coverage.browser !== 'unknown')

  function emptyHint(id: 'core' | 'focus' | 'timeline' | 'recent') {
    if (id === 'timeline' && coverage.browser === 'unknown') return t('noBrowserSource')
    if (id === 'timeline' && surface !== 'all') return t('emptyTimelineFiltered', { surface: t(surface) })
    if (id === 'core' && coverage.replies === 'unknown' && coverage.follows === 'unknown') return t('noRepliesSource')
    return t(semanticMeta[id].empty)
  }
</script>

{#snippet slotCard(slot: SnapshotSlot, tint: string, ink: string, roleBadge?: string, hero = false)}
  <button
    class="person-card"
    class:hero
    class:chosen={selected === slot.peer.account.id}
    aria-pressed={selected === slot.peer.account.id}
    style={`--slot-tint:${tint};--slot-ink:${ink}`}
    onclick={() => selectPeer(slot.peer.account.id)}
  >
    {#if roleBadge}<span class="role-badge">{roleBadge}</span>{/if}
    <span class="person-top">
      <Avatar account={slot.peer.account} size={hero ? 46 : 38} />
      <span class="person-copy">
        <strong title={slot.peer.account.name}>{slot.peer.account.name}</strong>
        <small title={displayHandle(slot.peer.account)}>{displayHandle(slot.peer.account)}</small>
      </span>
    </span>
    <span class="reason"><span class="reason-dot"></span>{slot.reason}</span>
  </button>
{/snippet}

<section class="panel graph-panel" aria-labelledby="snapshot-graph-title">
  <div class="graph-toolbar">
    <div>
      <h2 id="snapshot-graph-title">{t('navSnapshot')}</h2>
      <p>{t('graphHint')}</p>
    </div>
    <div class="graph-actions">
      <div class="mode-switch" role="group" aria-label={t('navSnapshot')}>
        <button class:current={mode === 'family'} aria-pressed={mode === 'family'} onclick={() => changeMode('family')}>
          <TreePine size={14} aria-hidden="true" />{t('modeFamily')}
        </button>
        <button class:current={mode === 'semantic'} aria-pressed={mode === 'semantic'} onclick={() => changeMode('semantic')}>
          <GitBranch size={14} aria-hidden="true" />{t('modeSemantic')}
        </button>
      </div>
      {#if hasTimelineData}
        <label class="graph-filter">
          <span class="sr-only">{t('sourceFilter')}</span>
          <select name="snapshot-surface" value={surface} onchange={(event) => changeSurface(event.currentTarget.value as SourceFilter)}>
            {#each filters as filter}<option value={filter}>{t(filter)}</option>{/each}
          </select>
          <ChevronDown size={13} aria-hidden="true" />
        </label>
      {/if}
    </div>
  </div>

  <div class="tree-canvas">
    {#if mode === 'semantic'}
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

      <div class="semantic-branches">
        {#each snapshotModel.semantic as branch (branch.id)}
          {@const meta = semanticMeta[branch.id]}
          <section class="branch" style={`--branch-tint:${meta.tint};--branch-ink:${meta.ink}`} aria-label={t(meta.title)}>
            <div class="branch-heading">
              <span class="branch-symbol"><meta.Icon size={16} strokeWidth={1.85} aria-hidden="true" /></span>
              <div><h3>{t(meta.title)}</h3><p>{t(meta.hint)}</p></div>
              <span class="tally mono-number">{branch.items.length}</span>
            </div>
            <div class="branch-items">
              {#each branch.items as slot (slot.peer.account.id)}
                {@render slotCard(slot, meta.tint, meta.ink)}
              {:else}
                <div class="empty">{emptyHint(branch.id)}</div>
              {/each}
            </div>
          </section>
        {/each}
      </div>
    {:else}
      <div class="family-tree" aria-label={t('modeFamily')}>
        {#if snapshotModel.family.mentors.length}
          <div class="family-tier">
            <div class="tier-label" style={`--tier-tint:${familyRoleMeta.mentors.tint};--tier-ink:${familyRoleMeta.mentors.ink}`}>
              <strong>{t(familyRoleMeta.mentors.title)}</strong>
              <span>{t(familyRoleMeta.mentors.hint)}</span>
            </div>
            <div class="tier-cards two">
              {#each snapshotModel.family.mentors as slot (slot.peer.account.id)}
                {@render slotCard(slot, familyRoleMeta.mentors.tint, familyRoleMeta.mentors.ink, undefined, true)}
              {/each}
            </div>
          </div>
          <div class="family-stem" aria-hidden="true"></div>
        {/if}

        <div class="family-core-row">
          <div class="owner-node family-owner">
            <Avatar account={owner} size={54} primary />
            <div class="owner-copy">
              <span class="owner-label">{t('owner')}</span>
              <strong>{owner.handle || owner.platformId ? owner.name : t('ownerEmpty')}</strong>
              <small>{displayHandle(owner) || t('ownerUnset')}</small>
            </div>
          </div>
          {#if snapshotModel.family.partner}
            <div class="partner-bridge" aria-hidden="true"><span></span></div>
            <div class="partner-slot">
              {@render slotCard(
                snapshotModel.family.partner,
                familyRoleMeta.partner.tint,
                familyRoleMeta.partner.ink,
                t(familyRoleMeta.partner.title),
                true,
              )}
            </div>
          {/if}
        </div>

        {#if emptyLocal}
          <div class="empty-local-guide">
            <strong>{t('emptyLocalGuideTitle')}</strong>
            <p>{t('emptyLocalGuideDesc')}</p>
            <div class="guide-actions">
              {#if onImport}
                <button class="button primary" onclick={onImport}><FileUp size={15} aria-hidden="true" />{t('imported')}</button>
              {/if}
              {#if onCompanion}
                <button class="button" onclick={onCompanion}><ShieldCheck size={15} aria-hidden="true" />{t('webCompanionAction')}</button>
              {/if}
            </div>
          </div>
        {/if}

        {#if snapshotModel.family.siblings.length}
          <div class="family-stem" aria-hidden="true"></div>
          <div class="family-tier">
            <div class="tier-label" style={`--tier-tint:${familyRoleMeta.siblings.tint};--tier-ink:${familyRoleMeta.siblings.ink}`}>
              <strong>{t(familyRoleMeta.siblings.title)}</strong>
              <span>{t(familyRoleMeta.siblings.hint)}</span>
            </div>
            <div class="tier-cards two">
              {#each snapshotModel.family.siblings as slot (slot.peer.account.id)}
                {@render slotCard(slot, familyRoleMeta.siblings.tint, familyRoleMeta.siblings.ink, undefined, true)}
              {/each}
            </div>
          </div>
        {/if}

        {#if snapshotModel.family.proteges.length}
          <div class="family-stem" aria-hidden="true"></div>
          <div class="family-tier">
            <div class="tier-label" style={`--tier-tint:${familyRoleMeta.proteges.tint};--tier-ink:${familyRoleMeta.proteges.ink}`}>
              <strong>{t(familyRoleMeta.proteges.title)}</strong>
              <span>{t(familyRoleMeta.proteges.hint)}</span>
            </div>
            <div class="tier-cards three">
              {#each snapshotModel.family.proteges as slot (slot.peer.account.id)}
                {@render slotCard(slot, familyRoleMeta.proteges.tint, familyRoleMeta.proteges.ink, undefined, true)}
              {/each}
            </div>
          </div>
        {/if}
      </div>
    {/if}

    {#if snapshotModel.circles.length}
      <div class="circles-strip" aria-label={t('circlesHeading')}>
        <div class="circles-title"><Network size={14} aria-hidden="true" />{t('circlesHeading')}</div>
        <div class="circles-grid">
          {#each snapshotModel.circles as circle (circle.id)}
            <div class="circle-card">
              <button class="circle-anchor" onclick={() => selectPeer(circle.anchor.account.id)}>
                {t('circleAnchorTitle', { name: circle.anchor.account.name })}
              </button>
              <div class="circle-members">
                {#each circle.members as member (member.account.id)}
                  <button class="circle-pill" onclick={() => selectPeer(member.account.id)}>{member.account.name}</button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </div>

  <div class="graph-footer">
    <span class="footer-note">
      {#if mode === 'family'}{t('familyFootnote')}{:else}{t('semanticFootnote')}{/if}
      {#if snapshotModel.excludedCount > 0}
        <span>{t('excludedNotice', { count: snapshotModel.excludedCount })}</span>
      {/if}
    </span>
    {#if model.people.length > 0}
      <button class="deep-link" onclick={openDeepLogs}>
        {t('navLogs')} ({model.people.length}) <ArrowRight size={13} aria-hidden="true" />
      </button>
    {/if}
  </div>
</section>

<style>
  .graph-panel { min-width: 0; overflow: hidden; }
  .graph-toolbar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; padding: 14px 18px; }
  h2 { color: var(--strong); font-size: var(--fs-lg); font-weight: 720; letter-spacing: -.015em; }
  .graph-toolbar p { font-size: var(--fs-xs); color: var(--muted); margin-top: 2px; }
  .graph-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .mode-switch { display: inline-flex; padding: 3px; border: 1px solid var(--border); border-radius: var(--radius-btn); background: var(--surface-subtle); gap: 2px; }
  .mode-switch button {
    display: inline-flex; align-items: center; gap: 5px; border: 0; background: transparent; border-radius: calc(var(--radius-btn) - 2px);
    padding: 6px 11px; font-size: var(--fs-sm); font-weight: 640; color: var(--muted);
  }
  .mode-switch button.current { background: var(--paper); color: var(--strong); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06); }
  .graph-filter { position: relative; }
  .graph-filter select {
    appearance: none; cursor: pointer; min-height: 34px; padding: 0 28px 0 11px;
    border: 1px solid var(--border); border-radius: var(--radius-btn); color: var(--ink); background: var(--paper); font-size: var(--fs-xs); font-weight: 620;
  }
  .graph-filter :global(svg) { position: absolute; right: 9px; top: 10px; color: var(--muted); pointer-events: none; }

  .tree-canvas {
    border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); padding: 20px 18px 18px;
    background-image: radial-gradient(var(--canvas-dot) .95px, transparent .95px), var(--canvas-glow);
    background-size: 18px 18px, 100% 100%; background-color: var(--canvas-bg);
  }
  .owner-stage { display: flex; justify-content: center; padding-bottom: 34px; }
  .owner-node {
    display: flex; align-items: center; gap: 12px; position: relative; z-index: 1;
    min-width: 220px; padding: 11px 16px 11px 12px;
    background: var(--owner-bg); border: 1.5px solid var(--owner-border);
    border-radius: var(--radius-card); box-shadow: var(--shadow);
  }
  .owner-stage .owner-node::after { content: ''; position: absolute; top: 100%; left: 50%; height: 17px; border-left: 1.5px solid var(--line); }
  .owner-copy { display: grid; gap: 2px; min-width: 0; }
  .owner-copy strong { color: var(--strong); font-size: var(--fs-md); font-weight: 720; max-width: 210px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .owner-label { font-size: 11px; font-weight: 680; color: var(--owner-label); }
  .owner-copy small { color: var(--muted); font-size: var(--fs-xs); }

  .semantic-branches { --gap: 12px; position: relative; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: start; gap: var(--gap); }
  .semantic-branches::before { content: ''; left: calc((100% - 3 * var(--gap)) / 8); right: calc((100% - 3 * var(--gap)) / 8); top: -17px; position: absolute; border-top: 1.5px solid var(--line); }
  .branch { min-width: 0; position: relative; }
  .branch::before { content: ''; position: absolute; left: 50%; top: -17px; height: 17px; border-left: 1.5px solid var(--line); }
  .branch-heading { display: flex; align-items: center; border-radius: var(--radius-card); padding: 9px 10px; gap: 8px; min-height: 54px; background: var(--branch-tint); color: var(--branch-ink); }
  .branch-symbol { display: grid; place-items: center; flex: 0 0 28px; height: 28px; border-radius: 7px; background: rgba(255, 255, 255, 0.78); }
  .branch-heading h3 { font-size: 13.5px; font-weight: 720; color: inherit; white-space: nowrap; }
  .branch-heading p { font-size: 11.5px; margin-top: 1px; opacity: .88; line-height: 1.3; }
  .tally { margin-left: auto; font-size: var(--fs-xs); font-weight: 740; border-radius: 6px; padding: 2px 7px; background: rgba(255, 255, 255, 0.8); }
  .branch-items { display: grid; gap: 9px; margin-top: 9px; }

  .person-card {
    display: grid; width: 100%; min-width: 0; text-align: left; gap: 8px; padding: 10px 11px;
    border: 1px solid var(--border); background: var(--paper); border-radius: var(--radius-card); box-shadow: var(--shadow);
    transition: border-color .14s, background-color .14s, transform .14s;
  }
  .person-card:hover { border-color: var(--border-strong); background: var(--paper); }
  .person-card.chosen { border-color: var(--selected-border); box-shadow: 0 0 0 1.5px var(--selected-border); background: var(--selected-bg); }
  .role-badge { justify-self: start; font-size: 11px; font-weight: 680; padding: 2px 8px; border-radius: 99px; background: var(--slot-tint); color: var(--slot-ink); }
  .person-top { display: flex; align-items: center; min-width: 0; gap: 9px; }
  .person-copy { display: grid; gap: 1px; min-width: 0; flex: 1; }
  .person-copy strong, .person-copy small, .reason { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .person-copy strong { font-size: var(--fs-base); font-weight: 700; color: var(--strong); }
  .person-copy small { font-size: var(--fs-xs); color: var(--muted); }
  .reason { display: block; justify-self: start; max-width: 100%; border-radius: 6px; padding: 3px 7px; font-size: var(--fs-xs); font-weight: 640; background: var(--slot-tint); color: var(--slot-ink); }
  .reason-dot { display: inline-block; width: 5px; height: 5px; margin-right: 5px; vertical-align: .1em; border-radius: 50%; background: currentColor; }
  .empty { display: flex; align-items: center; justify-content: center; min-height: 74px; padding: 12px; text-align: center; color: var(--muted); font-size: var(--fs-xs); background: rgba(255, 255, 255, 0.78); border: 1px dashed var(--border-strong); border-radius: var(--radius-card); }

  /* Family Tree Mode (Hero Enlarged Layout) */
  .family-tree { display: grid; width: 100%; min-width: 0; justify-items: center; gap: 0; max-width: 960px; margin: 0 auto; padding: 6px 2px 10px; }
  .family-tier { width: 100%; min-width: 0; display: grid; justify-items: center; gap: 10px; }
  .tier-label { display: inline-flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px; max-width: 100%; padding: 5px 14px; border-radius: 99px; background: var(--tier-tint); color: var(--tier-ink); font-size: 12.5px; }
  .tier-label strong { font-weight: 720; }
  .tier-label span { opacity: .88; font-size: 12px; }
  .tier-cards { display: grid; gap: 14px; width: 100%; max-width: 760px; justify-content: center; }
  .tier-cards.two { grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 340px)); }
  .tier-cards.three { grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 286px)); max-width: 910px; }
  .family-stem { width: 2px; height: 26px; background: var(--line); margin: 6px 0; border-radius: 99px; }
  .family-core-row { display: flex; flex-wrap: wrap; align-items: stretch; justify-content: center; gap: 0; width: 100%; min-width: 0; }
  .owner-node.family-owner { width: min(326px, 100%); min-width: 0; padding: 14px 18px 14px 14px; gap: 14px; }
  .owner-node.family-owner .owner-copy strong { font-size: var(--fs-lg); max-width: 220px; }
  .owner-node.family-owner .owner-copy small { font-size: var(--fs-sm); }
  .owner-node.family-owner .owner-label { font-size: 11.5px; }
  .partner-bridge { display: flex; align-items: center; width: 42px; justify-content: center; }
  .partner-bridge span { display: block; width: 100%; height: 2.5px; background: var(--partner-line); border-radius: 99px; }
  .partner-slot { width: min(326px, 100%); min-width: 0; display: flex; }

  .person-card.hero { padding: 13px 15px; gap: 10px; }
  .person-card.hero .role-badge { font-size: 11.5px; padding: 3px 9px; }
  .person-card.hero .person-top { gap: 12px; }
  .person-card.hero .person-copy strong { font-size: 15.5px; font-weight: 720; }
  .person-card.hero .person-copy small { font-size: 12.5px; }
  .person-card.hero .reason { font-size: 12.5px; padding: 4px 9px; }

  .empty-local-guide {
    margin-top: 16px; max-width: 480px; width: 100%; padding: 18px 20px; text-align: center;
    border-radius: var(--radius-card); background: var(--paper); border: 1px dashed var(--border-strong);
    display: grid; gap: 8px; justify-items: center;
  }
  .empty-local-guide strong { font-size: var(--fs-md); color: var(--strong); }
  .empty-local-guide p { font-size: var(--fs-xs); color: var(--muted); line-height: 1.55; }
  .guide-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 4px; }

  .circles-strip { margin-top: 18px; padding-top: 14px; border-top: 1px dashed var(--border-strong); display: grid; gap: 8px; }
  .circles-title { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-sm); font-weight: 680; color: var(--muted); }
  .circles-grid { display: flex; flex-wrap: wrap; gap: 8px; }
  .circle-card { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 7px 11px; border-radius: var(--radius-btn); background: var(--paper); border: 1px solid var(--border); font-size: var(--fs-xs); }
  .circle-anchor { border: 0; background: transparent; padding: 0; font-weight: 700; color: var(--strong); }
  .circle-anchor:hover { text-decoration: underline; }
  .circle-members { display: flex; flex-wrap: wrap; gap: 5px; }
  .circle-pill { border: 1px solid var(--border); background: var(--surface-subtle); border-radius: 99px; padding: 2px 9px; font-size: var(--fs-xs); color: var(--ink); }
  .circle-pill:hover { border-color: var(--border-strong); background: var(--surface-hover); }

  .graph-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 11px 18px; font-size: var(--fs-xs); color: var(--muted); }
  .footer-note { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .deep-link { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--border); background: var(--surface-subtle); color: var(--strong); padding: 5px 11px; border-radius: var(--radius-btn); font-size: var(--fs-xs); font-weight: 650; }
  .deep-link:hover { background: var(--surface-hover); border-color: var(--border-strong); }

  @media (max-width: 1024px) {
    .semantic-branches { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .semantic-branches::before, .branch::before { display: none; }
    .owner-stage { justify-content: flex-start; padding-bottom: 14px; }
    .owner-stage .owner-node::after { display: none; }
    .tier-cards.three { grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); }
  }
  @media (max-width: 680px) {
    .graph-toolbar { padding-inline: 14px; }
    .tree-canvas { padding: 14px 12px; }
    .semantic-branches { grid-template-columns: minmax(0, 1fr); }
    .tier-cards.two, .tier-cards.three { grid-template-columns: minmax(0, 1fr); max-width: 100%; }
    .family-core-row { flex-direction: column; align-items: center; gap: 6px; }
    .owner-node.family-owner, .partner-slot { width: 100%; min-width: 0; }
    .partner-bridge { width: 2.5px; height: 20px; }
    .partner-bridge span { width: 2.5px; height: 100%; }
  }
</style>
