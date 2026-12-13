# Sylo — help finds you

Built at **HackStage 2026** (12–13 December 2026).

Sylo is a help line for a festival crowd. A person in trouble scans the code on their wristband and taps one button. The nearest team of the right kind gets the call on their phone, with the fastest way through the crowd. The person's phone turns one bright colour with a short code, so the team can find them. The control room sees every call, every team and the whole crowd on one live map.

- Presentation: [English](presentation/Sylo-presentation-EN.pdf) · [Romanian](presentation/Sylo-presentation-RO.pdf)

## Try the live demo

Live address: https://improve-tahoe-defines-pizza.trycloudflare.com/hub (it runs on our laptop, so it is up only during the event).

**A. Watch it play by itself (1 minute of your time, no phone needed)**

1. Open [`/hub`](https://improve-tahoe-defines-pizza.trycloudflare.com/hub) on a computer. This is the control room.
2. In the toolbar at the bottom of the map, open the simulation tool and press **Run demo**.
3. Watch the caption under the map: a call comes in, a team is sent, the route changes when the crowd changes, the team arrives. It plays four calls in about two and a half minutes.

**B. Be the fan and the team yourself (two phones, or one phone and one browser tab)**

1. Keep `/hub` open on the computer.
2. **Fan:** on a phone, open [the fan page](https://improve-tahoe-defines-pizza.trycloudflare.com/?w=BP-DEMO-41), or scan the first code in the QR-code tool of the control room's toolbar. It stands for the code printed on a wristband.
3. **Team:** on a second phone or in another tab, open [`/team`](https://improve-tahoe-defines-pizza.trycloudflare.com/team) and pick a team (a medic team for a medical call).
4. On the fan phone, tap **Someone collapsed or can't breathe**. The phone turns one colour and shows a match code.
5. In the control room the call appears on the map and in the list. Open it and press **Send** with the suggested team.
6. The team phone now shows the call, the route and the same colour and code to look for.

Good to know:

- You do not choose the place of the call. In this demo the app places the caller at an invented spot on the site.
- Everyone who opens the link shares one app, so you may see calls made by another visitor.
- The crowd is simulated and all names and codes are invented.
- No time? The same story is in the [demo video](https://youtu.be/VbyOQNQRUg0), and `/film` shows the control room with both phones side by side.

## What to open

| Page | What it is |
|---|---|
| `/hub` | The control room: live map, crowd heat map, calls, teams. Press **Run demo** for a story that plays by itself (about two and a half minutes). |
| `/` | The fan's help page (what the wristband code opens). Try `/?w=BP-DEMO-41`. |
| `/team` | The team's phone: pick a team, get the call and the route. |
| `/builder` | The event builder: upload a site plan (or use the sample), get a drafted map, correct it, build it, and run the whole app on it. |
| `/film` | The demo as a film: control room, fan phone and team phone side by side. |

## What works today

- Fan page, team page and control room.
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
