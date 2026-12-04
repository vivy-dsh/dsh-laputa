import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const transport = vi.hoisted(() => ({ register: vi.fn() }))
vi.mock('../../_shared/ipc.mjs', () => ({ callComponent: vi.fn(), registerComponentInternal: transport.register }))
const moduleName = '../internal.mjs'
const { registerLaputaInternal } = await import(moduleName)
const home = process.env.DSH_HOME
beforeEach(() => { vi.clearAllMocks(); process.env.DSH_HOME = 'C:\\laputa-test' })
afterEach(() => { if (home === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = home })

function fixture() {
  const candidates = {
    stage: vi.fn(() => ({ candidateId: 'candidate-1' })),
    baseline: vi.fn(() => ({ revision: 3 })),
    status: vi.fn(() => ({ state: 'staged' })),
    list: vi.fn(() => []),
  }
  // `registerComponentInternal` really reads `webServer.port` before it hands off to the
  // mocked `register`, so a bare `{}` threw "Component web server port is unavailable"
  // as an unhandled rejection in every case of this file.
  registerLaputaInternal({ webServer: { port: 3082 } }, candidates)
  const registration = transport.register.mock.calls[0]![1]
  const body = { subjectId: 'subject-1', requestId: 'request-1', files: { 'IDENTITY.MD': 'reviewed' },
    expectedBaseRevision: 3, expectedDraftDigest: 'draft-digest', evidenceIds: ['event-1'], summary: 'Refine persona' }
  return { candidates, body, handle: registration.handle as (request: unknown) => Promise<unknown> }
}

describe('persona owner IPC with the dream chain as producer', () => {
  it('forwards a proposal to the candidate store and returns its id', async () => {
    const { candidates, body, handle } = fixture()
    await expect(handle({ method: 'POST', path: '/candidates/stage', body })).resolves.toEqual({ candidateId: 'candidate-1' })
    expect(candidates.stage).toHaveBeenCalledWith(body)
  })
  it('prefixes owner domain failures so the caller can read them', async () => {
    const { candidates, body, handle } = fixture()
    candidates.stage.mockImplementationOnce(() => { throw Object.assign(new Error('nope'), { code: 'proposal_field_forbidden' }) })
    await expect(handle({ method: 'POST', path: '/candidates/stage', body }))
      .rejects.toMatchObject({ code: 'PERSONA_PROPOSAL_FIELD_FORBIDDEN' })
  })
  it('keeps the read-only routes available', async () => {
    const { candidates, handle } = fixture()
    await expect(handle({ method: 'POST', path: '/baseline', body: {} })).resolves.toEqual({ revision: 3 })
    await expect(handle({ method: 'POST', path: '/candidates/status', body: { candidateId: 'candidate-1' } })).resolves.toEqual({ state: 'staged' })
    await expect(handle({ method: 'POST', path: '/candidates', body: {} })).resolves.toEqual({ ok: true, candidates: [] })
    expect(candidates.stage).not.toHaveBeenCalled()
  })
  it('does not expose approve or reject through component IPC', async () => {
    const { candidates, body, handle } = fixture()
    await expect(handle({ method: 'POST', path: '/candidate/decide', body }))
      .rejects.toMatchObject({ code: 'LAPUTA_APPROVAL_PANEL_ONLY', message: expect.stringContaining('/dsh-laputa/api/candidate/decide') })
    expect(candidates.stage).not.toHaveBeenCalled()
  })
})
