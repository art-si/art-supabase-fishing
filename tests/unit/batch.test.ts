import assert from 'node:assert/strict'
import test from 'node:test'
import type { Review, Row } from '../../src/api/catalog'
import type { WaterCase } from '../../src/api/water-cases'
import { batchCommands, canBatch, decisionCode } from '../../src/domain/batch'

const owner = { id: 'me', owner: true, postComments: false }
const reviewer = { ...owner, owner: false }
const pending = { id: 'other', state: 'pending', own: false } as Row

test('bulk review excludes self, stale states and actions outside the operator role', () => {
  assert.equal(canBatch('posts', 'approve', pending, reviewer), true)
  assert.equal(canBatch('posts', 'approve', { ...pending, own: true }, owner), false)
  assert.equal(canBatch('posts', 'approve', pending, owner, { self: true } as Review), false)
  assert.equal(canBatch('posts', 'restore', pending, owner), false)
  assert.equal(canBatch('posts', 'delete', pending, reviewer), false)
  assert.equal(decisionCode('approve'), 'published')
  assert.equal(decisionCode('restore'), 'published')
  assert.deepEqual(batchCommands('history', true), [])
  assert.deepEqual(batchCommands('official', false), [])
})

test('a closed channel keeps historical comments manageable without restoring them', () => {
  const hidden = { ...pending, state: 'hidden' }
  assert.equal(canBatch('comments', 'delete', hidden, owner), true)
  assert.equal(canBatch('comments', 'restore', hidden, owner), false)
  assert.equal(canBatch('comments', 'restore', hidden, { ...owner, postComments: true }), true)
  assert.equal(canBatch('comments', 'approve', hidden, owner), false)
})

test('bulk member actions are limited to speaking permissions for ordinary accounts', () => {
  const member = { ...pending, role: 'member', state: 'member' }
  assert.deepEqual(batchCommands('users', true), ['mute1', 'mute7', 'mute30', 'unmute'])
  assert.deepEqual(batchCommands('users', false), [])
  assert.equal(canBatch('users', 'mute7', member, owner), true)
  assert.equal(canBatch('users', 'mute7', { ...member, id: owner.id }, owner), false)
  assert.equal(canBatch('users', 'mute7', { ...member, state: 'suspended' }, owner), false)
  assert.equal(canBatch('users', 'unmute', { ...member, state: 'muted' }, owner), true)
  for (const role of ['moderator', 'owner']) {
    assert.equal(canBatch('users', 'mute7', { ...member, role }, owner), false)
  }
})

test('report resolutions depend on target availability and shared water case eligibility', () => {
  const detail = { report: { available: true, canHide: false } } as Review
  assert.equal(canBatch('reports', 'hide', pending, reviewer, detail), false)
  assert.equal(canBatch('reports', 'dismiss', pending, reviewer, detail), true)
  assert.equal(canBatch('reports', 'unavailable', pending, reviewer, detail), false)
  const water = { self: false, status: 'pending' } as WaterCase
  assert.equal(canBatch('water', 'actioned', water, reviewer), true)
  assert.equal(canBatch('water', 'actioned', { ...water, self: true }, owner), false)
  assert.equal(canBatch('water', 'dismissed', { ...water, status: 'actioned' }, owner), false)
})

test('mixed lists dispatch by row and keep automatic and self reviews out of bulk changes', () => {
  const lead = { ...pending, state: 'published', kind: 'lead' }
  assert.equal(canBatch('spots', 'withdraw', lead, owner), true)
  assert.equal(canBatch('spots', 'hidden', lead, owner), false)
  const auto = { ...pending, kind: 'reply', reviewPhase: 'automatic' as const }
  assert.equal(canBatch('spots', 'approve', auto, owner), false)
  assert.equal(canBatch('comments', 'approve', auto, reviewer), false)
  const hidden = { report: { available: false, hidden: true, canHide: false } } as Review
  assert.equal(canBatch('reports', 'dismiss', pending, owner, hidden), true)
  assert.equal(canBatch('reports', 'hide', pending, reviewer, hidden), true)
  assert.equal(canBatch('reports', 'dismiss', pending, owner, { ...hidden, self: true }), false)
  const mixed = { ...pending, waterCase: { status: 'pending', self: false } as WaterCase }
  assert.equal(canBatch('reports', 'actioned', mixed, reviewer), true)
  assert.equal(canBatch('reports', 'hide', mixed, reviewer), false)
})
