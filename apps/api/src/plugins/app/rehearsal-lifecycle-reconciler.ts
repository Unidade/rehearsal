import type { FastifyPluginAsync } from 'fastify'
import fp from 'fastify-plugin'
import { reconcileOverdueRehearsalLifecycleRecords } from '../../modules/rehearsals/rehearsal-lifecycle.repository.js'
import {
  endAbandonedRehearsalLiveSessions,
  endUnavailableRehearsalLiveSessions,
} from '../../modules/live-agent/live-agent-session.service.js'

const REHEARSAL_LIFECYCLE_RECONCILIATION_INTERVAL_MS = 30_000

const rehearsalLifecycleReconcilerPlugin: FastifyPluginAsync = async (fastify) => {
  let reconciliationRunning = false
  const reconcileOverdueRehearsalLifecycles = async () => {
    if (reconciliationRunning) return
    reconciliationRunning = true
    try {
      const reconciliation = await reconcileOverdueRehearsalLifecycleRecords(fastify)
      // Each refusal is confined to its own Rehearsal; the rest of the pass,
      // and ending live sessions, still applies to every other one.
      for (const refusal of reconciliation.refusals) {
        fastify.log.error(
          { err: refusal.error, rehearsalId: refusal.rehearsalId },
          'Rehearsal lifecycle reconciliation was refused',
        )
      }
      await endUnavailableRehearsalLiveSessions(fastify)
      // Claims and terminations left behind by a dead process, including this
      // one before a restart.
      await endAbandonedRehearsalLiveSessions(fastify)
    } catch (error) {
      fastify.log.error({ err: error }, 'Rehearsal lifecycle reconciliation failed')
    } finally {
      reconciliationRunning = false
    }
  }

  fastify.addHook('onReady', reconcileOverdueRehearsalLifecycles)
  const rehearsalLifecycleReconciliationInterval = setInterval(
    () => void reconcileOverdueRehearsalLifecycles(),
    REHEARSAL_LIFECYCLE_RECONCILIATION_INTERVAL_MS,
  )
  rehearsalLifecycleReconciliationInterval.unref()
  fastify.addHook('onClose', async () => clearInterval(rehearsalLifecycleReconciliationInterval))
}

export default fp(rehearsalLifecycleReconcilerPlugin, {
  name: 'rehearsal-lifecycle-reconciler',
  dependencies: ['database', 'live-agent'],
})
