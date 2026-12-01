import type { Bindings } from '../auth.server'
import { deliverOwnerRepairNotices } from './owner-repair-notices'
import { workflowScheduled } from './workflow-scheduler'

export async function terraceScheduled(controller: ScheduledController, env: Bindings) {
 const now = new Date(controller.scheduledTime).toISOString()
 await Promise.all([workflowScheduled(controller, env), deliverOwnerRepairNotices(env, now)])
}
