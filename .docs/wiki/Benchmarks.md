# Benchmarks: submitting and reviewing

How a finished test session leaves FormBench, and how the two reviewers verify one. The file's rules are in `backend/app/submissions/submission_file.py`, its schema in `data/schema/submission.schema.json`.

## The promise

Test sessions, notes, suggestions, pictures, reports and votes stay on this computer. FormBench sends a benchmark only when the person presses **Submit to formai.tools** on the screen that shows every row, note, suggestion and picture that goes. The other way out is the file: **Save the file**, then drop it on `formai.tools/benchmarks/`. No outside agent can do either.

## Which checks

A session holds the checks the person chose. **Checklist** on the Test page opens a dialog with three ways to choose, a live count of the checks and how many have a guide:

- **Everything**: every parity and Beyond row in force (`.docs/wiki/Contracts.md`, Rows in force).
- **By grade**: any mix of Full, Partial and Missing, by the official grade. Missing alone is the quick way to see what a new version has gained.
- **By category**: any of the comparison's categories.

The same choice again goes on with the session that is open; another one opens beside it, and the dialog lists what is open. On the Stage, All, Full, Partial and Missing above the list do the same for the list and for **Start guided benchmark**. A row that is Missing and has no steps is asked as a plain question, "Is it still missing in this version?", with one button for yes.

## Suggestions

Every check has a **Suggest** field, in the checklist and in the Stage dock, at any time and for any outcome. It is one of: how this should work, a setting or field that should exist, the official grade looks wrong, or this check is unclear or wrong. Like the note it is saved while you type. A check with a note or a suggestion but no outcome is kept as Skip when you finish. When you finish a checklist, a suggestion that the grade looks wrong can be sent on as a grade proposal, with its text as the evidence.

## Submitting

The Submit card is on the page of a finished session, and wherever else a module renders `submitBenchmark(sessionId)`. It lists each result with its note, its suggestion and its picture, and each of the four can be left out. It asks for the name the page shows once the benchmark is verified and, if the person wants, a GitHub login.

| When | What the page shows |
| --- | --- |
| Straight away | the app, its version, the system, the dates, which checks were chosen and each outcome, from "A tester", marked as awaiting review |
| Until it is verified | no name, no notes, no suggestions, no pictures, no GitHub login |
| Once verified | the Verified badge, the name, the notes, the suggestions, the pictures and the GitHub name: as a checked one when the benchmark was sent with GitHub linked, otherwise as typed and marked as not checked |
| When the badge is taken back | the same as before the review: the name, the notes, the suggestions and the pictures are hidden again |
| When rejected | nothing: it leaves the page |

The page shows a system version or a processor only when it is at most 20 letters, digits and dots, before and after a review. `Ubuntu 24.04` has a space, so the page says only Linux; the card says so beside the system. An app version that is not a version number is refused.

What does not go: skipped rows go as skipped; rows the loaded parity release does not have stay here, and so do videos, logs, and a row's second and later pictures. A note is cut at 1,000 characters, and the card says so.

Pictures: the window makes a smaller copy of a picture that is over 1.5 MB, that would push the file over 8 MB, that is not PNG, JPEG or WebP, or that holds hidden details such as a camera or a place. The original is not changed. The command line makes no copies; it says which picture is in the way.

A session has one id for good. Sending it again after a broken connection is safe, because the site counts the same file once.

When the site cannot be reached, is not ready, refuses the file or has had too many from one network, the card says which, and the file is still there to save. It goes to the Downloads folder, or to `exports/` in the data folder when there is none.

## A linked GitHub account

**Your settings, GitHub, Link GitHub** shows a code to enter on `github.com/login/device`. It is optional; submitting works without it.

- formai.tools asks GitHub, with GitHub's device flow and no scope, so the person grants no permission. It reads the account's number and name once, throws the token away, and answers with a note it has signed: number, name, time. FormBench keeps the number, the name and that note, and nothing else.
- GitHub's page says where the request came from. It names a place in Iowa, such as Council Bluffs, because the request comes from the formai.tools server and not from the person's computer. Its button says nodemode-dev, the organisation that owns FormBench on GitHub. FormBench says both beside the code. Nobody should authorize a code they did not ask for themselves.
- When a benchmark goes to formai.tools with that GitHub name in it, the note goes beside the file, in a header, and never in the file. The site checks its own signature and that the name in the file is the same one. A reviewer then sees "checked" beside the name, and the page shows it once the benchmark is verified. The number is never shown.
- A saved file has no note, so a file dropped on the page has a name that is not checked. The same holds when the name on the Submit card is changed.
- The note is good for 180 days. After that formai.tools treats the name as not checked, and linking again makes a new one.
- **Unlink** forgets the number, the name and the note here. Benchmarks that were sent keep theirs. To remove FormBench on GitHub as well, use `github.com/settings/applications`.
- A linked account says who sent a benchmark. It does not verify one.

## Verified

Only a review gives the Verified badge. Two testers who saw the same on the same version is information, shown as "2 testers saw the same"; `verify.min_independent` decides how many that takes. A maintainer's `verification.set` settles which outcome the community score counts and gives no badge either. Nothing here ever changes an official grade.

FormBench learns about reviews when someone presses **Check the review**, loads the review queue or runs `submissions.list`, which also runs when an app's page is opened, at most 60 times an hour. That request names the app and nothing about the person, and without it the page shows its grades as before.

## Reviewing

Reviewers are `nodemode-ai` and `gbarnai`. Every FormBench starts as a tester's, without Moderation and Admin. A reviewer opens **Preferences, Account, I review benchmarks for FormAI**, chooses the name and the SSH key file, and presses **Check the key and save**: FormBench signs a request, and Moderation and Admin appear once formai.tools has accepted the signature. Then **Moderation, Benchmarks, Load the queue**. Each benchmark opens with what the tester saw beside the official grade, the notes, the suggestions and the pictures. **Verify**, or **Reject** with a reason. **Take it back** returns a verified or a rejected one to the queue; a rejected one only until the panel is loaded again, because it leaves every list. For rows that differ from the grade, or whose grade the tester says looks wrong, a verified benchmark offers **Open a proposal**, which writes one through `parity.propose` into the `parity_checkout` folder with the benchmark as its source and, where the grade goes down, the reason the row falls short.

- Every request is signed with `ssh-keygen -Y sign -n formbench-review -f <key>`. FormBench keeps the key's path (`review_key`) and never reads or copies the key.
- FormBench never asks for a passphrase. A key with one has to be in the SSH agent (`ssh-add <key>`); a `.pub` file works too when the agent holds its private half. A key on a security key blinks for a touch.
- macOS and most Linux systems have `ssh-keygen`. On Windows it comes with the optional feature OpenSSH Client.
- A decision signs the SHA-256 of the file as the reviewer was shown it, so the site refuses it when the file is another one. The queue has to be loaded first.
- The site wants a signature made within 10 minutes, so the computer's clock has to be right.

## Commands

| Command | Who | Params | Returns |
| --- | --- | --- | --- |
| `submissions.preview` | tester, read | `session`, `leave_out?`, `copies?` | everything that would go, row by row, with `ready`, `problem` and `sent`; it sends nothing |
| `submissions.export` | the local owner | `session`, `name`, `github?`, `leave_out?`, `copies?` | `{file, path, folder, bytes, id, sha256, drop_page}` |
| `submissions.send` | the local owner | the same and `confirm: true` | `{id, status, url, sent_at, checked_at, already}` |
| `submissions.list` | tester, read | `product?` | `{items, site, page}`, the site's public list, a verified one with `review: {by, at}`; updates what is known about sent sessions and verified rows |
| `github.start` | the local owner, in the window | none | `{user_code, device_code, page, expires_in, interval}`, the code to enter on GitHub |
| `github.finish` | the local owner, in the window | `device_code` | `{status}`: `waiting` with `interval`, `refused`, `expired`, or `linked` with `login` |
| `github.unlink` | the local owner, in the window | none | `{status: "none"}` |
| `reviews.who` | the local owner | none | `{login, key, reviewers, proved, site}`, who reviews on this computer; `key` is the file's path |
| `reviews.setup` | the local owner | `login`, `key` (both empty for nobody) | the same and `role`, after formai.tools has accepted a request signed with the key |
| `reviews.queue` | the local owner, as a reviewer | `after?` (the `next` of the part before) | `{reviewer, site, items, waiting, next, verified, note}` |
| `reviews.decide` | the local owner, as a reviewer | `submission`, `decision` (verified, rejected, pending), `reason?` | `{id, decision, reviewer, url}` |

In the file a result may have `suggestion: {kind, text}`, and the file may have `scope: {kind, grades?, categories?, rows, of}`. Both are left out when there is nothing to say, and files from before 0.15.0 have neither. A scope with fewer `rows` than the file has results is refused.

`leave_out` is `{rows, notes, suggestions, pictures}`, each a list of row ids. `copies` is `{row id: attachment id}`, the smaller copies the window made. "The local owner" means `FB_LOCAL` on, the owner's own window or `./formbench cli`, never a token and never an outside agent. `submissions.send`, `reviews.setup`, `reviews.queue` and `reviews.decide` also need a yes: from the command line FormBench asks in its open window, or, with no window, for a typed word on a real terminal; from a window it wants the window key, so a browser window has to be opened from the claim link (`Agents.md`).

```sh
./formbench cli sessions.start --as owner --json '{"product": "formlit", "grades": ["partial", "none"]}'
./formbench cli sessions.record --as owner --json '{"session": 7, "row": "formlit.r004", "observed": "works", "suggestion": {"kind": "setting", "text": "Let me choose the grid size."}}'
./formbench cli submissions.preview session=7
./formbench cli submissions.export session=7 name="Sam" --json '{"leave_out": {"notes": ["formlit.r004"]}}'
./formbench cli reviews.setup login=nodemode-ai key=~/.ssh/id_ed25519
./formbench cli reviews.queue
```
