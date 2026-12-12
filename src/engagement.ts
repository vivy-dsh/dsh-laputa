/**
 * Per-session persona engagement.
 *
 * A Session carries the persona only when the owner switched it on in the
 * browser hero, or when the Session was created before this feature shipped.
 * That decision is Host state — not a model-visible fact — so the prompt gate
 * reads it synchronously on every assembly and this module never touches the
 * disk from that path.
 *
 * `cutover` is frozen in the file at first boot: Sessions created before it keep
 * the persona they were written with, so an upgrade never changes the prefix of
 * a conversation that is already under way.
 * @module dsh-laputa
 */

import { mkdirSync, readFileSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import { writeJsonAtomic } from './atomic.ts'

/** Engagement file name inside the persona state directory. */
export const ENGAGEMENT_FILE = 'engagement.json'

/** Current on-disk format version. */
const ENGAGEMENT_VERSION = 1

/** One Session identity as the gate needs it. */
export interface EngagementSubject {
  readonly id: string
  readonly createdAt: number
}

/** Parsed engagement file. */
export interface EngagementRecord {
  readonly version: 1
  readonly cutover: string
  readonly sessions: Record<string, boolean>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Parse one engagement file strictly. An unrecognized version or a malformed
 * row is a broken file, not a mergeable one: the caller backs it up and starts
 * over rather than guessing which Sessions the owner meant.
 * @param text - file contents.
 * @returns the parsed record, or undefined when the file is unusable.
 */
export function parseEngagement(text: string): EngagementRecord | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!isRecord(raw) || raw.version !== ENGAGEMENT_VERSION) return undefined
  const cutover = raw.cutover
  if (typeof cutover !== 'string' || !Number.isFinite(Date.parse(cutover))) return undefined
  const sessions = raw.sessions
  if (!isRecord(sessions)) return undefined
  const parsed: Record<string, boolean> = {}
  for (const [sessionId, engaged] of Object.entries(sessions)) {
    if (sessionId === '' || typeof engaged !== 'boolean') return undefined
    parsed[sessionId] = engaged
  }
  return { version: ENGAGEMENT_VERSION, cutover, sessions: parsed }
}

/** Whether a Session's log shows a Turn has run — DSH's own "not blank" bit. */
export function hasStarted(events: readonly { readonly type: string }[]): boolean {
  return events.some(event => event.type === 'turn/start')
}

/**
 * Sessions the owner switched on, plus the instant that separates "carried the
 * persona before this feature existed" from "new Session, default off".
 */
export class EngagementStore {
  private readonly states = new Map<string, boolean>()
  private cutoverAt = 0
  private cutoverText = ''

  /**
   * @param file - absolute engagement file path.
   * @param warn - warning sink for a rebuilt file.
   * @param now - clock, injectable for tests.
   */
  constructor(
    readonly file: string,
    private readonly warn: (message: string) => void = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  /** ISO instant below which a Session keeps the persona by default. */
  get cutover(): string {
    return this.cutoverText
  }

  /**
   * Read the file, or seed it on first boot. A broken file is renamed aside and
   * replaced; a read or write failure is reported and leaves the store empty,
   * which makes every Session fall back to the cutover rule.
   */
  open(): void {
    try {
      const parsed = parseEngagement(readFileSync(this.file, 'utf8'))
      if (parsed !== undefined) {
        this.adopt(parsed)
        return
      }
      this.setAside('unreadable contents')
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') {
        this.warn(`engagement: could not read ${this.file} (${String(code ?? error)}); starting empty`)
      }
    }
    const seeded: EngagementRecord = {
      version: ENGAGEMENT_VERSION,
      cutover: new Date(this.now()).toISOString(),
      sessions: {},
    }
    this.adopt(seeded)
    try {
      this.persist()
    } catch (error) {
      this.warn(`engagement: could not seed ${this.file} (${String((error as Error).message ?? error)})`)
    }
  }

  /**
   * Whether one Session carries the persona.
   * @param subject - session id and creation time.
   * @returns the recorded value, else whether it predates the cutover.
   */
  engaged(subject: EngagementSubject): boolean {
    const recorded = this.states.get(subject.id)
    if (recorded !== undefined) return recorded
    return subject.createdAt < this.cutoverAt
  }

  /**
   * Record one Session's switch. The file is replaced first: a failed write
   * leaves both the file and the live value unchanged.
   * @param sessionId - target Session.
   * @param engaged - whether it carries the persona.
   */
  set(sessionId: string, engaged: boolean): void {
    const next = new Map(this.states)
    next.set(sessionId, engaged)
    this.persist({ sessions: Object.fromEntries(next) })
    this.states.clear()
    for (const [id, value] of next) this.states.set(id, value)
  }

  private adopt(record: EngagementRecord): void {
    this.states.clear()
    for (const [id, value] of Object.entries(record.sessions)) this.states.set(id, value)
    this.cutoverText = record.cutover
    this.cutoverAt = Date.parse(record.cutover)
  }

  private persist(overrides: { sessions?: Record<string, boolean> } = {}): void {
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
    const record: EngagementRecord = {
      version: ENGAGEMENT_VERSION,
      cutover: this.cutoverText,
      sessions: overrides.sessions ?? Object.fromEntries(this.states),
    }
    writeJsonAtomic(this.file, record)
  }

  private setAside(reason: string): void {
    const target = `${this.file}.bad-${this.now()}`
    try {
      renameSync(this.file, target)
      this.warn(`engagement: ${reason}; moved aside to ${target} and started empty`)
    } catch (error) {
      this.warn(`engagement: ${reason}; could not move it aside (${String((error as Error).message ?? error)})`)
    }
  }
}
