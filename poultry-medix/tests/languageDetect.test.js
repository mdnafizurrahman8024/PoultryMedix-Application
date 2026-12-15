// First-run language: Bangla for Bangladesh (browser language or Asia/Dhaka / UTC+6), else English.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import { detectDefaultLanguage } from '../src/lib/languageDetect.js'

test('a Bangla browser language picks Bangla', () => {
  assert.equal(detectDefaultLanguage({ languages: ['bn'] }), 'bn')
  assert.equal(detectDefaultLanguage({ languages: ['bn-IN', 'en-US'] }), 'bn')
  assert.equal(detectDefaultLanguage({ languages: ['en-BD'] }), 'bn')
})

test('the Asia/Dhaka time zone picks Bangla even with an English browser', () => {
  assert.equal(detectDefaultLanguage({ languages: ['en-US'], timeZone: 'Asia/Dhaka', timezoneOffset: -360 }), 'bn')
  assert.equal(detectDefaultLanguage({ languages: ['en-GB'], timeZone: 'Asia/Dhaka' }), 'bn')
})

test('a UTC+6 offset picks Bangla when the time zone name is unavailable', () => {
  assert.equal(detectDefaultLanguage({ languages: ['en'], timeZone: '', timezoneOffset: -360 }), 'bn')
})

test('elsewhere the app starts in English', () => {
  assert.equal(detectDefaultLanguage({ languages: ['en-US'], timeZone: 'America/New_York', timezoneOffset: 300 }), 'en')
  assert.equal(detectDefaultLanguage({ languages: ['hi-IN'], timeZone: 'Asia/Kolkata', timezoneOffset: -330 }), 'en')
  assert.equal(detectDefaultLanguage({}), 'en')
})

test('a saved choice wins over detection (i18n reads the saved language first)', () => {
  const source = fs.readFileSync(new URL('../src/i18n.js', import.meta.url), 'utf8')
  assert.match(source, /getStoredLanguage\(\)\s*\|\|\s*detectBrowserDefaultLanguage\(\)/)
})
