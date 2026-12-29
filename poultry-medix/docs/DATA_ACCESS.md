# Research data access (request-based)

PoultryMedix shares its anonymized surveillance data **on request only**. There is no direct
download in the web or Android app.

## Who can ask

Vet students, intern doctors, Registered Veterinarians and DLS officers who are signed in. The
role is read from the account on the server (profile role, or `app_metadata.role = dls_officer`).
The app never takes it from the form.

## What the requester sends

The form is in the Outbreak map, under "Request research data":

| Field | Notes |
| --- | --- |
| Organization / DLS office | 2–160 characters |
| Purpose | `research`, `surveillance` or `reporting` |
| How the data will be used | 20–2,000 characters |
| Period | last 30, 90, 180 or 365 days |
| Districts | optional; empty means all |
| Citation and privacy acknowledgement | required |

The database fills in the role, `status = pending` and the timestamps. A user can have at most 3
open requests. Requesters can see their own requests and withdraw pending ones; nobody else's.

## What the data contains

These are weekly aggregates from Smart Diagnosis (`dx_research_export`):

- week, district, species, age band, flock band
- suspected disease (top differential) and match level
- counts: cases, distinct reporters, with photo, AI used, notifiable alerts, escalated to ULO / 16358

What it never contains:

- user ids, names, phone numbers, farm or upazila
- free text or photos
- any group with fewer than 3 distinct reporters (it is suppressed)

Text cells that a spreadsheet could run as a formula (`= + - @`) are prefixed with `'`. The CSV
is UTF-8 with a BOM so Bangla shows correctly in Excel.

## From the website, and in the admin panel

Anybody can also ask on pranimedix.app/results/ with a name and an email address (`submit_data_request`, source `site`). The
owner answers every request in pranimedix.app/admin, tab "Data requests", and downloads the anonymous files of an approved
one there. See `supabase/migrations/202701090002_data_requests_in_panel.sql`. The script below still works.

Every request, in the apps and on the website, needs the ethics committee and approval number, or the reason why none
is needed. The website asks for it in the database too; the apps check it in the form (`ethicsApproval`).

The same page shows the app's own analysis (diseases, medicines, care afterwards). It reads the same functions as the
apps (`dx_outbreak_summary`, `rx_use_summary`, `care_results`), so it changes by itself and hides groups of fewer than
three people in the same way. The names come from the app: after changing them here, run `node app-names.mjs <path to
poultry-medix>` in the website folder.

## Team workflow (PoultryMedix team only)

Run these from `poultry-medix/`. They need `SUPABASE_SERVICE_ROLE_KEY` in `.env`.

```
node scripts/data_access_requests.mjs list                      # pending requests + account email
node scripts/data_access_requests.mjs approve <id> --note "…"
node scripts/data_access_requests.mjs reject  <id> --note "reason the requester will see"
node scripts/data_access_requests.mjs export  <id>              # approved only → marks fulfilled
```

`export` writes `data-exports/<id>/` at the repo root. That folder is gitignored and holds:

- the CSV
- `CITATION.txt`
- `REQUEST.json`

Send the folder to the requester's account email through the team's usual channel. Only the
service role or an `admin` account can run the export function.

## Citation and attribution

Every requester agrees to cite PoultryMedix as the data source and not to try to re-identify
anyone. The exact citation text is **not final yet**. The PoultryMedix team will supply it.

**Placeholder: to be supplied by the PoultryMedix team. Do not write citation text here until it is provided.**

<!-- CITATION-START: replace this block with the final citation text supplied by the team -->
> [CITATION PENDING]
<!-- CITATION-END -->

The apps and `CITATION.txt` read the citation from `src/data/dataCitation.json`. The Android app
reads the same file from `assets/data/data_citation.json`. When the final text arrives:

1. Fill in `citation_en`, `citation_bn` and, where they apply, `short_attribution_*`,
   `doi_or_url`, `license`, `version` and `contact`.
2. Set `"status": "final"`.
3. Copy the file to the Android app.
4. Replace the block above.

Until then:

- the request form shows a notice that the citation will come from the team
- `CITATION.txt` carries the `[CITATION PENDING …]` marker
- the export script prints a reminder
