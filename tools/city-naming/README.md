# City naming audit (initial read-only pilot)

Sibling to the mine audit. Reuses both owner UIDs, GET-only paced transport,
OAuth renewal/concurrency, and encrypted artifact convention. No live rename
code, scheduled trigger, or write scope is present.

Pilot order: Kashyyyk planet, then Seltaine IV (new TFF acquisition in the
Irishi Sector), then system, then all TFF/TJO owner cities. Named scopes are
resolved from both complete owner inventories rather than a static system list;
exact UIDs allow filtered inventory. Scope is city ownership, not territorial
control. Any owner/pagination failure aborts without a complete report.

Provisional naming rule based on historical Kashyyyk examples:
`TFF Kashyyyk (17,0)`, i.e. faction abbreviation + exact planet name + surface
coordinates, no spaces around comma. TJO follows the analogous pattern pending
confirmation; special names and exceptions must be confirmed before enabling
any mutation. Never infer coordinates from ground location or current city name.

Run on Node 24:
```sh
node --test tools/city-naming/audit.test.mjs
node tools/city-naming/run.mjs --scope planet --target Kashyyyk --output .validation/kashyyyk-cities.json
node tools/city-naming/run.mjs --scope planet --target "Seltaine IV" --output .validation/seltaine-iv-cities.json
node tools/city-naming/run.mjs --scope system --target Kashyyyk --output .validation/kashyyyk-system-cities.json
node tools/city-naming/run.mjs --scope all --target "" --output .validation/all-cities.json
```
Use an existing SWC_ACCESS_TOKEN; the hosted workflow uses the shared durable
credential. Reports are private. Hosted artifacts contain encrypted details;
job summaries contain only counts. Report includes coverage, per-planet totals,
UIDs, current names and proposed names. Missing identities stop the scan;
missing coordinates or faction labels require review.

Next phase: validate real response shapes and actual naming convention on
Kashyyyk; compare new Seltaine IV inventory; confirm city rename endpoint and
OAuth privileges separately. Add a manual-only apply workflow taking a prior
audit run ID, exact planet/system UID, exact approved plan digest and explicit
approval (false by default). No global apply, no scheduled apply. Re-read each
city immediately before a single write, verify ownership/location/current name,
verify post-write result with GET, stop on ambiguous outcome, never auto-retry,
keep an encrypted per-city journal. New discoveries require separate approval.
Prepare an exact review plan from a complete, fresh audit (not an executable apply path):

```sh
node tools/city-naming/prepare-plan.mjs --report .validation/kashyyyk-cities.json --scope planet --target Kashyyyk --output .validation/kashyyyk-plan.json
```
For an encrypted report, supply `--private-key PATH` locally; keep the report, key and plan private. The plan digest identifies the exact candidate set, but is not approval by itself. No mutation has been attempted.

## Private review delivery

Each successful main-branch audit publishes a compact exception-only JSON
to the established restricted SWC Logistics Snapshots Drive folder as
`city-naming-review-<source-run-id>.json`. The publisher requires the existing
configured logistics destination, validates its explicit user-only ACL, checks
the upload checksum and keeps the detailed artifact encrypted on GitHub.
No city names, UIDs, coordinates, Drive links or review contents go to public logs.
If delivery fails, the encrypted audit remains available. To replay a previous
successful audit without a new SWC call, dispatch the same workflow with
`report_source_run_id` set to the original run ID (other inputs ignored).

Hosted audits derive the encryption public key from the existing runtime audit
private key, so the review job uses the matching key. Older artifacts encrypted
with a different analysis public key may require a fresh read-only audit.
Preparation failures report fixed stage codes only, never decrypted contents.
