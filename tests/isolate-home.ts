/**
 * Give every test file its own `DSH_HOME`.
 *
 * `apply()` mounts the internal-proposals channel through
 * `registerComponentInternal`, which reads `process.env.DSH_HOME` and publishes
 * `<home>/laputa/runtime.json` with a freshly minted token. The fakes in
 * `index.spec.ts` hand it a plausible `webServer.port`, so with the real
 * `DSH_HOME` exported by the shell (the launcher exports it; so does a dev
 * shell) the suite would overwrite the discovery file of the *running* host.
 * That token belongs to a route the host has in memory, and the file no longer
 * matches it: every later `callComponent` to `laputa` answers 401
 * `COMPONENT_AUTH` — which surfaces as `component_unavailable` in AutoDream.
 *
 * One temp home per test file keeps that failure from ever reaching a real one.
 * `process.pid` keeps parallel workers apart even when they share a tmpdir.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), `dsh-laputa-test-${process.pid}-`))
process.env.DSH_HOME = home
process.on('exit', () => { rmSync(home, { recursive: true, force: true }) })
