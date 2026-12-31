<script lang="ts">
  import {
    ArrowRight, Check, ChevronDown, Copy, Database, Download, ExternalLink, FileUp, FlaskConical,
    FolderPlus, GitFork, HardDrive, History, ListPlus, MoreHorizontal, Palette, Plus, Radio, RefreshCw, Search,
    ShieldCheck, Trash2, X,
  } from '@lucide/svelte'
  import { onMount, tick, untrack } from 'svelte'
  import type { AppPorts } from '../data/ports'
  import type { CaptureSettings } from '../data/store'
  import { ImportError } from '../model/archive'
  import { importFiles } from '../model/archive-files'
  import { dayKey, timeZone } from '../model/dates'
  import { demoSelectedId, exampleSnapshot, practiceSnapshot } from '../model/examples'
  import { buildSnapshotModel } from '../model/snapshot'
  import type { SnapshotMode } from '../model/snapshot'
  import { branchIds, buildTree, eventKey } from '../model/tree'
  import { scanPresetLimits, sections, syncTimeoutMs } from '../model/sync'
  import type { PageSample, ScanPreset } from '../model/sync'
  import type { PeerEvidence, SourceFilter } from '../model/tree'
  import { emptySnapshot, fromHandle, normalizeHandle, sameHandle } from '../model/types'
  import type { Account, CapturedSignal, Dataset, LocalList, Period, RelationshipEvent, Snapshot } from '../model/types'
  import Avatar from './Avatar.svelte'
  import CaptureLab from './CaptureLab.svelte'
  import EvidencePanel from './EvidencePanel.svelte'
  import SnapshotTree from './SnapshotTree.svelte'
  import TreeGraph from './TreeGraph.svelte'
  import { exportImage, exportSnapshot, saveSnapshotToDisk } from './exports'
  import { shortDate, t } from './i18n'
  import type { MessageKey } from './i18n'
  import { branchMeta, displayHandle, followLabel, sectionLabels, surfaceLabels, visitLabels } from './presentation'
  import type { ThemeId } from './presentation'

  let { ports }: { ports: AppPorts } = $props()
  type Modal = 'import' | 'lists' | 'settings' | 'export' | 'directory' | 'history' | 'scanConfirm' | 'companion' | 'storage'
  type AppView = 'snapshot' | 'logs' | 'practice'
  const periods = [7, 30, 90] as const
  const presets: { id: ScanPreset; label: MessageKey }[] = [
    { id: 'lite', label: 'presetLite' },
    { id: 'standard', label: 'presetStandard' },
    { id: 'deep', label: 'presetDeep' },
  ]
  const datasetNames: Record<Dataset, MessageKey> = { demo: 'demo', local: 'local', practice: 'practiceData' }
  const modalNames: Record<Modal, MessageKey> = {
    import: 'importTitle', lists: 'listTitle', settings: 'captureSettings',
    export: 'export', directory: 'directory', history: 'dataActivity',
    scanConfirm: 'scanPreviewTitle', companion: 'webCompanionTitle', storage: 'storageTitle',
  }
  const archiveErrors = { invalid: 'importInvalid', 'missing-account': 'importAccount', mixed: 'importMixed',
    unsupported: 'importUnsupported', oversize: 'importTooLarge', 'empty-zip': 'importEmptyZip' } as const
  type HistoryKind = RelationshipEvent['type']
  const activityTabs: Record<HistoryKind, MessageKey> = {
    open: 'historyOpen', impression: 'historyShown', visit: 'historyVisit',
    reply: 'historyReply', quote: 'historyQuote', mention: 'historyMention',
    like: 'historyLike', repost: 'historyRepost', bookmark: 'historyBookmark',
  }
  const syncKeys = {
    syncing: 'syncWaiting', ready: 'syncReady', partial: 'syncPartial',
    login: 'syncLogin', mismatch: 'syncMismatch', unavailable: 'syncUnavailable', connected: 'syncConnected',
  } as const
  const dayMs = 86_400_000
  const zone = timeZone()
  const smallKanaMap: Record<string, string> = {
    'ぁ': 'あ', 'ぃ': 'い', 'ぅ': 'う', 'ぇ': 'え', 'ぉ': 'お', 'っ': 'つ', 'ゃ': 'や', 'ゅ': 'ゆ', 'ょ': 'よ', 'ゎ': 'わ',
    'ァ': 'ア', 'ィ': 'イ', 'ゥ': 'ウ', 'ェ': 'エ', 'ォ': 'オ', 'ッ': 'ツ', 'ャ': 'ヤ', 'ュ': 'ユ', 'ョ': 'ヨ', 'ヮ': 'ワ',
  }

  function normalizeSearchText(raw: string | undefined): string {
    if (!raw) return ''
    return raw
      .normalize('NFKC')
      .toLocaleLowerCase()
      .replace(/[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]/g, (ch) => smallKanaMap[ch] || ch)
  }

  function readSavedTheme(): ThemeId {
    try {
      const saved = window.localStorage.getItem('x-tree-theme')
      return saved === 'swiss' ? 'swiss' : 'blush'
    } catch {
      return 'blush'
    }
  }

  const initialDataset = untrack(() => ports.extension ? 'local' : 'demo')
  let theme = $state<ThemeId>(readSavedTheme())
  let dataset = $state<Dataset>(initialDataset)
  let view = $state<AppView>('snapshot')
  let snapshotMode = $state<SnapshotMode>('family')
  let selectedPreset = $state<ScanPreset>('standard')
  let hasExtension = $state<boolean>(untrack(() => ports.extension))
  let grantMode = $state<boolean>(typeof location !== 'undefined' && new URLSearchParams(location.search).get('grant') === '1')
  let showAuditDetails = $state(false)
  let menuOpen = $state(false)
  let moreBtn = $state<HTMLButtonElement | undefined>()
  let moreMenuEl = $state<HTMLDivElement | undefined>()
  let renamingList = $state(false)
  let confirmClear = $state(false)
  let devStorage = $state<{ available: boolean; path?: string; updatedAt?: string }>({ available: false })
  let estimatedKb = $state<number | undefined>()

  let demo = $state.raw<Snapshot>(exampleSnapshot())
  let local = $state.raw<Snapshot>(emptySnapshot({ id: 'local-owner', name: t('ownerEmpty') }))
  let practice = $state.raw<Snapshot>(practiceSnapshot())
  let capture = $state<CaptureSettings>({ enabled: false })
  let period = $state<Period>(30)
  let surface = $state<SourceFilter>('all')
  let selected = $state<string | undefined>(initialDataset === 'demo' ? demoSelectedId : undefined)
  let labOffset = $state(0)
  let alert = $state('')
  let alertTimer: ReturnType<typeof setTimeout> | undefined
  let revision = 0

  let modal = $state<Modal | undefined>()
  let dialog: HTMLDialogElement
  let formError = $state('')
  let pending = $state(false)
  let dragActive = $state(false)
  let files = $state.raw<File[]>([])
  let includePrivate = $state(false)
  let listMode = $state<'append' | 'create'>('append')
  let listId = $state('')
  let listName = $state('')
  let memberInput = $state('')
  let selectedForList = $state<Account | undefined>()
  let listMembers = $state<Account[]>([])
  let query = $state('')
  let directoryLimit = $state(45)
  let historyKind = $state<HistoryKind>('open')
  let historyLimit = $state(35)

  $effect(() => {
    if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme
    try { window.localStorage.setItem('x-tree-theme', theme) } catch {}
  })

  let snapshot = $derived(dataset === 'demo' ? demo : dataset === 'local' ? local : practice)
  let effectiveAsOf = $derived(dataset === 'practice' ? new Date(Date.now() + labOffset + 1000).toISOString() : snapshot.asOf)
  let model = $derived(buildTree(snapshot, period, surface, effectiveAsOf, zone))
  let snapshotModel = $derived(buildSnapshotModel(model, effectiveAsOf))
  let activeSelected = $derived(
    selected && model.people.some((item) => item.account.id === selected)
      ? selected
      : (snapshotModel.family.partner?.peer.account.id
          || snapshotModel.semantic[0]?.items[0]?.peer.account.id
          || model.people[0]?.account.id),
  )
  let peer = $derived(model.people.find((item) => item.account.id === activeSelected))
  let selectedScore = $derived(activeSelected ? snapshotModel.scores.get(activeSelected) : undefined)
  let selectedSlot = $derived.by(() => {
    if (!activeSelected) return undefined
    const allSlots = snapshotMode === 'family'
      ? [
          ...(snapshotModel.family.partner ? [snapshotModel.family.partner] : []),
          ...snapshotModel.family.mentors,
          ...snapshotModel.family.siblings,
          ...snapshotModel.family.proteges,
        ]
      : snapshotModel.semantic.flatMap((b) => b.items)
    return allSlots.find((s) => s.peer.account.id === activeSelected)
  })
  let selectedBranchLabels = $derived.by(() => {
    if (!activeSelected) return [] as string[]
    return branchIds
      .filter((id) => model.branches[id].some((item) => item.account.id === activeSelected))
      .map((id) => t(branchMeta[id].title))
  })
  let activePeopleCount = $derived(
    model.people.filter((p) => p.replyDays > 0 || p.visitDays > 0 || p.exposureDays > 0 || p.likes > 0 || p.reposts > 0 || p.bookmarks > 0 || p.quotesOut + p.quotesIn > 0 || p.mentionsOut + p.mentionsIn > 0).length,
  )
  let isExtensionOrigin = $derived(typeof location !== 'undefined' && location.protocol === 'chrome-extension:')
  let selectedAlreadyInList = $derived(
    listMode === 'append'
      && Boolean(selectedForList && snapshot.lists.find((item) => item.id === listId)?.memberIds.includes(selectedForList.id)),
  )
  let suggestedHandles = $derived.by(() => {
    const q = normalizeSearchText(memberInput.trim().replace(/^@/, ''))
    return snapshot.accounts
      .filter((person) => person.handle && !sameHandle(person.handle, snapshot.owner.handle)
        && !listMembers.some((member) => member.id === person.id || sameHandle(member.handle, person.handle)))
      .filter((person) => !q || [person.name, person.handle].some((w) => normalizeSearchText(w).includes(q)))
      .sort((a, b) => (snapshotModel.scores.get(b.id)?.total || 0) - (snapshotModel.scores.get(a.id)?.total || 0))
      .slice(0, 24)
  })
  let directory = $derived.by(() => {
    const value = normalizeSearchText(query.trim().replace(/^@/, ''))
    return model.people
      .filter((item) => !value || [item.account.name, item.account.handle, item.account.platformId].some((word) => normalizeSearchText(word).includes(value)))
      .sort((a, b) => (snapshotModel.scores.get(b.account.id)?.total || 0) - (snapshotModel.scores.get(a.account.id)?.total || 0))
  })
  let syncStatusText = $derived.by(() => {
    if (!capture.enabled) return ''
    if (capture.sync) {
      return capture.sync.status === 'syncing' && capture.sync.currentSection
        ? t('syncWaitingSection', { section: t(sectionLabels[capture.sync.currentSection]), count: capture.sync.completed, total: capture.sync.totalSections || sections.length })
        : t(syncKeys[capture.sync.status], { count: capture.sync.completed, total: capture.sync.totalSections || sections.length })
    }
    return t('syncConnected')
  })

  function directoryHint(item: PeerEvidence): string {
    const parts = [t(followLabel(item.follow))]
    if (item.visitDays) parts.push(t('visitDayCount', { count: item.visitDays }))
    else if (item.replyDays) parts.push(t('replyDayCount', { count: item.replyDays }))
    else if (item.exposureDays) parts.push(t('exposureDayCount', { count: item.exposureDays }))
    return parts.join(' · ')
  }

  function formatAuditEntry(source: NonNullable<NonNullable<Snapshot['coverage']['sync']>[keyof NonNullable<Snapshot['coverage']['sync']>]>) {
    if (source.total !== undefined && source.count >= source.total && !source.truncated) {
      return `${t('auditTotalFull', { count: source.count, total: source.total })} · ${shortDate(source.at)}`
    }
    if (source.total !== undefined) {
      return `${t('auditTotalPartial', { count: source.count, total: source.total })} · ${shortDate(source.at)}`
    }
    if (source.truncated && source.cap) {
      return `${t('auditPartial', { count: source.count, cap: source.cap })} · ${shortDate(source.at)}`
    }
    return `${t('syncCount', { count: source.count })} · ${shortDate(source.at)}`
  }

  let historyByKind = $derived.by(() => {
    if (modal !== 'history') return undefined
    const accounts = new Map(snapshot.accounts.map((person) => [person.id, person]))
    const unique = new Map<string, RelationshipEvent>()
    for (const event of snapshot.events) {
      const key = `${event.type}:${eventKey(event)}`
      if (!unique.has(key) || (!unique.get(key)?.at && event.at)) unique.set(key, event)
    }
    const grouped = new Map<HistoryKind, { event: RelationshipEvent; person: Account }[]>()
    for (const kind of Object.keys(activityTabs) as HistoryKind[]) grouped.set(kind, [])
    for (const event of unique.values()) {
      const day = event.at ? dayKey(event.at, zone) : undefined
      const person = accounts.get(event.peerId)
      if (!person || (day && (day < model.range.from || day > model.range.to))) continue
      if ('surface' in event && surface !== 'all' && event.surface !== surface) continue
      grouped.get(event.type)?.push({ event, person })
    }
    for (const list of grouped.values()) {
      list.sort((a, b) => (b.event.at ? Date.parse(b.event.at) : 0) - (a.event.at ? Date.parse(a.event.at) : 0))
    }
    return grouped
  })

  let history = $derived(historyByKind?.get(historyKind) || [])

  function toast(message: MessageKey) {
    alert = t(message)
    clearTimeout(alertTimer)
    alertTimer = setTimeout(() => alert = '', 4200)
  }

  async function probeDevStorage() {
    if (typeof location === 'undefined' || !/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(location.origin)) return
    try {
      const res = await fetch('/__dev/storage-status')
      if (!res.ok) return
      const data = await res.json() as { available?: boolean; path?: string; updatedAt?: string }
      if (data?.available) devStorage = { available: true, path: data.path, updatedAt: data.updatedAt }
    } catch {
      // Production static site without Vite dev middleware.
    }
  }

  async function refresh() {
    const request = ++revision
    hasExtension = ports.extension
    const wantsLocal = dataset === 'local'
    const wantsPractice = dataset === 'practice' || view === 'practice'
    try {
      const nextSettings = await ports.settings()
      const [nextLocal, nextPractice] = await Promise.all([
        wantsLocal ? ports.store.load('local', nextSettings) : undefined,
        wantsPractice ? ports.store.load('practice') : undefined,
      ])
      if (request !== revision) return
      capture = nextSettings.sync?.status === 'syncing' && Date.now() - Date.parse(nextSettings.sync.at) > syncTimeoutMs
        ? { ...nextSettings, sync: { ...nextSettings.sync, status: 'unavailable' } } : nextSettings
      if (nextSettings.preset) selectedPreset = nextSettings.preset
      if (nextLocal) local = nextLocal
      if (nextPractice) {
        practice = nextPractice
        const latest = nextPractice.events.reduce((maximum, event) => event.at ? Math.max(maximum, Date.parse(event.at)) : maximum, 0)
        if (latest > Date.now() + labOffset) labOffset = latest - Date.now() + 50
      }
    } catch (error) {
      console.warn('Could not read the current X Tree workspace', error)
      if (request === revision) toast('storageError')
    }
  }

  onMount(() => {
    void refresh()
    void probeDevStorage()
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = ports.subscribe(() => {
      hasExtension = ports.extension
      if (timer) return
      timer = setTimeout(() => { timer = undefined; void refresh() }, 110)
    })
    const verifySync = setInterval(() => {
      if (capture.sync?.status === 'syncing' && Date.now() - Date.parse(capture.sync.at) > syncTimeoutMs) void refresh()
    }, 10_000)
    const onWindowClick = (event: MouseEvent) => {
      if (menuOpen && !(event.target as Element | null)?.closest('.more-wrap')) menuOpen = false
    }
    window.addEventListener('click', onWindowClick)
    return () => {
      stop(); clearInterval(verifySync); clearTimeout(timer); clearTimeout(alertTimer)
      window.removeEventListener('click', onWindowClick)
    }
  })

  function choose(next: Dataset, nextView: AppView = view === 'practice' ? 'snapshot' : view) {
    menuOpen = false
    if (next === dataset && nextView === view && typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    if (next !== dataset) {
      selected = next === 'demo' ? demoSelectedId : undefined
      surface = 'all'
    }
    dataset = next
    view = nextView
    void refresh()
  }

  function enterLab() {
    menuOpen = false
    dataset = 'practice'
    view = 'practice'
    void refresh()
  }

  async function resetPracticeLab() {
    try {
      await ports.store.clear('practice')
      labOffset = 0
      selected = undefined
      await refresh()
      toast('labResetDone')
    } catch {
      toast('storageError')
    }
  }

  function scrollToTree() {
    document.querySelector('.graph-panel')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  async function selectContact(id: string) {
    selected = id
    if (!window.matchMedia('(max-width: 1120px)').matches) return
    await tick()
    document.getElementById('peer-details')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  function record(signal: CapturedSignal) {
    void ports.practice(signal).catch((error) => {
      console.warn('Could not store an exercise observation', error)
      toast('storageError')
    })
  }

  async function practiceSample(sample: PageSample) {
    try { await ports.practiceSample(sample) }
    catch { toast('storageError') }
  }

  async function show(next: Modal) {
    menuOpen = false
    formError = ''
    pending = false
    confirmClear = false
    if (next === 'import') { files = []; dragActive = false }
    if (next === 'export') includePrivate = false
    if (next === 'directory') { query = ''; directoryLimit = 45 }
    if (next === 'history') {
      historyLimit = 35
      modal = next
      await tick()
      const kinds = Object.keys(activityTabs) as HistoryKind[]
      const firstNonEmpty = kinds.find((k) => (historyByKind?.get(k)?.length || 0) > 0)
      historyKind = firstNonEmpty || 'open'
      if (!dialog.open) dialog.showModal()
      return
    }
    if (next === 'storage') {
      estimatedKb = Math.max(1, Math.round(JSON.stringify(snapshot).length / 1024))
      void probeDevStorage()
    }
    modal = next
    await tick()
    if (!dialog.open) dialog.showModal()
  }

  function close() {
    dialog.close()
    modal = undefined
  }

  function chooseList(id: string) {
    listId = id
    listMode = id ? 'append' : 'create'
    renamingList = false
    formError = ''
    memberInput = ''
    const current = snapshot.lists.find((list) => list.id === id)
    listName = current?.name || ''
    const accounts = new Map(snapshot.accounts.map((account) => [account.id, account]))
    listMembers = (current?.memberIds || []).flatMap((itemId) => accounts.get(itemId) || [])
    if (selectedForList && !listMembers.some((item) => item.id === selectedForList!.id)) listMembers.push(selectedForList)
  }

  function switchListMode(nextMode: 'append' | 'create') {
    const first = snapshot.lists[0]
    if (nextMode === 'append' && first) {
      chooseList(listId && snapshot.lists.some((item) => item.id === listId) ? listId : first.id)
    } else {
      chooseList('')
    }
  }

  function listDialog(account?: Account) {
    menuOpen = false
    if (dataset === 'local' && !snapshot.owner.handle && !snapshot.owner.platformId) {
      if (hasExtension) void show('settings')
      else void show('companion')
      return
    }
    selectedForList = account
    memberInput = ''
    chooseList(snapshot.lists[0]?.id || '')
    void show('lists')
  }

  function addMember(): boolean {
    formError = ''
    const raw = memberInput.trim()
    if (!raw) return false
    const handle = normalizeHandle(raw)
    if (!handle) {
      const q = normalizeSearchText(raw.replace(/^@/, ''))
      const matches = snapshot.accounts.filter((person) =>
        person.handle && !sameHandle(person.handle, snapshot.owner.handle) && normalizeSearchText(person.name).includes(q),
      )
      const exact = matches.find((p) => normalizeSearchText(p.name) === q) || (matches.length === 1 ? matches[0] : undefined)
      if (!exact) { formError = t('invalidHandle'); return false }
      if (listMembers.some((person) => person.id === exact.id || sameHandle(person.handle, exact.handle))) {
        formError = t('duplicate')
        return false
      }
      listMembers = [...listMembers, exact]
      memberInput = ''
      return true
    }
    if (sameHandle(handle, snapshot.owner.handle)) { formError = t('ownAccount'); return false }
    if (listMembers.some((person) => sameHandle(person.handle, handle))) { formError = t('duplicate'); return false }
    listMembers = [...listMembers, snapshot.accounts.find((person) => sameHandle(person.handle, handle)) || fromHandle(handle)]
    memberInput = ''
    return true
  }

  async function handleDeleteList() {
    if (!listId) return
    formError = ''
    pending = true
    try {
      if (dataset === 'demo') {
        demo = { ...demo, lists: demo.lists.filter((item) => item.id !== listId) }
      } else {
        await ports.store.deleteList(dataset, snapshot.owner, listId)
      }
      close()
      toast('listDeleted')
    } catch {
      formError = t('storageError')
    } finally {
      pending = false
    }
  }

  async function saveList(event: SubmitEvent) {
    event.preventDefault()
    formError = ''
    const name = listName.trim()
    if (!name) { formError = t('listInvalid'); return }
    if (memberInput.trim() && !addMember()) return
    const people = listMembers.map((person) => ({ ...person }))
    const list: LocalList = { id: listId || `local-${globalThis.crypto.randomUUID()}`, name,
      memberIds: people.map((person) => person.id), origin: 'local' }
    pending = true
    try {
      if (dataset === 'demo') {
        const accounts = new Map([...demo.accounts, ...people].map((account) => [account.id, account]))
        const lists = new Map([...demo.lists, list].map((entry) => [entry.id, entry]))
        demo = { ...demo, accounts: [...accounts.values()], lists: [...lists.values()] }
      } else await ports.store.saveList(dataset, snapshot.owner, list, people)
      close()
      toast('listSaved')
    } catch { formError = t('storageError') }
    finally { pending = false }
  }

  async function importData(event: SubmitEvent) {
    event.preventDefault()
    formError = ''
    pending = true
    try {
      const data = await importFiles(files)
      if (capture.enabled && capture.handle && !sameHandle(capture.handle, data.owner.handle)) {
        formError = t('differentOwner', { owner: data.owner.handle || data.owner.name })
        return
      }
      await ports.store.saveImport(data)
      choose('local', 'snapshot')
      close()
      toast('importOk')
    } catch (error) {
      formError = t(error instanceof ImportError ? archiveErrors[error.reason] : 'storageError')
    } finally { pending = false }
  }

  async function connect() {
    formError = ''
    pending = true
    const wasGrantMode = grantMode
    try {
      const outcome = await ports.enable(local.owner.platformId ? local.owner.handle : undefined, selectedPreset)
      if (outcome === 'setup') {
        if (modal) close()
        toast('permissionSetupOpened')
        return
      }
      if (!outcome) {
        if (modal) formError = t('permissionDenied')
        else toast('permissionDenied')
        return
      }
      grantMode = false
      if (wasGrantMode && typeof window !== 'undefined') {
        try { window.history.replaceState(null, '', window.location.pathname) } catch {}
      }
      choose('local', view === 'practice' ? 'snapshot' : view)
      if (modal) close()
      toast(wasGrantMode ? 'grantDoneHint' : 'captureActivated')
    } catch (error) {
      console.warn('Could not enable X Tree recording', error)
      if (modal) formError = t('storageError')
      else toast('storageError')
    }
    finally { pending = false }
  }

  async function sync(switchAccount = false) {
    pending = true
    try {
      await ports.synchronize({ switchAccount, preset: selectedPreset })
      if (modal === 'scanConfirm') close()
      await refresh()
    } catch { toast('storageError') }
    finally { pending = false }
  }

  async function openX() {
    try { await ports.openX() } catch { toast('storageError') }
  }

  async function disable() {
    pending = true
    try { await ports.disable(); await refresh(); close(); toast('captureDeactivated') }
    catch { formError = t('storageError') }
    finally { pending = false }
  }

  async function saveImage() {
    pending = true
    try {
      await exportImage(
        snapshot,
        model,
        includePrivate,
        view === 'snapshot' ? snapshotModel : undefined,
        view === 'snapshot' ? snapshotMode : undefined,
        theme,
        period,
        surface,
        effectiveAsOf,
      )
      close()
      toast('exported')
    } catch { formError = t('exportError') }
    finally { pending = false }
  }

  async function copyExtensionsUrl() {
    try {
      await navigator.clipboard.writeText('chrome://extensions')
      toast('copiedExtUrl')
    } catch {}
  }

  async function handleDiskSave() {
    pending = true
    try {
      const result = await saveSnapshotToDisk(snapshot)
      if (result !== 'cancelled') toast('savedToDisk')
    } catch { formError = t('storageError') }
    finally { pending = false }
  }

  async function handleDevDirSave() {
    pending = true
    formError = ''
    try {
      const res = await fetch('/__dev/save-snapshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshot, null, 2),
      })
      if (!res.ok) throw new Error('dev_save_failed')
      const data = await res.json() as { path?: string; updatedAt?: string }
      devStorage = { available: true, path: data.path, updatedAt: data.updatedAt }
      toast('savedToDevDir')
    } catch { formError = t('storageError') }
    finally { pending = false }
  }

  async function handleClearLocal() {
    pending = true
    try {
      await ports.clearLocal()
      selected = undefined
      confirmClear = false
      await refresh()
      close()
      toast('clearedLocal')
    } catch { formError = t('storageError') }
    finally { pending = false }
  }
  function onWindowKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && menuOpen) {
      event.preventDefault()
      menuOpen = false
      moreBtn?.focus()
    }
  }

  function onMenuKeydown(event: KeyboardEvent) {
    if (!moreMenuEl) return
    const items = [...moreMenuEl.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')]
    if (!items.length) return
    const current = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[(current + 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[(current - 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1]?.focus()
    }
  }
</script>

<svelte:head><title>{t('brand')}</title></svelte:head>
<svelte:window onkeydown={onWindowKeydown} />

<header class="topbar">
  <div class="top-inner">
    <div class="brand-cluster">
      <button class="brand" onclick={() => choose(dataset, 'snapshot')} aria-label={t('brand')}>
        <span class="brand-mark"><GitFork size={19} strokeWidth={2.1} aria-hidden="true" /></span>
        <strong>{t('brand')}</strong>
      </button>
      <label class="dataset-select">
        <span class="sr-only">{t('chooseDataset')}</span>
        <select name="dataset" value={dataset} onchange={(event) => choose(event.currentTarget.value as Dataset)}>
          {#each Object.entries(datasetNames) as [value, name]}<option {value}>{t(name)}</option>{/each}
        </select>
        <ChevronDown size={12} aria-hidden="true" />
      </label>
    </div>

    <nav class="main-nav" aria-label={t('workspace')}>
      <button class:current={view === 'snapshot'} aria-current={view === 'snapshot' ? 'page' : undefined}
        onclick={() => choose(dataset, 'snapshot')}>{t('navSnapshot')}</button>
      <button class:current={view === 'logs'} aria-current={view === 'logs' ? 'page' : undefined}
        onclick={() => choose(dataset, 'logs')}>{t('navLogs')}</button>
    </nav>

    <div class="top-actions">
      {#if dataset === 'local' && hasExtension}
        {#if !capture.enabled}
          <button class="button compact primary" disabled={pending} onclick={connect}>{t('connect')}</button>
        {:else if capture.sync?.status === 'login'}
          <button class="button compact primary" onclick={openX}>{t('openX')}</button>
        {:else if capture.sync?.status === 'mismatch'}
          <button class="button compact primary" disabled={pending} onclick={() => sync(true)}>{t('switchX')}</button>
        {:else}
          <button class="button compact primary" disabled={pending || capture.sync?.status === 'syncing'} onclick={() => show('scanConfirm')}>
            <RefreshCw size={13} aria-hidden="true" />{t('startSnapshotScan')}
          </button>
        {/if}
      {:else if hasExtension && ports.bridge && dataset === 'demo'}
        <button class="button compact primary" onclick={() => choose('local', 'snapshot')}>{t('bridgeSwitchLocal')}</button>
      {:else}
        <button class="button compact primary" onclick={() => show('import')}><FileUp size={14} aria-hidden="true" />{t('imported')}</button>
      {/if}

      <button class="button compact" onclick={() => show('export')}><Download size={14} aria-hidden="true" />{t('export')}</button>

      <div class="more-wrap">
        <button
          bind:this={moreBtn}
          class="button compact icon"
          aria-label={t('moreMenu')}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onclick={(e) => { e.stopPropagation(); menuOpen = !menuOpen }}
        >
          <MoreHorizontal size={16} aria-hidden="true" />
        </button>
        {#if menuOpen}
          <div bind:this={moreMenuEl} class="more-menu panel" role="menu" tabindex="-1" onkeydown={onMenuKeydown}>
            <div class="menu-section">
              <span class="menu-label"><Palette size={13} aria-hidden="true" />{t('themeLabel')}</span>
              <div class="theme-pills" role="group" aria-label={t('themeLabel')}>
                <button class:current={theme === 'blush'} aria-pressed={theme === 'blush'} onclick={() => theme = 'blush'}>{t('themeBlush')}</button>
                <button class:current={theme === 'swiss'} aria-pressed={theme === 'swiss'} onclick={() => theme = 'swiss'}>{t('themeSwiss')}</button>
              </div>
            </div>
            <hr class="menu-sep" />
            <button role="menuitem" onclick={() => show('import')}><FileUp size={14} aria-hidden="true" />{t('imported')}</button>
            <button role="menuitem" onclick={() => show('storage')}><HardDrive size={14} aria-hidden="true" />{t('storageTitle')}</button>
            <button role="menuitem" onclick={() => listDialog()}><ListPlus size={14} aria-hidden="true" />{t('manageLists')}</button>
            {#if hasExtension}
              <button role="menuitem" onclick={() => show('settings')}><Radio size={14} aria-hidden="true" />{t('captureSettings')}</button>
            {:else}
              <button role="menuitem" onclick={() => show('companion')}><ShieldCheck size={14} aria-hidden="true" />{t('webCompanionAction')}</button>
            {/if}
            <hr class="menu-sep" />
            <button role="menuitem" onclick={enterLab}><FlaskConical size={14} aria-hidden="true" />{t('practice')}</button>
          </div>
        {/if}
      </div>
    </div>
  </div>
</header>

<main class="container">
  {#if view === 'practice'}
    <CaptureLab data={practice} {record} {practiceSample} now={() => new Date(Date.now() + labOffset)} simDate={new Date(Date.now() + labOffset)}
      advance={() => labOffset += dayMs} resetLab={resetPracticeLab} openTree={() => choose('practice', 'snapshot')} />
  {:else}
    <section class="compact-header" aria-labelledby="page-title">
      <div class="header-left">
        <div class="title-row">
          <h1 id="page-title">{dataset === 'demo' ? t('demoTitle') : dataset === 'practice' ? t('practiceTitle') : t('title')}</h1>
          <span class="meta-group">
            <button class="meta-link mono-number" onclick={() => show('directory')} title={t('accountsSub')}>
              {t('countAccounts', { count: model.people.length })} <Search size={12} aria-hidden="true" />
            </button>
            {#if model.people.length > 0}
              <span class="meta-active mono-number">{t('activeInPeriod', { count: activePeopleCount })}</span>
            {/if}
            <span class="meta-range mono-number">{shortDate(model.range.from)} – {shortDate(model.range.to)}</span>
          </span>
        </div>

        {#if grantMode && hasExtension && !capture.enabled}
          <div class="inline-notice">
            <span><ShieldCheck size={14} aria-hidden="true" />{t('grantTabTitle')}：{t('grantTabBody')}</span>
            <button class="button compact primary" disabled={pending} onclick={connect}>{t('grantPermissionBtn')}</button>
          </div>
        {:else if dataset === 'local' && hasExtension}
          <div class="inline-status" aria-live="polite">
            <span class:running={capture.enabled} class="status-dot"></span>
            {#if capture.handle}<strong class="handle-chip">@{capture.handle}</strong>{/if}
            <span>{capture.enabled ? syncStatusText : t('connectHint')}</span>
            {#if snapshot.coverage.sync}
              <button class="audit-toggle" aria-expanded={showAuditDetails} onclick={() => showAuditDetails = !showAuditDetails}>
                {t('syncScope')} <ChevronDown size={12} aria-hidden="true" />
              </button>
            {/if}
          </div>
        {:else if hasExtension && ports.bridge && dataset === 'demo'}
          <div class="inline-status">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>{t('bridgeActiveLabel')}</span>
          </div>
        {:else}
          <div class="inline-status">
            <span>{view === 'snapshot' ? t('snapshotSubtitle') : t('subtitle')}</span>
            {#if !hasExtension}
              <button class="link-inline" onclick={() => show('companion')}>{t('webCompanionAction')}</button>
            {/if}
          </div>
        {/if}
      </div>

      <div class="header-right">
        {#if dataset === 'practice'}
          <button class="button compact soft" onclick={enterLab}><FlaskConical size={14} aria-hidden="true" />{t('labContinueBtn')}</button>
        {/if}
        <div class="periods" role="group" aria-label={t('filters')}>
          {#each periods as choice}
            <button class:current={period === choice} aria-pressed={period === choice} onclick={() => period = choice}>{t(`days${choice}`)}</button>
          {/each}
        </div>
        <button class="button compact" onclick={() => show('history')}><History size={14} aria-hidden="true" />{t('dataActivity')}</button>
      </div>
    </section>

    {#if showAuditDetails && snapshot.coverage.sync}
      <section class="panel audit-panel" aria-label={t('syncScope')}>
        <div class="audit-head">
          <strong>{t('syncScope')}</strong>
          <span>{t('syncReadHint')}</span>
        </div>
        <dl>
          {#each sections as section}
            {@const source = snapshot.coverage.sync?.[section]}
            {#if source}
              <div class:truncated={source.truncated}>
                <dt>{t(sectionLabels[section])}</dt>
                <dd>{formatAuditEntry(source)}</dd>
              </div>
            {/if}
          {/each}
        </dl>
      </section>
    {/if}

    <div class="workspace">
      {#if view === 'snapshot'}
        <SnapshotTree
          {snapshotModel}
          {model}
          owner={snapshot.owner}
          coverage={snapshot.coverage}
          selected={activeSelected}
          {surface}
          mode={snapshotMode}
          changeMode={(next) => snapshotMode = next}
          selectPeer={selectContact}
          changeSurface={(value) => surface = value}
          openDeepLogs={() => choose(dataset, 'logs')}
          emptyLocal={dataset === 'local' && model.people.length === 0}
          onImport={() => show('import')}
          onCompanion={() => show(hasExtension ? 'settings' : 'companion')}
        />
      {:else}
        {#key dataset}
          <TreeGraph {model} owner={snapshot.owner} coverage={snapshot.coverage} selected={activeSelected} {surface}
            selectPeer={selectContact} changeSurface={(value) => surface = value} editLists={() => listDialog()} />
        {/key}
      {/if}
      <EvidencePanel
        {peer}
        score={selectedScore}
        slot={view === 'snapshot' ? selectedSlot : undefined}
        branches={view === 'logs' ? selectedBranchLabels : []}
        {surface}
        coverage={snapshot.coverage}
        showExternalLink={dataset === 'local'}
        add={() => listDialog(peer?.account)}
        openHistory={() => show('history')}
        backToTree={scrollToTree}
      />
    </div>

    <footer class="data-note">
      <div>
        <Database size={14} aria-hidden="true" />
        <p>
          {t(dataset === 'demo' ? 'demoHint' : dataset === 'practice' ? 'practiceHint' : hasExtension ? 'localHint' : 'localDemoHint')}
          {#if snapshot.coverage.browserSince && dataset !== 'demo'} · {t('browserSince', { date: shortDate(snapshot.coverage.browserSince) })}{/if}
          {#if snapshot.coverage.replies === 'outgoing-only'} · {t('outgoingOnly')}{/if}
        </p>
        <button class="link-inline" onclick={() => show('storage')}>{t('storageManage')}</button>
      </div>
    </footer>
  {/if}
</main>

<div class="toast-area" role="status" aria-live="polite">
  {#if alert}<div class="toast"><Check size={15} aria-hidden="true" />{alert}</div>{/if}
</div>

<dialog
  bind:this={dialog}
  aria-labelledby="modal-title"
  onclick={(event) => { if (event.target === dialog) close() }}
  onclose={() => { if (!dialog?.open) modal = undefined }}
>
  {#if modal}
    <div class="dialog-inner">
      <div class="dialog-head">
        <h2 id="modal-title">{t(modalNames[modal])}</h2>
        <button class="button text compact icon" aria-label={t('close')} onclick={close}><X size={18} aria-hidden="true" /></button>
      </div>

      {#if modal === 'import'}
        <form class="modal-body" onsubmit={importData}>
          <p>{t('importHint')}</p>
          <label
            class="file-zone"
            class:dragging={dragActive}
            ondragover={(event) => { event.preventDefault(); dragActive = true }}
            ondragleave={() => dragActive = false}
            ondrop={(event) => {
              event.preventDefault()
              dragActive = false
              const dropped = Array.from(event.dataTransfer?.files || [])
              if (dropped.length) { formError = ''; files = dropped }
            }}
          >
            <FileUp size={22} strokeWidth={1.6} aria-hidden="true" />
            <strong>{t('chooseFilesDrop')}</strong>
            <span>{files.length ? t('fileCount', { count: files.length }) : t('noFiles')}</span>
            <input class="sr-only" type="file" aria-label={t('chooseFiles')} multiple accept=".json,.js,.zip"
              onchange={(event) => { formError = ''; files = Array.from(event.currentTarget.files || []) }} />
          </label>
          {#if files.length}
            <ul class="selected-files" aria-label={t('selectedFiles')}>
              {#each files as file}<li>{file.name}</li>{/each}
            </ul>
          {/if}
          <p class="fine-print">{t('importPrivacy')}</p>
          {#if formError}<p class="error" role="alert">{formError}</p>{/if}
          <div class="dialog-actions spread">
            <button type="button" class="button text" onclick={() => exportSnapshot(exampleSnapshot(), true)}>{t('downloadSample')}</button>
            <div class="dialog-actions">
              <button type="button" class="button" onclick={close}>{t('cancel')}</button>
              <button type="submit" class="button primary" disabled={!files.length || pending}>{t('importNow')}</button>
            </div>
          </div>
        </form>
      {:else if modal === 'lists'}
        <form class="modal-body" onsubmit={saveList}>
          <p>{t('listHelp')}</p>

          {#if selectedForList}
            <div class="pending-account-banner" class:already={selectedAlreadyInList}>
              {#if selectedAlreadyInList}
                <Check size={14} aria-hidden="true" />
                <span>{t('listAlreadyMember', { name: selectedForList.name })}</span>
              {:else}
                <span class="pending-label">{t('listPendingAccount')}</span>
                <strong>{selectedForList.name}</strong>
                <small>{displayHandle(selectedForList)}</small>
              {/if}
            </div>
          {/if}

          <div class="list-mode-switch" role="group" aria-label={t('listTitle')}>
            <button
              type="button"
              class:current={listMode === 'append'}
              aria-pressed={listMode === 'append'}
              disabled={!snapshot.lists.length}
              onclick={() => switchListMode('append')}
            >
              <ListPlus size={14} aria-hidden="true" />
              {t('listModeAppend')}
              {#if snapshot.lists.length}<span class="mode-count mono-number">{snapshot.lists.length}</span>{/if}
            </button>
            <button
              type="button"
              class:current={listMode === 'create'}
              aria-pressed={listMode === 'create'}
              onclick={() => switchListMode('create')}
            >
              <FolderPlus size={14} aria-hidden="true" />
              {t('listModeCreate')}
            </button>
          </div>

          {#if listMode === 'append' && snapshot.lists.length}
            <div class="list-picker-grid" role="radiogroup" aria-label={t('listModeAppend')}>
              {#each snapshot.lists as list (list.id)}
                <button
                  type="button"
                  role="radio"
                  aria-checked={listId === list.id}
                  class="list-option-card"
                  class:selected={listId === list.id}
                  onclick={() => chooseList(list.id)}
                >
                  <span class="list-option-name">{list.name}</span>
                  <span class="list-option-meta mono-number">{t('listMemberCount', { count: list.memberIds.length })}</span>
                </button>
              {/each}
            </div>
            <div class="list-mode-banner append">
              <Check size={14} aria-hidden="true" />
              <span>{t('listAppendTarget', { name: listName || '未命名列表' })}</span>
              <button type="button" class="rename-toggle" onclick={() => renamingList = !renamingList}>
                {renamingList ? t('done') : t('listRenameBtn')}
              </button>
            </div>
          {:else}
            <div class="list-mode-banner create">
              <Plus size={14} aria-hidden="true" />
              <span>{t('listCreateBanner')}</span>
            </div>
          {/if}

          {#if listMode === 'create' || renamingList}
            <label class="field-label">
              {t('listName')}
              <input class="field" bind:value={listName} maxlength="60" placeholder={listMode === 'create' ? '例如：常用资料源 / 互关朋友' : ''} required />
            </label>
          {/if}
          <div class="member-add">
            <label class="field-label">
              {t('username')}
              <input
                class="field"
                bind:value={memberInput}
                placeholder="输入昵称或 @用户名"
                onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addMember() } }}
              />
            </label>
            <button type="button" class="button" onclick={addMember}>{t('add')}</button>
          </div>
          {#if suggestedHandles.length}
            <div class="member-suggestions" aria-label={t('listMembersHint')}>
              {#each suggestedHandles.slice(0, 14) as person (person.id)}
                <button type="button" class="suggestion-chip" onclick={() => {
                  formError = ''
                  listMembers = [...listMembers, person]
                  memberInput = ''
                }}>
                  +{person.name} <small>@{person.handle}</small>
                </button>
              {/each}
            </div>
          {/if}
          <div class="member-tags" aria-label={t('currentMembers')}>
            {#each listMembers as member (member.id)}
              <span class="member-tag">{displayHandle(member) || member.name}
                <button type="button" aria-label={t('removeDraft')} onclick={() => listMembers = listMembers.filter((item) => item.id !== member.id)}><X size={13} aria-hidden="true" /></button>
              </span>
            {/each}
          </div>
          {#if formError}<p class="error" role="alert">{formError}</p>{/if}
          <div class="dialog-actions" class:spread={listMode === 'append' && Boolean(listId)}>
            {#if listMode === 'append' && listId}
              <button type="button" class="button text danger-link" disabled={pending} onclick={handleDeleteList}>
                <Trash2 size={14} aria-hidden="true" />{t('deleteListBtn')}
              </button>
            {/if}
            <div class="dialog-actions">
              <button type="button" class="button" onclick={close}>{t('cancel')}</button>
              <button type="submit" class="button primary" disabled={pending}>
                {listMode === 'append' ? t('listSaveAppend', { name: listName.trim() || t('saveList') }) : t('listSaveCreate')}
              </button>
            </div>
          </div>
        </form>
      {:else if modal === 'settings'}
        <div class="modal-body">
          <div class="setting-state">
            <div><strong>{t(capture.enabled ? 'captureOn' : 'captureOff')}</strong><p>{t('captureHint')}</p></div>
            <span class:running={capture.enabled} class="status-dot"></span>
          </div>
          {#if hasExtension}
            <p class="fine-print">{t('captureLocalHelp')}</p>
            <p class="fine-print">{t('scrollExpectation')}</p>
            {#if formError}<p class="error" role="alert">{formError}</p>{/if}
            <div class="dialog-actions spread">
              <button type="button" class="button" onclick={openX}>{t('openXPage')}</button>
              <div class="dialog-actions">
                {#if capture.enabled}
                  <button type="button" class="button" disabled={pending} onclick={disable}>{t('disableCapture')}</button>
                {:else}
                  <button type="button" class="button primary" disabled={pending} onclick={connect}>{t('enableCapture')}</button>
                {/if}
              </div>
            </div>
          {:else}
            <p>{t('captureTrialHint')}</p>
            <div class="dialog-actions"><button class="button primary" onclick={() => { close(); enterLab() }}>{t('installTrial')}</button></div>
          {/if}
        </div>
      {:else if modal === 'scanConfirm'}
        {@const limits = scanPresetLimits[selectedPreset]}
        <div class="modal-body">
          <label class="field-label">
            {t('presetLabel')}
            <select class="field" bind:value={selectedPreset}>
              {#each presets as item}<option value={item.id}>{t(item.label)}</option>{/each}
            </select>
          </label>
          <p>{t('scanPreviewBody', { preset: t(presets.find((p) => p.id === selectedPreset)?.label || 'presetStandard') })}</p>
          <p class="fine-print">{t('scanPreviewDetail', { followCap: limits.following, postCap: limits.replies, homeCap: limits.home })}</p>
          <p class="fine-print">{t('scrollExpectation')}</p>
          <div class="dialog-actions">
            <button type="button" class="button" onclick={close}>{t('cancelScan')}</button>
            <button type="button" class="button primary" disabled={pending} onclick={() => sync(false)}>{t('confirmStartScan')}</button>
          </div>
        </div>
      {:else if modal === 'storage'}
        <div class="modal-body">
          <dl class="storage-grid">
            <div>
              <dt>{dataset === 'local' ? t('storageUsage') : t('storagePreviewPrefix', { dataset: t(datasetNames[dataset]) })}</dt>
              <dd class="mono-number">{snapshot.accounts.length} 个账号 · {snapshot.events.length} 条记录（约 {estimatedKb || 1} KB）</dd>
            </div>
            {#if devStorage.available && devStorage.path}
              <div><dt>开发目录镜像</dt><dd class="mono-number">{devStorage.path}{devStorage.updatedAt ? ` · ${shortDate(devStorage.updatedAt)}` : ''}</dd></div>
            {/if}
          </dl>
          <div class="storage-actions">
            <button type="button" class="button primary" disabled={pending} onclick={handleDiskSave}>
              <Download size={14} aria-hidden="true" />{t('saveToDisk')}
            </button>
            {#if devStorage.available}
              <button type="button" class="button soft" disabled={pending} onclick={handleDevDirSave}>
                <HardDrive size={14} aria-hidden="true" />{t('saveToDevDir')}
              </button>
            {/if}
            <button type="button" class="button" onclick={() => show('import')}>
              <FileUp size={14} aria-hidden="true" />{t('imported')}
            </button>
          </div>
          <details class="tech-details">
            <summary>{t('storageTechSummary')}</summary>
            <dl class="storage-grid compact">
              <div><dt>{t('storageTitle')}</dt><dd>{t('storageDbName')}</dd></div>
              <div><dt>{t('storageOrigin')}</dt><dd class="mono-number">{typeof location !== 'undefined' && location.protocol !== 'file:' && location.origin !== 'null' ? location.origin : '本地离线 HTML 文件（当前标签页内存）'}</dd></div>
            </dl>
            <p class="fine-print">{t('storageInspectTip')}</p>
            {#if !devStorage.available && isExtensionOrigin}
              <p class="fine-print dev-hint">{t('extensionDevDirHint')}</p>
            {/if}
          </details>
          {#if formError}<p class="error" role="alert">{formError}</p>{/if}
          {#if dataset === 'local'}
            <div class="danger-zone">
              {#if !confirmClear}
                <button type="button" class="button text danger-link" onclick={() => confirmClear = true}>
                  <Trash2 size={14} aria-hidden="true" />{t('clearLocalBtn')}
                </button>
              {:else}
                <p class="fine-print">{t('clearLocalConfirm')}</p>
                <div class="dialog-actions">
                  <button type="button" class="button compact" onclick={() => confirmClear = false}>{t('cancel')}</button>
                  <button type="button" class="button compact danger" disabled={pending} onclick={handleClearLocal}>{t('clearLocalBtn')}</button>
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {:else if modal === 'companion'}
        <div class="modal-body">
          <p>{t('webCompanionDesc')}</p>
          <div class="steps-box">
            <p>{t('companionStep1')}</p>
            <p>{t('companionStep2')}</p>
            <p>{t('companionStep3')}</p>
            <button type="button" class="button compact soft copy-ext-btn" onclick={copyExtensionsUrl}>
              <Copy size={13} aria-hidden="true" />{t('copyExtUrl')}
            </button>
          </div>
          <div class="dialog-actions spread">
            <button type="button" class="button" onclick={() => void show('import')}>{t('webTryArchive')}</button>
            <button type="button" class="button primary" onclick={() => { close(); enterLab() }}>{t('installTrial')}</button>
          </div>
        </div>
      {:else if modal === 'export'}
        <div class="modal-body">
          <p>{t('exportPngHint')}</p>
          <label class="check-option"><input type="checkbox" bind:checked={includePrivate} />{t('exportPrivate')}</label>
          {#if formError}<p class="error" role="alert">{formError}</p>{/if}
          <div class="dialog-actions spread">
            <button class="button" onclick={() => { exportSnapshot(snapshot); close(); toast('exported') }}>{t('exportJson')}</button>
            <button class="button primary" disabled={pending} onclick={saveImage}><Download size={14} aria-hidden="true" />{t('exportPng')}</button>
          </div>
        </div>
      {:else if modal === 'directory'}
        <div class="modal-body">
          <label class="search-input"><Search size={16} aria-hidden="true" /><input class="field" aria-label={t('search')} placeholder={t('search')}
            bind:value={query} oninput={() => directoryLimit = 45} /></label>
          <div class="directory">
            {#each directory.slice(0, directoryLimit) as item (item.account.id)}
              <button class="directory-item" onclick={() => { close(); void selectContact(item.account.id) }}>
                <Avatar account={item.account} size={32} />
                <span class="directory-name"><strong>{item.account.name}</strong><small>{displayHandle(item.account)}</small></span>
                <span class="directory-state">{directoryHint(item)}</span><ArrowRight size={14} aria-hidden="true" />
              </button>
            {:else}<p>{t('emptySearch')}</p>{/each}
            {#if directoryLimit < directory.length}<button class="button" onclick={() => directoryLimit += 45}>{t('showMore', { count: directory.length - directoryLimit })}</button>{/if}
          </div>
        </div>
      {:else if modal === 'history'}
        <div class="modal-body">
          <p>{t('historyHint')}</p>
          <div class="periods history-tabs" role="group" aria-label={t('dataActivity')}>
            {#each Object.entries(activityTabs) as [kind, label]}
              {@const kindCount = historyByKind?.get(kind as HistoryKind)?.length || 0}
              <button
                aria-pressed={historyKind === kind}
                class:current={historyKind === kind}
                class:empty-tab={kindCount === 0 && historyKind !== kind}
                onclick={() => { historyKind = kind as HistoryKind; historyLimit = 35 }}
              >
                {t(label)}
                {#if kindCount > 0}<small aria-hidden="true" class="tab-count mono-number">{kindCount}</small>{/if}
              </button>
            {/each}
          </div>
          <div class="directory">
            {#each history.slice(0, historyLimit) as { event, person } (event.id)}
              {@const rawPost = 'postId' in event ? event.postId.split(':')[0] : undefined}
              {@const isNumericPost = Boolean(rawPost && /^\d+$/.test(rawPost))}
              {@const xPath = event.type === 'visit' ? person.handle : isNumericPost ? 'i/web/status/' + rawPost : undefined}
              <div class="directory-item history-row">
                <button type="button" class="history-person-btn" onclick={() => { close(); void selectContact(person.id) }}>
                  <Avatar account={person} size={32} />
                  <span class="directory-name"><strong>{person.name} <small>{displayHandle(person)}</small></strong>
                    <small>{event.at ? shortDate(event.at) : ('observedAt' in event && event.observedAt ? t('observedAt', { date: shortDate(event.observedAt) }) : t('undated'))}
                      {#if event.type === 'visit'} · {t(visitLabels[event.entry])}{/if}
                      {#if event.type === 'reply'} · {t(event.direction === 'outgoing' ? 'sentReplies' : 'receivedReplies')}{/if}
                      {#if 'surface' in event} · {t(surfaceLabels[event.surface])}{/if}
                      {#if event.type === 'impression' && event.exposure !== 'shown'} · {t('labDwell')}{/if}
                      {#if isNumericPost} · {t('postRef', { id: rawPost! })}{/if}</small></span>
                </button>
                {#if xPath && event.source !== 'practice' && event.source !== 'demo'}
                  <a class="button compact icon" href={`https://x.com/${xPath}`} target="_blank" rel="noreferrer"
                    aria-label={t('openOnX')}><ExternalLink size={14} aria-hidden="true" /></a>
                {/if}
              </div>
            {:else}<p>{t('historyEmpty')}</p>{/each}
            {#if historyLimit < history.length}<button class="button" onclick={() => historyLimit += 35}>{t('historyMore')}</button>{/if}
          </div>
        </div>
      {/if}
    </div>
  {/if}
</dialog>

<style>
  .topbar { background: var(--topbar-bg); border-bottom: 1px solid var(--border); position: sticky; top: 0; z-index: 20; backdrop-filter: blur(8px); }
  .top-inner { max-width: 1400px; margin: 0 auto; padding: 0 28px; min-height: 56px; display: flex; align-items: center; gap: 20px; }
  .brand-cluster { display: flex; align-items: center; gap: 10px; }
  .brand { display: flex; align-items: center; gap: 8px; padding: 0; border: 0; background: transparent; white-space: nowrap; }
  .brand strong { color: var(--strong); font-size: var(--fs-lg); font-weight: 740; letter-spacing: -.02em; }
  .brand-mark { display: grid; place-items: center; width: 32px; height: 32px; border-radius: var(--radius-btn); color: var(--brand-ink); background: var(--brand-bg); border: 1px solid var(--brand-border); }
  .dataset-select { position: relative; display: flex; align-items: center; color: var(--muted); }
  .dataset-select select {
    appearance: none; cursor: pointer; min-height: 28px; border: 1px solid var(--border); background: var(--surface-subtle);
    border-radius: 99px; color: var(--ink); padding: 0 22px 0 10px; font-size: 11.5px; font-weight: 620;
  }
  .dataset-select > :global(svg) { position: absolute; right: 7px; pointer-events: none; }

  .main-nav { display: flex; align-self: stretch; gap: 16px; margin-left: 6px; }
  .main-nav button { position: relative; display: inline-flex; align-items: center; gap: 5px; border: 0; background: transparent; color: var(--muted); padding: 0 2px; white-space: nowrap; font-size: 13px; font-weight: 640; }
  .main-nav button:hover, .main-nav .current { color: var(--strong); }
  .main-nav .current::after { position: absolute; content: ''; bottom: -1px; left: 0; right: 0; height: 2px; background: var(--accent); border-radius: 2px 2px 0 0; }
  .top-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; }

  .more-wrap { position: relative; }
  .more-menu {
    position: absolute; right: 0; top: calc(100% + 6px); width: 224px; padding: 6px; display: grid; gap: 2px;
    z-index: 40; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.1);
  }
  .more-menu > button {
    display: flex; align-items: center; gap: 8px; width: 100%; border: 0; background: transparent; text-align: left;
    padding: 8px 9px; border-radius: var(--radius-btn); font-size: 12.5px; font-weight: 560; color: var(--ink);
  }
  .more-menu > button:hover { background: var(--surface-subtle); color: var(--strong); }
  .menu-section { padding: 6px 8px; display: grid; gap: 6px; }
  .menu-label { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 660; color: var(--muted); }
  .theme-pills { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; background: var(--surface-subtle); padding: 3px; border-radius: var(--radius-btn); border: 1px solid var(--border); }
  .theme-pills button { border: 0; background: transparent; border-radius: calc(var(--radius-btn) - 2px); padding: 5px 6px; font-size: 11.5px; font-weight: 620; color: var(--muted); }
  .theme-pills button.current { background: var(--paper); color: var(--strong); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06); }
  .menu-sep { border: 0; border-top: 1px solid var(--border); margin: 4px 0; }

  .container { max-width: 1400px; min-height: calc(100vh - 57px); margin: 0 auto; padding: 18px 28px 28px; }
  .compact-header { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
  .header-left { display: grid; gap: 5px; min-width: 0; }
  .title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .meta-group { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 7px; }
  h1 { font-size: 22px; font-weight: 740; color: var(--strong); letter-spacing: -.025em; line-height: 1.15; }
  .meta-link {
    display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--border); background: var(--paper);
    border-radius: 99px; min-height: 28px; padding: 2px 10px; font-size: 12px; font-weight: 620; color: var(--ink);
  }
  .meta-link:hover { border-color: var(--border-strong); color: var(--strong); }
  .meta-active {
    display: inline-flex; align-items: center; padding: 2px 9px; min-height: 26px; border-radius: 99px;
    background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent-ink); font-size: 11.5px; font-weight: 650;
  }
  .meta-range { color: var(--muted); font-size: 12px; }
  .inline-status { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; font-size: 12.5px; color: var(--muted); }
  .inline-notice { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 12.5px; color: var(--strong); }
  .inline-notice span { display: inline-flex; align-items: center; gap: 6px; }
  .handle-chip { color: var(--strong); font-weight: 680; }
  .status-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--border-strong); }
  .status-dot.running { background: #1e9e63; }
  .audit-toggle { display: inline-flex; align-items: center; gap: 3px; border: 1px solid var(--border); background: var(--paper); border-radius: 99px; padding: 2px 8px; font-size: 11.5px; font-weight: 620; color: var(--ink); }
  .audit-toggle:hover { border-color: var(--border-strong); }
  .link-inline { border: 0; background: transparent; padding: 0; color: var(--focus-ring); font-size: 12px; font-weight: 640; text-decoration: underline; text-underline-offset: 2px; }
  .header-right { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .periods { display: inline-flex; padding: 3px; background: var(--paper); border: 1px solid var(--border); border-radius: var(--radius-btn); gap: 2px; }
  .periods button { border: 0; background: transparent; border-radius: calc(var(--radius-btn) - 2px); padding: 5px 10px; color: var(--muted); font-size: 12px; font-weight: 640; }
  .periods button.current { background: var(--surface-subtle); color: var(--strong); }

  .audit-panel { padding: 12px 14px; margin-bottom: 14px; }
  .audit-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 8px; }
  .audit-head strong { font-size: 12.5px; color: var(--strong); }
  .audit-head span { font-size: 11.5px; color: var(--muted); }
  .audit-panel dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 7px; margin: 0; }
  .audit-panel dl > div { padding: 7px 9px; border-radius: var(--radius-btn); background: var(--surface-subtle); border: 1px solid var(--border); }
  .audit-panel dl > div.truncated { background: var(--tone-focus-tint); border-color: var(--tone-focus-border); }
  .audit-panel dt { font-size: 11px; color: var(--muted); }
  .audit-panel dd { margin: 2px 0 0; font-size: 11.5px; font-weight: 660; color: var(--strong); }

  .workspace { display: grid; grid-template-columns: minmax(0, 1fr) 336px; gap: 16px; align-items: start; }
  .data-note { margin-top: 14px; padding: 10px 14px; border: 1px solid var(--border); border-radius: var(--radius-btn); background: var(--paper); }
  .data-note > div { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
  .data-note p { margin: 0; }

  .toast-area { position: fixed; right: 20px; bottom: 20px; z-index: 40; }
  .toast { display: flex; align-items: center; gap: 7px; padding: 10px 14px; border-radius: var(--radius-btn); background: var(--strong); color: var(--paper); font-size: 12.5px; font-weight: 600; box-shadow: 0 8px 20px rgba(0, 0, 0, 0.16); }

  dialog { border: 0; padding: 0; width: min(520px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); border-radius: var(--radius-panel); background: var(--paper); color: var(--ink); border: 1px solid var(--border); box-shadow: 0 16px 40px rgba(0, 0, 0, 0.14); }
  dialog::backdrop { background: rgba(24, 24, 27, 0.34); backdrop-filter: blur(2px); }
  .dialog-inner { padding: 18px 20px 20px; max-height: calc(100dvh - 26px); display: flex; flex-direction: column; overflow: hidden; }
  .dialog-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; flex-shrink: 0; }
  .dialog-head h2 { color: var(--strong); font-size: 16px; font-weight: 720; }
  .modal-body { display: grid; gap: 12px; font-size: 13px; color: var(--muted); overflow-y: auto; padding-right: 2px; }
  .modal-body p { line-height: 1.55; }
  .file-zone { display: grid; justify-items: center; gap: 5px; padding: 20px; border: 1.5px dashed var(--border-strong); border-radius: var(--radius-card); background: var(--surface-subtle); cursor: pointer; color: var(--strong); transition: border-color .15s, background-color .15s; }
  .file-zone.dragging { border-color: var(--selected-border); background: var(--accent-soft); }
  .file-zone span { font-size: 12px; color: var(--muted); }
  .selected-files { margin: 0; padding-left: 18px; max-height: 110px; overflow: auto; font-size: 12px; color: var(--ink); }
  .fine-print { font-size: 12px; color: var(--muted); }
  .error { color: var(--danger-ink); font-size: 12.5px; font-weight: 650; }
  .dialog-actions { display: flex; justify-content: flex-end; gap: 8px; align-items: center; }
  .dialog-actions.spread { justify-content: space-between; flex-wrap: wrap; }
  .pending-account-banner {
    display: flex; flex-wrap: wrap; align-items: center; gap: 7px; padding: 8px 11px;
    border-radius: var(--radius-btn); background: var(--tone-core-tint); border: 1px solid var(--tone-core-border);
    color: var(--strong); font-size: var(--fs-xs);
  }
  .pending-account-banner.already {
    background: var(--tone-timeline-tint); border-color: var(--tone-timeline-border); color: var(--tone-timeline-ink); font-weight: 640;
  }
  .pending-label { font-weight: 700; color: var(--tone-core-ink); }
  .pending-account-banner small { color: var(--muted); }
  .tech-details { border: 1px solid var(--border); border-radius: var(--radius-btn); padding: 9px 11px; background: var(--surface-subtle); }
  .tech-details summary { cursor: pointer; font-size: var(--fs-xs); font-weight: 650; color: var(--muted); user-select: none; }
  .tech-details[open] summary { margin-bottom: 9px; color: var(--strong); }
  .tech-details .fine-print { margin-top: 8px; }
  .storage-grid.compact > div { background: var(--paper); }

  .list-mode-switch {
    display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 4px;
    border-radius: var(--radius-card); background: var(--surface-subtle); border: 1px solid var(--border);
  }
  .list-mode-switch button {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    border: 1px solid transparent; background: transparent; border-radius: var(--radius-btn);
    padding: 8px 10px; font-size: var(--fs-sm); font-weight: 660; color: var(--muted);
    transition: background-color .15s, border-color .15s, color .15s;
  }
  .list-mode-switch button.current {
    background: var(--paper); border-color: var(--border-strong); color: var(--strong);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
  }
  .mode-count {
    padding: 1px 6px; border-radius: 99px; font-size: 11px; font-weight: 700;
    background: var(--accent-soft); color: var(--accent-ink);
  }

  .list-picker-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 7px; max-height: 132px; overflow: auto; }
  .list-option-card {
    display: flex; align-items: center; justify-content: space-between; gap: 6px; text-align: left;
    padding: 8px 10px; border-radius: var(--radius-btn); border: 1px solid var(--border);
    background: var(--paper); color: var(--ink); font-size: var(--fs-xs); font-weight: 620;
  }
  .list-option-card:hover { border-color: var(--border-strong); background: var(--surface-subtle); }
  .list-option-card.selected {
    border-color: var(--selected-border); background: var(--accent-soft); color: var(--accent-ink);
    box-shadow: 0 0 0 1px var(--selected-border);
  }
  .list-option-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .list-option-meta { flex-shrink: 0; font-size: 11px; opacity: .82; }

  .list-mode-banner {
    display: flex; align-items: center; gap: 7px; padding: 7px 10px; border-radius: var(--radius-btn);
    font-size: var(--fs-xs); font-weight: 650;
  }
  .list-mode-banner.append { background: var(--accent-soft); color: var(--accent-ink); border: 1px solid var(--accent-border); }
  .list-mode-banner.create { background: var(--tone-timeline-tint); color: var(--tone-timeline-ink); border: 1px solid var(--tone-timeline-border); }

  .dev-hint { padding: 8px 10px; border-radius: var(--radius-btn); background: var(--accent-soft); color: var(--accent-ink); border: 1px solid var(--accent-border); }
  .member-add { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: end; }
  .member-suggestions { display: flex; flex-wrap: wrap; gap: 6px; max-height: 92px; overflow: auto; }
  .suggestion-chip { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--border); background: var(--paper); border-radius: 99px; padding: 3px 9px; font-size: 11px; font-weight: 620; color: var(--ink); }
  .suggestion-chip:hover { background: var(--surface-subtle); border-color: var(--border-strong); }
  .suggestion-chip small { color: var(--muted); font-weight: 500; }
  .member-tags { display: flex; flex-wrap: wrap; gap: 6px; }
  .member-tag { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 99px; background: var(--surface-subtle); border: 1px solid var(--border); color: var(--strong); font-size: 12px; font-weight: 620; }
  .member-tag button { border: 0; background: transparent; padding: 0; display: grid; place-items: center; color: var(--muted); }
  .setting-state { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px; border-radius: var(--radius-card); background: var(--surface-subtle); border: 1px solid var(--border); }
  .setting-state strong { color: var(--strong); display: block; margin-bottom: 3px; }
  .storage-grid { display: grid; gap: 8px; margin: 0; }
  .storage-grid > div { padding: 9px 11px; border-radius: var(--radius-btn); background: var(--surface-subtle); border: 1px solid var(--border); }
  .storage-grid dt { font-size: 11px; color: var(--muted); }
  .storage-grid dd { margin: 2px 0 0; font-size: 12.5px; font-weight: 640; color: var(--strong); word-break: break-all; }
  .storage-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .danger-zone { padding-top: 10px; border-top: 1px solid var(--border); display: grid; gap: 8px; }
  .danger-link { justify-self: start; color: var(--danger-ink); padding-inline: 0; }
  .steps-box { padding: 11px 13px; border-radius: var(--radius-card); background: var(--surface-subtle); border: 1px solid var(--border); display: grid; gap: 6px; color: var(--ink); font-size: 12.5px; }
  .copy-ext-btn { justify-self: start; margin-top: 4px; }
  .check-option { display: flex; gap: 8px; align-items: flex-start; color: var(--strong); font-weight: 600; line-height: 1.4; }
  .check-option input { margin-top: 3px; flex-shrink: 0; }
  .search-input { position: relative; display: block; }
  .search-input :global(svg) { position: absolute; left: 11px; top: 11px; color: var(--muted); }
  .search-input .field { padding-left: 34px; }
  .directory { display: grid; gap: 6px; max-height: 360px; overflow: auto; }
  .directory-item { display: flex; align-items: center; gap: 10px; width: 100%; border: 1px solid var(--border); background: var(--paper); border-radius: var(--radius-card); padding: 8px 10px; text-align: left; }
  .directory-item:hover { background: var(--surface-subtle); border-color: var(--border-strong); }
  .history-row { padding: 4px 8px; }
  .history-person-btn {
    display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1;
    border: 0; background: transparent; padding: 4px 2px; text-align: left; border-radius: var(--radius-btn);
  }
  .history-person-btn:hover .directory-name strong { color: var(--accent-ink); text-decoration: underline; }
  .history-tabs { flex-wrap: wrap; }
  .history-tabs button { display: inline-flex; align-items: center; gap: 4px; }
  .history-tabs button.empty-tab { opacity: .55; }
  .tab-count { font-size: 10.5px; opacity: .82; }
  .directory-name { display: grid; min-width: 0; flex: 1; }
  .directory-name strong { color: var(--strong); font-size: 13px; font-weight: 680; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .directory-name small { color: var(--muted); font-size: 11.5px; }
  .directory-state { color: var(--muted); font-size: 11.5px; font-weight: 600; white-space: nowrap; }

  .rename-toggle {
    margin-left: auto; border: 1px solid var(--border); border-radius: var(--radius-btn);
    background: var(--paper); color: var(--accent-strong); font-size: 11.5px; font-weight: 650;
    padding: 3px 9px; white-space: nowrap;
  }
  .rename-toggle:hover { background: var(--accent-soft); }

  @media (max-width: 1120px) { .workspace { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 820px) {
    .top-inner { padding: 8px 12px; flex-wrap: wrap; gap: 8px; }
    .main-nav { order: 3; width: 100%; margin-left: 0; border-top: 1px solid var(--border); padding-top: 4px; gap: 18px; }
    .main-nav button { min-height: 40px; }
    .periods button { min-height: 36px; padding-inline: 10px; }
    .link-inline { display: inline-flex; align-items: center; min-height: 36px; padding-block: 4px; }
    .container { padding: 14px 12px 24px; }
  }
  @media (max-width: 560px) {
    .brand strong { font-size: 15px; }
    .brand-cluster { gap: 6px; }
    .top-actions { gap: 5px; }
    .top-actions .button.compact { padding-inline: 10px; min-height: 38px; }
    .top-actions .button.compact.icon { min-width: 38px; }
    .list-mode-switch button { font-size: 12px; padding: 8px 6px; white-space: nowrap; }
  }
</style>
