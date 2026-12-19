/**
 * Immutable persona revisions.
 *
 * The persona directory remains the editable draft. Published revisions live
 * outside it, under the DSH state directory, as numbered directories that are
 * written once and never modified. `current.json` is the live pointer; a
 * publish is a compare-and-swap on its revision number, and a rollback copies
 * an older revision into a new one instead of overwriting history. An optional
 * retention window prunes old revisions after the new pointer is committed.
 * @module dsh-laputa
 */

import {
  chmodSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync,
} from 'node:fs'
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'
import {
  ASSEMBLY_FILES, PersonaError, type PersonaFile,
} from './domain.ts'
import {
  assemblePersona, assessPersona, digestPersonaFiles, personaCharacterCount,
  type AssembledPersona, type PersonaFileBytes,
} from './assemble.ts'
import {
  ensurePersonaDirectory, assertPersonaContainment, type PersonaBinding,
} from './binding.ts'
import {
  atomicWriteFile, digestOf, fsyncDirectory, LockBusyError, withFileLock, writeJsonAtomic,
} from './atomic.ts'
import { readPersonaDirectory, safeRead } from './safe-read.ts'
import type { PersonaLimits } from './cache.ts'

/** Revision schema version. */
export const REVISION_SCHEMA_VERSION = 1
/** Live pointer file name. */
export const CURRENT_FILE = 'current.json'
/** Directory holding immutable revisions. */
export const REVISIONS_DIR = 'revisions'
/** Per-revision manifest file name. */
export const MANIFEST_FILE = 'manifest.json'
/** Advisory lock file name. */
export const LOCK_FILE = '.revision.lock'

const HEX_DIGEST = /^[0-9a-f]{64}$/

/** Who asked for a revision; the note says what the request was. */
export const REVISION_ACTORS = ['panel', 'tool', 'command', 'bootstrap'] as const
export type RevisionActor = typeof REVISION_ACTORS[number]
export interface RevisionSource {
  readonly actor: RevisionActor
  readonly note?: string
}

/** One file entry in a revision manifest. */
export interface RevisionFileEntry {
  readonly bytes: number
  readonly digest: string
}

/** Immutable description of one published revision. */
export interface RevisionManifest {
  readonly schemaVersion: number
  readonly personaId: string
  readonly revision: number
  readonly parent: number | null
  readonly restoredFrom: number | null
  readonly createdAt: string
  readonly contentDigest: string
  readonly files: Readonly<Record<PersonaFile, RevisionFileEntry>>
  readonly source?: RevisionSource
}

/** The live revision pointer. */
export interface CurrentPointer {
  readonly schemaVersion: number
  readonly revision: number
  readonly directory: string
  readonly manifestDigest: string
  readonly updatedAt: string
}

/** One fully loaded and verified revision. */
export interface LoadedRevision {
  readonly revision: number
  readonly directory: string
  readonly manifest: RevisionManifest
  readonly manifestDigest: string
  readonly files: Readonly<Record<PersonaFile, Buffer>>
  readonly assembled: AssembledPersona
}

/** One row of revision history. */
export interface RevisionSummary {
  readonly revision: number
  readonly createdAt: string
  readonly parent: number | null
  readonly restoredFrom: number | null
  readonly contentDigest: string
  readonly current: boolean
  readonly source?: RevisionSource
}

/** Draft state used for publishing. */
export interface DraftState {
  readonly files: Readonly<Record<PersonaFile, Buffer>>
  readonly digest: string
  readonly initialized: boolean
  readonly pending: readonly PersonaFile[]
  readonly assembled: AssembledPersona | null
  readonly chars: number
}

/** Compare-and-swap publish input. */
export interface PublishInput {
  readonly expectedBaseRevision: number | null
  readonly expectedDraftDigest: string
  readonly source?: RevisionSource
}

/** Publish or rollback result. */
export interface PublishResult {
  readonly current: LoadedRevision
  readonly created: boolean
}

/** Rollback input. */
export interface RollbackInput extends PublishInput {
  readonly targetRevision: number
  readonly source?: RevisionSource
}

function corrupt(message: string): PersonaError {
  return new PersonaError('revision_state_corrupt', message)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireDigest(value: unknown, label: string): string {
  if (typeof value !== 'string' || !HEX_DIGEST.test(value)) {
    throw corrupt(`${label} is not a sha256 digest`)
  }
  return value
}

function requireCounter(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw corrupt(`${label} is not a positive integer`)
  }
  return value
}

function requireParent(value: unknown, label: string): number | null {
  if (value === null) return null
  return requireCounter(value, label)
}

function requireFileEntry(value: unknown, label: string): RevisionFileEntry {
  if (!isRecord(value)) throw corrupt(`${label} is not a file entry`)
  return {
    bytes: value.bytes === 0 ? 0 : requireCounter(value.bytes, `${label}.bytes`),
    digest: requireDigest(value.digest, `${label}.digest`),
  }
}

function parseSource(value: unknown, label: string): RevisionSource | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) throw corrupt(`${label} source is not an object`)
  if (typeof value.actor !== 'string' || !(REVISION_ACTORS as readonly string[]).includes(value.actor)) {
    throw corrupt(`${label} source names an unknown actor`)
  }
  let note: string | undefined
  if (value.note !== undefined) {
    if (typeof value.note !== 'string' || value.note.trim() === '') throw corrupt(`${label} source note is empty`)
    note = value.note
  }
  return note === undefined ? { actor: value.actor as RevisionActor } : { actor: value.actor as RevisionActor, note }
}

function parseManifest(raw: string, expectedRevision: number, personaId: string): RevisionManifest {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw corrupt(`revision r${expectedRevision} manifest is not valid JSON`)
  }
  if (!isRecord(value)) throw corrupt(`revision r${expectedRevision} manifest is not an object`)
  if (value.schemaVersion !== REVISION_SCHEMA_VERSION) {
    throw corrupt(`revision r${expectedRevision} has an unsupported schema version`)
  }
  if (value.personaId !== personaId) {
    throw corrupt(`revision r${expectedRevision} belongs to another persona`)
  }
  if (value.revision !== expectedRevision) {
    throw corrupt(`revision r${expectedRevision} manifest names another revision`)
  }
  if (value.createdAt === undefined || typeof value.createdAt !== 'string') {
    throw corrupt(`revision r${expectedRevision} has no createdAt`)
  }
  const parent = requireParent(value.parent, `revision r${expectedRevision} parent`)
  const restoredFrom = requireParent(value.restoredFrom, `revision r${expectedRevision} restoredFrom`)
  const contentDigest = requireDigest(value.contentDigest, `revision r${expectedRevision} contentDigest`)
  if (!isRecord(value.files)) throw corrupt(`revision r${expectedRevision} has no files`)

  const files = {} as Record<PersonaFile, RevisionFileEntry>
  for (const name of ASSEMBLY_FILES) {
    files[name] = requireFileEntry(value.files[name], `revision r${expectedRevision} ${name}`)
  }
  if (Object.keys(value.files).length !== ASSEMBLY_FILES.length) {
    throw corrupt(`revision r${expectedRevision} manifest has unexpected files`)
  }
  const source = parseSource(value.source, `revision r${expectedRevision}`)

  return {
    schemaVersion: REVISION_SCHEMA_VERSION,
    personaId,
    revision: expectedRevision,
    parent,
    restoredFrom,
    createdAt: value.createdAt,
    contentDigest,
    files,
    ...(source === undefined ? {} : { source }),
  }
}

function parsePointer(raw: string): CurrentPointer {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw corrupt(`${CURRENT_FILE} is not valid JSON`)
  }
  if (!isRecord(value)) throw corrupt(`${CURRENT_FILE} is not an object`)
  if (value.schemaVersion !== REVISION_SCHEMA_VERSION) {
    throw corrupt(`${CURRENT_FILE} has an unsupported schema version`)
  }
  const revision = requireCounter(value.revision, `${CURRENT_FILE} revision`)
  if (value.directory !== revisionName(revision)) {
    throw corrupt(`${CURRENT_FILE} names an unexpected directory`)
  }
  if (value.updatedAt === undefined || typeof value.updatedAt !== 'string') {
    throw corrupt(`${CURRENT_FILE} has no updatedAt`)
  }
  return {
    schemaVersion: REVISION_SCHEMA_VERSION,
    revision,
    directory: revisionName(revision),
    manifestDigest: requireDigest(value.manifestDigest, `${CURRENT_FILE} manifestDigest`),
    updatedAt: value.updatedAt,
  }
}

/** Directory name for a revision number. */
export function revisionName(revision: number): string {
  return `r${String(revision).padStart(6, '0')}`
}

/**
 * Read and assess the draft without touching revision state.
 * @param binding - resolved persona source.
 * @param limits - per-file and total budgets.
 */
export function readPersonaDraft(binding: PersonaBinding, limits: PersonaLimits): DraftState {
  const files = {} as Record<PersonaFile, Buffer>
  let exists = true
  try {
    lstatSync(binding.directory)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new PersonaError('file_open_refused', `cannot inspect persona directory ${binding.directory}: ${String(error)}`)
    }
    exists = false
  }

  if (exists) {
    const canonical = readPersonaDirectory(binding.directory)
    assertPersonaContainment(binding, canonical)
    for (const name of ASSEMBLY_FILES) {
      files[name] = safeRead(join(binding.directory, name), limits.maxSourceBytes, true).bytes
    }
  } else {
    for (const name of ASSEMBLY_FILES) files[name] = Buffer.alloc(0)
  }

  const assessment = assessPersona(files as PersonaFileBytes)
  const digest = digestPersonaFiles(files as PersonaFileBytes)
  const chars = personaCharacterCount(assessment.bodies)
  if (assessment.initialized) {
    const assembled = assemblePersona(files as PersonaFileBytes, limits.maxPersonaChars)
    return {
      files,
      digest,
      initialized: true,
      pending: [],
      assembled,
      chars,
    }
  }
  if (chars > limits.maxPersonaChars) {
    throw new PersonaError(
      'persona_character_budget_exceeded',
      `assembled persona is ${chars} characters; the budget is ${limits.maxPersonaChars}`,
    )
  }
  return {
    files,
    digest,
    initialized: false,
    pending: assessment.pending,
    assembled: null,
    chars,
  }
}

/** Revision store bound to one persona and one state directory. */
export class RevisionStore {
  readonly currentPath: string
  readonly revisionsPath: string
  readonly lockPath: string

  constructor(
    readonly binding: PersonaBinding,
    readonly stateDirectory: string,
    readonly limits: PersonaLimits,
  ) {
    this.currentPath = join(stateDirectory, CURRENT_FILE)
    this.revisionsPath = join(stateDirectory, REVISIONS_DIR)
    this.lockPath = join(stateDirectory, LOCK_FILE)
  }

  /** Absolute directory of one revision. */
  revisionDirectory(revision: number): string {
    return join(this.revisionsPath, revisionName(revision))
  }

  /**
   * Read the live pointer, or `null` when no state exists. A pointer that
   * exists but is malformed fails as corruption; it is never ignored.
   */
  readCurrent(): CurrentPointer | null {
    if (!this.stateDirectoryExists()) return null
    let raw: string
    try {
      raw = readFileSync(this.currentPath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw corrupt(`cannot read ${CURRENT_FILE}: ${String(error)}`)
    }
    return parsePointer(raw)
  }

  /** Load and verify the live revision, or `null` before the first publish. */
  loadCurrent(): LoadedRevision | null {
    const pointer = this.readCurrent()
    if (pointer === null) return null
    return this.readRevisionAt(pointer.revision, 'revision_state_corrupt', pointer)
  }

  /** Load and verify one revision. */
  readRevision(revision: number): LoadedRevision {
    return this.readRevisionAt(revision, 'revision_not_found')
  }

  /** Count revision directories without loading their contents. */
  count(): number {
    return this.revisionNumbers().length
  }

  /** List every verified revision in ascending order. */
  list(): RevisionSummary[] {
    const current = this.readCurrent()
    const revisions = this.revisionNumbers()
      .sort((left, right) => left - right)
      .map((revision) => {
        const loaded = this.readRevisionAt(revision, 'revision_state_corrupt')
        return {
          revision,
          createdAt: loaded.manifest.createdAt,
          parent: loaded.manifest.parent,
          restoredFrom: loaded.manifest.restoredFrom,
          contentDigest: loaded.manifest.contentDigest,
          current: current?.revision === revision,
          ...(loaded.manifest.source === undefined ? {} : { source: loaded.manifest.source }),
        }
      })
    return revisions
  }

  /**
   * Adopt existing state, publish the initialized draft as r1, or return
   * `null` while the draft is uninitialized. State is only created once the
   * draft has content.
   */
  bootstrapFromDraft(): LoadedRevision | null {
    const pointer = this.readCurrent()
    if (pointer !== null) return this.loadCurrent()

    const highest = this.highestRevisionNumber()
    if (highest !== null) {
      return this.withStateLock(() => {
        const again = this.readCurrent()
        if (again !== null) return this.loadCurrent()
        this.cleanupTempsUnlocked()
        const recoveredHighest = this.highestRevisionNumber() ?? highest
        const loaded = this.readRevisionAt(recoveredHighest, 'revision_state_corrupt')
        this.writePointer(loaded)
        return loaded
      })
    }

    const draft = readPersonaDraft(this.binding, this.limits)
    if (!draft.initialized || draft.assembled === null) return null
    const assembled = draft.assembled

    return this.withStateLock(() => {
      const again = this.readCurrent()
      if (again !== null) return this.loadCurrent()
      this.cleanupTempsUnlocked()
      const race = this.highestRevisionNumber()
      if (race !== null) {
        const loaded = this.readRevisionAt(race, 'revision_state_corrupt')
        this.writePointer(loaded)
        return loaded
      }
      const created = this.createRevisionUnlocked({
        files: draft.files,
        digest: draft.digest,
        assembled,
      }, null, null, { actor: 'bootstrap' })
      this.writePointer(created)
      return created
    })
  }

  /**
   * Publish the draft as a new revision. The caller's expected base and draft
   * digest are both checked under the state lock; identical content is a
   * no-op instead of a new revision.
   */
  publish(input: PublishInput): PublishResult {
    return this.withStateLock(() => {
      this.cleanupTempsUnlocked()
      const current = this.loadCurrent()
      this.persistCandidateCommits(current)
      const base = current?.revision ?? null
      if (input.expectedBaseRevision !== base) {
        throw new PersonaError(
          'revision_conflict',
          `current revision is ${base ?? 'none'}, not ${input.expectedBaseRevision ?? 'none'}`,
        )
      }

      const draft = readPersonaDraft(this.binding, this.limits)
      if (!draft.initialized || draft.assembled === null) {
        throw new PersonaError('revision_not_initialized', 'draft must be initialized before publishing')
      }
      if (draft.digest !== input.expectedDraftDigest) {
        throw new PersonaError('persona_file_changed', 'draft changed before publishing')
      }
      if (current !== null && current.manifest.contentDigest === draft.digest) {
        return { current, created: false }
      }
      this.assertDraftNotStale(draft, current)

      const prune = this.retentionCandidates()
      this.verifyRetentionCandidates(prune)

      const created = this.createRevisionUnlocked({
        files: draft.files,
        digest: draft.digest,
        assembled: draft.assembled,
      }, base, null, input.source)
      this.writePointer(created)
      this.deleteRetainedOut(prune)
      return { current: created, created: true }
    })
  }

  /** Publish reviewed, immutable proposal bytes without ever writing the editable draft. */
  publishCandidate(input: PublishInput & { files: Readonly<Record<PersonaFile, Buffer>>; candidateId: string }): PublishResult {
    return this.withStateLock(() => {
      const current = this.loadCurrent()
      this.persistCandidateCommits(current)
      // Recover the owner commit after a crash before the candidate receipt was written.
      const prior = this.candidateCommit(input.candidateId)
      if (prior) return { current: prior, created: false }
      if (current === null || input.expectedBaseRevision !== current.revision) {
        throw new PersonaError('revision_conflict', 'proposal base revision is no longer current')
      }
      const draft = readPersonaDraft(this.binding, this.limits)
      const candidateDigest = digestPersonaFiles(input.files)
      // After an approval syncs the draft, a crash-recovery retry sees the candidate content, not the base.
      if (draft.digest !== input.expectedDraftDigest && draft.digest !== candidateDigest) {
        throw new PersonaError('persona_file_changed', 'draft changed since proposal creation')
      }
      const assessment = assessPersona(input.files)
      if (!assessment.initialized) throw new PersonaError('revision_not_initialized', 'proposal must preserve an initialized persona')
      for (const name of ASSEMBLY_FILES) {
        if ((input.files[name]?.length ?? 0) > this.limits.maxSourceBytes) {
          throw new PersonaError('source_byte_budget_exceeded', `proposal file too large: ${name}`)
        }
      }
      const assembled = assemblePersona(input.files, this.limits.maxPersonaChars)
      const digest = digestPersonaFiles(input.files)
      const created = this.createRevisionUnlocked({ files: input.files, digest, assembled }, current.revision, null,
        { actor: 'panel', note: `candidate:${input.candidateId}` })
      this.writePointer(created)
      this.persistCandidateCommits(created)
      return { current: created, created: true }
    })
  }

  /**
   * Publish proposal bytes that were reviewed against an older revision. The proposal
   * recorded the files exactly as they were when it was made; replaying that change onto
   * today's files — by comparing each file to its base and copying only the difference —
   * keeps whichever lines the owner approved since then instead of reverting them.
   *
   * The line-level edit of each file is replayed by position (see `mergeLineChange`), so two
   * proposals that touched different lines both survive and a concurrent append no longer moves
   * the proposal's lines to the end. Only a change that overlaps a line the owner edited since is
   * refused, and then the reviewer is told which file to regenerate from the current version.
   * @param input - the reviewed proposal, the revision it was built on, and the draft it was
   *   reviewed against: an unpublished draft edit can only block the change, never accept it.
   * @returns the new revision, which files had to be replayed, and which were merged with owner lines.
   */
  publishCandidateChange(input: {
    expectedBaseRevision: number | null
    expectedDraftDigest: string
    files: Readonly<Record<PersonaFile, Buffer>>
    baseFiles: Readonly<Record<PersonaFile, Buffer>>
    candidateId: string
    budget: DiffBudget
  }): RebasedPublishResult {
    return this.withStateLock(() => {
      const current = this.loadCurrent()
      this.persistCandidateCommits(current)
      const baseRevision = input.expectedBaseRevision ?? current?.revision ?? 0
      const prior = this.candidateCommit(input.candidateId)
      if (prior) return { current: prior, created: false, rebased: [], merged: [] }
      if (current === null) {
        throw new PersonaError('revision_conflict', 'there is no revision to apply the proposal to')
      }
      // An unpublished draft edit is the same human already writing those lines: it can only block,
      // and only the file the proposal changes. A revision published since the proposal — or the
      // draft sync that follows it — may already carry the change at another place in the file.
      // Compare untouched files with today's revision, not the candidate's old base: a previous
      // approval has already synced that revision into the draft, and that is not a human edit.
      const draft = readPersonaDraft(this.binding, this.limits)
      if (draft.initialized && input.expectedDraftDigest !== '' && draft.digest !== input.expectedDraftDigest) {
        const changed = ASSEMBLY_FILES.filter(name => !(input.files[name] ?? Buffer.alloc(0)).equals(input.baseFiles[name] ?? Buffer.alloc(0)))
        const untouched = ASSEMBLY_FILES.filter(name => !changed.includes(name))
        // An unrelated draft edit is still unpublished: refuse, never overwrite.
        if (untouched.some(name => !(draft.files[name] ?? Buffer.alloc(0)).equals(current.files[name] ?? Buffer.alloc(0)))) {
          throw new PersonaError('persona_file_changed', 'draft changed since proposal creation')
        }
      }
      const rebased: PersonaFile[] = []
      const merged: PersonaFile[] = []
      const files = {} as Record<PersonaFile, Buffer>
      for (const name of ASSEMBLY_FILES) {
        const target = current.files[name] ?? Buffer.alloc(0)
        const base = input.baseFiles[name] ?? Buffer.alloc(0)
        const wanted = input.files[name] ?? Buffer.alloc(0)
        if (wanted.equals(base)) {
          // The proposal never touched this file: today's bytes win, even if the owner edited them.
          files[name] = target
          continue
        }
        if (baseRevision === current.revision && target.equals(base)) {
          files[name] = wanted
          continue
        }
        const replay = mergeLineChange(base, wanted, target, input.budget)
        if (replay === null) {
          throw new PersonaError('revision_conflict', `proposal overlaps a newer edit in ${name}; regenerate it from the current version`)
        }
        files[name] = replay
        rebased.push(name)
        // "Merged" = the result is neither the proposal nor today's file: the owner's lines and the
        // proposal's lines both made it in. Comparing against target (as before) was always false.
        if (!replay.equals(wanted) && !replay.equals(target)) merged.push(name)
      }
      const assessment = assessPersona(files)
      if (!assessment.initialized) throw new PersonaError('revision_not_initialized', 'proposal must preserve an initialized persona')
      for (const name of ASSEMBLY_FILES) {
        if ((files[name]?.length ?? 0) > this.limits.maxSourceBytes) {
          throw new PersonaError('source_byte_budget_exceeded', `proposal file too large: ${name}`)
        }
      }
      const assembled = assemblePersona(files, this.limits.maxPersonaChars)
      const digest = digestPersonaFiles(files)
      const created = this.createRevisionUnlocked({ files, digest, assembled }, current.revision, null,
        { actor: 'panel', note: `candidate:${input.candidateId}` })
      this.writePointer(created)
      this.persistCandidateCommits(created)
      return { current: created, created: true, rebased, merged }
    })
  }

  /**
   * A draft copied from an older revision must not silently become the next one:
   * that is a rollback in disguise, and it skips the explicit version history.
   *
   * The check is per file. One whole-document comparison only catches a draft that is byte-for-byte
   * an old revision, so a draft holding an unrelated hand edit in one file stops being recognisable
   * — and the old version still published, deleting whatever was approved since. A file that is
   * exactly some older revision's copy never wins that back: only a person can decide to drop it.
   */
  private assertDraftNotStale(draft: DraftState, current: LoadedRevision | null): void {
    if (current === null || current.manifest.contentDigest === draft.digest) return
    for (const name of ASSEMBLY_FILES) {
      const bytes = draft.files[name] ?? Buffer.alloc(0)
      if (bytes.equals(current.files[name] ?? Buffer.alloc(0))) continue
      const digest = digestOf(bytes)
      for (const revision of this.revisionNumbers()) {
        if (revision >= current.revision) continue
        const manifest = this.readManifestAt(revision)
        if (manifest?.files[name].digest === digest) {
          throw new PersonaError(
            'persona_draft_stale',
            `${name} in the draft is still r${revision}, but the current revision is r${current.revision}`,
          )
        }
      }
    }
  }

  /** Read one revision's manifest only; `null` when that revision is gone (pruned or never there). */
  private readManifestAt(revision: number): RevisionManifest | null {
    let raw: string
    try {
      raw = readFileSync(join(this.revisionDirectory(revision), MANIFEST_FILE), 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw corrupt(`cannot read revision ${revision} manifest: ${String(error)}`)
    }
    return parseManifest(raw, revision, this.binding.personaId)
  }

  /**
   * Restore an older revision as a new revision, then restore the draft to the
   * same content so the next publish cannot silently reintroduce the draft.
   */
  rollback(input: RollbackInput): PublishResult {
    return this.withStateLock(() => {
      this.cleanupTempsUnlocked()
      const pointer = this.readCurrent()
      if (pointer === null) {
        throw new PersonaError('revision_not_found', 'there is no current revision to roll back from')
      }
      const current = this.loadCurrent()
      if (current === null) {
        throw new PersonaError('revision_not_found', 'there is no current revision to roll back from')
      }
      this.persistCandidateCommits(current)
      if (input.expectedBaseRevision !== current.revision) {
        throw new PersonaError(
          'revision_conflict',
          `current revision is ${current.revision}, not ${input.expectedBaseRevision}`,
        )
      }

      const target = this.readRevisionAt(input.targetRevision, 'revision_not_found')
      const draft = readPersonaDraft(this.binding, this.limits)
      if (draft.digest !== input.expectedDraftDigest) {
        throw new PersonaError('persona_file_changed', 'draft changed before rolling back')
      }
      if (target.manifest.contentDigest === current.manifest.contentDigest) {
        return { current, created: false }
      }

      const prune = this.retentionCandidates()
      this.verifyRetentionCandidates(prune)

      const created = this.createRevisionUnlocked({
        files: target.files,
        digest: target.manifest.contentDigest,
        assembled: target.assembled,
      }, current.revision, input.targetRevision, input.source)
      this.writePointer(created)

      const directory = ensurePersonaDirectory(this.binding)
      for (const name of ASSEMBLY_FILES) {
        atomicWriteFile(join(directory, name), target.files[name], { mode: 0o600 })
      }
      this.deleteRetainedOut(prune)
      return { current: created, created: true }
    })
  }

  private stateDirectoryExists(): boolean {
    let info
    try {
      info = lstatSync(this.stateDirectory)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw corrupt(`cannot inspect revision state directory: ${String(error)}`)
    }
    if (info.isSymbolicLink()) throw corrupt('revision state directory is a symlink')
    if (!info.isDirectory()) throw corrupt('revision state directory is not a directory')
    if (process.platform !== 'win32' && (info.mode & 0o002) !== 0) throw corrupt('revision state directory is world-writable')
    return true
  }

  private ensureStateDirectory(): void {
    if (this.stateDirectoryExists()) {
      chmodSync(this.stateDirectory, 0o700)
      return
    }
    mkdirSync(this.stateDirectory, { recursive: true, mode: 0o700 })
    chmodSync(this.stateDirectory, 0o700)
    fsyncDirectory(dirname(this.stateDirectory))
  }

  private withStateLock<T>(fn: () => T): T {
    this.ensureStateDirectory()
    try {
      return withFileLock(this.lockPath, fn)
    } catch (error) {
      if (error instanceof LockBusyError) {
        throw new PersonaError('revision_lock_timeout', error.message)
      }
      throw error
    }
  }

  private revisionNumbers(): number[] {
    if (!this.stateDirectoryExists()) return []
    let entries: string[]
    try {
      entries = readdirSync(this.revisionsPath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw corrupt(`cannot list revisions: ${String(error)}`)
    }
    const numbers = new Set<number>()
    for (const entry of entries) {
      const match = /^r(\d{6,})$/.exec(entry)
      if (match === null) continue
      const value = Number(match[1])
      if (Number.isSafeInteger(value) && value > 0) numbers.add(value)
    }
    return [...numbers]
  }

  private highestRevisionNumber(): number | null {
    const numbers = this.revisionNumbers()
    return numbers.length === 0 ? null : Math.max(...numbers)
  }

  /**
   * Revisions that fall outside the retention window. `retain` counts the
   * revision about to be created, so only the newest `retain - 1` existing
   * revisions survive.
   */
  private retentionCandidates(): number[] {
    const retain = this.limits.retainRevisions ?? 0
    if (retain <= 0) return []
    return this.revisionNumbers()
      .sort((left, right) => right - left)
      .slice(Math.max(0, retain - 1))
      // Approved proposal revisions are permanent owner audit artifacts.
      .filter(revision => !this.readRevision(revision).manifest.source?.note?.startsWith('candidate:'))
  }

  /** Resolve an actual committed proposal, excluding revisions orphaned before pointer publication. */
  candidateCommit(id: string): LoadedRevision | null {
    if (!/^[a-f0-9]{64}$/.test(id)) throw corrupt('invalid candidate id')
    const receiptPath = join(this.stateDirectory, 'candidate-commits', `${id}.json`)
    try {
      const receipt = JSON.parse(safeRead(receiptPath, 4096, false).bytes.toString('utf8')) as { revision: number; contentDigest: string }
      const revision = this.readRevision(receipt.revision)
      if (revision.manifest.source?.note !== `candidate:${id}` || revision.manifest.contentDigest !== receipt.contentDigest) throw corrupt('candidate commit receipt mismatch')
      return revision
    } catch (error) {
      if (!(error instanceof PersonaError && error.code === 'required_file_missing')) throw error
    }
    let cursor = this.loadCurrent()
    while (cursor !== null) {
      if (cursor.manifest.source?.note === `candidate:${id}`) return cursor
      const parent = cursor.manifest.parent
      if (parent === null || !this.revisionNumbers().includes(parent)) break
      cursor = this.readRevision(parent)
    }
    return null
  }

  private persistCandidateCommits(current: LoadedRevision | null): void {
    let cursor = current
    while (cursor !== null) {
      const note = cursor.manifest.source?.note
      if (note?.startsWith('candidate:')) {
        const id = note.slice('candidate:'.length)
        if (!/^[a-f0-9]{64}$/.test(id)) throw corrupt('invalid candidate revision source')
        const directory = join(this.stateDirectory, 'candidate-commits')
        mkdirSync(directory, { recursive: true, mode: 0o700 })
        writeJsonAtomic(join(directory, `${id}.json`), { revision: cursor.revision, contentDigest: cursor.manifest.contentDigest })
      }
      const parent = cursor.manifest.parent
      if (parent === null || !this.revisionNumbers().includes(parent)) break
      cursor = this.readRevision(parent)
    }
  }

  /**
   * Verify every candidate before anything is created. A corrupt candidate
   * aborts the publish or rollback with `revision_state_corrupt`, so the
   * operation never commits a pointer to state that pruning cannot safely
   * delete.
   */
  private verifyRetentionCandidates(candidates: readonly number[]): void {
    for (const revision of candidates) {
      this.readRevisionAt(revision, 'revision_state_corrupt')
    }
  }

  /** Delete pruned revisions and fsync the revisions directory. */
  private deleteRetainedOut(candidates: readonly number[]): void {
    if (candidates.length === 0) return
    for (const revision of candidates) {
      rmSync(this.revisionDirectory(revision), { recursive: true, force: true })
    }
    fsyncDirectory(this.revisionsPath)
  }

  private cleanupTempsUnlocked(): void {
    let entries: string[]
    try {
      entries = readdirSync(this.revisionsPath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw corrupt(`cannot list revisions: ${String(error)}`)
    }
    for (const entry of entries) {
      if (!entry.startsWith('.') || !entry.endsWith('.tmp')) continue
      rmSync(join(this.revisionsPath, entry), { recursive: true, force: true })
    }
  }

  private readRevisionAt(
    revision: number,
    missingCode: 'revision_not_found' | 'revision_state_corrupt',
    pointer?: CurrentPointer,
  ): LoadedRevision {
    if (!Number.isSafeInteger(revision) || revision <= 0) {
      throw new PersonaError(missingCode, `invalid revision number: ${String(revision)}`)
    }
    if (!this.stateDirectoryExists()) {
      throw new PersonaError(missingCode, `revision ${revision} does not exist`)
    }

    const directory = this.revisionDirectory(revision)
    let info
    try {
      info = lstatSync(directory)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new PersonaError(missingCode, `revision ${revision} does not exist`)
      }
      throw corrupt(`cannot inspect revision ${revision}: ${String(error)}`)
    }
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw corrupt(`revision ${revision} is not a real directory`)
    }

    let manifestRaw: string
    try {
      manifestRaw = readFileSync(join(directory, MANIFEST_FILE), 'utf8')
    } catch (error) {
      throw corrupt(`cannot read revision ${revision} manifest: ${String(error)}`)
    }
    const manifest = parseManifest(manifestRaw, revision, this.binding.personaId)
    const manifestDigest = digestOf(manifestRaw)
    if (pointer !== undefined) {
      if (pointer.manifestDigest !== manifestDigest) {
        throw corrupt(`revision ${revision} does not match ${CURRENT_FILE}`)
      }
    }

    const files = {} as Record<PersonaFile, Buffer>
    for (const name of ASSEMBLY_FILES) {
      let read
      try {
        read = safeRead(join(directory, name), this.limits.maxSourceBytes, false)
      } catch (error) {
        throw corrupt(`revision ${revision} ${name} is unreadable: ${String(error)}`)
      }
      const entry = manifest.files[name]
      if (read.bytes.length !== entry.bytes || read.digest !== entry.digest) {
        throw corrupt(`revision ${revision} ${name} does not match its manifest`)
      }
      files[name] = read.bytes
    }
    if (digestPersonaFiles(files as PersonaFileBytes) !== manifest.contentDigest) {
      throw corrupt(`revision ${revision} content digest does not match`)
    }

    let assembled
    try {
      assembled = assemblePersona(files as PersonaFileBytes, this.limits.maxPersonaChars)
    } catch (error) {
      throw corrupt(`revision ${revision} cannot be assembled: ${String(error)}`)
    }
    return {
      revision,
      directory,
      manifest,
      manifestDigest,
      files,
      assembled,
    }
  }

  private createRevisionUnlocked(
    content: Pick<DraftState, 'files' | 'digest' | 'assembled'> & { assembled: AssembledPersona },
    parent: number | null,
    restoredFrom: number | null,
    source?: RevisionSource,
  ): LoadedRevision {
    const current = this.readCurrent()
    const next = Math.max(
      current?.revision ?? 0,
      this.highestRevisionNumber() ?? 0,
    ) + 1
    const name = revisionName(next)
    const finalDirectory = join(this.revisionsPath, name)
    const tempDirectory = join(
      this.revisionsPath,
      `.${name}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`,
    )

    mkdirSync(tempDirectory, { recursive: true, mode: 0o700 })
    try {
      const files = {} as Record<PersonaFile, RevisionFileEntry>
      for (const file of ASSEMBLY_FILES) {
        const bytes = content.files[file] ?? Buffer.alloc(0)
        atomicWriteFile(join(tempDirectory, file), bytes, { mode: 0o600 })
        files[file] = { bytes: bytes.length, digest: digestOf(bytes) }
      }

      const manifest: RevisionManifest = {
        schemaVersion: REVISION_SCHEMA_VERSION,
        personaId: this.binding.personaId,
        revision: next,
        parent,
        restoredFrom,
        createdAt: new Date().toISOString(),
        contentDigest: content.digest,
        files,
        ...(source === undefined ? {} : { source }),
      }
      const manifestText = `${JSON.stringify(manifest, null, 2)}\n`
      atomicWriteFile(join(tempDirectory, MANIFEST_FILE), manifestText, { mode: 0o600 })
      fsyncDirectory(tempDirectory)
      renameSync(tempDirectory, finalDirectory)
      fsyncDirectory(this.revisionsPath)

      return {
        revision: next,
        directory: finalDirectory,
        manifest,
        manifestDigest: digestOf(manifestText),
        files: content.files,
        assembled: content.assembled,
      }
    } catch (error) {
      rmSync(tempDirectory, { recursive: true, force: true })
      throw error
    }
  }

  private writePointer(loaded: LoadedRevision): void {
    writeJsonAtomic(this.currentPath, {
      schemaVersion: REVISION_SCHEMA_VERSION,
      revision: loaded.revision,
      directory: revisionName(loaded.revision),
      manifestDigest: loaded.manifestDigest,
      updatedAt: new Date().toISOString(),
    })
  }
}

/** How much text the line diff may write before it starts assuming the rest is unchanged. */
export interface DiffBudget { chars: number }

/** Outcome of applying a reviewed proposal that may have been made against an older revision. */
export interface RebasedPublishResult extends PublishResult {
  /** Files whose change had to be replayed onto a newer head. */
  rebased: PersonaFile[]
  /** Files where a newer head already held the same change or the owner's own lines. */
  merged: PersonaFile[]
}

/**
 * Give a text a final newline so "the last line" is one line rather than a terminator difference.
 * A persona file that lost its trailing newline to a hand edit otherwise turns every append into a
 * rewrite of the last line, which reads as a conflict against any other change.
 */
function withFinalNewline(text: string): string {
  if (text === '') return ''
  return text.endsWith('\n') ? text : `${text}\n`
}

/** One replaced region: lines `[baseStart, baseEnd)` of the normalized base become `lines`. */
export interface LineHunk {
  readonly baseStart: number
  readonly baseEnd: number
  readonly lines: readonly string[]
}

/** Edits to replay in one position: the owner's lines first, then the proposal's. */
const OWNER_FIRST = 0
const PROPOSAL_SECOND = 1

/**
 * The line-level edit that turns `base` into `other`, as replaced regions.
 *
 * Two edits are mergeable exactly when their regions do not overlap, so this is the shape every
 * replay works on instead of "these two whole files differ". A hunk covers a run of changed lines;
 * a pure insertion is the zero-width region where the new lines go. Both texts are read with a
 * final newline, so line 0 of `a` and line 0 of `a\n` are the same line.
 * @returns the hunks (coordinates against the newline-normalized base), or `null` when the diff was
 *   truncated or too large — a partial script would silently drop the rest of the change.
 */
export function lineHunks(rawBase: string, rawOther: string, budget: DiffBudget): LineHunk[] | null {
  const base = withFinalNewline(rawBase)
  const other = withFinalNewline(rawOther)
  const baseLines = splitLines(base)
  const otherLines = splitLines(other)
  let entries: LineDiffEntry[]
  try {
    entries = lineDiff(base, other, budget)
  } catch {
    // Too large to diff exactly is the same answer as truncated: this change cannot be replayed.
    return null
  }
  let cursor = 0
  while (cursor < baseLines.length && cursor < otherLines.length && baseLines[cursor] === otherLines[cursor]) cursor += 1
  // Mutable while a region is still open; frozen into LineHunk once the region closes.
  const hunks: Array<{ baseStart: number; baseEnd: number; lines: string[] }> = []
  for (const entry of entries) {
    if (entry.kind === 'same') { cursor += entry.lines.length; continue }
    const open = hunks[hunks.length - 1]
    if (entry.kind === 'delete') {
      // Adjacent deletes extend one region, so "replace lines 3–4 with one line" is a single hunk.
      if (open !== undefined && open.baseEnd === cursor) open.baseEnd = cursor + entry.lines.length
      else hunks.push({ baseStart: cursor, baseEnd: cursor + entry.lines.length, lines: [] })
      cursor += entry.lines.length
      continue
    }
    // An insert where a region already ends turns that region into a replacement.
    if (open !== undefined && open.baseEnd === cursor) open.lines.push(...entry.lines)
    else hunks.push({ baseStart: cursor, baseEnd: cursor, lines: [...entry.lines] })
  }
  const frozen = hunks.map(hunk => ({ baseStart: hunk.baseStart, baseEnd: hunk.baseEnd, lines: hunk.lines }))
  // A truncated script rebuilds into something other than `other`; refuse rather than merge half.
  return applyHunks(base, frozen) === other ? frozen : null
}

/** Rebuild a file by applying replaced regions in ascending order. */
function applyHunks(base: string, hunks: readonly LineHunk[]): string {
  const lines = splitLines(base)
  const parts: string[] = []
  let cursor = 0
  for (const hunk of hunks) {
    parts.push(...lines.slice(cursor, hunk.baseStart), ...hunk.lines)
    cursor = hunk.baseEnd
  }
  parts.push(...lines.slice(cursor))
  return parts.join('')
}

/**
 * Replay one file's change (base → proposed) onto today's bytes (target) line by line.
 *
 * Every hunk of the proposal is placed by its `base` coordinates, so two changes that touched
 * different lines both survive, and a concurrent append no longer drags the proposal's lines to the
 * end of the file. A hunk conflicts only where it overlaps a region the owner changed since; a
 * zero-width insertion never overlaps anything, which is what keeps concurrent appends mergeable.
 * @returns the merged bytes, or `null` when the two edits genuinely overlap (the reviewer must
 *   regenerate the proposal from the current version).
 */
export function mergeLineChange(base: Buffer, proposed: Buffer, target: Buffer, budget: DiffBudget): Buffer | null {
  const baseText = base.toString('utf8')
  const proposedText = proposed.toString('utf8')
  const targetText = target.toString('utf8')
  if (proposedText === baseText) return target
  if (targetText === baseText) return proposed
  // Both edits are read against the same newline-normalized base, so a missing final newline in any
  // of the three texts cannot turn one append into a rewrite of the last line.
  const normalizedBase = withFinalNewline(baseText)
  const mine = lineHunks(baseText, proposedText, budget)
  if (mine === null) return null
  const theirs = lineHunks(baseText, targetText, budget)
  if (theirs === null) return null
  // Replaying today's edit onto base must reproduce today's file; otherwise these bytes are not the
  // ones this proposal was reviewed against and merging would be guesswork.
  if (applyHunks(normalizedBase, theirs) !== withFinalNewline(targetText)) return null
  // Overlap is the only conflict: [ps,pe) and [ts,te) intersect. Zero-width ranges never intersect.
  for (const left of mine) {
    for (const right of theirs) {
      if (left.baseStart < right.baseEnd && right.baseStart < left.baseEnd) return null
    }
  }
  const ordered = [
    ...theirs.map(hunk => ({ hunk, order: OWNER_FIRST })),
    ...mine.map(hunk => ({ hunk, order: PROPOSAL_SECOND })),
  ].sort((left, right) => left.hunk.baseStart - right.hunk.baseStart || left.order - right.order || left.hunk.baseEnd - right.hunk.baseEnd)
  // Output is newline-normalized: every persona file is written with a final newline anyway, and
  // carrying a missing one through a merge is how "append a line" silently rewrites the last one.
  const merged = applyHunks(normalizedBase, ordered.map(entry => entry.hunk))
  return Buffer.byteLength(merged, 'utf8') > 64 * 1024 ? null : Buffer.from(merged, 'utf8')
}

/**
 * Canonical line diff of a prose file: unchanged lines stay, extra base lines are deleted,
 * extra proposed lines are inserted. Budget-limited: past it the diff stops being emitted.
 * @returns the entries from the start of the differing region; `[]` when the region is huge.
 */
export function lineDiff(base: string, proposed: string, budget: DiffBudget): LineDiffEntry[] {
  const a = splitLines(base)
  const b = splitLines(proposed)
  let prefix = 0
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1
  let suffix = 0
  while (suffix < a.length - prefix && suffix < b.length - prefix
    && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix += 1
  const midA = a.slice(prefix, a.length - suffix)
  const midB = b.slice(prefix, b.length - suffix)
  if (midA.length === 0 && midB.length === 0) return []
  if (midA.length === 0) return [{ kind: 'insert', lines: midB }]
  if (midB.length === 0) return [{ kind: 'delete', lines: midA }]
  if (midA.length * midB.length > 64 * 1024) {
    throw new PersonaError('revision_conflict', 'these two versions differ too much to diff exactly')
  }
  const table: number[][] = Array.from({ length: midA.length + 1 }, () => new Array<number>(midB.length + 1).fill(0))
  for (let i = midA.length - 1; i >= 0; i -= 1) {
    for (let j = midB.length - 1; j >= 0; j -= 1) {
      table[i]![j] = midA[i] === midB[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
    }
  }
  const entries: LineDiffEntry[] = []
  const push = (kind: LineDiffEntry['kind'], line: string): void => {
    const last = entries[entries.length - 1]
    if (last !== undefined && last.kind === kind) last.lines.push(line)
    else entries.push({ kind, lines: [line] })
  }
  let i = 0, j = 0, written = 0
  while (i < midA.length || j < midB.length) {
    if (written > budget.chars) break
    const left = midA[i]
    const right = midB[j]
    if (left !== undefined && right !== undefined && left === right) {
      push('same', left); i += 1; j += 1; written += left.length
    } else if (right === undefined || (left !== undefined && table[i + 1]![j]! >= table[i]![j + 1]!)) {
      push('delete', left as string); i += 1; written += (left as string).length
    } else {
      push('insert', right); j += 1; written += right.length
    }
  }
  return entries
}

/** One run of lines in a canonical diff. */
export interface LineDiffEntry { kind: 'same' | 'delete' | 'insert'; lines: string[] }

function splitLines(text: string): string[] {
  const parts: string[] = []
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') { parts.push(text.slice(start, index + 1)); start = index + 1 }
  }
  if (start < text.length) parts.push(text.slice(start))
  return parts
}
