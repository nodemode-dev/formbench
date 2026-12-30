# FormBench

FormBench tests and grades the Form desktop apps against the software they replace. Two kinds of work happen here; pick the one the person asked for.

## Running a benchmark of a Form app

Use the `formbench` MCP server's tools and follow the `formbench-test` skill: `.claude/skills/formbench-test/SKILL.md`, the same text in `.agents/skills/formbench-test/SKILL.md`. Reading runs without a question. Every change waits for the person's answer in the FormBench window. Only the person submits or reviews a benchmark.

The server is `./formbench mcp` in this checkout and `formbench mcp` on the installed app. What it offers is listed in `agents/manifest.json`.

## Changing FormBench's code

Read `CLAUDE.md` first, then `.docs/wiki/Contracts.md`. After changing a command, a skill or the dock, run `./formbench agents sync`; CI runs it with `--check`.
