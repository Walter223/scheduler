export type Detailer = { employee_id: number; period_id: number; assignment_id: number; first_name: string; last_name: string; starts_on: string; ends_on: string | null }
export type Shift = { id: number; assignment_id: number; first_name: string; last_name: string; starts_at: string; ends_at: string; status: string }
export type ShiftPage = { shifts: Shift[]; next_cursor: string | null }
export class ScheduleError extends Error {
  readonly status: number
  readonly code?: string

  constructor(status: number, code?: string) {
    super(code)
    this.status = status
    this.code = code
  }
}

export async function readSchedule<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, cache: 'no-store' })
  if (!response.ok) throw new ScheduleError(response.status)
  return (await response.json() as { data: T }).data
}
