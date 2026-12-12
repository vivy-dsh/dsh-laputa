import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import { resolvePersonaBinding, type PersonaBinding } from '../src/binding.ts'
import { PersonaCache, type PersonaLimits } from '../src/cache.ts'
import { PersonaCandidates } from '../src/candidates.ts'
import { EngagementStore } from '../src/engagement.ts'
import { PANEL_PREFIX, registerLaputaPanel } from '../src/http.ts'
import { readPersonaDraft, RevisionStore } from '../src/revision.ts'
import { removeDir, tempDir, writePersona } from './helpers.ts'

const LIMITS = { maxSourceBytes: 1024, maxPersonaChars: 4096 }
const dirs: string[] = []

function digest(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function fixture(overrides: Parameters<typeof writePersona>[1] = {}) {
  const root = tempDir()
  dirs.push(root)
  const directory = join(root, 'persona')
  writePersona(directory, overrides)
  const binding = resolvePersonaBinding({ personaId: 'vivy', sourceDir: directory })
  const cache = new PersonaCache(binding, LIMITS)
  cache.load()
  return { root, directory, binding, cache }
}

function storeFixture(
  overrides: Parameters<typeof writePersona>[1] = {},
  limits: PersonaLimits = LIMITS,
) {
  const root = tempDir()
  dirs.push(root)
  const directory = join(root, 'persona')
  writePersona(directory, overrides)
  const stateDirectory = join(root, 'state')
  const binding = resolvePersonaBinding({
    personaId: 'vivy',
    sourceDir: directory,
    stateDir: stateDirectory,
  })
  const store = new RevisionStore(binding, stateDirectory, limits)
  const cache = new PersonaCache(binding, limits, () => {}, store)
  cache.load()
  return { root, directory, stateDirectory, binding, store, cache }
}

function draftDigest(binding: PersonaBinding): string {
  return readPersonaDraft(binding, LIMITS).digest
}

interface Reply {
  readonly status: number | undefined
  readonly body: Record<string, any>
}

type Handler = (req: IncomingMessage, res: ServerResponse) => unknown

function harness(cache: PersonaCache, options: {
  connection?: boolean
  reject?: unknown
  configEditor?: unknown
  agents?: { get(id: string): unknown }
  engagement?: EngagementStore
  onSwitch?: (sessionId: string) => Promise<void>
} = {}) {
  let handler: Handler | undefined
  const ctx = {
    get: (key: string) => {
      if (key === 'configEditor') return options.configEditor
      if (key === 'agents') return options.agents
      if (key === 'webServer') {
        return {
          register(route: { handler: Handler }) {
            handler = route.handler
            return () => {}
          },
        }
      }
      if (key === 'connection') {
        return options.connection === false
          ? undefined
          : { requestRejection: () => options.reject }
      }
      return undefined
    },
  } as unknown as Context
  registerLaputaPanel(ctx, cache, new PersonaCandidates(cache), options.engagement, options.onSwitch)

  async function call(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Reply> {
    if (handler === undefined) throw new Error('panel handler was not registered')
    const chunks = body === undefined
      ? []
      : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]
    const req = Readable.from(chunks) as unknown as IncomingMessage
    Object.assign(req, {
      url: `${PANEL_PREFIX}${path}`,
      method,
      headers: {
        host: '127.0.0.1:3082',
        ...(method === 'POST' && body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
    })
    let status: number | undefined
    let value = ''
    const res = {
      writeHead(code: number) { status = code },
      end(text: string) { value = text },
    } as unknown as ServerResponse
    await handler(req, res)
    return { status, body: JSON.parse(value) as Record<string, any> }
  }

  return { call }
}

afterEach(() => {
  while (dirs.length > 0) removeDir(dirs.pop() as string)
})

describe('panel HTTP API', () => {
  it('requires authenticated same-origin explicit review before approving an immutable candidate', async () => {
    const { cache, store } = storeFixture()
    const owner = new PersonaCandidates(cache)
    const baseline = owner.baseline()
    const candidate = owner.stage({ requestId: 'ticket-1', subjectId: 'subject-1', evidenceIds: ['event-1'],
      summary: 'Clearer identity', files: { 'IDENTITY.MD': 'reviewed identity' },
      expectedBaseRevision: baseline.revision!, expectedDraftDigest: baseline.draftDigest })
    const body = { candidateId: candidate.candidateId, candidateDigest: candidate.candidateDigest, action: 'approve', confirm: true }
    const valid = harness(cache)
    expect((await valid.call('GET', '/candidates')).body.candidates).toHaveLength(1)
    expect((await valid.call('GET', `/candidate?id=${candidate.candidateId}`)).body.candidate.diff.files).toHaveLength(6)
    expect((await valid.call('POST', '/candidate/decide', body)).status).toBe(403)
    const origin = { origin: 'http://127.0.0.1:3082' }
    expect((await harness(cache, { reject: 401 }).call('POST', '/candidate/decide', body, origin)).status).toBe(401)
    expect((await valid.call('POST', '/candidate/decide', { ...body, confirm: false }, origin)).status).toBe(400)
    expect((await valid.call('POST', '/candidate/decide', body, { origin: 'http://foreign.example' })).status).toBe(403)
    expect(store.loadCurrent()?.revision).toBe(1)
    const approved = await valid.call('POST', '/candidate/decide', body, origin)
    expect(approved.status).toBe(200)
    expect(approved.body.candidate).toMatchObject({ status: 'approved', ownerRef: { revision: 2 } })
  })
  it('persists the enabled switch through the host editor without changing persona configuration or files', async () => {
    const { cache, directory } = fixture()
    const entry = { options: { id: 'laputa' } }
    let config = { enabled: true, personaId: 'vivy', retainRevisions: 12 }
    const editor = {
      entries: () => [entry],
      edit: async (target: unknown, update: (current: typeof config) => typeof config) => {
        expect(target).toBe(entry)
        config = update(config)
      },
    }
    const { call } = harness(cache, { configEditor: editor })
    for (const enabled of [false, true]) {
      const reply = await call('POST', '/enabled', { enabled }, { origin: 'http://127.0.0.1:3082' })
      expect(reply.status).toBe(200)
      expect(reply.body.enabled).toBe(enabled)
      expect(config).toEqual({ enabled, personaId: 'vivy', retainRevisions: 12 })
      expect(readFileSync(join(directory, 'IDENTITY.MD'), 'utf8')).toBe('identity')
    }
  })

  it('refuses invalid enabled values and foreign configuration fields', async () => {
    const { cache } = fixture()
    const { call } = harness(cache)
    for (const body of [{ enabled: 'false' }, {}, { enabled: false, sourceDir: '/other' }]) {
      const reply = await call('POST', '/enabled', body, { origin: 'http://127.0.0.1:3082' })
      expect(reply.status).toBe(400)
    }
  })

  it('requires a same-origin authenticated request for the enabled switch', async () => {
    const { cache } = fixture()
    expect((await harness(cache).call('POST', '/enabled', { enabled: false })).status).toBe(403)
    expect((await harness(cache).call('POST', '/enabled', { enabled: false }, { origin: 'https://example.com' })).status).toBe(403)
    expect((await harness(cache, { reject: 401 }).call('POST', '/enabled', { enabled: false }, { origin: 'http://127.0.0.1:3082' })).status).toBe(401)
  })

  it('reports that switching is unavailable when the host config editor is missing', async () => {
    const { cache } = fixture()
    const reply = await harness(cache).call('POST', '/enabled', { enabled: false }, { origin: 'http://127.0.0.1:3082' })
    expect(reply.status).toBe(503)
    expect(reply.body.code).toBe('CONFIG_UNAVAILABLE')
  })

  it('returns status and file details', async () => {
    const { cache } = fixture()
    const { call } = harness(cache)
    const reply = await call('GET', '/status')
    expect(reply.status).toBe(200)
    expect(reply.body.ok).toBe(true)
    expect(reply.body.status.personaId).toBe('vivy')
    expect(reply.body.status.initialized).toBe(true)
    expect(reply.body.fileDetails['IDENTITY.MD'].digest).toBe(digest('identity'))
    expect(reply.body.fileDetails['DREAM.MD'].blank).toBe(true)
    expect(reply.body.fileDetails['DREAM.MD'].exists).toBe(true)
  })

  it('reads one document by exact name', async () => {
    const { cache } = fixture()
    const { call } = harness(cache)
    const reply = await call('GET', '/file?name=IDENTITY.MD')
    expect(reply.status).toBe(200)
    expect(reply.body.content).toBe('identity')
    expect(reply.body.digest).toBe(digest('identity'))
    expect(reply.body.exists).toBe(true)
    expect((await call('GET', '/file?name=../escape')).status).toBe(400)
    expect((await call('GET', '/file?name=NOPE.MD')).body.code).toBe('INVALID_NAME')
  })

  it('replaces one file and reloads the cache', async () => {
    const { directory, cache } = fixture()
    const { call } = harness(cache)
    const reply = await call('POST', '/file', {
      name: 'RELATIONSHIP.MD',
      content: 'peer\n',
      expectedDigest: digest('relationship'),
    })
    expect(reply.status).toBe(200)
    expect(reply.body.ok).toBe(true)
    expect(reply.body.name).toBe('RELATIONSHIP.MD')
    expect(reply.body.reloaded).toBe(true)
    expect(reply.body.status.initialized).toBe(true)
    expect(readFileSync(join(directory, 'RELATIONSHIP.MD'), 'utf8')).toBe('peer\n')
  })

  it('rejects a stale digest with 409', async () => {
    const { cache } = fixture()
    const { call } = harness(cache)
    const reply = await call('POST', '/file', {
      name: 'IDENTITY.MD',
      content: 'new\n',
      expectedDigest: digest('stale'),
    })
    expect(reply.status).toBe(409)
    expect(reply.body.code).toBe('FILE_CHANGED')
  })

  it('maps budget failures to 422', async () => {
    const { cache } = fixture()
    const { call } = harness(cache)
    const reply = await call('POST', '/file', {
      name: 'IDENTITY.MD',
      content: 'x'.repeat(2000),
      expectedDigest: digest('identity'),
    })
    expect(reply.status).toBe(422)
    expect(reply.body.code).toBe('BUDGET_EXCEEDED')
  })

  it('reloads on request', async () => {
    const { directory, cache } = fixture()
    const { call } = harness(cache)
    const before = await call('GET', '/status')
    expect(before.body.status.pendingChanges).toBe(false)
    writePersona(directory, { 'MISSION.MD': 'changed' })
    const reply = await call('POST', '/reload')
    expect(reply.status).toBe(200)
    expect(reply.body.status.chars).toBeGreaterThan(0)
    expect(reply.body.status.pendingChanges).toBe(false)
  })

  it('rejects non-loopback hosts and cross-site origins', async () => {
    const { cache } = fixture()
    const { call } = harness(cache)
    expect((await call('GET', '/status', undefined, { host: 'example.com' })).status).toBe(403)
    expect((await call('POST', '/reload', {}, { origin: 'https://example.com' })).status).toBe(403)
    expect((await call('POST', '/reload', {}, { origin: 'http://127.0.0.1:3082' })).status).toBe(200)
  })

  it('requires the host session check', async () => {
    const { cache } = fixture()
    expect((await harness(cache, { reject: 401 }).call('GET', '/status')).status).toBe(401)
    expect((await harness(cache, { connection: false }).call('GET', '/status')).status).toBe(503)
  })

  it('requires JSON and caps the request body', async () => {
    const { cache } = fixture()
    const { call } = harness(cache)
    expect((await call('POST', '/file', { name: 'IDENTITY.MD' }, { 'content-type': 'text/plain' })).status).toBe(415)
    const oversized = await call('POST', '/file', {
      name: 'IDENTITY.MD',
      content: 'x'.repeat(300 * 1024),
      expectedDigest: digest('identity'),
    })
    expect(oversized.status).toBe(413)
    expect(oversized.body.code).toBe('BODY_TOO_LARGE')
  })

  it('rejects malformed JSON and incomplete payloads', async () => {
    const { cache } = fixture()
    const { call } = harness(cache)
    const malformed = await call('POST', '/file', '{not json')
    expect(malformed.status).toBe(400)
    expect(malformed.body.code).toBe('INVALID_JSON')
    const incomplete = await call('POST', '/file', { name: 'IDENTITY.MD' })
    expect(incomplete.status).toBe(400)
    expect(incomplete.body.code).toBe('INVALID_REQUEST')
  })
})

describe('panel revision API', () => {
  async function editDraft(call: ReturnType<typeof harness>['call']): Promise<void> {
    const reply = await call('POST', '/file', {
      name: 'RELATIONSHIP.MD',
      content: 'peer\n',
      expectedDigest: digest('relationship'),
    })
    expect(reply.status).toBe(200)
    expect(reply.body.reloaded).toBe(false)
  }

  it('reports revision state in the status payload', async () => {
    const { cache } = storeFixture()
    const { call } = harness(cache)
    const reply = await call('GET', '/status')
    expect(reply.status).toBe(200)
    expect(reply.body.status.revision).toBe(1)
    expect(reply.body.status.liveDigest).toMatch(/^[0-9a-f]{64}$/)
    expect(reply.body.status.draftDigest).toBe(reply.body.status.liveDigest)
    expect(reply.body.status.draftInitialized).toBe(true)
    expect(reply.body.status.revisionPending).toBe(false)
    expect(reply.body.status.revisionRetention).toBe(0)
  })

  it('reports the configured retention in status', async () => {
    const { cache } = storeFixture({}, { ...LIMITS, retainRevisions: 3 })
    const { call } = harness(cache)
    const reply = await call('GET', '/status')
    expect(reply.status).toBe(200)
    expect(reply.body.status.revisionRetention).toBe(3)
  })

  it('saves a file to the draft without changing the live revision', async () => {
    const { directory, cache } = storeFixture()
    const { call } = harness(cache)
    await editDraft(call)
    const status = (await call('GET', '/status')).body.status
    expect(status.revision).toBe(1)
    expect(status.revisionPending).toBe(true)
    expect(status.draftDigest).not.toBe(status.liveDigest)
    expect(cache.promptText()).not.toContain('peer')
    expect(readFileSync(join(directory, 'RELATIONSHIP.MD'), 'utf8')).toBe('peer\n')
  })

  it('publishes the draft with compare-and-swap', async () => {
    const { cache } = storeFixture()
    const { call } = harness(cache)
    await editDraft(call)
    const status = (await call('GET', '/status')).body.status

    const reply = await call('POST', '/publish', {
      expectedBaseRevision: 1,
      expectedDraftDigest: status.draftDigest,
    })
    expect(reply.status).toBe(200)
    expect(reply.body.published).toBe(true)
    expect(reply.body.revision).toBe(2)
    expect(reply.body.status.revision).toBe(2)
    expect(reply.body.status.revisionPending).toBe(false)
    expect(cache.promptText()).toContain('peer')

    const again = await call('POST', '/publish', {
      expectedBaseRevision: 2,
      expectedDraftDigest: reply.body.status.draftDigest,
    })
    expect(again.status).toBe(200)
    expect(again.body.published).toBe(false)
    expect(again.body.revision).toBe(2)
  })

  it('rejects a stale base revision with 409', async () => {
    const { cache } = storeFixture()
    const { call } = harness(cache)
    await editDraft(call)
    const status = (await call('GET', '/status')).body.status
    const reply = await call('POST', '/publish', {
      expectedBaseRevision: 7,
      expectedDraftDigest: status.draftDigest,
    })
    expect(reply.status).toBe(409)
    expect(reply.body.code).toBe('REVISION_CONFLICT')
  })

  it('rejects a stale draft digest with 409', async () => {
    const { cache } = storeFixture()
    const { call } = harness(cache)
    await editDraft(call)
    const reply = await call('POST', '/publish', {
      expectedBaseRevision: 1,
      expectedDraftDigest: digest('stale'),
    })
    expect(reply.status).toBe(409)
    expect(reply.body.code).toBe('FILE_CHANGED')
  })

  it('rejects publishing an uninitialized draft with 422', async () => {
    const fixture = storeFixture({ 'MISSION.MD': '', 'IDENTITY.MD': '' })
    const { call } = harness(fixture.cache)
    const reply = await call('POST', '/publish', {
      expectedBaseRevision: null,
      expectedDraftDigest: draftDigest(fixture.binding),
    })
    expect(reply.status).toBe(422)
    expect(reply.body.code).toBe('REVISION_NOT_INITIALIZED')
  })

  it('rolls back by creating a new revision and restoring the draft', async () => {
    const { directory, cache } = storeFixture()
    const { call } = harness(cache)
    await editDraft(call)
    const first = (await call('GET', '/status')).body.status
    await call('POST', '/publish', {
      expectedBaseRevision: 1,
      expectedDraftDigest: first.draftDigest,
    })
    const live = (await call('GET', '/status')).body.status

    const reply = await call('POST', '/rollback', {
      targetRevision: 1,
      expectedBaseRevision: live.revision,
      expectedDraftDigest: live.draftDigest,
    })
    expect(reply.status).toBe(200)
    expect(reply.body.published).toBe(true)
    expect(reply.body.revision).toBe(3)
    expect(reply.body.status.revision).toBe(3)
    expect(readFileSync(join(directory, 'RELATIONSHIP.MD'), 'utf8')).toBe('relationship')

    const history = await call('GET', '/revisions')
    expect(history.status).toBe(200)
    expect(history.body.current).toBe(3)
    expect(history.body.revisions.map((row: { revision: number }) => row.revision)).toEqual([1, 2, 3])
    expect(history.body.revisions[2].restoredFrom).toBe(1)
    expect(history.body.revisions[2].current).toBe(true)
  })

  it('rejects unknown rollback targets and stale bases', async () => {
    const { cache } = storeFixture()
    const { call } = harness(cache)
    const status = (await call('GET', '/status')).body.status
    const unknown = await call('POST', '/rollback', {
      targetRevision: 99,
      expectedBaseRevision: status.revision,
      expectedDraftDigest: status.draftDigest,
    })
    expect(unknown.status).toBe(404)
    expect(unknown.body.code).toBe('REVISION_NOT_FOUND')
  })

  it('rejects rollback with a stale base revision', async () => {
    const { cache } = storeFixture()
    const { call } = harness(cache)
    await editDraft(call)
    const first = (await call('GET', '/status')).body.status
    await call('POST', '/publish', {
      expectedBaseRevision: 1,
      expectedDraftDigest: first.draftDigest,
    })
    const live = (await call('GET', '/status')).body.status
    const reply = await call('POST', '/rollback', {
      targetRevision: 1,
      expectedBaseRevision: 1,
      expectedDraftDigest: live.draftDigest,
    })
    expect(reply.status).toBe(409)
    expect(reply.body.code).toBe('REVISION_CONFLICT')
  })

  it('reports revision_unavailable without a store', async () => {
    const { cache } = fixture()
    const { call } = harness(cache)
    const reply = await call('POST', '/rollback', {
      targetRevision: 1,
      expectedBaseRevision: null,
      expectedDraftDigest: digest('x'),
    })
    expect(reply.status).toBe(503)
    expect(reply.body.code).toBe('REVISION_UNAVAILABLE')
  })

  it('lists history in ascending order with the current revision', async () => {
    const { cache } = storeFixture()
    const { call } = harness(cache)
    const history = await call('GET', '/revisions')
    expect(history.status).toBe(200)
    expect(history.body.current).toBe(1)
    expect(history.body.revisions).toEqual([{
      revision: 1,
      createdAt: expect.any(String),
      parent: null,
      restoredFrom: null,
      contentDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
      current: true,
      source: { actor: 'bootstrap' },
    }])
  })

  it('returns a historical revision with a diff against the live revision', async () => {
    const { cache } = storeFixture()
    const { call } = harness(cache)
    await editDraft(call)
    const draft = (await call('GET', '/status')).body.status
    await call('POST', '/publish', {
      expectedBaseRevision: 1,
      expectedDraftDigest: draft.draftDigest,
    })

    const reply = await call('GET', '/revision?revision=1')
    expect(reply.status).toBe(200)
    expect(reply.body.revision).toBe(1)
    expect(reply.body.liveRevision).toBe(2)
    expect(reply.body.sameAsLive).toBe(false)
    expect(reply.body.manifest.revision).toBe(1)
    expect(reply.body.manifest.contentDigest).toMatch(/^[0-9a-f]{64}$/)
    expect(reply.body.manifest.files['RELATIONSHIP.MD']).toMatchObject({
      bytes: expect.any(Number),
      digest: expect.stringMatching(/^[0-9a-f]{64}$/),
    })
    expect(reply.body.diff.from).toBe(2)
    expect(reply.body.diff.to).toBe(1)

    const relationship = reply.body.diff.files
      .find((file: { name: string }) => file.name === 'RELATIONSHIP.MD')
    expect(relationship).toMatchObject({
      changed: true,
      added: 1,
      removed: 1,
      truncated: false,
    })
    expect(relationship.hunks).toHaveLength(1)
    expect(relationship.hunks[0].lines.map((line: { kind: string }) => line.kind))
      .toEqual(['remove', 'add'])
    expect(relationship.content).toBeUndefined()

    const mission = reply.body.diff.files
      .find((file: { name: string }) => file.name === 'MISSION.MD')
    expect(mission).toMatchObject({ changed: false, added: 0, removed: 0, hunks: [] })
    expect(reply.body.files).toBeUndefined()
  })

  it('returns the live revision without a diff', async () => {
    const { cache } = storeFixture()
    const { call } = harness(cache)
    const reply = await call('GET', '/revision?revision=1')
    expect(reply.status).toBe(200)
    expect(reply.body.sameAsLive).toBe(true)
    expect(reply.body.liveRevision).toBe(1)
    expect(reply.body.diff).toBeNull()
  })

  it('validates revision queries', async () => {
    const { cache } = storeFixture()
    const { call } = harness(cache)
    for (const query of ['?revision=0', '?revision=1.5', '?revision=abc', '']) {
      const reply = await call('GET', `/revision${query}`)
      expect(reply.status).toBe(400)
      expect(reply.body.code).toBe('INVALID_REQUEST')
    }
    const missing = await call('GET', '/revision?revision=99')
    expect(missing.status).toBe(404)
    expect(missing.body.code).toBe('REVISION_NOT_FOUND')
  })

  it('reports revision_unavailable for a revision query without a store', async () => {
    const { cache } = fixture()
    const { call } = harness(cache)
    const reply = await call('GET', '/revision?revision=1')
    expect(reply.status).toBe(503)
    expect(reply.body.code).toBe('REVISION_UNAVAILABLE')
  })

  it('maps a held lock to 503 REVISION_LOCK_TIMEOUT', async () => {
    const { stateDirectory, cache } = storeFixture()
    const { call } = harness(cache)
    writeFileSync(join(stateDirectory, '.revision.lock'), `${JSON.stringify({
      pid: process.pid,
      token: 'held',
      createdAt: new Date().toISOString(),
    })}\n`)
    const status = (await call('GET', '/status')).body.status
    const reply = await call('POST', '/publish', {
      expectedBaseRevision: status.revision,
      expectedDraftDigest: status.draftDigest,
    })
    expect(reply.status).toBe(503)
    expect(reply.body.code).toBe('REVISION_LOCK_TIMEOUT')
  })

  it('maps corrupt revision state to 500 REVISION_STATE_CORRUPT', async () => {
    const { stateDirectory, cache } = storeFixture()
    const { call } = harness(cache)
    writeFileSync(join(stateDirectory, 'current.json'), '{broken\n')
    const reply = await call('GET', '/revisions')
    expect(reply.status).toBe(500)
    expect(reply.body.code).toBe('REVISION_STATE_CORRUPT')
    const detail = await call('GET', '/revision?revision=1')
    expect(detail.status).toBe(500)
    expect(detail.body.code).toBe('REVISION_STATE_CORRUPT')
  })

  it('validates publish and rollback bodies', async () => {
    const { cache } = storeFixture()
    const { call } = harness(cache)
    const badBase = await call('POST', '/publish', {
      expectedBaseRevision: 'one',
      expectedDraftDigest: digest('x'),
    })
    expect(badBase.status).toBe(400)
    expect(badBase.body.code).toBe('INVALID_REQUEST')
    const missing = await call('POST', '/publish', {})
    expect(missing.status).toBe(400)
    expect(missing.body.code).toBe('INVALID_REQUEST')
    const badTarget = await call('POST', '/rollback', {
      targetRevision: 0,
      expectedBaseRevision: null,
      expectedDraftDigest: digest('x'),
    })
    expect(badTarget.status).toBe(400)
    expect(badTarget.body.code).toBe('INVALID_REQUEST')
  })

  it('records the panel as the actor of a publish and a rollback', async () => {
    const { store, cache } = storeFixture()
    const { call } = harness(cache)
    await editDraft(call)
    const draft = (await call('GET', '/status')).body.status
    await call('POST', '/publish', { expectedBaseRevision: 1, expectedDraftDigest: draft.draftDigest })
    expect(store.readRevision(2).manifest.source).toEqual({ actor: 'panel' })
    const live = (await call('GET', '/status')).body.status
    await call('POST', '/rollback', { targetRevision: 1, expectedBaseRevision: 2, expectedDraftDigest: live.draftDigest })
    expect(store.readRevision(3).manifest.source).toEqual({ actor: 'panel' })
  })
})

function liveAgent(id: string, options: { createdAt?: number, started?: boolean } = {}) {
  return {
    session: {
      id,
      header: { createdAt: options.createdAt ?? 0 },
      snapshotEvents: () => (options.started === true ? [{ type: 'turn/start' }] : [{ type: 'session/title' }]),
    },
  }
}

function engageFixture() {
  const root = tempDir()
  dirs.push(root)
  const directory = join(root, 'persona')
  writePersona(directory)
  const binding = resolvePersonaBinding({ personaId: 'vivy', sourceDir: directory })
  const cache = new PersonaCache(binding, LIMITS)
  cache.load()
  const engagement = new EngagementStore(join(root, 'state', 'engagement.json'), () => {}, () => Date.parse('2026-12-12T04:00:00.000Z'))
  engagement.open()
  const agents = new Map<string, unknown>()
  const switched: string[] = []
  const { call } = harness(cache, {
    agents: { get: id => agents.get(id) },
    engagement,
    onSwitch: async (id) => { switched.push(id) },
  })
  return { engagement, agents, switched, call }
}

describe('engagement route', () => {
  it('reports engaged, locked and the cutover for one open Session', async () => {
    const { call, agents, engagement } = engageFixture()
    agents.set('session-a', liveAgent('session-a', { createdAt: Date.parse(engagement.cutover) }))
    const reply = await call('GET', '/engagement?sessionId=session-a')
    expect(reply.status).toBe(200)
    expect(reply.body).toMatchObject({
      ok: true, sessionId: 'session-a', engaged: false, locked: false, cutover: engagement.cutover,
    })
  })

  it('keeps a Session created before the cutover engaged by default', async () => {
    const { call, agents, engagement } = engageFixture()
    agents.set('old', liveAgent('old', { createdAt: Date.parse(engagement.cutover) - 1000 }))
    const reply = await call('GET', '/engagement?sessionId=old')
    expect(reply.body.engaged).toBe(true)
  })

  it('rejects a request without a session id', async () => {
    const { call } = engageFixture()
    expect((await call('GET', '/engagement')).status).toBe(400)
  })

  it('reports a Session nobody has open as not found', async () => {
    const { call } = engageFixture()
    expect((await call('GET', '/engagement?sessionId=missing')).status).toBe(404)
  })

  it('records a switch and re-evaluates that Session', async () => {
    const { call, agents, switched } = engageFixture()
    agents.set('session-a', liveAgent('session-a', { createdAt: Date.parse('2026-12-13T00:00:00.000Z') }))
    const reply = await call('POST', '/engagement', { sessionId: 'session-a', engaged: true }, { origin: 'http://127.0.0.1:3082' })
    expect(reply.status).toBe(200)
    expect(reply.body.engaged).toBe(true)
    expect(switched).toEqual(['session-a'])
    expect((await call('GET', '/engagement?sessionId=session-a')).body.engaged).toBe(true)
  })

  it('refuses to switch a Session after its first Turn', async () => {
    const { call, agents, engagement } = engageFixture()
    const createdAt = Date.parse('2026-12-13T00:00:00.000Z')
    agents.set('started', liveAgent('started', { createdAt, started: true }))
    const reply = await call('POST', '/engagement', { sessionId: 'started', engaged: true }, { origin: 'http://127.0.0.1:3082' })
    expect(reply.status).toBe(409)
    expect(reply.body.code).toBe('SESSION_STARTED')
    expect(engagement.engaged({ id: 'started', createdAt })).toBe(false)
  })

  it('rejects a malformed body', async () => {
    const { call, agents } = engageFixture()
    agents.set('session-a', liveAgent('session-a'))
    const extra = await call('POST', '/engagement', { sessionId: 'session-a', engaged: true, force: true }, { origin: 'http://127.0.0.1:3082' })
    expect(extra.status).toBe(400)
    const wrong = await call('POST', '/engagement', { sessionId: 'session-a', engaged: 'yes' }, { origin: 'http://127.0.0.1:3082' })
    expect(wrong.status).toBe(400)
  })

  it('requires a same-origin POST', async () => {
    const { call, agents } = engageFixture()
    agents.set('session-a', liveAgent('session-a'))
    expect((await call('POST', '/engagement', { sessionId: 'session-a', engaged: true })).status).toBe(403)
  })

  it('requires JSON', async () => {
    const { call, agents } = engageFixture()
    agents.set('session-a', liveAgent('session-a'))
    const reply = await call('POST', '/engagement', { sessionId: 'session-a', engaged: true }, {
      origin: 'http://127.0.0.1:3082',
      'content-type': 'text/plain',
    })
    expect(reply.status).toBe(415)
  })

  it('answers 503 when per-session activation is off', async () => {
    const { cache } = fixture()
    const { call } = harness(cache)
    expect((await call('GET', '/engagement?sessionId=x')).status).toBe(503)
  })

  it('reports a storage failure instead of claiming success', async () => {
    const root = tempDir()
    dirs.push(root)
    writeFileSync(join(root, 'blocked'), 'occupied', { mode: 0o600 })
    const cache = fixture().cache
    const broken = new EngagementStore(join(root, 'blocked', 'engagement.json'), () => {}, () => 0)
    broken.open()
    const agents = new Map<string, unknown>([['session-a', liveAgent('session-a')]])
    const { call } = harness(cache, { agents: { get: id => agents.get(id) }, engagement: broken })
    const reply = await call('POST', '/engagement', { sessionId: 'session-a', engaged: true }, { origin: 'http://127.0.0.1:3082' })
    expect(reply.status).toBe(500)
    expect(reply.body.code).toBe('PERSIST_FAILED')
  })

  it('answers 405 for other methods', async () => {
    const { call } = engageFixture()
    expect((await call('DELETE', '/engagement')).status).toBe(405)
  })
})
