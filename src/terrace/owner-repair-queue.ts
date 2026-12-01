import { id, sql, type Context } from './core'
import { messageInstallation } from './message-context'
import { repairSources } from './owner-repair-sources'

// Written in the transaction that confirms or closes the repair or approves
// its invoice. The unique beneficiary key survives retries and restoration.
export async function queueOwnerRepair(c: Context, jobIds: string[]) {
 return Promise.all([...new Set(jobIds)].map(async jobId => sql(c, `
  INSERT INTO tt_owner_repair_notices(id,job_id,owner_id,installation,queued_at)
  SELECT ? || ':' || s.owner_id,s.id,s.owner_id,?,?
  FROM (${repairSources}) s WHERE s.id=? GROUP BY s.id,s.owner_id
  ON CONFLICT(job_id,owner_id) DO NOTHING`, id(), await messageInstallation(c), c.now, jobId)))
}
