import { z } from 'zod'
import { accountSchema, capturedSchema } from './types'
import type { Account } from './types'

export const sections = ['following', 'followers', 'replies', 'mentions', 'notifications', 'likes', 'bookmarks', 'home'] as const
export const syncTimeoutMs = 5 * 60 * 1000
export const sectionSchema = z.enum(sections)
export type SyncSection = typeof sections[number]

export const scanPresetSchema = z.enum(['lite', 'standard', 'deep'])
export type ScanPreset = z.infer<typeof scanPresetSchema>

export const scanPresetLimits: Record<ScanPreset, Record<SyncSection, number>> = {
  lite: { following: 80, followers: 80, replies: 50, mentions: 50, notifications: 50, likes: 50, bookmarks: 50, home: 30 },
  standard: { following: 200, followers: 200, replies: 100, mentions: 100, notifications: 100, likes: 100, bookmarks: 100, home: 50 },
  deep: { following: 500, followers: 500, replies: 200, mentions: 200, notifications: 200, likes: 200, bookmarks: 200, home: 100 },
}

export const pageSampleSchema = z.object({
  owner: accountSchema,
  section: sectionSchema,
  at: z.iso.datetime(),
  people: z.array(accountSchema).max(500),
  reciprocalIds: z.array(z.string().min(1).max(180)).max(500).optional(),
  signals: z.array(capturedSchema).max(500),
  cap: z.number().int().positive().optional(),
  totalAvailable: z.number().int().nonnegative().optional(),
  truncated: z.boolean().optional(),
  status: z.enum(['sampled', 'empty', 'unavailable']),
})
export type PageSample = z.infer<typeof pageSampleSchema>

export type SyncState = {
  status: 'syncing' | 'ready' | 'partial' | 'login' | 'mismatch' | 'unavailable' | 'connected'
  at: string
  completed: number
  totalSections?: number
  preset?: ScanPreset
  currentSection?: SyncSection
  owner?: string
}

export function sectionPath(section: SyncSection, owner: string): string {
  switch (section) {
    case 'following': return `/${owner}/following`
    case 'followers': return `/${owner}/followers`
    case 'replies': return `/${owner}/with_replies`
    case 'mentions': return '/notifications/mentions'
    case 'notifications': return '/notifications'
    case 'likes': return `/${owner}/likes`
    case 'bookmarks': return '/i/bookmarks'
    case 'home': return '/home'
  }
}

export function acceptedSectionPaths(section: SyncSection, owner: string): string[] {
  const lower = owner.toLowerCase()
  switch (section) {
    case 'following': return [`/${lower}/following`]
    case 'followers': return [`/${lower}/followers`, `/${lower}/verified_followers`]
    case 'replies': return [`/${lower}/with_replies`]
    case 'mentions': return ['/notifications/mentions']
    case 'notifications': return ['/notifications']
    case 'likes': return [`/${lower}/likes`, '/i/history/likes']
    case 'bookmarks': return ['/i/bookmarks', '/i/history']
    case 'home': return ['/home']
  }
}

export function emptyPage(owner: Account, section: SyncSection, cap?: number): PageSample {
  return {
    owner,
    section,
    at: new Date().toISOString(),
    people: [],
    signals: [],
    ...(cap ? { cap } : {}),
    status: 'unavailable',
  }
}
