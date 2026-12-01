import type { CapturedSignal } from '../model/types'
import type { PageSample, ScanPreset, SyncSection } from '../model/sync'
import type { CaptureSettings, DataStore } from './store'

export const X_MATCH = 'https://x.com/*'
export const contentScriptId = 'x-tree-live-observer'
export const captureSettingsKey = 'xTreeCaptureSettings'

export interface SyncRequest {
  switchAccount?: boolean
  preset?: ScanPreset
  sections?: SyncSection[]
}

export interface AppPorts {
  store: DataStore
  extension: boolean
  bridge?: boolean
  settings(): Promise<CaptureSettings>
  enable(handle?: string, preset?: ScanPreset): Promise<boolean | 'setup'>
  disable(): Promise<void>
  synchronize(options?: boolean | SyncRequest): Promise<void>
  openX(): Promise<void>
  clearLocal(): Promise<void>
  practice(signal: CapturedSignal): Promise<number>
  practiceSample(sample: PageSample): Promise<void>
  subscribe(callback: () => void): () => void
}
