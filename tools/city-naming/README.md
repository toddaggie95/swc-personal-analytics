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


## Manual private reveal (GitHub artifacts only)

Normal audits save the full encrypted report and log aggregate counts, as in
the mine workflow. There is no Drive, email, or other publishing dependency.

To review individual exceptions, explicitly dispatch on main with a recipient
RSA public key (2048–4096 bits, base64 DER SPKI, single line) in
`review_public_key`. For replay set `report_source_run_id` to a successful
prior audit ID; no SWC requests are made. Leave the source blank to audit a
new scope and seal its exception review in the same run. Never pass a private
key as a workflow input. The recipient can generate their own key locally:

```sh
umask 077
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out review-key.pem
openssl pkey -in review-key.pem -pubout -outform DER | base64 -w0
```

The runner authenticates/decrypts the original report using the existing
hosted secret, validates the audit identity and counts, filters out compliant
cities, and encrypts the result directly to the recipient in memory. Only
`city-naming-review-encrypted` is uploaded, with seven-day retention.
Download and unzip it, then decrypt locally using the existing envelope CLI:

```sh
node tools/api-parity/private-audit-envelope.mjs decrypt review.encrypted.json review-key.pem review.json
```

Keep the recipient private key and decrypted review private, outside the
repository. If lost, generate a fresh key and replay the original audit.
The report includes its original source run and digest for provenance.
The public key grants no access to the original inventory or OAuth credential.
No plaintext inventory is published to logs or artifacts. Hosted audits derive
their encryption key from the runtime audit secret; older artifacts using
another analysis key may require a fresh read-only audit.

For the current chat review recipient, enter `chat` in `review_public_key`
instead of pasting a long key. The pinned file contains only its public key;
the matching private key stays outside GitHub. The alias is explicit opt-in,
not a default. If the recipient loses access to its private key, rotate the
pinned public key through review or pass a fresh explicit public key.
