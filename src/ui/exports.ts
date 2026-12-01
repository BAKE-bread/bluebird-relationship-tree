import { timeZone } from '../model/dates'
import { buildSnapshotModel } from '../model/snapshot'
import type { SnapshotMode, SnapshotModel, SnapshotSlot } from '../model/snapshot'
import { branchIds, buildTree } from '../model/tree'
import type { BranchId, PeerEvidence, SourceFilter, TreeModel } from '../model/tree'
import type { Account, Period, Snapshot } from '../model/types'
import { shortDate, t } from './i18n'
import { branchMeta, branchReason, displayHandle, exportPalettes, familyRoleMeta, semanticMeta } from './presentation'
import type { ThemeId } from './presentation'

function download(blob: Blob, name: string): void {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 15_000)
}

export function exportSnapshot(snapshot: Snapshot, sample = false): void {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json;charset=utf-8' })
  download(blob, sample ? 'x-tree-example.json' : `x-tree-${snapshot.owner.handle || 'backup'}.json`)
}

export async function saveSnapshotToDisk(snapshot: Snapshot): Promise<'picked' | 'downloaded' | 'cancelled'> {
  const filename = `x-tree-${snapshot.owner.handle || 'backup'}-${new Date().toISOString().slice(0, 10)}.json`
  const text = JSON.stringify(snapshot, null, 2)
  const picker = (window as Window & {
    showSaveFilePicker?: (opts?: { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<{
      createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>
    }>
  }).showSaveFilePicker

  if (typeof picker === 'function') {
    try {
      const handle = await picker({
        suggestedName: filename,
        types: [{ description: 'X 关系树 JSON 备份', accept: { 'application/json': ['.json'] } }],
      })
      const writable = await handle.createWritable()
      await writable.write(text)
      await writable.close()
      return 'picked'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
    }
  }
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
  download(blob, filename)
  return 'downloaded'
}

function loadAvatarImage(url: string | undefined): Promise<HTMLImageElement | undefined> {
  if (!url) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    const timer = window.setTimeout(() => resolve(undefined), 1200)
    img.onload = () => { window.clearTimeout(timer); resolve(img) }
    img.onerror = () => { window.clearTimeout(timer); resolve(undefined) }
    img.src = url
  })
}

function sanitizePublicSnapshot(snapshot: Snapshot): Snapshot {
  return {
    ...snapshot,
    lists: snapshot.lists.filter((list) => list.origin === 'x-owned' || list.origin === 'x-subscribed'),
    events: snapshot.events.filter((event) =>
      event.type !== 'visit' && event.type !== 'impression' && event.type !== 'open' && event.type !== 'bookmark',
    ),
    coverage: { ...snapshot.coverage, browser: 'unknown' },
  }
}

export async function exportImage(
  snapshot: Snapshot,
  model: TreeModel,
  includePrivate: boolean,
  snapshotModel?: SnapshotModel,
  snapshotMode?: SnapshotMode,
  theme: ThemeId = 'blush',
  period: Period = 30,
  surface: SourceFilter = 'all',
  asOf?: string,
): Promise<void> {
  const pal = exportPalettes[theme]
  const effectiveSnapshot = includePrivate ? snapshot : sanitizePublicSnapshot(snapshot)
  const effectiveModel = includePrivate
    ? model
    : buildTree(effectiveSnapshot, period, surface, asOf || snapshot.asOf, timeZone())
  const effectiveSnapModel = snapshotMode
    ? (includePrivate && snapshotModel ? snapshotModel : buildSnapshotModel(effectiveModel, asOf || snapshot.asOf))
    : undefined

  const useFamily = Boolean(effectiveSnapModel && snapshotMode === 'family')
  const useSemantic = Boolean(effectiveSnapModel && snapshotMode === 'semantic')
  const branches: BranchId[] = includePrivate ? [...branchIds] : ['replies', 'connections']

  const accountsToLoad: Account[] = [snapshot.owner]
  if (useFamily && effectiveSnapModel) {
    for (const s of [
      ...(effectiveSnapModel.family.partner ? [effectiveSnapModel.family.partner] : []),
      ...effectiveSnapModel.family.mentors,
      ...effectiveSnapModel.family.siblings,
      ...effectiveSnapModel.family.proteges,
    ]) accountsToLoad.push(s.peer.account)
  } else if (useSemantic && effectiveSnapModel) {
    for (const branch of effectiveSnapModel.semantic) {
      for (const s of branch.items) accountsToLoad.push(s.peer.account)
    }
  } else {
    for (const b of branches) {
      for (const peer of effectiveModel.branches[b].slice(0, 6)) accountsToLoad.push(peer.account)
    }
  }

  const uniqueUrls = [...new Set(accountsToLoad.map((a) => a.avatarUrl).filter(Boolean))] as string[]
  const loadedEntries = await Promise.all(uniqueUrls.map(async (url) => [url, await loadAvatarImage(url)] as const))
  const images = new Map<string, HTMLImageElement>(
    loadedEntries.flatMap(([url, img]) => img ? [[url, img]] : []),
  )

  const hasTruncatedBranch = !useFamily && !useSemantic && branches.some((b) => effectiveModel.branches[b].length > 6)
  const rows = useSemantic
    ? Math.max(1, ...effectiveSnapModel!.semantic.map((b) => b.items.length))
    : Math.max(1, ...branches.map((branch) => Math.min(effectiveModel.branches[branch].length, 6)))

  let familyHeight = 360
  if (useFamily && effectiveSnapModel) {
    const tierCount = 1
      + (effectiveSnapModel.family.mentors.length ? 1 : 0)
      + (effectiveSnapModel.family.siblings.length ? 1 : 0)
      + (effectiveSnapModel.family.proteges.length ? 1 : 0)
    familyHeight = 140 + tierCount * 92 + Math.max(0, tierCount - 1) * 52 + 64
  }

  const width = useFamily ? 1120 : useSemantic ? 1160 : includePrivate ? 1280 : 880
  const height = useFamily ? familyHeight : 284 + rows * 88 + (hasTruncatedBranch ? 28 : 0) + 44
  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)

  const fit = (value: string, max: number) => {
    let text = value
    while (text.length > 1 && ctx.measureText(text).width > max) text = text.slice(0, -1)
    return text === value ? value : text.slice(0, -1) + '…'
  }
  const panel = (x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string, lineWidth = 1) => {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fillStyle = fill
    ctx.fill()
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke() }
  }
  const text = (value: string, x: number, y: number, weight: number, size: number, color: string, max: number) => {
    ctx.fillStyle = color
    ctx.font = `${weight} ${size}px 'PingFang SC', 'Microsoft YaHei UI', sans-serif`
    ctx.textBaseline = 'middle'
    ctx.fillText(fit(value, max), x, y)
  }
  const drawAvatar = (account: Account, cx: number, cy: number, radius: number, fallbackBg: string, fallbackInk: string) => {
    const img = account.avatarUrl ? images.get(account.avatarUrl) : undefined
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, radius, 0, Math.PI * 2)
    ctx.closePath()
    if (img) {
      ctx.clip()
      ctx.drawImage(img, cx - radius, cy - radius, radius * 2, radius * 2)
    } else {
      ctx.fillStyle = fallbackBg
      ctx.fill()
      ctx.fillStyle = fallbackInk
      ctx.font = `700 ${Math.round(radius * 0.9)}px 'PingFang SC', 'Microsoft YaHei UI', sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(Array.from(account.name.trim())[0]?.toLocaleUpperCase() || 'X', cx, cy + 0.5)
    }
    ctx.restore()
  }

  const drawOwnerCard = (x: number, y: number, w: number, h: number, hero = false) => {
    panel(x, y, w, h, theme === 'swiss' ? 8 : 11, pal.ownerBg, pal.ownerBorder, 1.5)
    const r = hero ? 25 : 21
    const avX = x + (hero ? 42 : 35)
    const avY = y + h / 2
    drawAvatar(snapshot.owner, avX, avY, r, pal.ownerAvatarBg, pal.ownerAvatarInk)
    const tx = avX + r + 14
    const maxW = w - (tx - x) - 14
    const ownerTitle = snapshot.owner.handle || snapshot.owner.platformId ? snapshot.owner.name : t('ownerEmpty')
    const ownerSub = displayHandle(snapshot.owner) || t('ownerUnset')
    text(t('owner'), tx, y + (hero ? 24 : 19), 680, hero ? 11.5 : 10.5, pal.ownerAvatarInk, maxW)
    text(ownerTitle, tx, y + (hero ? 46 : 38), 760, hero ? 18 : 16, pal.strong, maxW)
    text(ownerSub, tx, y + (hero ? 69 : 57), 540, hero ? 13 : 12, pal.muted, maxW)
  }

  const cleanShareReason = (raw: string) => raw.replace(/\s*·\s*默默关注$/, '')

  const drawSlotCard = (slot: SnapshotSlot, x: number, y: number, w: number, tone: { tint: string; ink: string }, badge?: string, hero = false) => {
    const h = hero ? 92 : 76
    panel(x, y, w, h, theme === 'swiss' ? 8 : 11, pal.card, pal.cardBorder)
    const cleanReason = cleanShareReason(slot.reason)
    if (hero) {
      drawAvatar(slot.peer.account, x + 34, y + 34, 21, tone.tint, tone.ink)
      text(slot.peer.account.name, x + 65, y + 25, 720, 16, pal.strong, w - 78)
      text(displayHandle(slot.peer.account), x + 65, y + 46, 520, 12.5, pal.muted, w - 78)
      const reasonText = badge ? `${badge} · ${cleanReason}` : cleanReason
      text(reasonText, x + 14, y + 73, 660, 12.5, tone.ink, w - 28)
    } else {
      drawAvatar(slot.peer.account, x + 28, y + 28, 17, tone.tint, tone.ink)
      text(slot.peer.account.name, x + 53, y + 21, 700, 14, pal.strong, w - 65)
      text(displayHandle(slot.peer.account), x + 53, y + 39, 500, 12, pal.muted, w - 65)
      const reasonText = badge ? `${badge} · ${cleanReason}` : cleanReason
      text(reasonText, x + 12, y + 61, 650, 12, tone.ink, w - 24)
    }
  }

  const background = ctx.createLinearGradient(0, 0, 0, height)
  background.addColorStop(0, pal.bgTop)
  background.addColorStop(1, pal.bgBottom)
  ctx.fillStyle = background
  ctx.fillRect(0, 0, width, height)
  panel(24, 24, width - 48, height - 48, theme === 'swiss' ? 10 : 14, pal.card, pal.cardBorder)

  text(t('brand'), 48, 58, 760, 22, pal.strong, 340)
  text(`${shortDate(effectiveModel.range.from)} – ${shortDate(effectiveModel.range.to)}`, 48, 86, 550, 13, pal.muted, 340)

  const summary = `${t('accounts')} ${effectiveModel.people.length} · ${t('activeDays')} ${effectiveModel.activeDays}`
  ctx.font = `650 12px 'PingFang SC', 'Microsoft YaHei UI', sans-serif`
  const summaryWidth = Math.min(260, ctx.measureText(summary).width + 24)
  panel(width - 48 - summaryWidth, 48, summaryWidth, 30, 99, pal.summaryBg, pal.summaryBorder)
  text(summary, width - 48 - summaryWidth + 12, 63, 650, 12, pal.summaryInk, summaryWidth - 24)

  if (useFamily && effectiveSnapModel) {
    const fam = effectiveSnapModel.family
    type TierLayout = { kind: 'mentors' | 'core' | 'siblings' | 'proteges'; y: number; h: number; centers: number[] }
    const tiers: TierLayout[] = []
    let cursorY = 136
    const cardH = 92
    const gapY = 52

    if (fam.mentors.length) {
      const cardW = 304
      const centers = fam.mentors.map((_, i) =>
        fam.mentors.length === 2 ? width / 2 - cardW / 2 - 22 + i * (cardW + 44) : width / 2,
      )
      tiers.push({ kind: 'mentors', y: cursorY, h: cardH, centers })
      cursorY += cardH + gapY
    }

    tiers.push({ kind: 'core', y: cursorY, h: cardH, centers: [width / 2] })
    cursorY += cardH + gapY

    if (fam.siblings.length) {
      const cardW = 304
      const centers = fam.siblings.map((_, i) =>
        fam.siblings.length === 2 ? width / 2 - cardW / 2 - 22 + i * (cardW + 44) : width / 2,
      )
      tiers.push({ kind: 'siblings', y: cursorY, h: cardH, centers })
      cursorY += cardH + gapY
    }

    if (fam.proteges.length) {
      const cardW = 294
      const totalW = fam.proteges.length * cardW + Math.max(0, fam.proteges.length - 1) * 20
      const centers = fam.proteges.map((_, i) => (width - totalW) / 2 + i * (cardW + 20) + cardW / 2)
      tiers.push({ kind: 'proteges', y: cursorY, h: cardH, centers })
    }

    // Draw clean structural connectors between adjacent tiers (zero floating cards, zero skewer overhang)
    ctx.strokeStyle = pal.line
    ctx.lineWidth = 1.75
    for (let i = 0; i < tiers.length - 1; i++) {
      const upper = tiers[i]!
      const lower = tiers[i + 1]!
      const y1 = upper.kind === 'core' && fam.partner ? upper.y + upper.h / 2 : upper.y + upper.h
      const y2 = lower.kind === 'core' && fam.partner ? lower.y + lower.h / 2 : lower.y
      const midY = (upper.y + upper.h + lower.y) / 2

      ctx.beginPath()
      if (upper.centers.length > 1) {
        for (const cx of upper.centers) {
          ctx.moveTo(cx, upper.y + upper.h)
          ctx.lineTo(cx, midY)
        }
        ctx.moveTo(upper.centers[0]!, midY)
        ctx.lineTo(upper.centers[upper.centers.length - 1]!, midY)
      } else {
        ctx.moveTo(width / 2, y1)
        ctx.lineTo(width / 2, midY)
      }

      if (lower.centers.length > 1) {
        ctx.moveTo(width / 2, midY)
        ctx.moveTo(lower.centers[0]!, midY)
        ctx.lineTo(lower.centers[lower.centers.length - 1]!, midY)
        for (const cx of lower.centers) {
          ctx.moveTo(cx, midY)
          ctx.lineTo(cx, lower.y)
        }
      } else {
        ctx.moveTo(width / 2, midY)
        ctx.lineTo(width / 2, y2)
      }
      ctx.stroke()
    }

    // Draw cards for each tier
    for (const tier of tiers) {
      if (tier.kind === 'mentors') {
        const cardW = 304
        fam.mentors.forEach((slot, idx) => {
          drawSlotCard(slot, tier.centers[idx]! - cardW / 2, tier.y, cardW, pal.tones[familyRoleMeta.mentors.tone], t(familyRoleMeta.mentors.title), true)
        })
      } else if (tier.kind === 'core') {
        const ownerW = 308
        const ownerX = fam.partner ? width / 2 - ownerW - 26 : width / 2 - ownerW / 2
        if (fam.partner) {
          ctx.strokeStyle = pal.partnerLine
          ctx.lineWidth = 2.5
          ctx.beginPath()
          ctx.moveTo(ownerX + ownerW, tier.y + cardH / 2)
          ctx.lineTo(width / 2 + 26, tier.y + cardH / 2)
          ctx.stroke()
          drawSlotCard(fam.partner, width / 2 + 26, tier.y, ownerW, pal.tones[familyRoleMeta.partner.tone], t(familyRoleMeta.partner.title), true)
        }
        drawOwnerCard(ownerX, tier.y, ownerW, cardH, true)
      } else if (tier.kind === 'siblings') {
        const cardW = 304
        fam.siblings.forEach((slot, idx) => {
          drawSlotCard(slot, tier.centers[idx]! - cardW / 2, tier.y, cardW, pal.tones[familyRoleMeta.siblings.tone], t(familyRoleMeta.siblings.title), true)
        })
      } else if (tier.kind === 'proteges') {
        const cardW = 294
        fam.proteges.forEach((slot, idx) => {
          drawSlotCard(slot, tier.centers[idx]! - cardW / 2, tier.y, cardW, pal.tones[familyRoleMeta.proteges.tone], t(familyRoleMeta.proteges.title), true)
        })
      }
    }
  } else if (useSemantic && effectiveSnapModel) {
    const gap = 14
    const cols = effectiveSnapModel.semantic
    const col = (width - 96 - gap * (cols.length - 1)) / cols.length
    const center = (index: number) => 48 + index * (col + gap) + col / 2
    ctx.strokeStyle = pal.line
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(width / 2, 188)
    ctx.lineTo(width / 2, 211)
    ctx.moveTo(center(0), 211)
    ctx.lineTo(center(cols.length - 1), 211)
    for (const index of cols.keys()) { ctx.moveTo(center(index), 211); ctx.lineTo(center(index), 233) }
    ctx.stroke()

    drawOwnerCard(width / 2 - 135, 114, 270, 74, false)

    for (const [index, branch] of cols.entries()) {
      const x = 48 + index * (col + gap)
      const meta = semanticMeta[branch.id]
      const tone = pal.tones[meta.tone]
      panel(x, 233, col, 38, theme === 'swiss' ? 6 : 8, tone.tint)
      text(`${t(meta.title)} (${branch.items.length})`, x + 12, 252, 700, 14, tone.ink, col - 24)
      if (!branch.items.length) text(t(meta.empty), x + 12, 305, 500, 12, pal.muted, col - 24)
      for (const [offset, slot] of branch.items.entries()) {
        drawSlotCard(slot, x, 281 + offset * 84, col, tone)
      }
    }
  } else {
    const gap = 14
    const col = (width - 96 - gap * (branches.length - 1)) / branches.length
    const center = (index: number) => 48 + index * (col + gap) + col / 2
    ctx.strokeStyle = pal.line
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(width / 2, 188)
    ctx.lineTo(width / 2, 211)
    ctx.moveTo(center(0), 211)
    ctx.lineTo(center(branches.length - 1), 211)
    for (const index of branches.keys()) { ctx.moveTo(center(index), 211); ctx.lineTo(center(index), 233) }
    ctx.stroke()

    drawOwnerCard(width / 2 - 135, 114, 270, 74, false)

    for (const [index, branch] of branches.entries()) {
      const x = 48 + index * (col + gap)
      const meta = branchMeta[branch]
      const tone = pal.tones[meta.tone]
      const totalInBranch = effectiveModel.branches[branch].length
      const items: PeerEvidence[] = effectiveModel.branches[branch].slice(0, 6)
      panel(x, 233, col, 38, theme === 'swiss' ? 6 : 8, tone.tint)
      text(`${t(meta.title)} (${totalInBranch})`, x + 12, 252, 700, 14, tone.ink, col - 24)
      if (!items.length) text(t(meta.empty), x + 12, 305, 500, 12, pal.muted, col - 24)
      for (const [offset, peer] of items.entries()) {
        const y = 281 + offset * 84
        panel(x, y, col, 76, theme === 'swiss' ? 8 : 10, pal.card, pal.cardBorder)
        drawAvatar(peer.account, x + 28, y + 28, 17, tone.tint, tone.ink)
        text(peer.account.name, x + 53, y + 21, 700, 14, pal.strong, col - 65)
        text(displayHandle(peer.account), x + 53, y + 39, 500, 12, pal.muted, col - 65)
        text(cleanShareReason(branchReason(branch, peer)), x + 12, y + 61, 650, 12, tone.ink, col - 24)
      }
      if (totalInBranch > 6) {
        const footY = 281 + 6 * 84 + 10
        text(t('exportTruncatedMore', { count: totalInBranch - 6 }), x + 12, footY, 600, 11.5, pal.muted, col - 24)
      }
    }
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('export_failed')
  const suffix = useFamily ? 'family' : useSemantic ? 'snapshot' : 'tree'
  download(blob, `x-${suffix}-${snapshot.owner.handle || 'view'}.png`)
}
