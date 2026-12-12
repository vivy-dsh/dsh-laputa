import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  EngagementStore,
  ENGAGEMENT_FILE,
  hasStarted,
  parseEngagement,
} from '../src/engagement.ts'
import { removeDir, tempDir } from './helpers.ts'

const dirs: string[] = []

function fixture(now = Date.parse('2026-12-12T04:00:00.000Z')) {
  const root = tempDir()
  dirs.push(root)
  const directory = join(root, 'state')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const file = join(directory, ENGAGEMENT_FILE)
  const warnings: string[] = []
  const store = new EngagementStore(file, message => { warnings.push(message) }, () => now)
  return { root, file, warnings, store }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) removeDir(dir)
})

describe('engagement file', () => {
  it('seeds a fresh file with a frozen cutover', () => {
    const { file, store } = fixture()
    store.open()
    expect(store.cutover).toBe('2026-12-12T04:00:00.000Z')
    const written = JSON.parse(readFileSync(file, 'utf8')) as { version: number, cutover: string, sessions: object }
    expect(written).toEqual({ version: 1, cutover: '2026-12-12T04:00:00.000Z', sessions: {} })
  })

  it('keeps the first cutover across a restart', () => {
    const { file, store } = fixture()
    store.open()
    const reopened = new EngagementStore(file, () => {}, () => Date.parse('2026-12-20T00:00:00.000Z'))
    reopened.open()
    expect(reopened.cutover).toBe('2026-12-12T04:00:00.000Z')
  })

  it('treats a Session created before the cutover as engaged, a later one as not', () => {
    const { store } = fixture()
    store.open()
    const cutover = Date.parse(store.cutover)
    expect(store.engaged({ id: 'old', createdAt: cutover - 1 })).toBe(true)
    expect(store.engaged({ id: 'new', createdAt: cutover })).toBe(false)
  })

  it('lets a record override the cutover in both directions', () => {
    const { store } = fixture()
    store.open()
    const cutover = Date.parse(store.cutover)
    store.set('old', false)
    store.set('new', true)
    expect(store.engaged({ id: 'old', createdAt: cutover - 1 })).toBe(false)
    expect(store.engaged({ id: 'new', createdAt: cutover })).toBe(true)
  })

  it('persists a switch and reads it back from a fresh store', () => {
    const { file, store } = fixture()
    store.open()
    store.set('session-a', true)
    const reopened = new EngagementStore(file, () => {}, () => 0)
    reopened.open()
    expect(reopened.engaged({ id: 'session-a', createdAt: 0 })).toBe(true)
  })

  it('leaves the live value unchanged when the write fails', () => {
    const { root, store } = fixture()
    store.open()
    const blocked = new EngagementStore(join(root, 'not-a-directory', ENGAGEMENT_FILE), () => {}, () => 0)
    writeFileSync(join(root, 'not-a-directory'), 'occupied', { mode: 0o600 })
    blocked.open()
    expect(() => blocked.set('session-b', true)).toThrow()
    expect(blocked.engaged({ id: 'session-b', createdAt: Number.MAX_SAFE_INTEGER })).toBe(false)
  })

  it('moves a corrupt file aside, warns, and starts empty', () => {
    const { file, warnings, store } = fixture()
    writeFileSync(file, '{ not json', { mode: 0o600 })
    store.open()
    expect(warnings.join('\n')).toContain('moved aside')
    const siblings = readdirSync(join(file, '..'))
    expect(siblings.some(name => name.startsWith(`${ENGAGEMENT_FILE}.bad-`))).toBe(true)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ version: 1, sessions: {} })
  })

  it('treats an unknown version as unusable instead of merging it', () => {
    const { file, warnings, store } = fixture()
    writeFileSync(file, JSON.stringify({ version: 2, cutover: '2026-01-01T00:00:00.000Z', sessions: { a: true } }), { mode: 0o600 })
    store.open()
    expect(warnings.join('\n')).toContain('moved aside')
    // The replaced file's `a: true` is not merged: only the cutover rule applies.
    expect(store.engaged({ id: 'a', createdAt: Date.parse('2030-01-01T00:00:00.000Z') })).toBe(false)
  })

  it('writes the file with owner-only permissions', () => {
    const { file, store } = fixture()
    store.open()
    store.set('session-c', true)
    if (process.platform === 'win32') return
    expect(statSync(file).mode & 0o777).toBe(0o600)
  })
})

describe('parseEngagement', () => {
  const valid = { version: 1, cutover: '2026-12-12T04:00:00.000Z', sessions: { a: true, b: false } }

  it('round-trips a valid record', () => {
    expect(parseEngagement(JSON.stringify(valid))).toEqual(valid)
  })

  it.each([
    ['not json', '{'],
    ['not an object', '[]'],
    ['wrong version', JSON.stringify({ ...valid, version: 2 })],
    ['bad cutover', JSON.stringify({ ...valid, cutover: 'yesterday' })],
    ['missing cutover', JSON.stringify({ version: 1, sessions: {} })],
    ['sessions not an object', JSON.stringify({ ...valid, sessions: [] })],
    ['non-boolean switch', JSON.stringify({ ...valid, sessions: { a: 'yes' } })],
    ['empty session id', JSON.stringify({ ...valid, sessions: { '': true } })],
  ])('rejects %s', (_label, text) => {
    expect(parseEngagement(text)).toBeUndefined()
  })
})

describe('hasStarted', () => {
  it('is false for a Session that only logged commands, titles or plan mode', () => {
    expect(hasStarted([{ type: 'session/title' }, { type: 'command/done' }, { type: 'plan/mode' }])).toBe(false)
  })

  it('is true once a Turn started', () => {
    expect(hasStarted([{ type: 'session/title' }, { type: 'turn/start' }])).toBe(true)
  })
})
