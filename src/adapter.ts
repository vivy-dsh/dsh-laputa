/**
 * Agent-scoped prompt injection and setup tool.
 *
 * The persona section, onboarding section, and `laputa_init` tool are installed
 * only for top-level agents that carry the persona (`carriesPersona`: a session
 * under an exempt preset — Superagent's Executors — gets neither), and only
 * through the agent's own Cordis scope, so they dispose with the agent and never
 * leak into subagents. Prompt text providers are synchronous, are evaluated once
 * per assembly, and disable variable interpolation so persona prose containing
 * `{{...}}` stays literal.
 *
 * A gate may make the persona conditional on the Session: the sections stay
 * installed and return an empty string while the Session is not engaged (the
 * assembler drops empty sections), and the setup tool is installed only for an
 * engaged one. `refresh` re-evaluates a Session the owner has just switched.
 * @module dsh-laputa
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { PromptSection } from '@deepseek-ai/dsh-system-prompt'
import type { PersonaCache } from './cache.ts'
import { describeError } from './domain.ts'
import { ONBOARDING_SECTION_NAME } from './onboarding.ts'
import { INIT_TOOL_NAME, registerPersonaTool } from './tool.ts'
import { carriesPersona } from './top-level.ts'

export { carriesPersona, isTopLevelAgent, PERSONA_EXEMPT_PRESETS } from './top-level.ts'

/** Stable section name; a scoped section shadows the same name elsewhere. */
export const PERSONA_SECTION_NAME = 'laputa:persona'

/**
 * Which Sessions keep the persona. Absent means every agent that carries it.
 */
export interface PersonaGate {
  /** Whether one Agent's Session should receive the persona surfaces. */
  engaged(agent: Agent): boolean
}

/** Re-evaluation handle for a Session the owner switched. */
export interface PersonaInjection {
  /**
   * Rebuild one Agent's persona surfaces against the current gate.
   * @param agent - a live Agent whose Session was switched before its first turn.
   */
  refresh(agent: Agent): Promise<void>
}

/** Build the persona prompt section for one agent scope. */
export function createPersonaSection(
  cache: Pick<PersonaCache, 'promptText'>,
  order: number,
  isEngaged: () => boolean = () => true,
): PromptSection {
  return {
    name: PERSONA_SECTION_NAME,
    order,
    text: () => (isEngaged() ? cache.promptText() : ''),
    interpolate: false,
  }
}

/** Build the guided-setup prompt section for one agent scope. */
export function createOnboardingSection(
  cache: Pick<PersonaCache, 'onboardingText'>,
  order: number,
  isEngaged: () => boolean = () => true,
): PromptSection {
  return {
    name: ONBOARDING_SECTION_NAME,
    order,
    text: () => (isEngaged() ? cache.onboardingText() : ''),
    interpolate: false,
  }
}

type Fiber = ReturnType<Context['inject']>

/**
 * Install the prompt sections and setup tool for every current and future
 * top-level agent. A missing `tools` service only loses the tool; a missing
 * `systemPrompt` service only loses the sections. Installation failures never
 * fail agent creation.
 * @param ctx - plugin context providing the agent registry.
 * @param cache - persona cache backing the synchronous providers.
 * @param warn - warning sink.
 * @param gate - optional per-Session switch; absent keeps the previous behavior.
 * @returns the switch handle used after a Session is activated or deactivated.
 */
export function registerPersonaInjection(
  ctx: Context,
  cache: PersonaCache,
  warn: (message: string) => void,
  gate?: PersonaGate,
): PersonaInjection {
  const fibers = new Map<Agent, Fiber[]>()
  const engagedOf = (agent: Agent): boolean => gate === undefined || gate.engaged(agent)

  const install = (agent: Agent): void => {
    if (!carriesPersona(agent) || fibers.has(agent)) return
    const session = cache.session(agent)
    const isEngaged = (): boolean => engagedOf(agent)
    const installed: Fiber[] = []

    try {
      installed.push(agent.ctx.inject(['systemPrompt'], (scope) => {
        const base = scope.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX')
        scope.systemPrompt.section(createPersonaSection(session, base + 1, isEngaged))
        scope.systemPrompt.section(createOnboardingSection(session, base + 2, isEngaged))
      }))
    } catch (error) {
      warn(`could not install the persona sections for ${String(agent.session.id)}: ${describeError(error)}`)
    }

    if (isEngaged()) {
      try {
        installed.push(agent.ctx.inject(['tools'], (scope) => {
          registerPersonaTool(scope, cache)
        }))
      } catch (error) {
        warn(`could not install ${INIT_TOOL_NAME} for ${String(agent.session.id)}: ${describeError(error)}`)
      }
    }

    if (installed.length > 0) {
      fibers.set(agent, installed)
    } else {
      cache.releaseSession(agent)
    }
  }

  const release = async (agent: Agent): Promise<void> => {
    const pending = fibers.get(agent)
    if (pending === undefined) return
    fibers.delete(agent)
    cache.releaseSession(agent)
    await Promise.all(pending.map(fiber => fiber.dispose().catch((error: unknown) => {
      warn(`could not dispose persona surfaces for ${String(agent.session.id)}: ${describeError(error)}`)
    })))
  }

  for (const agent of ctx.agents.list()) install(agent)
  ctx.on('agent/created', ({ agent }) => { install(agent) })
  ctx.on('agent/disposed', ({ agent }) => { void release(agent) })
  ctx.effect(() => async () => {
    const agents = [...fibers.keys()]
    const pending = [...fibers.values()].flat()
    fibers.clear()
    for (const agent of agents) cache.releaseSession(agent)
    await Promise.all(pending.map(fiber => fiber.dispose().catch(() => {})))
  }, 'laputa: persona surfaces')

  return {
    async refresh(agent) {
      await release(agent)
      install(agent)
    },
  }
}
