import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolvePersonaBinding } from '../src/binding.ts'
import { PersonaCache } from '../src/cache.ts'
import { PersonaCandidates, type CandidateInput } from '../src/candidates.ts'
import { RevisionStore } from '../src/revision.ts'
import { removeDir, tempDir, writePersona } from './helpers.ts'

const dirs: string[] = []
afterEach(() => { while (dirs.length) removeDir(dirs.pop()!) })
function fixture(initialized = true, retainRevisions = 0) {
  const root = tempDir(); dirs.push(root)
  const directory = join(root, 'persona')
  writePersona(directory, initialized ? {} : { 'IDENTITY.MD': '' })
  const binding = resolvePersonaBinding({ personaId: 'vivy', sourceDir: directory, stateDir: join(root, 'state') })
  const limits = { maxSourceBytes: 4096, maxPersonaChars: 16000, retainRevisions }
  const revisions = new RevisionStore(binding, binding.stateDirectory, limits)
  const cache = new PersonaCache(binding, limits, () => {}, revisions)
  cache.load()
  const owner = new PersonaCandidates(cache)
  const baseline = owner.baseline()
  const input: CandidateInput = { requestId: 'ticket-1', subjectId: 'subject-1', evidenceIds: ['event-2', 'event-1'],
    summary: 'Use clearer boundaries', files: { 'IDENTITY.MD': 'reviewed identity' },
    expectedBaseRevision: baseline.revision!, expectedDraftDigest: baseline.draftDigest }
  return { directory, revisions, cache, owner, input }
}

describe('immutable persona candidates', () => {
  it('stages idempotently outside draft/live, exposes source/diff, and publishes only on owner decision', () => {
    const { directory, revisions, cache, owner, input } = fixture()
    const session = cache.session({})
    const candidate = owner.stage(input)
    expect(owner.stage(input)).toEqual(candidate)
    expect(revisions.loadCurrent()?.revision).toBe(1)
    expect(readFileSync(join(directory, 'IDENTITY.MD'), 'utf8')).toBe('identity')
    const detail = owner.detail(candidate.candidateId)
    expect(detail.evidenceIds).toEqual(['event-1', 'event-2'])
    expect(detail.diff.files.find(file => file.name === 'IDENTITY.MD')?.changed).toBe(true)
    const result = owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')
    expect(result).toMatchObject({ status: 'approved', ownerRef: { personaId: 'vivy', revision: 2 }, draftSynced: true })
    expect(revisions.loadCurrent()?.files['IDENTITY.MD'].toString()).toBe('reviewed identity')
    // The draft follows the approved content, so the next publish cannot revert the persona.
    expect(readFileSync(join(directory, 'IDENTITY.MD'), 'utf8')).toBe('reviewed identity')
    expect(cache.status().revisionPending).toBe(false)
    expect(session.revision).toBe(1)
    expect(cache.session({}).revision).toBe(2)
    expect(owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')).toEqual(result)
    expect(owner.stage(input)).toEqual(result)
  })
  it('refuses when a draft edit changes a file the proposal leaves alone', () => {
    const { directory, owner, revisions, input } = fixture()
    const candidate = owner.stage(input)
    // The proposal touches IDENTITY.MD only; an unpublished edit elsewhere must still stop it,
    // because publishing would leave the reviewer's draft version behind for good.
    writeFileSync(join(directory, 'DARK.MD'), 'a fear the reviewer never saw')
    expect(() => owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')).toThrow('draft changed')
    expect(revisions.loadCurrent()?.revision).toBe(1)
    expect(owner.status(candidate.candidateId).status).toBe('pending')
  })
  it('approves a proposal made against an older revision by replaying only its own change', () => {
    const { directory, owner, revisions, input } = fixture()
    const candidate = owner.stage(input)
    // The owner publishes their own edit after the proposal was staged.
    writeFileSync(join(directory, 'IDENTITY.MD'), 'identity + owner edit')
    revisions.publish({ expectedBaseRevision: 1, expectedDraftDigest: owner.baseline().draftDigest })
    const live = () => revisions.loadCurrent()!.files['IDENTITY.MD'].toString('utf8')
    expect(live()).toBe('identity + owner edit')
    const decided = owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')
    expect(decided.status).toBe('approved')
    expect(decided.ownerRef?.revision).toBe(3)
    expect(decided.rebased).toEqual(['IDENTITY.MD'])
    // The proposal replaced one line, and that line was still findable: today's surrounding text stays
    // and only the reviewed line is swapped in.
    expect(live()).toBe('reviewed identity + owner edit')
    // The reviewer may read what will actually happen before deciding.
    expect(owner.detail(candidate.candidateId).rebased).toBe(true)
  })
  it('replays a one-line append when the same proposal would otherwise conflict', () => {
    const { owner, revisions } = fixture()
    const base = owner.baseline()
    const identity = (base.files as Record<string, string>)['IDENTITY.MD']
    const stage = (requestId: string, line: string) => owner.stage({ requestId, subjectId: 's', evidenceIds: [`e-${requestId}`],
      summary: requestId, files: { 'IDENTITY.MD': `${identity}\n- ${line}\n` },
      expectedBaseRevision: base.revision!, expectedDraftDigest: base.draftDigest } as CandidateInput)
    const first = stage('r1', '第一条')
    const second = stage('r2', '第二条')
    expect(owner.decide(first.candidateId, first.candidateDigest, 'approve').status).toBe('approved')
    // Second was staged against revision 1 too: its one line is appended after revision 2's line,
    // byte for byte what the proposal added, instead of being refused.
    const decided = owner.decide(second.candidateId, second.candidateDigest, 'approve')
    expect(decided.status).toBe('approved')
    expect(decided.rebased).toEqual(['IDENTITY.MD'])
    const head = revisions.loadCurrent()!.files['IDENTITY.MD'].toString('utf8')
    expect(head).toBe(`${identity}\n- 第一条\n\n- 第二条\n`)
  })
  it('rejects once, retains its audit record and never changes live content', () => {
    const { owner, revisions, input } = fixture()
    const candidate = owner.stage(input)
    expect(owner.decide(candidate.candidateId, candidate.candidateDigest, 'reject').status).toBe('rejected')
    expect(owner.list()).toHaveLength(1)
    expect(() => owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')).toThrow('already decided')
    expect(revisions.loadCurrent()?.revision).toBe(1)
  })
  it('recovers an owner commit without its receipt and cannot subsequently reject it', () => {
    const { owner, revisions, input } = fixture()
    const candidate = owner.stage(input)
    owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')
    rmSync(join(owner.directory, `${candidate.candidateId}.decision.json`))
    expect(owner.status(candidate.candidateId)).toMatchObject({ status: 'approved', ownerRef: { revision: 2 } })
    expect(() => owner.decide(candidate.candidateId, candidate.candidateDigest, 'reject')).toThrow('already decided')
    expect(owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve').status).toBe('approved')
    expect(revisions.count()).toBe(2)
  })
  it('fails closed for disabled/uninitialized personas, invalid files and tampered content', () => {
    const { owner, cache, input } = fixture()
    expect(() => owner.stage({ ...input, files: { '../../x': 'bad' } } as CandidateInput)).toThrow()
    const candidate = owner.stage(input)
    writeFileSync(join(owner.directory, `${candidate.candidateId}.json`), '{}')
    expect(() => owner.detail(candidate.candidateId)).toThrow('integrity')
    cache.markDisabled()
    expect(() => owner.stage(input)).toThrow('disabled or uninitialized')
    const uninitialized = fixture(false)
    expect(() => uninitialized.owner.stage(uninitialized.input)).toThrow('disabled or uninitialized')
    expect(uninitialized.revisions.count()).toBe(0)
  })
  it('does not mistake an orphan revision before a failed pointer update for a committed approval', () => {
    const { owner, revisions, cache, input } = fixture()
    const pointer = readFileSync(join(revisions.stateDirectory, 'current.json'))
    const candidate = owner.stage(input)
    owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')
    writeFileSync(join(revisions.stateDirectory, 'current.json'), pointer)
    rmSync(join(owner.directory, `${candidate.candidateId}.decision.json`))
    rmSync(join(revisions.stateDirectory, 'candidate-commits', `${candidate.candidateId}.json`))
    cache.reload()
    expect(owner.status(candidate.candidateId).status).toBe('pending')
    expect(owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')).toMatchObject({ ownerRef: { revision: 3 } })
  })
  it('retains owner commit proof across later manual publishes and revision pruning', () => {
    const { owner, revisions, directory, input } = fixture(true, 2)
    const candidate = owner.stage(input)
    owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')
    rmSync(join(owner.directory, `${candidate.candidateId}.decision.json`))
    rmSync(join(revisions.stateDirectory, 'candidate-commits', `${candidate.candidateId}.json`))
    for (const base of [2, 3, 4]) {
      writeFileSync(join(directory, 'IDENTITY.MD'), `manual-${base}`)
      revisions.publish({ expectedBaseRevision: base, expectedDraftDigest: owner.baseline().draftDigest })
    }
    expect(owner.status(candidate.candidateId)).toMatchObject({ status: 'approved', ownerRef: { revision: 2 } })
    expect(revisions.readRevision(2).manifest.source?.note).toBe(`candidate:${candidate.candidateId}`)
  })
  it('does not overwrite a draft edited after a crashed approval', () => {
    const { directory, owner, revisions, input } = fixture()
    const candidate = owner.stage(input)
    owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')
    rmSync(join(owner.directory, `${candidate.candidateId}.decision.json`))
    writeFileSync(join(directory, 'IDENTITY.MD'), 'late human edit')
    const recovered = owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')
    expect(recovered).toMatchObject({ status: 'approved', ownerRef: { revision: 2 } })
    expect(readFileSync(join(directory, 'IDENTITY.MD'), 'utf8')).toBe('late human edit')
    expect(revisions.count()).toBe(2)
  })
  it('refuses to publish a draft copied from an older revision', () => {
    const { directory, owner, revisions, input } = fixture()
    const candidate = owner.stage(input)
    owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')
    const previous = readFileSync(join(directory, 'IDENTITY.MD'), 'utf8')
    writeFileSync(join(directory, 'IDENTITY.MD'), 'newer identity')
    revisions.publish({ expectedBaseRevision: 2, expectedDraftDigest: owner.baseline().draftDigest })
    writeFileSync(join(directory, 'IDENTITY.MD'), previous)
    try {
      revisions.publish({ expectedBaseRevision: 3, expectedDraftDigest: owner.baseline().draftDigest })
      throw new Error('expected the stale draft to be refused')
    } catch (error) {
      expect((error as { code?: string }).code).toBe('persona_draft_stale')
    }
  })
})

describe('proposal metadata the panel reads', () => {
  it('stamps the staging time and keeps the quote a person reviews against', () => {
    const { owner, input } = fixture()
    const candidate = owner.stage({ ...input, quote: '我不需要你替我道歉' })
    expect(candidate.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(candidate.quote).toBe('我不需要你替我道歉')
    // The list names the file it touches, not the persona id.
    expect(candidate.changedFiles).toEqual(['IDENTITY.MD'])
    const detail = owner.detail(candidate.candidateId)
    expect(detail.quote).toBe('我不需要你替我道歉')
    expect(detail.diff.files.find(file => file.name === 'IDENTITY.MD')?.changed).toBe(true)
    // The time is stable across re-reads, so the list can sort on it.
    expect(owner.status(candidate.candidateId).createdAt).toBe(candidate.createdAt)
  })
  it('omits both fields when the producer offered nothing, instead of inventing them', () => {
    const { owner, input } = fixture()
    const candidate = owner.stage(input)
    expect(candidate.quote).toBeUndefined()
    expect(candidate.createdAt).toMatch(/^\d{4}-/)
  })
})

describe('proposal field allowlist', () => {
  it('accepts a proposal for each self-description file and keeps staging inert', () => {
    const { owner, revisions, directory } = fixture()
    const baseline = owner.baseline()
    for (const [index, name] of ['IDENTITY.MD', 'RELATIONSHIP.MD', 'DREAM.MD', 'DARK.MD'].entries()) {
      const candidate = owner.stage({
        requestId: `dream-${index}`, subjectId: 'subject-1', evidenceIds: ['event-1'],
        summary: `proposal for ${name}`, files: { [name]: `${name} proposed` },
        expectedBaseRevision: baseline.revision!, expectedDraftDigest: baseline.draftDigest,
      })
      expect(owner.detail(candidate.candidateId).files[name as 'IDENTITY.MD']).toBe(`${name} proposed`)
      // Staging is inert: the live revision and the editable draft both stay untouched.
      expect(revisions.loadCurrent()?.revision).toBe(1)
    }
    expect(readFileSync(join(directory, 'IDENTITY.MD'), 'utf8')).toBe('identity')
  })
  it.each(['MISSION.MD', 'REDLINE.MD'])('refuses %s from an automatic producer', name => {
    const { owner } = fixture()
    const baseline = owner.baseline()
    try {
      owner.stage({
        requestId: 'dream-forbidden', subjectId: 'subject-1', evidenceIds: ['event-1'],
        summary: 'rewrite the assignment', files: { [name]: 'hijacked' },
        expectedBaseRevision: baseline.revision!, expectedDraftDigest: baseline.draftDigest,
      })
      throw new Error('expected the forbidden field to be refused')
    } catch (error) {
      expect((error as { code?: string }).code).toBe('proposal_field_forbidden')
    }
    expect(owner.list()).toHaveLength(0)
  })
})
