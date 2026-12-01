<script lang="ts">
  import type { Account } from '../model/types'

  let { account, size = 38, primary = false }: { account: Account; size?: number; primary?: boolean } = $props()
  // Blush-Sky harmonious avatar fallback chips (zero purple/indigo)
  const palettes = [
    ['#FFD9E7', '#FFF0F6', '#B3365F'],
    ['#D4EBFF', '#EAF5FF', '#125EA3'],
    ['#D0EFF1', '#E8F8F9', '#0D6E76'],
    ['#FCE3C5', '#FFF5E8', '#9E5610'],
    ['#EAE2DC', '#F6F1EE', '#5A4942'],
    ['#E4EAF0', '#F2F6FA', '#334E68'],
  ] as const

  let failedUrl = $state<string | undefined>()
  let color = $derived(primary ? ['#D4EBFF', '#EBF5FF', '#0C5F9E'] : palettes[
    Array.from(account.id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % palettes.length
  ] ?? palettes[0])
  let initial = $derived(Array.from(account.name.trim())[0]?.toLocaleUpperCase() || 'X')
  let showPhoto = $derived(Boolean(account.avatarUrl && failedUrl !== account.avatarUrl))
</script>

<span class="avatar" class:has-photo={showPhoto} aria-hidden="true"
  style={`--size:${size}px;--avatar-a:${color[0]};--avatar-b:${color[1]};--avatar-ink:${color[2]}`}>
  <span>{initial}</span>
  {#if showPhoto}
    <img src={account.avatarUrl} alt="" loading="lazy" referrerpolicy="no-referrer"
      onerror={() => { failedUrl = account.avatarUrl }} />
  {/if}
</span>

<style>
  .avatar {
    width: var(--size);
    height: var(--size);
    flex: 0 0 var(--size);
    display: inline-grid;
    place-items: center;
    position: relative;
    overflow: hidden;
    border-radius: 50%;
    isolation: isolate;
    background: var(--avatar-b);
    color: var(--avatar-ink);
    font-size: calc(var(--size) * 0.41);
    font-weight: 720;
    line-height: 1;
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.06);
  }
  .avatar.has-photo { background: var(--surface-subtle); }
  .avatar img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
</style>
