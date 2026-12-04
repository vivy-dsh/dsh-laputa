/**
 * Loopback-only Laputa owner operations.
 *
 * Staging is open to the AutoDream chain (2026-12-04 v2): a dream may file at most one persona
 * proposal per run, but only as a `pending` candidate — `PersonaCandidates.stage` writes into the
 * candidate directory and never into a persona file, and `MISSION.MD` / `REDLINE.MD` are refused
 * there. Approval stays on the panel route (`/dsh-laputa/api/candidate/decide`), which carries the
 * signed-in session check, so no component caller can approve anything.
 */
import { registerComponentInternal } from '../_shared/ipc.mjs'

function refuseDecide() {
  throw Object.assign(
    new Error('Persona candidates are decided only from the signed-in panel: POST /dsh-laputa/api/candidate/decide'),
    { code: 'LAPUTA_APPROVAL_PANEL_ONLY' },
  )
}

export function registerLaputaInternal(ctx, candidates) {
  const home = process.env.DSH_HOME
  return registerComponentInternal(ctx, {
    home, name: 'laputa',
    async handle({ method, path, body }) {
      try {
        if (method === 'POST' && path === '/baseline') return candidates.baseline()
        if (method === 'POST' && path === '/candidates/stage') return candidates.stage(body)
        if (method === 'POST' && path === '/candidates/status') return candidates.status(body?.candidateId)
        // Read-only: the approval board needs to list what is waiting; deciding keeps its own route.
        if (method === 'POST' && path === '/candidates') return { ok: true, candidates: candidates.list() }
        if (method === 'POST' && path === '/candidate/decide') return refuseDecide()
        throw Object.assign(new Error('Unknown Laputa owner operation'), { code: 'LAPUTA_OPERATION_UNKNOWN' })
      } catch (error) {
        if (error?.code && !String(error.code).startsWith('LAPUTA_')) error.code = `PERSONA_${String(error.code).toUpperCase()}`
        throw error
      }
    },
  })
}
