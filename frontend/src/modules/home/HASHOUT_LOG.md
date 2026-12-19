# Home page: reasons

- The home page lives at `/`; the parity board moved to `/board` (one line in `modules/parity/board.ts`). Old deep links such as `/compare/<id>?row=` are untouched.
- Data comes from `overview.get`, `products.list` and `comparisons.get` only. The hero, the family strip, the median parity and "Most untested cells" paint from the overview alone.
- Sources, grade changes, tested lanes, the stalest lanes, the probes and the biggest gaps need every comparison. One `comparisons.get` takes the engine 0.7 to 1.1 s and the family is about 7.5 MB, so they are read two at a time after first paint, apps that trail a rival first. Each answer is reduced at once to a small summary (dates, lanes, probe count, gap rows) and the full comparison is dropped, so the page holds a few hundred KB, not the parsed 7.5 MB; holding them all through the parity store's cache got the headless renderer killed by the memory limit. Partial results paint at most every 1.5 s into fixed slots.
- The finished summary is kept in localStorage (`formbench-home-snapshot`) and painted at once on the next visit; the fresh read replaces it only where it differs, so a repeat visit shows no skeletons.
- KPI series: sources are cumulative by `date_read`, grade changes by row `history[].date`, lanes by `tested[lane].date`. The delta compares the total with the total before the latest date. Median parity's line is every app's parity, highest to lowest.
- Biggest gaps: scored parity rows where a rival's grade beats the Form app's (Full 2, Partial 1, None 0, untested left out), largest step first, then the most rivals ahead.
- App hues are the family's own tints from the formai.tools design tokens, keyed by `data-app`. Icons are the dark set; a missing icon falls back to a hue tile.
- The release changelog card is left out: the engine exposes no changelog through these commands.
- Histogram bars scale with `transform` so they grow without moving layout.
