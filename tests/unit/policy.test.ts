import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loginIdentifier, passwordIssue } from '../../src/domain/identity'
import { decisions, sections } from '../../src/domain/catalog'

test('mobile handle and mainland formats, and verified email addresses', () => {
  assert.deepEqual(loginIdentifier('dy123456789abc'), { handle: 'DY123456789ABC' })
  assert.deepEqual(loginIdentifier(' +86 138-0000-0000 '), { phone: '+8613800000000' })
  assert.deepEqual(loginIdentifier('8613800000000'), { phone: '+8613800000000' })
  assert.deepEqual(loginIdentifier(' Test@EXAMPLE.COM '), { email: 'test@example.com' })
  for (const key of ['x', '+1', 'DY1', 'a@', '13800', '']) assert.equal(loginIdentifier(key), null)
})
test('specified passwords accept six characters without a composition requirement', () => {
  for (const value of ['', '12345', '😀'.repeat(5)])
    assert.match(passwordIssue(value), /至少需要 6 位/)
  for (const value of [
    '123456',
    'abcdef',
    '钓'.repeat(6),
    '😀'.repeat(6),
    'a'.repeat(72),
    '钓'.repeat(24)
  ])
    assert.equal(passwordIssue(value), '')
  for (const value of ['a'.repeat(73), '钓'.repeat(25), '😀'.repeat(19)])
    assert.match(passwordIssue(value), /过长/)
})
const codes = (section: string, state: string, owner = false) =>
  decisions(section, state, owner, false).map((x) => x.code)
test('never offer self-review, including site owner', () => {
  for (const key of Object.keys(sections))
    assert.deepEqual(decisions(key, 'published', true, true), [])
  assert.deepEqual(codes('users', 'owner', true), [])
  assert.deepEqual(codes('history', 'published', true), [])
})
test('ordinary moderators cannot change site settings, roles or sources', () => {
  for (const key of ['users', 'settings', 'official', 'leads'])
    assert.deepEqual(codes(key, 'published'), [])
  assert.deepEqual(codes('settings', 'disabled', true), [])
  assert.deepEqual(codes('users', 'moderator', true), ['revoke'])
  assert.deepEqual(codes('users', 'muted', true), ['unmute'])
  assert.deepEqual(codes('users', 'member', true), ['grant', 'mute1', 'mute7', 'mute30'])
})
test('review state transitions match existing mobile API', () => {
  assert.deepEqual(codes('comments', 'published'), ['hidden'])
  assert.deepEqual(codes('comments', 'hidden'), ['published'])
  assert.deepEqual(codes('updates', 'pending'), ['published', 'rejected'])
  assert.deepEqual(codes('zones', 'hidden'), [])
  assert.deepEqual(codes('leads', 'withdrawn', true), ['recheck'])
})
test('withdrawn, profile, content and closed reports differ', () => {
  const pick = (state: string, available: boolean, canHide: boolean) =>
    decisions('reports', state, true, false, { available, canHide }).map((x) => x.code)
  assert.deepEqual(pick('pending', false, false), ['unavailable'])
  assert.deepEqual(pick('pending', true, false), ['dismiss'])
  assert.deepEqual(pick('pending', true, true), ['hide', 'dismiss'])
  assert.deepEqual(pick('dismissed', true, true), [])
})
