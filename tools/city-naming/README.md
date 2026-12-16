# City naming audit

Sibling to the mine audit. Reuses both owner UIDs, GET-only paced transport,
OAuth renewal/concurrency, and encrypted artifact convention. No scheduled trigger. All ignores the target field and is always read-only.

Pilot order: Kashyyyk planet, then Seltaine IV (new TFF acquisition in the
Irishi Sector), then system, then all TFF/TJO owner cities. Named scopes are
resolved from both complete owner inventories rather than a static system list;
exact UIDs allow filtered inventory. Scope is city ownership, not territorial
control. Any owner/pagination failure aborts without a complete report.

Both owners use TFF <Planet> (x,y), e.g. TFF Kashyyyk (17,0). The Kashyyyk memorial 7:181421 is permanently exempt by UID. It counts as compliant and has no proposed name. Never infer coordinates from ground location or current city name.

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

Sector scope uses the documented location.sector UID/name from the full owner inventory. Missing sector data blocks sector coverage; only TFF/TJO owned cities are counted, not every unowned planet. The manual auto-fix flow is implemented below.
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
the matching private key stays outside GitHub. New manual runs default to chat. Clear the recipient to skip review.
For authorized reviews in a fresh chat, retrieve the private Library file
SWC-city-review-0becae2c.pem outside the repository. Verify the public
SPKI SHA-256 is 0becae2c9655bc8082c57ca5cb9b9441b276018594b4f21c501f4b6e9c3b8ab9
before decrypting locally. Never print, upload to GitHub, or commit the private key.
For older recipients replay the original audit with report_source_run_id
while its audit artifact is retained. Keep prior keys for archived reviews. If the recipient loses access to its private key, rotate the
pinned public key through review or pass a fresh explicit public key.

## Manual auto-fix (not yet enabled)

Choose planet, system or sector, enter exact name or UID, leave auto_fix unchecked and use review_public_key=chat (or another recipient). Review the encrypted exceptions. Re-dispatch the same scope with auto_fix checked and approved_audit_run_id set to the reviewed audit run. All is audit-only. A fresh audit is compared against the exact approved city identities, owners, coordinates, names and candidates; any drift, unresolved review or target-name collision stops before writes. Each candidate is checked before and immediately before its single documented POST /inventory/cities/{uid}/name/ with new_value, then verified by GET; ambiguous writes stop, never retry. Encrypted journal records confirmed/unconfirmed/pending.

The API documents faction_inv_cities_rename, which must be verified on the existing credential during a separately approved single-city pilot. No live rename attempted. Scope coverage for sectors uses full owner inventory rather than assuming the server accepts a sector filter. Prior policy-version audits cannot authorize new policy writes.
