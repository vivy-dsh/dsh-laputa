/**
 * Top-level agent detection shared by prompt injection and the setup tool.
 * @module dsh-laputa
 */

import type { Agent } from '@deepseek-ai/dsh-agent'

/** Whether an agent is a top-level session rather than a delegated child. */
export function isTopLevelAgent(agent: Pick<Agent, 'session'>): boolean {
  const header = agent.session.header
  return header.origin !== 'subagent' && (header.delegationDepth ?? 0) === 0
}

/**
 * Presets whose sessions must NOT carry the persona.
 *
 * Superagent's main Session (`dsh-superagent-router`) keeps the persona — being DIVA is the
 * point of the project. Its Executors (`dsh-superagent-worker`) read repositories and report:
 * they are the same model wearing a different job, and giving them a persona would make a
 * dispatched worker speak in the first person about work it only executes.
 */
export const PERSONA_EXEMPT_PRESETS: readonly string[] = ['dsh-superagent-worker', 'dsh-daily-deputy']

/**
 * Whether this agent should receive the persona sections and the setup tool:
 * a top-level session that is not running under an exempt preset.
 *
 * A session without a preset (ordinary conversation) carries the persona.
 */
export function carriesPersona(agent: Pick<Agent, 'session'>): boolean {
  if (!isTopLevelAgent(agent)) return false
  const preset = agent.session.header.agentPreset
  return preset === undefined || !PERSONA_EXEMPT_PRESETS.includes(preset)
}
