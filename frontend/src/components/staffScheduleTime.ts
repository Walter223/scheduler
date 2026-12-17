const dateParts = (zone: string) => new Intl.DateTimeFormat('en-CA', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
})

export function shopDate(instant: Date, zone: string) {
  const parts = dateParts(zone).formatToParts(instant)
  return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key)!.value).join('-')
}

// Find the first instant on or after the shop date, including midnight clock changes.
export function shopDayBounds(date: string, zone: string) {
  const midnight = Date.parse(date + 'T00:00:00Z')
  const formatter = dateParts(zone)
  function boundary(guess: number, day: string) {
    let low = guess / 1000 - 86400
    let high = guess / 1000 + 86400
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2)
      if (formatter.format(middle * 1000) < day) low = middle
      else high = middle
    }
    return new Date(high * 1000).toISOString()
  }
  const next = midnight + 86400000
  return [boundary(midnight, date), boundary(next, new Date(next).toISOString().slice(0, 10))]
}

// Round-trip possible offsets to distinguish a valid time from a DST gap or repeated hour.
export function shopInstant(date: string, time: string, zone: string) {
  const text = `${date}T${time}:00`
  const guess = Date.parse(text + 'Z')
  if (!Number.isFinite(guess)) return null
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  })
  function wall(instant: number) {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(({ type, value }) => [type, value]))
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`
  }
  const offsets = new Set([-86400000, 0, 86400000].map(delta => {
    const sample = guess + delta
    return Date.parse(wall(sample) + 'Z') - sample
  }))
  const matches = [...offsets].map(offset => guess - offset).filter(instant => wall(instant) === text)
  return matches.length === 1 ? new Date(matches[0]).toISOString() : null
}

export function addShopDays(date: string, days: number) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
}

export function weekStart(date: string) {
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay()
  return addShopDays(date, -((weekday + 6) % 7))
}

export function shopClock(instant: string, zone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(instant))
}

export function shopOffsetInstant(date: string, time: string, zone: string) {
  const instant = shopInstant(date, time, zone)
  if (!instant) return null
  const offset = (Date.parse(`${date}T${time}:00Z`) - Date.parse(instant)) / 60000
  if (!Number.isInteger(offset)) return null
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')
  const minutes = String(Math.abs(offset) % 60).padStart(2, '0')
  return `${date}T${time}:00${offset < 0 ? '-' : '+'}${hours}:${minutes}`
}
