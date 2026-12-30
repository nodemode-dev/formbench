# Parity data

FormBench's parity data now comes from the formai-parity release file: one JSON document with every product, comparison, row, grade, source, gap, probe and score, published at formai.tools/benchmarks under the methodology it names. The HTML Parity Tracker path below is retired: its import and export stay in the code and on the command line under their old names, but nothing runs them at start any more, and they stay until the owner says to delete them.

## The release file

| Where | What |
| --- | --- |
| `data/release/formai-parity-<version>.json` and `.json.sha256` | the release bundled with the app (2026.12.30), loaded when nothing newer is cached |
| `releases/` in the data folder | downloaded releases, each with its `.sha256` |
| `https://formai.tools/benchmarks/data/latest.json` | names the newest release, its file and its SHA-256. When it does not answer, `https://formai.wiki/data/latest.json` is asked instead; `FB_PARITY_URL` replaces both |
| `https://formai.tools/catalog/v1/apps.json` | the current version of every Form app (`FB_CATALOGUE_URL` replaces it), kept with the loaded release |

On every start (and before every `./formbench cli` command) the engine takes the newest release among the bundled and cached files, checks its SHA-256 against the `.sha256` beside it, and loads it when the database holds an older one. A file that fails the check is skipped and logged. Loading a release:

- renames products and rows that the release lists under a new id: a product whose `aliases` name an id the database still uses (FormAI became `formportal`, FormSlide became `formdeck`) moves to the new id with its reports, sessions and rows, and a row whose `legacy_id` is in the database moves to its release id with its history, results and proposals;
- keeps row ids exactly as the release has them, writes each row's section (parity, reference, beyond), category, gap, probe, history and retired version, and keeps lanes keyed by product id. A comparison first loaded from the tracker has its lane keys (`m`, `p`, ...) moved to product ids by name, in its rows, history, open questions and proposals, before the release is merged;
- merges into rows edited in FormBench exactly as the tracker did (below), and keeps the release's scores so `parity.verify_import` can compare FormBench's own count against them (0 mismatches on an unedited database);
- writes only the Form apps into the product table; every product record of the release, rivals included, is kept with the loaded release for `products.list` and lane names.

Scores follow the methodology: full 1, partial 0.5, none 0, untested left out and counted beside the score; parity, reference and beyond each counted on their own rows and never added together; retired rows and rows not scored left out. The checks a session, the checklist and the Stage offer are the rows in force: parity rows that count and Beyond rows, none of them retired, and no reference rows (4,452 in 2026.12.30). A lane is stale when its tested date is more than 30 days old or missing.

- **The asterisk.** A grade with fewer than three separate sources is `starred`. It is shown with an asterisk (`Full*`) and counts for half its points: Full* 0.5, Partial* 0.25, Missing* 0 (the data and the commands call that grade `none`; people read Missing). `pct` holds the halves, `pct_read` is the same score if every grade had three sources, and `starred` is how many of the `n` grades have an asterisk. A graded replaced product is the measure and has no asterisk.
- **A rank needs 90 percent.** A lane is ranked when `coverage` (graded rows of `total`) is 90 percent or more. Below that it has no `rank`, `unranked` says why (`coverage`, or `no rows`), it stands after the ranked ones and nothing is measured against it. Parity and Beyond each have their own rank, among the Form app and its counted rivals.
- **An older release** has no source counts, so no grade in it has an asterisk, and its scores come out as it ships them. The 90 percent rule applies to it on the screens; `parity.verify_import` compares only what the file itself says.

Three things come with the numbers:

- **The replaced product is a lane.** Where a comparison has a baseline that is not graded, its lane is worked out from the methodology's rule: full on every parity row, none on reference and beyond rows. It is `derived`, every screen says "by definition" beside it, and it is never ranked. Form.ext, FormMCP, FormTray, FormWav and FormWeb have a graded baseline, and its real numbers are shown.
- **The version a grade belongs to.** `standing` compares the version each lane was graded at with the newest one known: from the release, and for Form apps from the formai.tools catalogue once `parity.release.refresh` has read it. A grade older than the current release says so in words ("Graded at 0.62.0, now 0.64.1") on every screen that shows it.
- **How well a grade is supported.** `support` on a cell is `run` ("Run and read"), `independent` ("Independent sources"; "Two independent sources" in a release without source counts), `maker` ("Website, manual and code") or `single`. `source_count` is the number of separate sources: the maker's website, its manual, its source code, a run of our own, and each other publisher and `starred` says it is below three. Editing a grade in FormBench drops `support`, because the words no longer describe the new grade, and counts the sources again from what the edit names.

`analytics.get` counts a first grade (from untested) apart from a grade change: `series.first_grades` and `series.grade_changes`.

| Command | What it does |
| --- | --- |
| `parity.release.status` | the loaded release: version, date, methodology, source (bundled, cache, download), SHA-256, counts, and the newest version seen |
| `parity.release.refresh` | fetches `latest.json`; when it names a newer release, downloads it, checks its SHA-256, keeps it in `releases/` and loads it, then reads the apps' current versions. Offline or a bad file keeps what is loaded and answers with an `error` (or `versions_error`) |
| `overview.get` | `release` and `board`: every comparison's parity, replaced product, closest rival, grades, version graded, reference, rank, how many grades have an asterisk and the score once each has three sources, the Beyond grade with its own rank, untested cells, rows and freshness, ranked ones first, then best first |
| `analytics.get` | the figures behind the dashboards in one read |
| `comparisons.get product=ID` | the release comparison with its scores, the release version, lane names, the replaced product's lane, versions, freshness per lane and the open proposals on its rows |
| `products.list` | the release's product records, Form apps first, with `has_comparison` |
| `parity.propose` | writes a formai-parity proposal to `proposals/<comparison>-<date>-<n>.json` in the checkout named by the `parity_checkout` setting, on the branch `data/<comparison>-<date>` made from the checkout's `main` (or `origin/main`), commits it with that checkout's own git identity, switches back to the branch that was checked out and answers with the line that checks the data branch out and runs `formpr` to open the pull request. It never pushes, refuses a checkout with uncommitted changes, rejects what formai-parity's `tools/apply_proposal.py --check` rejects (a non-untested grade with no sources, a source kind outside `validate.py`'s list, banned dashes and emoji), and only the owner on a local FormBench can call it; `parity_checkout` must be a folder with `.git`, `comparisons/`, `tools/apply_proposal.py` and `schema/comparison.schema.json` |

## The retired tracker import

| Command | What it does |
| --- | --- |
| `./formbench import` | rebuilds `data/registry.json` and `data/parity/*.json` from the shipped tracker (`data/legacy/FormAI-Parity-Tracker-v5.16.html`) and loads them |
| `./formbench import file=PATH` | the same from another tracker file; its revision is read from its name (`-v5.16.html`, `-v5.16-formbench-<time>.html`) |
| `./formbench cli parity.verify_import` | checks every lane's points and grade counts against the tracker's own totals; mismatches should be 0 |
| `./formbench cli parity.import` | loads the data files into the database after editing them by hand |
| `./formbench cli parity.export` | writes the database back into the data files |

The installed app never writes into its shipped data: `parity.export` and `parity.import_legacy write_json=true` save `registry.json` and `parity/` under `data/` in the app's data folder (`FR_EXPORT_DATA_DIR` overrides it), so the copy survives an update. Each file is written whole or not at all.

Each tracker page is read by an adapter: one generic adapter for pages whose data is `var D=` with rows and lanes, and five for the pages built differently (FormCut and FormSurface, FormHub, FormWeb, FormWav). A second import of the same tracker writes the same bytes.

An install made from older data loads the shipped data on its next start when no comparison in its database has the shipped revision (`parity.import` loads it the same way). Rows added in FormBench (ids `<product>.uNNN`) are kept with their history and results, after the shipped rows; a shipped row never takes over a row added in FormBench.

A shipped row you edited in FormBench is merged, field by field: the feature, baseline note, sources, confidence, whether it counts in the score, and each lane's grade and evidence.

- A field you changed keeps your value, and a field you left alone takes the new shipped value.
- When the new data and you changed the same field to different values, FormBench does not choose. The row keeps your value and the question waits under **Moderation, Data updates** (the commands `updates.list` and `updates.resolve`, the MCP tools `list_data_update_questions` and `resolve_data_update_question`). **Keep mine** keeps your value from then on; **Take shipped** applies the shipped value and records it in the row's history like any other edit. The question stays open until you answer it, even when the same data or later data loads again, unless new data comes to agree with your value.
- A row you edited that the new data no longer has stays, and asks the same way: keep it, or remove it.
- Position, category and the other fields you cannot edit in FormBench always follow the shipped data.

FormBench remembers what each row looked like in the data it last loaded, and compares your row with that. A database made before this existed uses the row's edit history the first time instead.

## Export: the tracker as an output

`./formbench tracker` (the command `parity.export_tracker`, the MCP tool `export_parity_tracker`) writes the tracker HTML from FormBench's grades into `exports/` in the data folder, or to `out=PATH` (an `.html` file; an existing file is replaced only with `overwrite=true`). Agents over MCP and access tokens can name a file only inside `exports/`, and a template (`file=PATH`) only from `exports/` or the shipped data. A new file is created only where none exists, and a replaced file is written beside it and moved into place.

- The shipped tracker is the template (or `file=PATH`): pages, prose, layout and the overview stay as the template has them.
- Every cell whose grade or evidence differs from FormBench is written back into its page's data, and that page's entry in the overview's scores is recomputed. Nothing else changes, so exporting an unchanged database gives the template byte for byte.
- Reported, not written: FormCut's cells (its rows are a JavaScript literal, not JSON), rows added in FormBench that the template page has no place for, and pages whose row count no longer matches the import.
- Sentences in a page's own prose that quote a score are not rewritten; the scores each page computes from its data are.

The result says which pages were rewritten, how many cells changed and whether the file equals the template.
