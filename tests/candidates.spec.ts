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
  it('approves pending proposals across and within files after an earlier approval moved the draft', () => {
    const { directory, owner, revisions } = fixture()
    const baseline = owner.baseline()
    const baseFiles = baseline.files as Record<string, string>
    const stage = (requestId: string, name: 'IDENTITY.MD' | 'DREAM.MD' | 'RELATIONSHIP.MD', line: string) =>
      owner.stage({ requestId, subjectId: 's', evidenceIds: [`e-${requestId}`], summary: requestId,
        files: { [name]: `${baseFiles[name]}\n- ${line}\n` },
        expectedBaseRevision: baseline.revision!, expectedDraftDigest: baseline.draftDigest } as CandidateInput)
    const first = stage('first', 'IDENTITY.MD', '第一条')
    const second = stage('second', 'DREAM.MD', '第二条')
    const third = stage('third', 'RELATIONSHIP.MD', '第三条')
    const fourth = stage('fourth', 'IDENTITY.MD', '第四条')
    // First approval syncs IDENTITY into the draft. The other three were staged against the old
    // draft and must still be approvable; only the candidate's own change is replayed each time.
    expect(owner.decide(first.candidateId, first.candidateDigest, 'approve').status).toBe('approved')
    expect(owner.decide(second.candidateId, second.candidateDigest, 'approve').status).toBe('approved')
    expect(owner.decide(third.candidateId, third.candidateDigest, 'approve').status).toBe('approved')
    expect(owner.decide(fourth.candidateId, fourth.candidateDigest, 'approve').status).toBe('approved')
    const head = revisions.loadCurrent()!
    expect(head.revision).toBe(5)
    expect(head.files['IDENTITY.MD'].toString('utf8')).toContain('- 第一条')
    expect(head.files['IDENTITY.MD'].toString('utf8')).toContain('- 第四条')
    expect(head.files['DREAM.MD'].toString('utf8')).toContain('- 第二条')
    expect(head.files['RELATIONSHIP.MD'].toString('utf8')).toContain('- 第三条')
    for (const name of ['IDENTITY.MD', 'DREAM.MD', 'RELATIONSHIP.MD'] as const) {
      expect(readFileSync(join(directory, name), 'utf8')).toBe(head.files[name].toString('utf8'))
    }
  })
  it('still refuses when the draft has an unpublished edit outside the proposal after an approval', () => {
    const { directory, owner, revisions } = fixture()
    const baseline = owner.baseline()
    const baseFiles = baseline.files as Record<string, string>
    const stage = (requestId: string, name: 'IDENTITY.MD' | 'RELATIONSHIP.MD', line: string) =>
      owner.stage({ requestId, subjectId: 's', evidenceIds: [`e-${requestId}`], summary: requestId,
        files: { [name]: `${baseFiles[name]}\n- ${line}\n` },
        expectedBaseRevision: baseline.revision!, expectedDraftDigest: baseline.draftDigest } as CandidateInput)
    const relationship = stage('rel', 'RELATIONSHIP.MD', '已批准的关系')
    const identity = stage('id', 'IDENTITY.MD', '待批准的身份')
    expect(owner.decide(relationship.candidateId, relationship.candidateDigest, 'approve').status).toBe('approved')
    // The approval moved the draft to r2. A later hand edit in another file is still unpublished.
    writeFileSync(join(directory, 'DARK.MD'), 'a fear the reviewer never published')
    expect(() => owner.decide(identity.candidateId, identity.candidateDigest, 'approve')).toThrow('draft changed')
    expect(revisions.loadCurrent()!.revision).toBe(2)
    expect(owner.status(identity.candidateId).status).toBe('pending')
  })
  it('replays only the proposal\'s own lines when the owner changed a different line', () => {
    const { directory, owner, revisions } = fixture()
    // A five-line file, so the proposal and the owner can touch different lines. (On a one-line file
    // every change is a change to line 1, and refusing that is the intended behaviour — see the
    // same-line test below.)
    const identity = '# 身份\n- 甲\n- 乙\n- 丙\n- 丁\n'
    writeFileSync(join(directory, 'IDENTITY.MD'), identity)
    revisions.publish({ expectedBaseRevision: 1, expectedDraftDigest: owner.baseline().draftDigest })
    const baseline = owner.baseline()
    const candidate = owner.stage({ requestId: 'ticket-lines', subjectId: 's', evidenceIds: ['e1'], summary: '改第三行',
      files: { 'IDENTITY.MD': identity.replace('- 丙\n', '- 丙（提案改写）\n') },
      expectedBaseRevision: baseline.revision!, expectedDraftDigest: baseline.draftDigest } as CandidateInput)
    // The owner publishes their own edit to a different line after the proposal was staged.
    writeFileSync(join(directory, 'IDENTITY.MD'), identity.replace('- 甲\n', '- 甲（主人改写）\n'))
    revisions.publish({ expectedBaseRevision: 2, expectedDraftDigest: owner.baseline().draftDigest })
    const live = () => revisions.loadCurrent()!.files['IDENTITY.MD'].toString('utf8')
    // Before deciding, the panel already knows this one has to be replayed and that it will merge.
    const preview = owner.detail(candidate.candidateId)
    expect(preview.rebased).toEqual(['IDENTITY.MD'])
    expect(preview.merged).toEqual(['IDENTITY.MD'])
    expect(preview.conflict).toEqual([])
    const decided = owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')
    expect(decided.status).toBe('approved')
    expect(decided.rebased).toEqual(['IDENTITY.MD'])
    // Disjoint lines: both edits survive. The old whole-file replay refused this outright.
    expect(live()).toBe('# 身份\n- 甲（主人改写）\n- 乙\n- 丙（提案改写）\n- 丁\n')
    expect(decided.merged).toEqual(['IDENTITY.MD'])
  })
  it('refuses two proposals that change the same line', () => {
    const { directory, owner, revisions, input } = fixture()
    const candidate = owner.stage(input)
    // The owner rewrote the very line this proposal replaces; there is no honest merge.
    writeFileSync(join(directory, 'IDENTITY.MD'), 'identity + owner edit')
    revisions.publish({ expectedBaseRevision: 1, expectedDraftDigest: owner.baseline().draftDigest })
    expect(owner.detail(candidate.candidateId).conflict).toEqual(['IDENTITY.MD'])
    expect(() => owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve'))
      .toThrow('overlaps a newer edit in IDENTITY.MD')
    expect(revisions.loadCurrent()!.files['IDENTITY.MD'].toString('utf8')).toBe('identity + owner edit')
    expect(owner.status(candidate.candidateId).status).toBe('pending')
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
    // Both appends survive, adjacent, with no blank line invented between them. The old replay
    // concatenated the proposal onto the whole older file, which produced `第一条\n\n第二条`.
    expect(head).toBe(`${identity}\n- 第一条\n- 第二条\n`)
  })
  it('carries the approved bytes into the draft so the next publish cannot revert them', () => {
    const { directory, owner, revisions } = fixture()
    const identity = '# 身份\n- 甲\n- 乙\n- 丙\n'
    writeFileSync(join(directory, 'IDENTITY.MD'), identity)
    revisions.publish({ expectedBaseRevision: 1, expectedDraftDigest: owner.baseline().draftDigest })
    const baseline = owner.baseline()
    const stage = (requestId: string, line: string) => owner.stage({ requestId, subjectId: 's', evidenceIds: [requestId],
      summary: requestId, files: { 'IDENTITY.MD': `${identity}- ${line}\n` },
      expectedBaseRevision: baseline.revision!, expectedDraftDigest: baseline.draftDigest } as CandidateInput)
    const first = stage('r1', '第一条')
    const second = stage('r2', '第二条')
    expect(owner.decide(first.candidateId, first.candidateDigest, 'approve').draftSynced).toBe(true)
    // The second proposal was staged against the same base, so the draft no longer equals its base.
    // The old sync gave up here and the draft stayed one line behind — and the next publish deleted it.
    const decided = owner.decide(second.candidateId, second.candidateDigest, 'approve')
    expect(decided.status).toBe('approved')
    expect(decided.draftSynced).toBe(true)
    const draft = readFileSync(join(directory, 'IDENTITY.MD'), 'utf8')
    expect(draft).toBe(revisions.loadCurrent()!.files['IDENTITY.MD'].toString('utf8'))
    expect(draft).toContain('- 第一条')
    expect(draft).toContain('- 第二条')
    // Publishing the synced draft is now a no-op instead of producing a revision that drops a line.
    expect(() => revisions.publish({ expectedBaseRevision: revisions.loadCurrent()!.revision,
      expectedDraftDigest: owner.baseline().draftDigest })).not.toThrow()
    expect(revisions.loadCurrent()!.files['IDENTITY.MD'].toString('utf8')).toContain('- 第二条')
  })
  it('merges an approval into a draft that trails on the same file', () => {
    const { directory, owner, revisions } = fixture()
    const identity = '# 身份\n- 甲\n- 乙\n'
    writeFileSync(join(directory, 'IDENTITY.MD'), identity)
    revisions.publish({ expectedBaseRevision: 1, expectedDraftDigest: owner.baseline().draftDigest })
    const baseline = owner.baseline()
    const candidate = owner.stage({ requestId: 'trail', subjectId: 's', evidenceIds: ['e1'], summary: '加一行',
      files: { 'IDENTITY.MD': `${identity}- 提案的一行\n` },
      expectedBaseRevision: baseline.revision!, expectedDraftDigest: baseline.draftDigest } as CandidateInput)
    // A hand edit to the same file that the proposal never saw, on a different line: it must survive,
    // and the approved line must land on top of it rather than replacing the file.
    writeFileSync(join(directory, 'IDENTITY.MD'), `${identity}- 主人手写的一行\n`)
    const decided = owner.decide(candidate.candidateId, candidate.candidateDigest, 'approve')
    expect(decided.status).toBe('approved')
    // Live takes the proposal's line; the draft keeps the hand edit and gains the approved line too.
    // (Live is not "merged": the published revision equals the proposal, the hand edit was only in
    // the draft. What must not happen is the draft losing the line the approval just published.)
    const draft = readFileSync(join(directory, 'IDENTITY.MD'), 'utf8')
    expect(draft).toContain('- 主人手写的一行')
    expect(draft).toContain('- 提案的一行')
    expect(decided.draftSynced).toBe(true)
  })
  it('deduplicates a byte-identical pending proposal even under another request id', () => {
    const { owner, input } = fixture()
    const first = owner.stage(input)
    // Same content, same base, different request: a second dream reading the same evidence.
    const second = owner.stage({ ...input, requestId: 'ticket-2', evidenceIds: ['event-9'] })
    expect(second.candidateId).toBe(first.candidateId)
    expect(owner.list()).toHaveLength(1)
    // Once decided, the same text may be proposed again: that is a new decision for a new run.
    owner.decide(first.candidateId, first.candidateDigest, 'reject')
    const again = owner.stage({ ...input, requestId: 'ticket-3', evidenceIds: ['event-10'] })
    expect(owner.list()).toHaveLength(2)
    expect(again.status).toBe('pending')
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
