import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import SafeCIReporter from './reporter.ts'

const finished = { status: 'passed' as const, startTime: new Date(0), duration: 100 }
const passed = { status: 'passed' as const, retry: 0, duration: 57 }
const sha = '3362bbb1d27761a76942bf61a2b0b8b7703ad9f2'

function reports(t: TestContext, metadata: Record<string, string> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'magnum-reporter-'))
  const env = {
    GITHUB_RUN_ID: '', GITHUB_RUN_ATTEMPT: '', GITHUB_SHA: '', MAGNUM_NIGHTLY_REPETITION: '',
    MAGNUM_CI_REPORT_DIR: folder, ...metadata,
  }
  const previous = Object.entries(env).map(([key, value]) => {
    const original = process.env[key]
    process.env[key] = value
    return [key, original] as const
  })
  t.after(() => {
    for (const [key, original] of previous) {
      if (original === undefined) delete process.env[key]
      else process.env[key] = original
    }
    rmSync(folder, { recursive: true, force: true })
  })
  return folder
}

function declaredTest(titles = ['Staff', 'Schedules', 'shop_manager views crew/lead; hours persist']) {
  return {
    id: 'opaque-test-id',
    location: { file: '/checkout/auth-e2e/nested/admin.spec.ts', line: 12, column: 1 },
    titlePath: () => ['', '', 'nested/admin.spec.ts', ...titles],
  }
}

test('auth timings use source titles and stable keys across retries and checkouts', async t => {
  const folder = reports(t, {
    GITHUB_RUN_ID: '9007199254740993', GITHUB_RUN_ATTEMPT: '3', GITHUB_SHA: sha, MAGNUM_NIGHTLY_REPETITION: '2',
  })
  const reporter = new SafeCIReporter({ authenticatedTimings: true })
  const first = declaredTest()
  reporter.onTestEnd(first, {
    status: 'timedOut', retry: 0, duration: 311,
    error: { message: 'private assertion', stack: `private stack\n    at (${first.location.file}:18:5)` },
  })
  reporter.onTestEnd(first, { ...passed, retry: 1 })
  assert.deepEqual(await reporter.onEnd(finished), { status: 'failed' })
  const read = (name: string) => JSON.parse(readFileSync(join(folder, name), 'utf8'))
  const timing = read('test-timings.json')
  const testKey = timing.attempts[0].testKey
  assert.match(testKey, /^[a-f0-9]{64}$/)
  const fullTitle = 'Staff › Schedules › shop_manager views crew/lead; hours persist'
  assert.deepEqual(timing, {
    schemaVersion: 1,
    run: { githubRunId: '9007199254740993', githubRunAttempt: 3, commitSha: sha, nightlyRepetition: 2 },
    attempts: [
      { testKey, fullTitle, durationMs: 311, outcome: 'timedOut', attempt: 1 },
      { testKey, fullTitle, durationMs: 57, outcome: 'passed', attempt: 2 },
    ],
  })
  assert.deepEqual(read('browser.json'), {
    total: 2, failed: 1, skipped: 0, status: 'passed',
    tests: [
      { test: 'admin.spec.ts:12', status: 'timedOut', id: first.id, failureLocation: 'admin.spec.ts:18' },
      { test: 'admin.spec.ts:12', status: 'passed', id: first.id },
    ],
  })

  process.env.GITHUB_RUN_ID = '9100'
  process.env.MAGNUM_NIGHTLY_REPETITION = ''
  const later = new SafeCIReporter({ authenticatedTimings: true })
  const moved = { ...first, id: 'different-id', location: { ...first.location, file: '/other/checkout/admin.spec.ts', line: 100 } }
  later.onTestEnd(moved, passed)
  later.onTestEnd({ ...moved, titlePath: () => ['', '', 'other/admin.spec.ts', ...first.titlePath().slice(3)] }, passed)
  later.onTestEnd(declaredTest(['Admin', ...first.titlePath().slice(4)]), passed)
  assert.deepEqual(await later.onEnd(finished), { status: 'passed' })
  const next = read('test-timings.json')
  assert.equal(next.run.githubRunId, '9100')
  assert.equal(next.run.nightlyRepetition, null)
  assert.equal(next.attempts[0].testKey, testKey)
  assert.equal(new Set(next.attempts.map((row: { testKey: string }) => row.testKey)).size, 3)
})

test('timings suppress unsafe metadata and include only allowlisted attempt fields', async t => {
  const url = 'https://private.invalid/auth/callback?code=canary'
  const folder = reports(t, {
    GITHUB_RUN_ID: url, GITHUB_RUN_ATTEMPT: '2\ncanary', GITHUB_SHA: 'private-sha', MAGNUM_NIGHTLY_REPETITION: '-1',
  })
  const reporter = new SafeCIReporter({ authenticatedTimings: true })
  const titles = ['Staff', url, 'name@example.invalid', 'unexpected\nnewline', 'Password A9z_417csPwv8mRE7UL1VSy9', 'Opens /auth/callback']
  const attempt = { ...passed, stdout: ['runtime payload'], attachments: [{ body: 'raw attachment' }] }
  reporter.onTestEnd(declaredTest(titles), attempt)
  await reporter.onEnd(finished)
  const timing = JSON.parse(readFileSync(join(folder, 'test-timings.json'), 'utf8'))
  assert.deepEqual(timing.run, { githubRunId: null, githubRunAttempt: null, commitSha: null, nightlyRepetition: null })
  const [row] = timing.attempts
  assert.deepEqual(row, {
    testKey: row.testKey, fullTitle: 'Staff › ' + Array(5).fill('[redacted]').join(' › '),
    durationMs: 57, outcome: 'passed', attempt: 1,
  })
})

test('shared reporter remains fail-closed and emits only the legacy report by default', async t => {
  const folder = reports(t)
  const reporter = new SafeCIReporter()
  assert.deepEqual(await reporter.onEnd(finished), { status: 'failed' })
  reporter.onTestEnd(declaredTest(), { ...passed, status: 'skipped', duration: 0 })
  assert.deepEqual(await reporter.onEnd(finished), { status: 'failed' })
  assert.ok(existsSync(join(folder, 'browser.json')))
  assert.ok(!existsSync(join(folder, 'test-timings.json')))
})
