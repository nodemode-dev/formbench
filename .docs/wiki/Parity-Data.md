# Parity data

FormRanker holds every comparison of the Form family's Parity Tracker: the registry of products (`data/registry.json`) and one file per comparison (`data/parity/<product>.json`), loaded into the database on first start. The tracker goes both ways: FormRanker imports it, and writes it again from its own grades.

## Import

| Command | What it does |
| --- | --- |
| `./formranker import` | rebuilds `data/registry.json` and `data/parity/*.json` from the shipped tracker (`data/legacy/FormAI-Parity-Tracker-v5.16.html`) and loads them |
| `./formranker import file=PATH` | the same from another tracker file; its revision is read from its name (`-v5.16.html`, `-v5.16-formranker-<time>.html`) |
| `./formranker cli parity.verify_import` | checks every lane's points and grade counts against the tracker's own totals; mismatches should be 0 |
| `./formranker cli parity.import` | loads the data files into the database after editing them by hand |
| `./formranker cli parity.export` | writes the database back into the data files |

Each tracker page is read by an adapter: one generic adapter for pages whose data is `var D=` with rows and lanes, and five for the pages built differently (FormCut and FormSurface, FormHub, FormWeb, FormWav). A second import of the same tracker writes the same bytes.

An install made from older data loads the shipped data on its next start when no comparison in its database has the shipped revision. That replaces the grades of rows in both, so save grades edited in FormRanker with an export first.

## Export: the tracker as an output

`./formranker tracker` (the command `parity.export_tracker`, the MCP tool `export_parity_tracker`) writes the tracker HTML from FormRanker's grades into `exports/` in the data folder, or to `out=PATH`.

- The shipped tracker is the template (or `file=PATH`): pages, prose, layout and the overview stay as the template has them.
- Every cell whose grade or evidence differs from FormRanker is written back into its page's data, and that page's entry in the overview's scores is recomputed. Nothing else changes, so exporting an unchanged database gives the template byte for byte.
- Reported, not written: FormCut's cells (its rows are a JavaScript literal, not JSON), rows added in FormRanker that the template page has no place for, and pages whose row count no longer matches the import.
- Sentences in a page's own prose that quote a score are not rewritten; the scores each page computes from its data are.

The result says which pages were rewritten, how many cells changed and whether the file equals the template.
