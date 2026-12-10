/** Owner-controlled immutable proposals. Internal callers may stage, humans alone may decide. */
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { assemblePersona, digestPersonaFiles } from './assemble.ts'
import { atomicWriteFile, digestOf, withFileLock, writeJsonAtomic } from './atomic.ts'
import { ensurePersonaDirectory } from './binding.ts'
import type { PersonaCache } from './cache.ts'
import { ASSEMBLY_FILES, PersonaError, PROPOSAL_FILES, type PersonaFile } from './domain.ts'
import { mergeLineChange, type LoadedRevision } from './revision.ts'
import { diffPersonaFiles } from './diff.ts'
import { safeRead } from './safe-read.ts'

type Files = Record<PersonaFile, string>
export interface CandidateInput {
  requestId: string; subjectId: string; evidenceIds: string[]; summary: string
  files: Partial<Files>; expectedBaseRevision: number; expectedDraftDigest: string
  /** The owner's own words the proposal rests on, verbatim. Shown when a person decides. */
  quote?: string
}
interface Candidate {
  candidateId: string; candidateDigest: string; personaId: string; baseRevision: number
  draftDigest: string; requestId: string; subjectId: string; evidenceIds: string[]; summary: string
  files: Files; baseFiles: Files
  /** When the proposal was staged. Absent on candidates written before 2026-12-04. */
  createdAt?: string
  /** The owner's words it cites, verbatim. Absent when the producer had none to offer. */
  quote?: string
}
interface Decision {
  status: 'approved' | 'rejected'; decidedAt: string
  /** Files whose change was replayed onto a revision newer than the proposal's base. */
  rebased?: PersonaFile[]
  /** Files where the owner's own lines and the proposal's lines both survived the replay. */
  merged?: PersonaFile[]
  ownerRef?: { personaId: string; revision: number; contentDigest: string }
  /** Whether the approved bytes also replaced the editable draft; false when a human edit was in the way. */
  draftSynced?: boolean
}
const bytes = (files: Files): Record<PersonaFile, Buffer> => Object.fromEntries(
  ASSEMBLY_FILES.map(name => [name, Buffer.from(files[name], 'utf8')]),
) as Record<PersonaFile, Buffer>
const invalid = (message: string): never => { throw new PersonaError('revision_state_corrupt', message) }

export class PersonaCandidates {
  readonly directory: string
  constructor(readonly cache: PersonaCache) { this.directory = join(cache.binding.stateDirectory, 'candidates') }

  baseline() {
    const status = this.cache.status()
    const current = status.enabled && status.initialized ? this.cache.currentRevision() : null
    return { enabled: status.enabled, initialized: status.initialized, personaId: status.personaId,
      revision: current?.revision ?? null, draftDigest: status.draftDigest,
      files: current ? Object.fromEntries(ASSEMBLY_FILES.map(name => [name, current.files[name].toString('utf8')])) : null }
  }

  private ready() {
    const status = this.cache.status()
    if (!status.enabled || !status.initialized || !this.cache.revisions) {
      throw new PersonaError('revision_unavailable', 'persona is disabled or uninitialized')
    }
    return this.cache.revisions
  }
  private ensure() {
    this.ready()
    if (existsSync(this.directory) && (lstatSync(this.directory).isSymbolicLink() || !lstatSync(this.directory).isDirectory())) invalid('invalid candidate directory')
    mkdirSync(this.directory, { recursive: true, mode: 0o700 })
  }
  /** An existing pending proposal with exactly these bytes, if there is one. */
  private pendingDuplicate(files: Files, baseFiles: Files) {
    if (!existsSync(this.directory)) return null
    for (const name of readdirSync(this.directory).filter(entry => /^[a-f0-9]{64}\.json$/.test(entry))) {
      const prior = this.read(name.slice(0, -5))
      if (this.decision(prior.candidateId) !== null) continue
      if (!ASSEMBLY_FILES.every(file => prior.files[file] === files[file] && prior.baseFiles[file] === baseFiles[file])) continue
      return this.status(prior.candidateId)
    }
    return null
  }
  private path(id: string, suffix = '.json') {
    if (!/^[a-f0-9]{64}$/.test(id)) invalid('invalid candidate id')
    return join(this.directory, id + suffix)
  }
  private read(id: string): Candidate {
    const candidate = JSON.parse(safeRead(this.path(id), 2 * 1024 * 1024, false).bytes.toString('utf8')) as Candidate
    const { candidateId, candidateDigest, ...payload } = candidate
    if (candidateId !== id || candidateDigest !== id || digestOf(JSON.stringify(payload)) !== id) invalid('candidate integrity check failed')
    return candidate
  }
  private decision(id: string): Decision | null {
    const path = this.path(id, '.decision.json')
    if (existsSync(path)) return JSON.parse(safeRead(path, 4096, false).bytes.toString('utf8')) as Decision
    // Owner publication is authoritative even if the process died before writing its receipt.
    const committed = this.cache.revisions?.candidateCommit(id)
    return committed ? { status: 'approved', decidedAt: committed.manifest.createdAt,
      ownerRef: { personaId: this.cache.binding.personaId, revision: committed.revision, contentDigest: committed.manifest.contentDigest } } : null
  }
  stage(input: CandidateInput) {
    this.ensure()
    if (!input || typeof input !== 'object' || !input.files || typeof input.files !== 'object'
      || Object.keys(input.files).some(name => !(ASSEMBLY_FILES as readonly string[]).includes(name))
      || ![input.requestId, input.subjectId, input.summary].every(value => typeof value === 'string' && value.trim().length > 0 && value.length <= 8000)
      || !Array.isArray(input.evidenceIds) || !input.evidenceIds.length || input.evidenceIds.length > 1000
      || !input.evidenceIds.every(id => typeof id === 'string' && id.length > 0 && id.length <= 512)
      || (input.quote !== undefined && (typeof input.quote !== 'string' || input.quote.length > 4000))) invalid('invalid proposal provenance')
    // An automatic producer may only rewrite the four self-description files. This is
    // the owner-side invariant: it holds even when the caller's own filter is wrong.
    for (const name of Object.keys(input.files)) {
      if ((PROPOSAL_FILES as readonly string[]).includes(name)) continue
      throw new PersonaError('proposal_field_forbidden', `persona proposals may not write ${name}`)
    }
    // A lost staging response must be recoverable after the human has published
    // or edited the draft. Match the complete original request, never just a ticket.
    for (const name of readdirSync(this.directory).filter(name => /^[a-f0-9]{64}\.json$/.test(name))) {
      const prior = this.read(name.slice(0, -5))
      if (prior.requestId !== input.requestId || prior.subjectId !== input.subjectId
        || prior.baseRevision !== input.expectedBaseRevision || prior.draftDigest !== input.expectedDraftDigest
        || prior.summary !== input.summary
        || JSON.stringify(prior.evidenceIds) !== JSON.stringify([...new Set(input.evidenceIds)].sort())) continue
      const merged = { ...prior.baseFiles, ...input.files }
      if (ASSEMBLY_FILES.every(file => merged[file] === prior.files[file])) return this.status(prior.candidateId)
    }
    const baseline = this.baseline()
    if (baseline.revision !== input.expectedBaseRevision || baseline.draftDigest !== input.expectedDraftDigest) {
      throw new PersonaError('revision_conflict', 'proposal baseline changed')
    }
    const baseFiles = baseline.files as Files
    const files = { ...baseFiles }
    for (const name of ASSEMBLY_FILES) {
      const value = input.files[name]
      if (value !== undefined) {
        if (typeof value !== 'string' || Buffer.byteLength(value) > this.cache.limits.maxSourceBytes) invalid('invalid proposal file')
        files[name] = value
      }
    }
    assemblePersona(bytes(files), this.cache.limits.maxPersonaChars)
    if (digestPersonaFiles(bytes(files)) === digestPersonaFiles(bytes(baseFiles))) invalid('proposal contains no change')
    // Byte-identical pending proposals are the same proposal. A dream that reads the same evidence
    // twice files a different requestId with the same text, and approving both appended the same
    // line twice; identity of content wins over identity of request.
    const duplicate = this.pendingDuplicate(files, baseFiles)
    if (duplicate !== null) return duplicate
    const payload = { personaId: baseline.personaId, baseRevision: input.expectedBaseRevision,
      draftDigest: input.expectedDraftDigest, requestId: input.requestId, subjectId: input.subjectId,
      evidenceIds: [...new Set(input.evidenceIds)].sort(), summary: input.summary, files, baseFiles,
      // The proposal carries its own timestamp: the panel sorts by it and no reader has to guess.
      createdAt: new Date().toISOString(),
      ...(input.quote === undefined || input.quote.trim() === '' ? {} : { quote: input.quote }) }
    const id = digestOf(JSON.stringify(payload))
    withFileLock(join(this.directory, '.candidate.lock'), () => {
      if (!existsSync(this.path(id))) writeJsonAtomic(this.path(id), { candidateId: id, candidateDigest: id, ...payload })
      else this.read(id)
    })
    return this.status(id)
  }
  status(id: string) {
    const candidate = this.read(id)
    const decision = this.decision(id)
    return { candidateId: id, candidateDigest: id, personaId: candidate.personaId, baseRevision: candidate.baseRevision,
      requestId: candidate.requestId, subjectId: candidate.subjectId, evidenceIds: candidate.evidenceIds,
      summary: candidate.summary, status: decision?.status ?? 'pending',
      // Which files this proposal actually touches: the panel names them instead of a persona id.
      changedFiles: ASSEMBLY_FILES.filter(name => candidate.files[name] !== candidate.baseFiles[name]),
      ...(candidate.createdAt === undefined ? {} : { createdAt: candidate.createdAt }),
      ...(candidate.quote === undefined ? {} : { quote: candidate.quote }),
      ...decision }
  }
  list() {
    if (!existsSync(this.directory)) return []
    return readdirSync(this.directory).filter(name => /^[a-f0-9]{64}\.json$/.test(name)).map(name => this.status(name.slice(0, -5)))
  }
  detail(id: string) {
    const candidate = this.read(id)
    const current = this.cache.revisions?.loadCurrent() ?? null
    // Reviewing against today's files is what approving does. What a person must see is therefore
    // the file as it will be after the replay, not the candidate's original bytes compared with a
    // head it was never written against — that comparison showed an appended line as a deletion.
    const plan = this.plan(candidate, current)
    const from = current !== null ? current.files : bytes(candidate.baseFiles)
    const fromRevision = current?.revision ?? candidate.baseRevision
    return { ...this.status(id), draftDigest: candidate.draftDigest, files: candidate.files, baseFiles: candidate.baseFiles,
      baseRevision: candidate.baseRevision, reviewedAgainst: fromRevision,
      rebased: plan.rebased, merged: plan.merged, conflict: plan.conflict,
      diff: diffPersonaFiles(from, plan.result, fromRevision, fromRevision + 1) }
  }

  /**
   * What approving this proposal would write, computed without writing anything.
   * `conflict` names the files whose change overlaps today's lines — approving those is refused,
   * so the panel must say so before a person clicks.
   */
  private plan(candidate: Candidate, current: LoadedRevision | null): { result: Record<PersonaFile, Buffer>; rebased: PersonaFile[]; merged: PersonaFile[]; conflict: PersonaFile[] } {
    const base = bytes(candidate.baseFiles)
    const wanted = bytes(candidate.files)
    const rebased: PersonaFile[] = [], merged: PersonaFile[] = [], conflict: PersonaFile[] = []
    const result = {} as Record<PersonaFile, Buffer>
    for (const name of ASSEMBLY_FILES) {
      const target = current !== null ? current.files[name] ?? Buffer.alloc(0) : base[name]
      if (wanted[name].equals(base[name])) { result[name] = target; continue }
      if (current === null || current.revision === candidate.baseRevision || target.equals(base[name])) {
        // Same base, or this file is untouched since: the proposal's own bytes apply as written.
        result[name] = wanted[name]
        continue
      }
      const replay = mergeLineChange(base[name], wanted[name], target, this.budget)
      if (replay === null) { conflict.push(name); result[name] = target; continue }
      result[name] = replay
      rebased.push(name)
      if (!replay.equals(wanted[name]) && !replay.equals(target)) merged.push(name)
    }
    return { result, rebased, merged, conflict }
  }

  private get budget(): { chars: number } { return { chars: this.cache.limits.maxPersonaChars } }

  /** Whether every line `text` adds over `base` is already present in `approved`. */
  private subsumedBy(base: Buffer, text: Buffer, approved: Buffer): boolean {
    const lines = (buffer: Buffer): string[] => buffer.toString('utf8').split('\n')
    const baseLines = new Set(lines(base))
    const approvedLines = new Set(lines(approved))
    return lines(text).every(line => baseLines.has(line) || approvedLines.has(line))
  }
  decide(id: string, digest: string, action: 'approve' | 'reject') {
    const revisions = this.ready()
    this.ensure()
    return withFileLock(join(this.directory, '.candidate.lock'), () => {
      const candidate = this.read(id)
      if (digest !== candidate.candidateDigest) invalid('review digest mismatch')
      const previous = this.decision(id)
      if (previous) {
        if ((previous.status === 'approved') !== (action === 'approve')) throw new PersonaError('revision_conflict', 'candidate already decided')
        return this.status(id)
      }
      const decision: Decision = { status: action === 'approve' ? 'approved' : 'rejected', decidedAt: new Date().toISOString() }
      if (action === 'approve') {
        // A proposal made against an older revision is replayed onto today's files instead of
        // being refused: its own diff is the change, and the owner's lines since then stay.
        const result = revisions.publishCandidateChange({ candidateId: id, files: bytes(candidate.files),
          baseFiles: bytes(candidate.baseFiles), expectedBaseRevision: candidate.baseRevision,
          expectedDraftDigest: candidate.draftDigest, budget: { chars: this.cache.limits.maxPersonaChars } })
        decision.ownerRef = { personaId: candidate.personaId, revision: result.current.revision, contentDigest: result.current.manifest.contentDigest }
        if (result.rebased.length) decision.rebased = result.rebased
        if (result.merged.length) decision.merged = result.merged
        // Bring the draft along by merging, not by refusing: a draft left behind here is what a later
        // "publish draft" would turn into a silent deletion of what was just approved.
        try { decision.draftSynced = this.syncDraft(candidate, result.current.files) } catch { decision.draftSynced = false }
        this.cache.reload()
      }
      writeJsonAtomic(this.path(id, '.decision.json'), decision)
      return this.status(id)
    })
  }
  /**
   * Carry the approved bytes into the editable draft, file by file.
   *
   * Writing them only when the whole draft equals the proposal's base is what let the draft fall
   * behind: after one approval the next proposal's draft no longer equalled its base, so the sync
   * silently declined and the next "publish draft" reverted the approved line. Here every file the
   * proposal touched is *merged* into the draft instead — the proposal's lines land where they
   * belong and a concurrent hand edit on other lines stays. A file that cannot be merged is left
   * exactly as it was and the caller records `draftSynced: false`.
   * @param approved - the bytes that just became live, so the draft converges on what was published.
   * @returns whether every touched file now carries the approved change.
   */
  private syncDraft(candidate: Candidate, approved: Record<PersonaFile, Buffer>): boolean {
    const base = bytes(candidate.baseFiles)
    const directory = ensurePersonaDirectory(this.cache.binding)
    let complete = true
    for (const name of ASSEMBLY_FILES) {
      if (approved[name].equals(base[name]) && candidate.files[name] === candidate.baseFiles[name]) continue
      const path = join(directory, name)
      let current: Buffer
      try { current = readFileSync(path) } catch { complete = false; continue }
      if (current.equals(approved[name])) continue
      // The frequent case is a draft that trails the live file by exactly what was just approved:
      // every line it added is already in `approved`, so the draft's own edits are subsumed. Writing
      // `approved` is then converge-by-construction; merging would append the same line a second time.
      const next = current.equals(base[name]) || this.subsumedBy(base[name], current, approved[name])
        ? approved[name]
        : mergeLineChange(base[name], approved[name], current, this.budget)
      if (next === null || next.equals(current)) { complete = false; continue }
      atomicWriteFile(path, next, { mode: 0o600 })
    }
    return complete
  }
}
