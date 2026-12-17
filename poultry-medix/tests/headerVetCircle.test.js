// Header rule (docs/ROLE_NAVIGATION_SPEC.md "Header"): farmers and guests have no Vet Circle button;
// Vet Student, Intern and Registered Vet see it as soon as the role is switched. The PoultryMedix
// wordmark is never hidden on a phone (it only shrinks).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import { getHeaderActions, getHeaderViews, showsHeaderVetCircle } from '../src/lib/homeTools.js'
import { canAccessVetCircle } from '../src/lib/vetCircleStore.js'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')

test('farmers and guests have no Vet Circle in the header', () => {
  for (const role of ['FARMER', undefined, '', 'GUEST', 'farmer']) {
    assert.equal(showsHeaderVetCircle(role), false, String(role))
    assert.ok(!getHeaderActions(role).includes('vet-circle'))
    assert.deepEqual(getHeaderViews(role), ['handbook'])
  }
})

test('student, intern and registered vet see Vet Circle right after a role switch', () => {
  for (const role of ['VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET', 'registered_vet']) {
    assert.equal(showsHeaderVetCircle(role), true, role)
    assert.deepEqual(getHeaderViews(role), ['vet-circle', 'handbook'])
  }
  // The header is a pure function of the role: switching farmer -> vet -> farmer adds and removes it.
  const sequence = ['FARMER', 'INTERN_VET', 'FARMER'].map((role) => getHeaderActions(role).includes('vet-circle'))
  assert.deepEqual(sequence, [false, true, false])
})

test('header order: points (Home only) · Vet Circle · Handbook · theme · notifications · menu', () => {
  assert.deepEqual(getHeaderActions('REGISTERED_VET'), ['points', 'vet-circle', 'handbook', 'theme', 'notifications', 'menu'])
  assert.deepEqual(getHeaderActions('REGISTERED_VET', { onHome: false }), ['vet-circle', 'handbook', 'theme', 'notifications', 'menu'])
  assert.deepEqual(getHeaderActions('FARMER'), ['points', 'handbook', 'theme', 'notifications', 'menu'])
})

test('the header rule matches who can open Vet Circle', () => {
  for (const role of ['FARMER', 'VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET']) {
    assert.equal(showsHeaderVetCircle(role), canAccessVetCircle(role), role)
  }
})

test('the dashboard header renders Vet Circle only through the role rule', () => {
  const src = read('../src/Dashboard.jsx')
  const button = src.indexOf('className={`header-vet-circle-trigger')
  assert.ok(button > 0)
  const guard = src.lastIndexOf('{showsHeaderVetCircle(role) && (', button)
  assert.ok(guard > 0 && button - guard < 200, 'the Vet Circle button sits inside the role guard')
})

test('the wordmark shrinks on phones but is never hidden', () => {
  const css = read('../src/Dashboard.css')
  assert.ok(!/@container pm-brand[^{]*\{[^@]*display: none/.test(css), 'no container rule hides the wordmark')
  assert.match(css, /@container pm-brand \(max-width: 132px\)[^}]*font-size: 13px !important/)
  const jsx = read('../src/Dashboard.jsx')
  assert.match(jsx, /<span>Poultry<span>Medix<\/span><\/span>/, 'Poultry + Medix wordmark beside the logo')
})

test('a role without a History footer tab (Registered Vet) reaches History from the menu', async () => {
  const { showsMenuHistory, getRoleViews } = await import('../src/lib/homeTools.js')
  for (const role of ['FARMER', 'VET_STUDENT', 'INTERN_VET']) assert.equal(showsMenuHistory(role), false, role)
  assert.equal(showsMenuHistory('REGISTERED_VET'), true)
  assert.ok(getRoleViews('REGISTERED_VET').has('history'))
})
