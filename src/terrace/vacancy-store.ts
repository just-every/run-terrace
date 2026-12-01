import { guard, id, sql, type Context } from './core'

// The effective own-site decision is the last publication or withdrawal. Saving
// a draft leaves the previously published revision in place.
export function withdrawVacancy(c: Context, unitId: string, reason: string) {
 return sql(c, `INSERT INTO tt_vacancy_revisions(id,unit_id,revision,kind,reason,recorded_by,recorded_at)
  SELECT ?,unit_id,(SELECT MAX(revision)+1 FROM tt_vacancy_revisions WHERE unit_id=?),'withdrawn',?,?,?
  FROM tt_vacancy_revisions WHERE id=(SELECT id FROM tt_vacancy_revisions
   WHERE unit_id=? AND kind<>'draft' ORDER BY revision DESC LIMIT 1) AND kind='published'`, id(), unitId, reason, c.actor.id, c.now, unitId)
}

// Prevent concurrent revisions from using the same preview or changing a live
// decision between the point it was read and the point it was approved.
export const vacancyRevisionGuard = (c: Context, unitId: string, revision: number) =>
 guard(c, 'COALESCE((SELECT MAX(revision) FROM tt_vacancy_revisions WHERE unit_id=?),0)=?', unitId, revision)
