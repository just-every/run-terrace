import test from 'node:test'
import {journey as mediaJourney} from './record-media.mjs'
test('PORT-009: scoped immutable record media resume, version, retain originals and export/restore',()=>mediaJourney())
import {journey as inspectionJourney} from './mobile-inspections.mjs'
test('WORK-011: structured entry/exit findings preserve disputes and refuse unsupported deductions',()=>inspectionJourney())
import {journey as technicianJourney} from './technician-capture.mjs'
test('WORK-007: direct technician originals, approved scope reconciliation and once-only review submission',()=>technicianJourney())
import {journey as inspectionReviewJourney} from './inspection-review.mjs'
test('AGENT-006: compare dated room originals and reopen one edited checklist with only selected notes',inspectionReviewJourney)
