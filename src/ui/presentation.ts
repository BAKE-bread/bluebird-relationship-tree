import { Bell, Eye, HeartHandshake, Home, List, MessageCircle, MousePointer2, Sparkles, UsersRound } from '@lucide/svelte'
import { formatTimelineReason } from '../model/snapshot'
import type { FamilyRoleId, SemanticSlotId } from '../model/snapshot'
import type { BranchId, PeerEvidence } from '../model/tree'
import type { Follow, Surface, VisitEntry } from '../model/types'
import type { SyncSection } from '../model/sync'
import { t } from './i18n'
import type { MessageKey } from './i18n'

export type ThemeId = 'blush' | 'swiss'

export interface ExportPalette {
  bgTop: string
  bgBottom: string
  card: string
  cardBorder: string
  strong: string
  ink: string
  muted: string
  line: string
  ownerBg: string
  ownerBorder: string
  ownerAvatarBg: string
  ownerAvatarInk: string
  partnerLine: string
  summaryBg: string
  summaryBorder: string
  summaryInk: string
  tones: Record<'core' | 'focus' | 'timeline' | 'recent' | 'list', { ink: string; tint: string }>
}

export const exportPalettes: Record<ThemeId, ExportPalette> = {
  blush: {
    bgTop: '#FFF1F7',
    bgBottom: '#EAF4FF',
    card: '#FFFFFF',
    cardBorder: '#DFEAf4',
    strong: '#172536',
    ink: '#27374B',
    muted: '#5C6F84',
    line: '#B5CBE2',
    ownerBg: '#FFFFFF',
    ownerBorder: '#BBD8F6',
    ownerAvatarBg: '#EBF5FF',
    ownerAvatarInk: '#0C5F9E',
    partnerLine: '#7AB8EB',
    summaryBg: '#F4F8FC',
    summaryBorder: '#DFEAf4',
    summaryInk: '#0C5F9E',
    tones: {
      core: { ink: '#B3365F', tint: '#FFF0F5' },
      focus: { ink: '#9E5610', tint: '#FFF5E7' },
      timeline: { ink: '#0D6E76', tint: '#E8F7F8' },
      recent: { ink: '#125EA3', tint: '#EAF4FF' },
      list: { ink: '#5A4942', tint: '#F6F1EE' },
    },
  },
  swiss: {
    bgTop: '#FAFAFA',
    bgBottom: '#F4F4F5',
    card: '#FFFFFF',
    cardBorder: '#E4E4E7',
    strong: '#09090B',
    ink: '#18181B',
    muted: '#5A5A64',
    line: '#D4D4D8',
    ownerBg: '#FFFFFF',
    ownerBorder: '#18181B',
    ownerAvatarBg: '#F4F4F5',
    ownerAvatarInk: '#18181B',
    partnerLine: '#A1A1AA',
    summaryBg: '#F4F4F5',
    summaryBorder: '#E4E4E7',
    summaryInk: '#18181B',
    tones: {
      core: { ink: '#B42318', tint: '#FEF3F2' },
      focus: { ink: '#B54708', tint: '#FFFAEB' },
      timeline: { ink: '#067647', tint: '#ECFDF3' },
      recent: { ink: '#175CD3', tint: '#EFF8FF' },
      list: { ink: '#3F3F46', tint: '#F4F4F5' },
    },
  },
}

export const branchMeta = {
  lists: { title: 'lists', hint: 'listSub', empty: 'emptyLists', Icon: List, tone: 'list', ink: 'var(--tone-list-ink)', tint: 'var(--tone-list-tint)' },
  replies: { title: 'replies', hint: 'repliesSub', empty: 'emptyReplies', Icon: MessageCircle, tone: 'core', ink: 'var(--tone-core-ink)', tint: 'var(--tone-core-tint)' },
  visits: { title: 'visits', hint: 'visitsSub', empty: 'emptyVisits', Icon: MousePointer2, tone: 'focus', ink: 'var(--tone-focus-ink)', tint: 'var(--tone-focus-tint)' },
  timeline: { title: 'timeline', hint: 'timelineSub', empty: 'emptyTimeline', Icon: Eye, tone: 'timeline', ink: 'var(--tone-timeline-ink)', tint: 'var(--tone-timeline-tint)' },
  connections: { title: 'connections', hint: 'connectionsSub', empty: 'emptyConnections', Icon: UsersRound, tone: 'recent', ink: 'var(--tone-recent-ink)', tint: 'var(--tone-recent-tint)' },
} as const

export const semanticMeta: Record<SemanticSlotId, { title: MessageKey; hint: MessageKey; empty: MessageKey; Icon: typeof HeartHandshake; tone: 'core' | 'focus' | 'timeline' | 'recent'; ink: string; tint: string }> = {
  core: { title: 'slotCore', hint: 'slotCoreSub', empty: 'slotCoreEmpty', Icon: HeartHandshake, tone: 'core', ink: 'var(--tone-core-ink)', tint: 'var(--tone-core-tint)' },
  focus: { title: 'slotFocus', hint: 'slotFocusSub', empty: 'slotFocusEmpty', Icon: MousePointer2, tone: 'focus', ink: 'var(--tone-focus-ink)', tint: 'var(--tone-focus-tint)' },
  timeline: { title: 'slotTimeline', hint: 'slotTimelineSub', empty: 'slotTimelineEmpty', Icon: Eye, tone: 'timeline', ink: 'var(--tone-timeline-ink)', tint: 'var(--tone-timeline-tint)' },
  recent: { title: 'slotRecent', hint: 'slotRecentSub', empty: 'slotRecentEmpty', Icon: Sparkles, tone: 'recent', ink: 'var(--tone-recent-ink)', tint: 'var(--tone-recent-tint)' },
}

export const familyRoleMeta: Record<FamilyRoleId, { title: MessageKey; hint: MessageKey; tone: 'core' | 'focus' | 'timeline' | 'recent'; ink: string; tint: string }> = {
  partner: { title: 'rolePartner', hint: 'rolePartnerSub', tone: 'core', ink: 'var(--tone-core-ink)', tint: 'var(--tone-core-tint)' },
  mentors: { title: 'roleMentors', hint: 'roleMentorsSub', tone: 'timeline', ink: 'var(--tone-timeline-ink)', tint: 'var(--tone-timeline-tint)' },
  siblings: { title: 'roleSiblings', hint: 'roleSiblingsSub', tone: 'recent', ink: 'var(--tone-recent-ink)', tint: 'var(--tone-recent-tint)' },
  proteges: { title: 'roleProteges', hint: 'roleProtegesSub', tone: 'focus', ink: 'var(--tone-focus-ink)', tint: 'var(--tone-focus-tint)' },
}

export function branchReason(branch: BranchId, peer: PeerEvidence): string {
  switch (branch) {
    case 'lists': return peer.lists[0] || ''
    case 'replies': return t('replyDayCount', { count: peer.replyDays })
    case 'visits': return t('visitDayCount', { count: peer.visitDays })
    case 'timeline': return formatTimelineReason(peer)
    case 'connections': return t(followLabel(peer.follow))
  }
}

export function displayHandle(peer: { handle?: string; platformId?: string }): string {
  return peer.handle ? `@${peer.handle}` : peer.platformId ? `${t('accountId')} ${peer.platformId}` : ''
}

export function followLabel(follow: Follow | undefined): MessageKey {
  if (!follow) return 'noneFollow'
  if (follow.outgoing === 'yes' && follow.incoming === 'yes') return 'mutual'
  if (follow.outgoing === 'yes') return 'outgoing'
  if (follow.incoming === 'yes') return 'incoming'
  if (follow.outgoing === 'no' && follow.incoming === 'no') return 'noFollow'
  return 'noneFollow'
}

export function showUnknownReverse(follow: Follow | undefined): boolean {
  return Boolean(follow && (follow.outgoing === 'yes' && follow.incoming === 'unknown'
    || follow.incoming === 'yes' && follow.outgoing === 'unknown'))
}

export const surfaceLabels: Record<Surface, MessageKey> = {
  forYou: 'forYou', following: 'following', list: 'list', unknown: 'unknownSurface',
}

export const visitLabels: Record<VisitEntry, MessageKey> = {
  intentional: 'visitDirect', timeline: 'visitTimeline', unknown: 'visitUnknown',
}

export const sectionLabels: Record<SyncSection, MessageKey> = {
  following: 'following',
  followers: 'followers',
  replies: 'sentReplies',
  mentions: 'receivedReplies',
  notifications: 'notificationsSection',
  likes: 'likedPosts',
  bookmarks: 'bookmarks',
  home: 'homeFeedSection',
}

export const extraIcons = { Bell, Home }
