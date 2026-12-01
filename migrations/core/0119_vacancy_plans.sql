-- AGENT-002: one reviewed vacancy baseline per make-ready board.
CREATE TABLE tt_vacancy_plans (
 turnover_id TEXT PRIMARY KEY REFERENCES tt_turnovers(id) ON DELETE CASCADE,
 tenancy_id TEXT NOT NULL REFERENCES tt_tenancies(id),
 id TEXT NOT NULL UNIQUE,
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
 saved_by TEXT NOT NULL,
 saved_at TEXT NOT NULL,
 approved_by TEXT,
 approved_at TEXT,
 CHECK((approved_by IS NULL) = (approved_at IS NULL))
);
CREATE INDEX tt_vacancy_plans_tenancy ON tt_vacancy_plans(tenancy_id);
INSERT INTO tt_role_actions(role,action) VALUES
 ('portfolio_manager','turnover.plan.save'),
 ('portfolio_manager','turnover.plan.approve');
