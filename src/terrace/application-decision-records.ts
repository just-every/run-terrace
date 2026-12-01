import { all, audit, commit, guard, one, sql, type Context, type Row } from './core'

export function currentApplicationDecision(c: Context, adultId: string, version: number) {
 return one(c, `SELECT d.outcome, d.decided_at AS decidedAt FROM tt_application_decisions d
 JOIN tt_application_adults a ON a.id=d.adult_id AND a.version=d.version
 WHERE a.id=? AND a.version=? AND a.state='submitted'`, adultId, version)
}

export function applicationDecisionHistory(c: Context, adultId: string) {
 return all(c, `SELECT d.version,d.outcome,d.decided_at AS decidedAt,COALESCE(o.display_name,d.decided_by) AS decidedBy
 FROM tt_application_decisions d LEFT JOIN oa_operators o ON o.id=d.decided_by
 WHERE d.adult_id=? ORDER BY d.version`, adultId)
}

export async function saveApplicationReviews(c: Context, rows: Row[]) {
 const results = await c.db.batch(rows.flatMap(r => [
  sql(c, `INSERT INTO tt_application_decision_reviews(adult_id,version,id,actor,session_hash,reviewed_at,evidence)
   SELECT a.id,a.version,?,?,?,?,? FROM tt_application_adults a
   WHERE a.id=? AND a.version=? AND a.state='submitted' AND a.revoked_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM tt_application_decisions d WHERE d.adult_id=a.id AND d.version=a.version)
   ON CONFLICT(adult_id) DO UPDATE SET version=excluded.version,id=excluded.id,actor=excluded.actor,
    session_hash=excluded.session_hash,reviewed_at=excluded.reviewed_at,evidence=excluded.evidence`,
   r.reviewId, c.actor.id, c.session!.hash, c.now, r.evidence, r.adultId, r.version),
  audit(c, 'application.income-review', r.adultId, 'read'),
 ]))
 return rows.map((r, i) => results[i * 2].meta.changes ? r.reviewId : null)
}

export function applicationDecisionReview(c: Context, adultId: string) {
 return one(c, 'SELECT * FROM tt_application_decision_reviews WHERE adult_id=?', adultId)
}

export async function saveApplicationDecision(c: Context, app: Row, adult: Row, revision: Row, review: Row, outcome: string) {
 // Application uploads are immutable. Pin the exact revision and every linked original in the same batch as the decision.
 await commit(c, [
  guard(c, `EXISTS(SELECT 1 FROM tt_application_decision_reviews v
   JOIN tt_application_adults a ON a.id=v.adult_id AND a.version=v.version
   JOIN tt_applications p ON p.id=a.application_id
   JOIN tt_application_revisions r ON r.adult_id=a.id AND r.version=a.version
   WHERE v.id=? AND a.id=? AND a.version=? AND a.state='submitted' AND a.revoked_at IS NULL
   AND p.id=? AND p.portfolio_id=? AND p.disclosures=? AND r.state='submitted' AND r.files=? AND r.answers=?
   AND NOT EXISTS(SELECT 1 FROM json_each(r.files) j LEFT JOIN tt_application_files f
     ON f.id=json_extract(j.value,'$.id') AND f.adult_id=a.id AND f.sha256=json_extract(j.value,'$.sha256')
     WHERE f.id IS NULL)
   AND NOT EXISTS(SELECT 1 FROM tt_application_decisions d WHERE d.adult_id=a.id AND d.version=a.version))`,
   review.id, adult.id, adult.version, app.id, app.portfolio_id, app.disclosures, revision.files, revision.answers),
  sql(c, `INSERT INTO tt_application_decisions(adult_id,version,outcome,decided_at,decided_by,reviewed_at,evidence)
   VALUES(?,?,?,?,?,?,?)`, adult.id, adult.version, outcome, c.now, c.actor.id, review.reviewed_at, review.evidence),
  sql(c, 'DELETE FROM tt_application_decision_reviews WHERE adult_id=?', adult.id),
  sql(c, 'UPDATE tt_applications SET last_activity_at=MAX(last_activity_at,?) WHERE id=?', c.now, app.id),
 ], 'application.decide', adult.id)
}
