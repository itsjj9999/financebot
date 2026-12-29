import './env.js'
import process from 'node:process'

// Timezone used for report-day boundaries. Configurable via the REPORT_TIME_ZONE
// environment variable (any IANA zone name, e.g. "UTC", "Europe/London").
export const REPORT_TIME_ZONE = process.env.REPORT_TIME_ZONE || 'UTC'

export function dateInTimeZone (value = new Date(), timeZone = REPORT_TIME_ZONE) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid date: ${value}`)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date)
  const get = type => parts.find(part => part.type === type)?.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function reportDate () {
  return dateInTimeZone(new Date())
}

// "2026-12-29", -1 -> "2026-12-28"
export function shiftDate (date, days) {
  const moved = new Date(`${date}T12:00:00Z`)
  moved.setUTCDate(moved.getUTCDate() + days)
  return moved.toISOString().slice(0, 10)
}

export function validateReportDate (value) {
  let real = false
  try {
    real = /^\d{4}-\d{2}-\d{2}$/.test(value || '') && shiftDate(value, 0) === value
  } catch {}
  if (!real) throw new Error(`Date must be a real day written as YYYY-MM-DD, not "${value ?? ''}".`)
  return value
}
