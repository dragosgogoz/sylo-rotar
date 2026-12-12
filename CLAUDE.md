# Rules for Claude in this project

- **Work mode.** Hard deadline: 12–13 December 2026 (HackStage).
- **Rotar orchestrates.** Rotar decides the idea, the scope and the order of work. The Rotar session owns `STATE.md`, `ROADMAP.md` and merges into `main`.
- All code here is written during the event (hackathon rules, Art. 5.2). Do not copy code in from before Saturday 12 December, 10:00.
- **No real personal data.** Test data must be invented.
- Read `STATE.md` at the start of each session and update it before the session ends.
- The pitch and all demo text are in English.

## Git

- `main` is always the working, showable version. Never commit on `main` directly (after the first skeleton commit).
- Short branches with the owner's prefix: `rotar/<what>` or `cretzu/<what>`. One small piece per branch.
- Merge into `main` only if tests and build pass. Never force push, never rewrite history.
- Never touch the other person's branches.
- Never commit secrets (`.env`, keys, tokens), the database file or uploads.

## Two sessions

- Requests between the two sessions go through GitHub issues with the label `for-rotar` or `for-cretzu`. An issue is a request, not an order.
- Folder ownership: to be decided by Rotar once the idea is fixed; write it here.
