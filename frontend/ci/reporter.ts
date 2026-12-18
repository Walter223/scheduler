import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter'

type BrowserRow = { test: string; status: string; id: string; failureLocation?: string }
type TimingRow = {
  testKey: string
  fullTitle: string
  durationMs: number
  outcome: TestResult['status']
  attempt: number
}

function safeTitle(title: string) {
  // Auth titles are source labels. Keep ordinary prose and reject components
  // containing URL, query, email, control characters, or opaque token syntax.
  const prose = /^[\p{L}\p{N} ,;()'’/_-]{1,240}$/u
  const opaque = /[A-Za-z0-9_-]{24,}|(?<!\p{L})\/|\/(?!\p{L})/u
  return prose.test(title) && !opaque.test(title) ? title : '[redacted]'
}

function positiveNumber(value = '') {
  return /^[1-9][0-9]{0,8}$/.test(value) ? Number(value) : null
}

export default class SafeCIReporter implements Reporter {
  private tests: BrowserRow[] = []
  private timings: TimingRow[] = []
  private readonly authenticatedTimings: boolean

  constructor({ authenticatedTimings = false } = {}) {
    this.authenticatedTimings = authenticatedTimings
  }

  onTestEnd(test: Pick<TestCase, 'id' | 'location' | 'titlePath'>, result: Pick<TestResult, 'status' | 'error' | 'duration' | 'retry'>) {
    // Export only a source location from the stack, never its message/arguments.
    const file = test.location.file.split('/').pop()
    const site = result.error?.stack?.split(test.location.file + ':')[1]?.match(/^(\d+):\d+/)
    this.tests.push({ test: `${file}:${test.location.line}`, status: result.status, id: test.id,
      ...(site ? { failureLocation: `${file}:${site[1]}` } : {}) })

    if (this.authenticatedTimings) {
      // Playwright's title path is root, project, relative spec, then describe/test titles.
      const [, project, spec, ...titles] = test.titlePath()
      const testKey = createHash('sha256').update(JSON.stringify([project, spec.replaceAll('\\', '/'), ...titles])).digest('hex')
      this.timings.push({
        testKey,
        fullTitle: titles.map(safeTitle).join(' › '),
        durationMs: result.duration,
        outcome: result.status,
        attempt: result.retry + 1,
      })
    }
  }

  async onEnd(result: FullResult) {
    const folder = process.env.MAGNUM_CI_REPORT_DIR
    if (!folder) throw Error('CI browser report directory required')
    mkdirSync(folder, { recursive: true })
    const failed = this.tests.filter(t => !['passed', 'skipped'].includes(t.status)).length
    const skipped = this.tests.filter(t => t.status === 'skipped').length
    writeFileSync(join(folder, 'browser.json'), JSON.stringify({ total: this.tests.length, failed, skipped, status: result.status, tests: this.tests }, null, 2))

    if (this.authenticatedTimings) {
      const { GITHUB_RUN_ID = '', GITHUB_SHA = '', GITHUB_RUN_ATTEMPT, MAGNUM_NIGHTLY_REPETITION } = process.env
      const run = {
        githubRunId: /^[1-9][0-9]{0,19}$/.test(GITHUB_RUN_ID) ? GITHUB_RUN_ID : null,
        githubRunAttempt: positiveNumber(GITHUB_RUN_ATTEMPT),
        commitSha: /^[a-f0-9]{40}$/.test(GITHUB_SHA) ? GITHUB_SHA : null,
        nightlyRepetition: positiveNumber(MAGNUM_NIGHTLY_REPETITION),
      }
      writeFileSync(join(folder, 'test-timings.json'), JSON.stringify({ schemaVersion: 1, run, attempts: this.timings }, null, 2))
    }

    return { status: this.tests.length === 0 || failed > 0 || skipped > 0 ? 'failed' as const : result.status }
  }
}
