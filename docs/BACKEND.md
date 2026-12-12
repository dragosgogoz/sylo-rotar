# Backend: what to build and what the frontend expects

For Alex and the Rotar session. Written 12 December 2026. The idea and the reasons are in `docs/PLAN.md`; this file is the working sheet for the server, the sums and the simulated crowd. The frontend's sheet is `docs/FRONTEND.md`.

## What is ours

| Thing | Where |
|---|---|
| The shared shapes as TypeScript types | `lib/shapes.ts` |
| Reading and checking the site file | `lib/site.ts` |
| The simulated crowd | `lib/crowd.ts` |
| The crowd level per place | `lib/density.ts` |
| The route in minutes, the last leg, the nearest free team | `lib/route.ts` |
| Cases and teams, and the allowed steps | `lib/cases.ts`, `lib/teams.ts` |
| The state in memory, saved to one JSON file | `lib/store.ts` |
| Every address in the contract | `app/api/` |
| The teams, the schedule, the placeholder site | `data/teams.json`, `data/schedule.json`, `data/site.placeholder.json` |
| The bare control page for the crowd | `app/control/` |
| All tests | beside each file |

Not ours: every other page, `components/`, `lib/ai/`, and **`data/site.json`**. The festival schematic is now Dragoș's, which is a change from the plan and from the folder table in `CLAUDE.md`. Nothing is copied from the first repo, and the site is for 150,000 people at the peak.

`app/control/` is the one page the backend writes. It is plain buttons that send `POST /api/sim`, with no design.

## The order of work

1. **The skeleton, on one Mac, before anything else.** The empty Next.js app, `lib/shapes.ts`, and every address in the contract answering with the fixed examples from the contract. Push and merge it, and tell Dragoș to pull. This is what lets the two sides work at the same time.
2. **The placeholder site and the site check.** About eight places with one arena split in two, one service road round it, one medical post. `lib/site.ts` reads `data/site.json` if it exists and `data/site.placeholder.json` if not, runs the five checks, and stops with a clear sentence when one fails.
3. **Cases and teams.** The steps and the 409 rules, the table from button to team and urgency, one case per device, colours. Real answers replace the examples for the case addresses.
4. **The crowd.** The people on each 10 m square of the ground, moved one step a second; `POST /api/sim`; `crowd` and `level` in the state.
5. **The route.** Minutes per path, the search, the last leg, the nearest free team, `changed_because`.
6. **Join**, with the run at the end of the contract, on Dragoș's site file.

Steps 3, 4 and 5 are tested on small sites written inside the tests, so none of them waits for the real schematic.

## The rules behind the answers

### The crowd level

```
people in a place = the people on its public squares
level             = people ÷ the area of those squares, read from the table
```

| Level | People per m² |
|---|---|
| 1 | under 0.5 |
| 2 | 0.5 to 1 |
| 3 | 1 to 2 |
| 4 | 2 to 4 |
| 5 | over 4 |

- The crowd is a count of people on each square of the walkable ground (11,000 squares of 10 m), about 10 KB in each state answer, once a second.
- Each place's level is averaged over the last five seconds, so it does not flicker.
- A place at level 5 raises a warning. Three `tight` cases from one place within five minutes raise one too, with the count in `reports`.

### The speeds

Starting values, ours and not measured.

| Level | Metres a minute on a public path |
|---|---|
| 1 | 80 |
| 2 | 60 |
| 3 | 35 |
| 4 | 15 |
| 5 | 6 |

- A `service` path is always 80.
- An `emergency` path is one level better than its surroundings.
- A path takes the fuller of its two ends.
- `time for a path = length ÷ speed`, with the length from centre to centre.

### The route

Built in `lib/route.ts`, over the site's walkable ground (`Site.walkable`), not over the paths.

1. The team and the person are each put on their square. A point on blocked ground moves to the nearest open square.
2. One search (Dijkstra, minutes as the cost) from the person's square over every open square, in eight directions. A step costs half its length at each of its two squares' speeds. A diagonal step may not cut the corner of blocked ground.
3. A square's speed: staff ground is always 80; public ground takes the table's speed for the people standing on that square itself (the level its own people per m² would give), so the way goes round a dense patch because it is faster; an emergency lane is one level better. A team walks at the speed of the square it is on.
4. `stops` are the places the way passes through, each once. `entry` is the last one before the person's zone, `metres_in` the length of the way inside that zone, `minutes` the total.
5. `points` is the team's position, each corner of the way, then the person's position.
6. Worked out again every five seconds for each assigned case. The way in use is kept, with its minutes brought up to date, unless the best way now takes under 80% of its time. On a change, `changed_because` is set for ten seconds: it names the place on the old way whose level rose most, and what the new way goes through.

A site without walkable ground, or with no way over it, gets the straight line at 80 m a minute.

**Nearest free team:** the free team of the case's `team_kind` with the lowest `minutes` by the same sum. That is `suggested_team`. Work it out when the case opens and again whenever a team becomes free or busy.

### Cases

- Ids count up: `c-001`, `c-002`.
- Colours go round green, blue, magenta, orange, skipping any colour held by a case that is not closed. With more than four live cases, colours repeat.
- Each step writes one line to the log: when, which case, what changed, who did it (fan, hub, or the team's id).
- Assigning sets the team to `busy` and its `case`. Closing sets it back to `free`.
- `message` in the fan's answer is written here, one sentence per status, so the wording lives in one place:

| Status | Message |
|---|---|
| `open`, with a team kind | "We have your call. A team is being sent." |
| `open`, no team kind | "Thank you. The control room has your report." |
| `assigned` | "A <kind> team is <minutes> minutes away. Stay where you are. Hold your phone up." (the last sentence only when `blink` is true) |
| `with_person` | "The team is with you." |
| `closed` | "This call is closed. Scan again if you need help." |

### Teams

`data/teams.json`, invented. Each team names its post by place id, so the list is finished only once the schematic has its `medical` and `security` places. As a start for 150,000 people: twelve medic teams, ten security teams, six steward teams, spread over the posts. Until the real site arrives, two teams on the placeholder site are enough.

In the demo nobody walks. After the draft, if there is time: the server moves an assigned team along its route at the computed speed, so its dot travels on the map and the minutes count down.

### The schedule

`data/schedule.json`, invented, new: `artist, stage, set_start, set_end, expected_crowd`. `stage` is a place id from the schematic, so ask Dragoș for the stage ids as soon as they are fixed. At the busiest moment the sets that are on should add up to about 140,000, with the rest at food and on the paths.

### The simulated crowd

As built in `lib/crowd.ts`. People are not followed one by one: each square of the ground holds a number of people, and once a second some of them step to a neighbouring square.

- Most people stand. Every ten seconds a share of those standing set off on a trip: to the nearest food, to water and toilets, to a stage's field, or for a stroll. They stop there and stand again, so clusters form at those places.
- A walker takes the shortest way over public ground (`.` and `e` squares, never `s` or `#`), counting ground with a crowd on it as longer, so flows squeeze at narrow passages and partly go round a jam.
- Walking slows as the square ahead fills, and nobody steps onto a full square: 5.5 people per m².
- Walkers move about eight times faster than real people, so an arena fills in a few minutes.
- Four in ten of the 150,000 are on the site at the start. The rest are outside; they come in through the `entrance` places, in waves, when a set needs them.
- `set_starts`: takes the stage's next set from the schedule. Its expected crowd makes for the front row of that stage: people on the site first, arrivals after. They press forward until it is too tight for them, so the front fills first and is the densest, and the back stays looser.
- `set_ends`: the crowd sets off for food, water or another stage. A tenth goes home through the entrances; after the stage's last set of the night, half.
- `surge`: the people nearest the named place press into it until it is packed, and stay about 150 steps. If the site does not hold enough people for a large place, more come in.
- `caller_zone`: remember the place; a case that arrives with no location is put where the crowd stands there.
- `reset`: the starting crowd, no cases, every team free at its post.
- One step a second, on the server, so every screen sees the same crowd. The crowd is stepped when `GET /api/state` is asked for, by the seconds since the last time (20 steps at most), so it stands still while no screen is open.

### The state file

Cases, teams and the log are saved to one JSON file after each change, and read back at start. The crowd is not saved. The file is in `.gitignore`.

## Tests

With fixed small sites and fixed crowds, so the answers are known in advance:

- The site check: one failing file for each of the five rules.
- Level: a known count of people in a known area gives the expected level, at each edge of the table.
- Route: on an empty site the shortest way wins; with the arena at level 5 the service road wins; the entry changes when the person moves to the other side of the zone.
- Cases: each allowed step, each 409, one case per device, the colour round.
- Nearest team: the closer team in metres loses when its way is packed.

## Things to keep for the hand-in

The hackathon description must list every library and AI tool and what was AI-made. Keep the list from the first commit.

## The contract

**This section is the same text in `docs/FRONTEND.md` and `docs/BACKEND.md`.** It is the only thing the two sides must agree on. Change it in a branch that holds only that change, in both files at once, and tell the other side to pull.

### Units and names

- Positions are in **metres** on the site plan. The origin is the top-left corner; `x` grows to the right, `y` grows downward.
- A place is a rectangle. Its `x` and `y` are its top-left corner; `width` runs along x, `height` along y.
- Every place has an `id`: lower case, words joined by hyphens (`main-arena-front-left`). The id is the key everywhere: in paths, cases, teams, levels and routes. The `name` is only for showing.
- Times are ISO 8601 strings in UTC (`2026-12-12T17:42:10Z`).
- Every request and answer is JSON. An error is `{ "error": "plain words" }` with status 400 (bad request body), 404 (no such case or team) or 409 (that step is not allowed now).

### The site file

`data/site.json`. **Dragoș writes it, the backend reads it.** It is the festival schematic as data.

```ts
type Site = {
  name: string
  width: number            // metres, the whole plan
  height: number
  places: Place[]
  paths: Path[]
  walkable?: Walkable      // the ground, square by square; the route is searched over it. Without it the route is a straight line
}

type Walkable = {
  cell: number             // metres per square
  cols: number
  rows: number
  key: { [char: string]: string }
  grid: string[]           // `rows` strings of `cols` characters, grid[row][col]:
                           // "#" blocked, "." public ground, "e" emergency lane, "s" staff only (teams may walk it)
}

type Place = {
  id: string
  name: string
  type: "stage" | "arena" | "junction" | "entrance" | "gate" | "food"
      | "service" | "medical" | "security" | "backstage" | "hub"
  x: number; y: number; width: number; height: number
}

type Path = {
  from: string             // a place id
  to: string               // a place id
  use: "public" | "emergency" | "service"
  width: number            // metres
}
```

- `arena` is open ground where a crowd stands (in front of a stage). `service` is toilets, water and the like. `medical` and `security` are the posts the teams start from. `hub` is the control room.
- `public`: people on foot. `emergency`: public, with a lane kept partly clear. `service`: fenced from the public, staff only.
- A path has no length in the file. The backend works it out from the centres of the two places.

The backend refuses to start if any of these is false, and says which one:

1. Every `id` is unique, and every path's `from` and `to` is an id that exists.
2. Every place lies inside the plan.
3. No two places of type `arena` overlap.
4. Every place can be reached from every other place along the paths.
5. Every `arena` is joined by a path to at least two other places.

### The other shapes

```ts
type CaseKind = "collapsed" | "hurt" | "unsafe" | "tight" | "lost" | "other"
type TeamKind = "medic" | "security" | "steward"
type Colour   = "green" | "blue" | "magenta" | "orange"

type Case = {
  id: string                       // "c-007"
  kind: CaseKind
  team_kind: TeamKind | null       // null: the case stays with the hub
  urgency: 1 | 2 | 3               // 1 is the most urgent
  x: number; y: number
  place: string                    // the place the person is in
  note: string                     // "" until the fan adds one
  colour: Colour
  blink: boolean                   // may the fan's screen blink
  status: "open" | "assigned" | "with_person" | "closed"
  suggested_team: string | null    // the nearest free team of the right kind
  team: string | null              // set when the hub assigns
  minutes: number | null           // time for the team to arrive, once assigned
  opened_at: string
  assigned_at: string | null
  with_person_at: string | null
  closed_at: string | null
}

type Team = {
  id: string                       // "medic-3"
  name: string                     // "Medic 3"
  kind: TeamKind
  x: number; y: number
  place: string
  status: "free" | "busy"
  case: string | null              // the case it is on
}
```

The button decides the team and the urgency. The backend applies this table; the frontend only sends `kind`.

| `kind` | Button | `team_kind` | `urgency` | `blink` at the start |
|---|---|---|---|---|
| `collapsed` | Someone collapsed or can't breathe | medic | 1 | true |
| `hurt` | Someone is hurt or sick | medic | 2 | true |
| `unsafe` | I feel unsafe | security | 2 | false |
| `tight` | It's too tight here | null | 3 | false |
| `lost` | I'm lost / I lost someone | steward | 3 | true |
| `other` | Something else | null | 3 | false |

### The addresses

| Address | Who calls it | Body | Answer |
|---|---|---|---|
| `GET /api/site` | Every screen, once | | `Site` |
| `GET /api/state` | Hub and team page, every second | | `State` |
| `POST /api/cases` | Fan page | `NewCase` | `Case` |
| `GET /api/cases/<id>` | Fan page, every second | | `FanView` |
| `POST /api/cases/<id>/blink` | Fan page | `{ on: boolean }` | `Case` |
| `POST /api/cases/<id>/assign` | Hub | `{ team: string }` | `Case` |
| `POST /api/cases/<id>/status` | Team page | `{ status: "with_person" \| "closed", note?: string }` | `Case` |
| `GET /api/cases/<id>/route` | Team page and hub, every second while assigned | | `Route` |
| `POST /api/sim` | Control page | `SimAction` | `{ ok: true }` |

```ts
type State = {
  now: string
  cases: Case[]                    // every case that is not closed, and those closed in the last 10 minutes
  teams: Team[]
  crowd: {                         // the simulated crowd: the people on each square of the ground
    cell: number                   // metres per square (10)
    cols: number
    rows: number
    people: string                 // square by square, row after row, packed: see lib/pack.ts (unpackPeople)
    total: number                  // everyone on the site now
  }
  level: { [placeId: string]: 1 | 2 | 3 | 4 | 5 }
  warnings: { place: string; level: number; reports: number; since: string }[]
}

type NewCase = {
  kind: CaseKind
  device: string                   // a random id the page makes once and keeps; not a person's data
  x?: number; y?: number           // site metres, if the page knows them
  place?: string                   // or the zone the fan picked
}

type FanView = {
  case: Case
  team_name: string | null         // "Medic 3"
  message: string                  // the line to show the fan, ready made
}

type Route = {
  case: string
  team: string
  stops: string[]                  // place ids the way passes through, from the team to the person, in order, no repeats
  entry: string                    // the last place before the person's zone: the side to go in from
  zone: string                     // the place the person is in
  metres_in: number                // the length of the way inside the person's zone
  minutes: number
  points: { x: number; y: number }[] // the line to draw, from the team to the person
  changed_because: string | null   // set for 10 seconds after the route changes; it changes only for a way at least 20% faster
}

type SimAction =
  | { action: "set_starts"; stage: string }
  | { action: "set_ends"; stage: string }
  | { action: "surge"; place: string }
  | { action: "caller_zone"; place: string }   // where demo callers are placed
  | { action: "reset" }
```

How `POST /api/cases` finds the person, in this order:

1. `x` and `y` are given: the person is there, and `place` is the place that holds that point.
2. Only `place` is given: the backend puts the person on a spot in that place where the crowd stands.
3. Neither is given: the backend uses the caller zone set on the control page. This is the demo case.

One phone holds one case at a time. If `device` already has a case that is not closed, `POST /api/cases` answers with that case and makes no new one.

What is not allowed (409): assigning a case that is not `open`; assigning a team that is `busy` or of the wrong kind; `with_person` on a case that is not `assigned`; `closed` on a case that is already closed. A case with `team_kind: null` is closed by the hub with `POST /api/cases/<id>/status`, straight from `open`.

`GET /api/cases/<id>/route` answers 404 until the case has a team.

### Examples

`GET /api/state`, cut short:

```json
{
  "now": "2026-12-12T17:42:10Z",
  "cases": [
    {
      "id": "c-007", "kind": "collapsed", "team_kind": "medic", "urgency": 1,
      "x": 652, "y": 74, "place": "main-arena-front-right", "note": "",
      "colour": "green", "blink": true, "status": "assigned",
      "suggested_team": "medic-3", "team": "medic-3", "minutes": 3.2,
      "opened_at": "2026-12-12T17:41:48Z", "assigned_at": "2026-12-12T17:41:59Z",
      "with_person_at": null, "closed_at": null
    }
  ],
  "teams": [
    { "id": "medic-3", "name": "Medic 3", "kind": "medic", "x": 910, "y": 257,
      "place": "medical-post-east", "status": "busy", "case": "c-007" }
  ],
  "crowd": { "cell": 10, "cols": 110, "rows": 100, "people": ".AbAMAO.B3Ck", "total": 60000 },
  "level": { "main-arena-front-right": 5, "central-plaza": 3, "medical-post-east": 1 },
  "warnings": [
    { "place": "main-arena-front-right", "level": 5, "reports": 3, "since": "2026-12-12T17:40:02Z" }
  ]
}
```

`GET /api/cases/c-007`:

```json
{
  "case": { "id": "c-007", "status": "assigned", "colour": "green", "blink": true, "minutes": 3.2 },
  "team_name": "Medic 3",
  "message": "A medic team is 3 minutes away. Stay where you are. Hold your phone up."
}
```

(The `case` is the whole `Case`; it is cut short here.)

`GET /api/cases/c-007/route`:

```json
{
  "case": "c-007",
  "team": "medic-3",
  "stops": ["medical-post-east", "gate-b", "backstage-main", "medical-post-arena-right"],
  "entry": "medical-post-arena-right",
  "zone": "main-arena-front-right",
  "metres_in": 40,
  "minutes": 3.2,
  "points": [{ "x": 910, "y": 257 }, { "x": 870, "y": 5 }, { "x": 770, "y": 17 }, { "x": 750, "y": 57 }, { "x": 652, "y": 74 }],
  "changed_because": "Central Plaza is now packed. New way by the service road."
}
```

The place ids in these examples are made up. The real ones come from `data/site.json`.

### Joining the two halves

Both sides are done when this run works on two real phones through the tunnel:

1. Phone A opens the fan page and taps "Someone collapsed". A card appears at the hub within two seconds, with a pin on the map.
2. The hub assigns the suggested team. Phone A shows the message with the minutes.
3. Phone B opens that team's page. It shows the case, the route on the map and the minutes.
4. The control page starts the headliner. The arena fills, the zone colours change, the route changes, and the team page shows `changed_because`.
5. Phone A blinks in the case's colour. Phone B says "look for the green phone".
6. Phone B taps "With the person": the blinking stops. Then "Closed": the card leaves the hub and the team is free.
