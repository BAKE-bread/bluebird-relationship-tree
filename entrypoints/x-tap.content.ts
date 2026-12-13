import { defineContentScript } from 'wxt/utils/define-content-script'
import { trackedOperations } from '../src/capture/x-graphql'
import { X_MATCH } from '../src/data/ports'

const graphqlPath = /\/i\/api\/graphql\/[^/]+\/([A-Za-z0-9_]+)/
const v2NotificationsPath = /\/i\/api\/2\/notifications\/(all|mentions)\.json/
const friendsFollowingPath = /\/i\/api\/1\.1\/friends\/following\/list\.json/i

function extractVariables(rawUrl: string): Record<string, unknown> | undefined {
  try {
    const parsed = new URL(rawUrl, window.location.origin)
    const rawVars = parsed.searchParams.get('variables')
    if (rawVars) {
      const json: unknown = JSON.parse(rawVars)
      return json && typeof json === 'object' && !Array.isArray(json) ? json as Record<string, unknown> : undefined
    }
    const userId = parsed.searchParams.get('user_id')
    if (userId) return { userId }
    return undefined
  } catch {
    return undefined
  }
}

function resolveOperation(url: string): string | undefined {
  const gql = graphqlPath.exec(url)
  if (gql?.[1] && trackedOperations.has(gql[1])) return gql[1]
  const v2 = v2NotificationsPath.exec(url)
  if (v2?.[1] === 'all') return 'NotificationsV2All'
  if (v2?.[1] === 'mentions') return 'NotificationsV2Mentions'
  if (friendsFollowingPath.test(url)) return 'FriendsFollowingList'
  return undefined
}

export default defineContentScript({
  matches: [X_MATCH],
  registration: 'runtime',
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    const marker = '__xTreeTapInstalled'
    const win = window as unknown as Record<string, unknown>
    if (win[marker]) return
    win[marker] = true

    function forward(url: string, textPromise: Promise<string>) {
      const operation = resolveOperation(url)
      if (!operation) return
      const variables = extractVariables(url)
      const pathname = window.location.pathname
      void textPromise.then((text) => {
        if (!text || text.length > 4_000_000) return
        const payload: unknown = JSON.parse(text)
        window.postMessage(
          { source: 'x-tree-tap', operation, variables, pathname, payload },
          window.location.origin,
        )
      }).catch(() => {})
    }

    const originalFetch = window.fetch.bind(window)
    window.fetch = async function (...args: Parameters<typeof fetch>) {
      const response = await originalFetch(...args)
      try {
        const url = typeof args[0] === 'string' ? args[0] : args[0] instanceof Request ? args[0].url : String(args[0] || '')
        if (response.ok && resolveOperation(url)) {
          forward(url, response.clone().text())
        }
      } catch {
        // Ignore read-only clone errors.
      }
      return response
    }

    const originalOpen = XMLHttpRequest.prototype.open
    const originalSend = XMLHttpRequest.prototype.send
    const urlKey = Symbol('xTreeUrl')

    XMLHttpRequest.prototype.open = function (
      this: XMLHttpRequest & { [urlKey]?: string },
      method: string,
      url: string | URL,
      ...rest: unknown[]
    ) {
      this[urlKey] = typeof url === 'string' ? url : String(url)
      return originalOpen.apply(this, [method, url, ...rest] as Parameters<typeof originalOpen>)
    }

    XMLHttpRequest.prototype.send = function (this: XMLHttpRequest & { [urlKey]?: string }, ...args: unknown[]) {
      const url = this[urlKey]
      if (url && resolveOperation(url)) {
        this.addEventListener('load', () => {
          try {
            if (this.status >= 200 && this.status < 300 && typeof this.responseText === 'string') {
              forward(url, Promise.resolve(this.responseText))
            }
          } catch {
            // Ignore non-text responses.
          }
        })
      }
      return originalSend.apply(this, args as Parameters<typeof originalSend>)
    }
  },
})
