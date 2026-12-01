const dayMs = 86_400_000
const formatters = new Map<string, Intl.DateTimeFormat>()

export function timeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

export function dayKey(at: string | Date, zone: string): string {
  let formatter = formatters.get(zone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', calendar: 'gregory', numberingSystem: 'latn',
    })
    formatters.set(zone, formatter)
  }
  return formatter.format(new Date(at))
}

export function dayNumber(key: string): number {
  return Date.parse(`${key}T00:00:00Z`) / dayMs
}

export function moveDays(at: string | Date, amount: number): string {
  return new Date(new Date(at).getTime() + amount * dayMs).toISOString()
}
