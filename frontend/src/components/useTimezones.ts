import { useEffect, useState } from 'react'

// One catalog per signup/workspace, shared by all locations and their defaults.
export function useTimezones(enabled: boolean) {
  const [zones, setZones] = useState<string[]>([])
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 10000)
    let current = true
    async function load() {
      try {
        const response = await fetch('/auth/signup/timezones', {cache: 'no-store', signal: controller.signal})
        if (!response.ok) throw Error()
        const {timezones} = await response.json()
        if (!Array.isArray(timezones) || !timezones.length ||
            !timezones.every(z => typeof z === 'string' && z.trim())) throw Error()
        if (current) setZones(timezones)
      } catch {
        if (current) setFailed(true)
      } finally {
        window.clearTimeout(timeout)
      }
    }
    void load()
    return () => {
      current = false
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [enabled, attempt])

  const local = Intl.DateTimeFormat().resolvedOptions().timeZone
  return {
    zones, failed, suggested: zones.includes(local) ? local : '',
    retry() {
      setFailed(false)
      setAttempt(n => n + 1)
    },
  }
}
export type TimezoneCatalog = ReturnType<typeof useTimezones>
