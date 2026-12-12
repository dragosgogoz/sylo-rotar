# Sylo (Rotar's version)

A second take on **Sylo** for HackStage 2026 (12–13 December 2026), started from zero.
**Rotar orchestrates this repo.** Cretzu helps when asked.

**The idea:** a help line for a festival crowd. A fan in trouble scans the code on their wristband and taps one button. The nearest medic or security team gets the case on their phone with the fastest way through the crowd, and the fan's phone blinks in the case's colour so the team can find them. The demo shows a juror asking for help, a second juror as the medic, and the route changing as a simulated crowd fills the arena.

The full plan, the data shapes and the time plan are in `docs/PLAN.md`.

Sister repo: `dragosgogoz/hackstage-2026` (the first product). Nothing is shared between the two at run time.

## Run it

```
npm install
npm run dev
```

Then open http://localhost:3000. `npm test` runs the tests; `npm run build` checks that it builds.

Working sheets: `docs/FRONTEND.md` and `docs/BACKEND.md`. Both end with the same contract.
