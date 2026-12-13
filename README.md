# Sylo — help finds you

Built at **HackStage 2026** (12–13 December 2026).

Sylo is a help line for a festival crowd. A person in trouble scans the code on their wristband and taps one button. The nearest team of the right kind gets the call on their phone, with the fastest way through the crowd. The person's phone turns one bright colour with a short code, so the team can find them. The control room sees every call, every team and the whole crowd on one live map.

- Presentation: [English](presentation/Sylo-presentation-EN.pdf) · [Romanian](presentation/Sylo-presentation-RO.pdf)

## What to open

| Page | What it is |
|---|---|
| `/hub` | The control room: live map, crowd heat map, calls, teams. Press **Run demo** for a story that plays by itself (about two and a half minutes). |
| `/` | The fan's help page (what the wristband code opens). Try `/?w=BP-DEMO-41`. |
| `/team` | The team's phone: pick a team, get the call and the route. |
| `/builder` | The event builder: upload a site plan (or use the sample), get a drafted map, correct it, build it, and run the whole app on it. |
| `/film` | The demo as a film: control room, fan phone and team phone side by side. |

## What works today

- Fan page, team page and control room, tested on real phones.
- Routes that go around the crowd and change while the team walks.
- A simulated crowd of up to 150,000 people.
- AI reading of camera frames, and AI-drafted event maps with an editor.
- A self-playing demo and 136 automated tests.

## What is a concept

- The Sylo light poles and public screens as hardware (in the app they exist on the map).
- The site plan pinned on a real map with GPS.
- Pictures marked "Concept image" in the presentation are generated illustrations.

## Honest notes

- The crowd is **simulated** (rules, not a trained model) and every wristband code is invented. No real personal data is used anywhere.
- The two AI features call the Claude Code command line on the computer that runs the app. They answer only to that computer. A visitor on the public demo link gets the sample draft in the builder instead.
- State lives in the server's memory. There is no database.

## Run it

```
npm install
npm run dev
```

Then open http://localhost:3000/hub. `npm test` runs the tests.

Stack: one Next.js app in TypeScript. Screens ask the server for news once a second. More detail in `docs/PLAN.md`.
