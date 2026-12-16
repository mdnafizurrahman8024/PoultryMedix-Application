// Points Wallet "Ways to earn": one row per earning reason of the role, each opening the screen where
// that action happens. Same targets as the Android wallet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  POINT_EARN_TARGETS,
  STANDARD_POINT_REWARD,
  VALID_POINT_REASONS_BY_ROLE,
  getPointEarnRows,
  humanizePointReason,
} from '../src/lib/pointsStore.js'

const target = (row) => ({ view: row.view, vetCircleTab: row.vetCircleTab, walletTab: row.walletTab })

test('rows follow the role\'s earning reasons, in order', () => {
  assert.deepEqual(getPointEarnRows('FARMER').map((r) => r.reason), VALID_POINT_REASONS_BY_ROLE.farmer)
  assert.deepEqual(getPointEarnRows('VET_STUDENT').map((r) => r.reason), VALID_POINT_REASONS_BY_ROLE.vet_student)
  assert.deepEqual(getPointEarnRows('INTERN_VET').map((r) => r.reason), VALID_POINT_REASONS_BY_ROLE.intern_vet)
  assert.deepEqual(getPointEarnRows('reg_vet').map((r) => r.reason), VALID_POINT_REASONS_BY_ROLE.reg_vet)
  for (const row of getPointEarnRows('REGISTERED_VET')) assert.equal(row.points, STANDARD_POINT_REWARD)
})

test('each earning row opens the screen where the action happens', () => {
  const expected = {
    verified_outbreak_report: { view: 'data' },
    clinical_submission_verified: { view: 'data' },
    weekly_clinical_log: { view: 'history' },
    handbook_contribution_approved: { view: 'handbook' },
    case_challenge_completed: { view: 'vet-circle', vetCircleTab: 'rounds' },
    intern_rx_cosigned: { view: 'telemedicine' },
    telemedicine_consultation_completed: { view: 'telemedicine' },
    reg_vet_rx_cosign: { view: 'telemedicine' },
    handbook_review_approved: { view: 'handbook' },
    grand_round_session: { view: 'vet-circle', vetCircleTab: 'rounds' },
  }
  const rows = ['FARMER', 'VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET'].flatMap((role) => getPointEarnRows(role))
  for (const row of rows) {
    assert.deepEqual(target(row), { view: undefined, vetCircleTab: undefined, walletTab: undefined, ...expected[row.reason] }, row.reason)
  }
  // Every reason any role can earn has a target.
  for (const reason of Object.values(VALID_POINT_REASONS_BY_ROLE).flat()) assert.ok(POINT_EARN_TARGETS[reason], reason)
})

test('every row label exists in English and Bangla', () => {
  for (const lang of ['en', 'bn']) {
    const strings = JSON.parse(fs.readFileSync(new URL(`../src/locales/${lang}/translation.json`, import.meta.url), 'utf8'))
    for (const { labelKey } of Object.values(POINT_EARN_TARGETS)) assert.equal(typeof strings[labelKey], 'string', `${lang}: ${labelKey}`)
    for (const k of ['walletTabWaysToEarn', 'walletWaysToEarnIntro']) assert.equal(typeof strings[k], 'string', `${lang}: ${k}`)
  }
  const en = JSON.parse(fs.readFileSync(new URL('../src/locales/en/translation.json', import.meta.url), 'utf8'))
  assert.equal(en.earnRowOutbreakReport, 'Verified outbreak / surveillance report')
  assert.equal(en.earnRowGrandRound, 'Grand round session')
})

test('a reason without a translation gets a readable label', () => {
  assert.equal(humanizePointReason('weekly_flock_audit'), 'Weekly flock audit')
  assert.equal(humanizePointReason(''), '')
})
