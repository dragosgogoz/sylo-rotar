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
- Folder ownership: the backend is Rotar's; the screens, the festival schematic and the AI are Cretzu's. No file has two owners. Each side's working sheet is `docs/BACKEND.md` or `docs/FRONTEND.md`; both end with the same contract.

| Owner | Folders |
|---|---|
| **Rotar** | `lib/` except `lib/ai/` (shapes, site check, crowd, route, cases and teams), `app/api/`, `app/control/` (the bare control page for the crowd), `data/` except `data/site.json`, all tests |
| **Cretzu** | `app/` except `app/api/` and `app/control/` (fan page, hub screen, team page, the map drawing), `components/`, `lib/ai/`, `data/site.json` (the festival schematic) |

- Shared files (`package.json` and its lock file, the contract at the end of `docs/FRONTEND.md` and `docs/BACKEND.md`, config files): change them in a branch that holds only that change, merge it at once, and tell the other side to pull.
- The skeleton is built on one Mac only (Rotar): the empty app, the shapes in `lib/shapes.ts`, and every address in the contract answering with fixed example data. Parallel work starts after that is merged.

## Stack

One Next.js app in TypeScript. State in the server's memory, saved to one JSON file (no database). Screens ask the server for news once a second. A tunnel gives the phones a public address. Details in `docs/PLAN.md`.
