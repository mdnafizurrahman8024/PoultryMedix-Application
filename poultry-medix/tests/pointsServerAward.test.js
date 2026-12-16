// Points are awarded by the database on verification only (no client self-awarding).
// The SQL itself was exercised on a real Postgres (PGlite) when written; these checks keep the
// contract from regressing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = new URL('..', import.meta.url)
const migration = fs.readFileSync(new URL('supabase/migrations/202612210001_points_awarded_on_verification.sql', root), 'utf8')

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return sourceFiles(p)
    return /\.(jsx?|mjs|cjs)$/.test(e.name) ? [p] : []
  })
}

test('the app never asks the server to award itself points', () => {
  for (const dir of ['src', 'server']) {
    for (const file of sourceFiles(fileURLToPath(new URL(dir, root)))) {
      assert.ok(!fs.readFileSync(file, 'utf8').includes('record_clinical_point_reward'), file)
    }
  }
})

test('the migration closes self-awarding and awards on verified events', () => {
  assert.match(migration, /revoke execute on function public\.record_clinical_point_reward\(text, text\) from public, anon, authenticated/)
  assert.match(migration, /revoke all on function public\.pmx_award_points\(uuid, text, text, integer, integer\) from public, anon, authenticated/)
  for (const trigger of [
    'trg_award_points_on_submission_verified',
    'trg_award_points_on_weekly_flock_log',
    'trg_award_points_on_case_challenge_answer',
    'trg_award_points_on_grand_round_held',
  ]) assert.match(migration, new RegExp(`create trigger ${trigger}`))
  assert.match(migration, /new\.status = 'verified' and coalesce\(old\.status, ''\) <> 'verified'/)
})
