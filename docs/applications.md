# Online applications

The owner prepares an application from a reviewed open prospect. Record every
adult's name and individual email, the reviewed invitation authority and one
household fee in USD. The native prospect form supports two adults; the ordinary
`application.open` command accepts a roster of up to twenty adults. The owner
must explicitly confirm `PREPARE APPLICATION`. Every applicable state and local
pack must have activated, effective disclosure text. Terrace freezes those pack
versions and citations for the application. Recorded review is not legal advice.

From **Applications**, explicitly send each adult their own one-time sign-in
link. Links expire after one hour. Applicants use `/apply/signin` to resume;
sessions last twelve hours. A co-applicant sees their own identity, income,
rental history, references, originals, disclosure consent and revision history.
Only the household fee outcome is shared. Applicant sessions grant no staff or
resident access. Never enter card numbers, bank details or Social Security
numbers in an application answer.

Applicants may save incomplete drafts, upload income evidence, review the
frozen disclosures and submit their own answers. Submission requires all answer
sections, an income original and explicit acknowledgment of the exact disclosure
fingerprint. Each upload is limited to 5 MB and uses Terrace's existing static
content screen. The screen is not a malware verdict. Originals are private
attachments with retained fingerprints.

Submitted answers are locked. A currently scoped portfolio manager or the owner
may request a missing document from the current submitted revision. The applicant
sees that request, uploads its original and submits a new revision. Earlier
answers and originals remain visible and attributable. Staff have no command
that edits applicant answers. A request sends no external message automatically.

The household fee uses Stripe-hosted Checkout in test mode. Every attempt needs
explicit current consent; no payer surcharge or saved method is requested.
Terrace reserves one active household fee before contacting Stripe. If the
provider response is uncertain, resume the same request; a different request is
refused. A decline stays in its Checkout attempt until canonical expiry permits
another attempt. Returning from Checkout does not mark the fee paid.

A manager verifies a Stripe event id in **Applications**. Terrace retrieves the
canonical test event and checks its matching session, reserved amount, currency,
successful intent and captured charge. Replays change no amount and create no
second fee. Staff see provider references and safe outcomes, never card objects,
client secrets or active hosted destinations. A fee does not post resident rent,
a bank deposit or settlement evidence. Production collection remains outside the
current approved boundary.

**Data & access → Applicant access and retention** lets the owner revoke access,
record or release a legal hold, and erase eligible application evidence. Evidence
is retained for three years after last activity, or seven years after fee
activity where a fee was collected. A legal hold prevents erasure. A retained
application also prevents its prospect from being erased independently.

Backups retain answers, originals, requests, revisions, consent and fee outcomes.
Sign-in links, sessions, local access grants and active Checkout destinations are
excluded. Restore authorizes no collection or sign-in: the destination owner
must explicitly invite each adult again, and restored fee evidence remains held
for reconciliation in its originating installation. After eligible erasure,
retain a new backup as the later journal when restoring an older backup; that
journal fences resurrection.

The conservative interim policy is owner-only preparation, fee selection,
invitations, revocation, holds and erasure; scoped portfolio managers read and
request evidence. CT approval of authority, custody, retention and fee policy is
pending. Scoped leasing delegation, production provider boundaries and legally
sufficient application disclosures remain named gaps in LEASE-007. Synthetic
PORT-008 test packs are not counsel-reviewed application disclosures.

Public commands are `application.open`, `application.invite`,
`application.request`, `application.decide`, `application.fee.reconcile`, `application.revoke`,
`application.hold` and `application.erase`. Reads use `/api/applications` with an
optional application `id`, and `/api/application-file?id=FILE`. Native applicant
forms use `/apply`; the same application and fee actions return JSON under
`/apply/api/application` and `/apply/api/fee`. The session chooses the adult;
submitted adult ids grant no access. Mutations require a matching Origin and
current version; all staff mutations also require a fresh native sign-in.

## Read-only income criterion review

From **Applications → Income criterion review**, an owner or in-scope portfolio
manager selects one or two submitted applicants and their acknowledged disclosure
and original income sources. Enter the previously disclosed monthly-income
multiple, its reference, monthly rent and staff-entered monthly income in USD.
When comparing two applicants, the same disclosed multiple applies to both.
The comparison shows exact cents, the rational threshold and the minimum whole
cents that meet it.

For each applicant, select the evidence state and enter `I VERIFIED INCOME`,
the date and an external verification reference. Missing income or originals,
missing verification, unverified evidence and contested evidence produce
**Held**. A new review supersedes the earlier review for the applicant. After an
evidence hold is resolved, verify the evidence again and recompute.

Use **Record decision** on an eligible result to explicitly approve or decline
the adult's current submitted revision. The chosen outcome is a manager's
decision. The calculation leaves the choice to the manager. The decision
requires the same staff session as the review and fresh email-link proof.
If the application page asks you to confirm your sign-in, send the link,
open it in the same browser, then recompute the review before recording.
A later submitted revision needs its own review. Staff can still see earlier
decisions in that adult's revision history.

The adult sees their current outcome and property-local recording date in
**Your application** after signing in. Their co-applicants have separate sessions and outcomes. The portal
displays the decision directly and Terrace sends no message from this action.
The saved decision includes the verification and source pins within private
application custody. Read and decision history link to the opaque applicant ID.
Restore preserves recorded decisions and requires a fresh review for future
decisions. Retention holds and eligible application erasure cover decisions.

LEASE-009 remains partial. CT approval of applicant authority, custody, retention
and fee policy, scoped leasing delegation, and production provider boundaries
remain owed. Counsel-reviewed disclosures and adverse-action contents, authorized
TransUnion screening, accommodation and contested-report referrals, dispute and
provider contacts, approved notice delivery and screening-file export history
remain open.
