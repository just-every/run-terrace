# Operating-risk observations

The installation owner opens **Properties → Analyze operating risks** to run an
on-demand documentary analysis. Select a property, its recorded HVAC equipment
and an inclusive property-local date window. The window is a **job preparation
cohort**: jobs prepared outside it are excluded. Attempt effective dates and
recording dates, and resident-check recording dates, must be on or before its
end. Current job status and approved terms are separately labelled snapshots.

Each selected asset keeps its actual identifier, repair job identifiers,
completion attempt identifiers, callback classifications and resident checks.
An asset needs at least two recorded callbacks to show repeated callbacks.
Other assets never contribute to that count. Completion and resident outcomes
are staff records; an unresolved or unanswered check is not a confirmation.
Missing sources remain visible as insufficient evidence.

Leasing observations reuse the leasing report's first-contact cohorts and
first-source attribution. Held and merged duplicates are excluded; reviewed
separate prospects remain distinct. Showing-to-application drop-off counts
prospects with a recorded showing and no recorded application. Application-to-
lease drop-off counts prospects with a recorded application and no recorded
lease. Each percentage uses its own stage denominator, and a zero denominator
is not measurable. Both effective event dates and property-local recording
dates must be on or before the window end. Skipped stages are never inferred.
These are observations, not independent verification or causal findings.

Optional owner-entered USD assumptions require a date, source reference, exact
preventive cost, exact cost per avoided callback and a whole assumed avoided
callback count. Gross benefit is that count multiplied by the assumed callback
cost; net benefit subtracts assumed preventive cost. Current approved repair estimates are grouped by currency. The forecast
uses the owner's explicit cost assumptions.

To review a preventive task, select one in-service HVAC asset. Add dated
assumptions to review a forecast that you can approve. The preventive baseline counts recorded callbacks completed
during the selected dates and known by the baseline's end, including visits
on jobs prepared earlier. Two or more callbacks on the same asset surface an
inspection and preventive-service review. The proposal links to the exact repair
jobs and callback attempts. Expected callbacks are the baseline count less the
assumed avoided callbacks.

**Approve preventive plan** saves the task, source references, forecast and
approval attribution. The owner can find it again under **Operating risks**
by selecting the property and choosing equipment. Staff arrange the work
using the existing maintenance process and its separate approvals.

The follow-up begins the next property-local day after approval and lasts as
many days as the baseline. It counts return visits for the same asset completed
during follow-up and recorded after approval. An open follow-up shows the
count to date. Once the window ends, Terrace reports the difference between
the recorded count and forecast. A late report about a visit inside the
window can update the recorded count. The approved forecast stays fixed.
The comparison measures reported callbacks. Settled cost, realized savings
and the effect of the task remain unknown.

Analysis reads current sources on demand. API credentials and non-owner roles
are refused. Approval leaves leasing, vendor, spending and contact decisions
with their existing workflows.
