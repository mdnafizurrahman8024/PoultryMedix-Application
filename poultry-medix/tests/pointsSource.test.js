// Points: one real source. Signed-in = profiles.total_points + own point_transactions, redeem via the
// redeem_user_points RPC, no client self-awarding. Dev Guest = local sandbox from 0. Guests = 0.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  awardContributionPoints,
  awardVerifiedRolePoints,
  clearMemoryPointsForTests,
  getPointsWalletState,
  redeemRoleSyncedPoints,
  refreshPointsFromServer,
  resolvePointsMode,
  setPointsSession,
  submitOfficialCaseChallengeAnswer,
} from '../src/lib/pointsStore.js'

const USER = '11111111-2222-4333-8444-555555555555'
const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')

/** Minimal Supabase stand-in: profiles.total_points, point_transactions rows and RPC calls. */
function fakeSupabase({ total = 0, rows = [], rpcError = null } = {}) {
  const state = { total, rows, rpcCalls: [] }
  const query = (table) => {
    const q = {
      select: () => q,
      eq: () => q,
      order: () => q,
      limit: async () => ({ data: table === 'point_transactions' ? state.rows : [], error: null }),
      maybeSingle: async () => ({ data: { total_points: state.total }, error: null }),
    }
    return q
  }
  return {
    state,
    from: query,
    rpc: async (name, args) => {
      state.rpcCalls.push({ name, args })
      if (rpcError) return { data: null, error: { message: rpcError } }
      if (name === 'redeem_user_points') {
        state.total -= args.p_amount
        state.rows = [{ id: 'r1', user_id: USER, amount: -args.p_amount, reason: args.p_reason, reference_id: args.p_reference_id, created_at: '2026-12-16T00:00:00Z' }, ...state.rows]
      }
      return { data: state.total, error: null }
    },
  }
}

beforeEach(() => clearMemoryPointsForTests())

test('Dev Guest: local sandbox that starts at 0', async () => {
  setPointsSession({ userId: '', isDevGuest: true })
  assert.equal(resolvePointsMode({ userId: '' }), 'sandbox')
  assert.equal(getPointsWalletState({ userId: '' }).total, 0)
  await awardVerifiedRolePoints({ userId: '', role: 'FARMER', reason: 'weekly_clinical_log', referenceId: 'w1' })
  await awardVerifiedRolePoints({ userId: '', role: 'FARMER', reason: 'weekly_clinical_log', referenceId: 'w1' })
  assert.equal(getPointsWalletState({ userId: '' }).total, 5, 'deduplicated by reference')
})

test('guest preview: 0 points, nothing to earn or redeem', async () => {
  setPointsSession({ userId: '', isDevGuest: false })
  assert.equal(resolvePointsMode({ userId: '' }), 'none')
  awardContributionPoints({ userId: '', role: 'FARMER', referenceId: 'x' })
  assert.equal(getPointsWalletState({ userId: '' }).total, 0)
  await assert.rejects(redeemRoleSyncedPoints({ userId: '', role: 'FARMER', amount: 100 }))
})

test('signed-in: the client never awards itself points', async () => {
  setPointsSession({ userId: USER, isDevGuest: false, initialTotal: 40 })
  assert.equal(resolvePointsMode({ userId: USER }), 'remote')
  assert.equal(getPointsWalletState({ userId: USER }).total, 40, 'starts from profiles.total_points')
  const res = await awardVerifiedRolePoints({ userId: USER, role: 'FARMER', reason: 'weekly_clinical_log', referenceId: 'w2' })
  assert.equal(res.entry, null)
  awardContributionPoints({ userId: USER, role: 'FARMER', referenceId: 'y' })
  const quiz = await submitOfficialCaseChallengeAnswer({ userId: USER, role: 'VET_STUDENT', challengeId: 'challenge-who-aware-stewardship-w48', selectedIndex: 1 })
  assert.equal(quiz.passed, true)
  assert.equal(quiz.pointsAwarded, 0)
  assert.equal(quiz.awaitingServer, true)
  assert.equal(getPointsWalletState({ userId: USER }).total, 40)
})

test('signed-in: balance and ledger come from the server; redeem goes through the RPC and refreshes', async () => {
  setPointsSession({ userId: USER, isDevGuest: false })
  const sb = fakeSupabase({ total: 230, rows: [{ id: 't1', user_id: USER, amount: 5, reason: 'verified_outbreak_report', reference_id: 'abc', created_at: '2026-12-15T00:00:00Z' }] })
  const wallet = await refreshPointsFromServer(sb, { userId: USER })
  assert.equal(wallet.total, 230)
  assert.equal(wallet.transactions.length, 1)
  assert.equal(wallet.transactions[0].points, 5)

  const res = await redeemRoleSyncedPoints({ supabaseClient: sb, userId: USER, role: 'FARMER', amount: 100, reason: 'telemedicine_fee_discount', referenceId: 'R1' })
  assert.equal(sb.state.rpcCalls[0].name, 'redeem_user_points')
  assert.deepEqual(sb.state.rpcCalls[0].args.p_amount, 100)
  assert.equal(res.total, 130, 'balance re-read from the server after redeem')
  assert.equal(getPointsWalletState({ userId: USER }).total, 130)
  assert.equal(getPointsWalletState({ userId: USER }).transactions.length, 2)
})

test('signed-in: a refused redeem leaves the balance untouched', async () => {
  setPointsSession({ userId: USER, isDevGuest: false })
  const sb = fakeSupabase({ total: 120, rpcError: 'Insufficient points' })
  await refreshPointsFromServer(sb, { userId: USER })
  await assert.rejects(redeemRoleSyncedPoints({ supabaseClient: sb, userId: USER, role: 'FARMER', amount: 100, reason: 'telemedicine_fee_discount' }), /Insufficient/)
  assert.equal(getPointsWalletState({ userId: USER }).total, 120)
})

test('header pill and wallet read the same store; no client RPC self-award left', () => {
  const dashboard = read('../src/Dashboard.jsx')
  const wallet = read('../src/veterinary/PointsWalletModal.jsx')
  assert.match(dashboard, /getPointsWalletState\(\{ userId: profile\?\.id \|\| '' \}\)/)
  assert.match(wallet, /getPointsWalletState\(\{ userId \}\)/)
  assert.match(dashboard, /showHeaderPoints = activeView === 'home' && !homeTool/, 'points pill on Home only')
  for (const file of ['../src/lib/pointsStore.js', '../src/veterinary/DataHub.jsx', '../src/veterinary/Telemedicine.jsx', '../src/DiagnosisHub.jsx']) {
    assert.ok(!read(file).includes("rpc('record_clinical_point_reward'"), `${file} does not self-award through the RPC`)
  }
})
