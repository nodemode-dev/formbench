# Parity data

FormBench holds every comparison of the Form family's Parity Tracker: the registry of products (`data/registry.json`) and one file per comparison (`data/parity/<product>.json`), loaded into the database on first start. The tracker goes both ways: FormBench imports it, and writes it again from its own grades.

## Import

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
