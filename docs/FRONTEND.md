# Frontend: what to build and what to expect from the backend

For Dragoș and the Cretzu session. Written 12 December 2026 in the Rotar session. The idea and the reasons are in `docs/PLAN.md`; this file is the working sheet for the screens and the festival schematic. The backend's sheet is `docs/BACKEND.md`.

## What is yours

| Thing | Where | Notes |
|---|---|---|
| The festival schematic | `data/site.json` | The site as data: places and paths. **New: this file was Rotar's in the plan and is now yours.** Nothing is copied from the first repo |
| The map drawing | `components/` | One SVG drawing used by the hub and the team page |
| Fan page | `app/page.tsx` | What the wristband code opens |
| Hub screen | `app/hub/` | Case cards beside the live map |
| Team page | `app/team/[id]/` | The case, the route, two buttons |
| The agent | `lib/ai/` | After the draft |

Not yours: `app/api/`, `lib/` outside `lib/ai/`, `app/control/` (the bare control page for the simulated crowd, which the backend writes; it has a rough drawing of the site, dots and levels that you can check your map against), `data/` other than `site.json`, and the tests.

## The order of work

1. **Wait for the skeleton.** Rotar pushes the empty app, the shapes as TypeScript types in `lib/shapes.ts`, and every address in the contract answering with fixed example data. Pull it. From then on your screens have something to call, and the answers keep their shape as the real backend replaces the examples.
2. **The schematic first.** The backend cannot run a real route until `data/site.json` exists. Push a first version early, even if rough, and tell Rotar. Until then the backend runs on its own small placeholder site.
3. **The map drawing**, from `GET /api/site` and `GET /api/state`.
4. **Fan page**, then **hub**, then **team page**.
5. **Join**, with the run at the end of the contract.

## The festival schematic

A site for **150,000 people at the peak**. It is invented; say so in the file's `name` or in a note beside it.

The backend turns your file into a network and walks teams across it, so the drawing has to work as a route map, not only look right. Beyond the five checks in the contract:

- **Split the big arenas into zones.** The crowd level is one number per place. One rectangle for the whole main arena would give one level for 90,000 people and one way in. Split it into front left, front right, middle left, middle right and back, or finer. No arena zone wider than about 150 m.
- **Give each arena zone ways in from different sides.** The backend tells the team which side to enter from. That choice only exists if the zone has paths from more than one direction: a neighbouring zone, a walkway at the side, a post on the service road.
- **Draw the service roads.** A fenced road behind the stages and round the edge, joined to the gates, the backstage areas and the posts. The demo's best moment is the route leaving a packed arena for a longer service road, so there must be one that goes round the main arena.
- **Join the posts to both networks.** A medical or security post should have a service path behind it and a public or emergency path in front.
- **Draw junctions at their real size.** A crossing where four paths meet is a plaza, not a dot. Keep every place the public walks through at least 30 × 30 m, or one crowd dot standing on it will read as "packed".
- **Join each stage to the arena zones right in front of it** with a path (a `service` one, for the pit). That is how the backend knows which zones belong to which stage and which are the front. Without it, the backend takes the arena nearest the stage as the front.
- **Have at least one `entrance`** on a public or emergency path. When a set needs more people than are on the site, the simulated crowd walks in from there.
- **Spread the posts.** A team walks about 80 m a minute on open ground. On a site about 1,200 m wide, one medical point in the middle means ten minutes to the edge. As a start: at least six `medical` and six `security` places, some of them at the sides of the arenas, and one `hub`.

Sizes to start from (our own round numbers, not measured anywhere):

| | Rough size |
|---|---|
| The whole plan | About 1,200 × 800 m |
| Main arena, all zones together | About 45,000 m², for 90,000 people at an average of 2 per m² |
| Second and third stage fields | About 15,000 m² each |
| A small stage field | About 6,000 m² |
| Places in total | 50 to 60 |

The stage ids matter to the backend: its schedule says which stage each set is on. When the stages are named, tell Rotar the ids and do not rename them afterward.

## The screens

### The map drawing

- Fetch `GET /api/site` once. Draw places as rectangles and paths as lines from centre to centre. Show the three kinds of path differently.
- Every second, from `GET /api/state`: colour each place by `level[place.id]` (1 open ground to 5 packed), draw the `crowd` (heat from far, people from near: `components/map/CrowdCanvas.tsx`), the `teams` and a pin for each case in the case's `colour`.
- When a case is selected, draw its route from `points` in `GET /api/cases/<id>/route`, and mark the `entry`.
- Draw `warnings` on their place.
- Use the site's `width` and `height` as the SVG view box, so metres are the drawing's own units and nothing needs converting.

### Fan page

- Six large buttons, each a word and an icon, in the order of the table in the contract. No account, no sign-in.
- On first load make a random id, keep it in the browser's storage, and send it as `device` with every new case. On load, if a case id is kept in storage, go straight to its status.
- A tap sends `POST /api/cases` with the `kind`. For the demo send no location: the backend places the caller. For real use, ask for the phone's location; if it is refused, show the zones as a short list and send `place`.
- **"Someone collapsed or can't breathe" shows "Call 112" at once**, as a link that dials, on the same screen as the status.
- Then ask `GET /api/cases/<id>` every second and show its `message` as it is. Do not write your own wording for the status.
- **Blinking.** Blink the whole screen in the case's `colour` while `status` is `assigned` and `blink` is true. One or two blinks a second, never faster: fast flashing can cause seizures. Stop at `with_person`.
- For `unsafe`, `blink` starts false. Show a switch, "Let the team find me by my screen", that sends `POST /api/cases/<id>/blink`.
- When the case is `closed`, forget the kept case id so the phone can ask again.
- The fan page never calls `GET /api/state`. That answer holds everyone's cases.

### Hub screen

- Left: one card per case from `state.cases`, most urgent first, then oldest first. On the card: what, where (the place's name), how long ago, the suggested team and its minutes.
- One tap accepts `suggested_team` with `POST /api/cases/<id>/assign`. A second control picks another free team of the right kind.
- A 409 means someone else got there first. Show the `error` words and carry on; the next poll corrects the screen.
- Cases with `team_kind: null` (`tight`, `other`) have no team to assign. Give them a "Close" button that sends `status: "closed"`.
- Right: the live map. Selecting a card shows its pin and, once assigned, its route.
- Each team in `state.teams` has a code on the hub that opens `/team/<id>`, for the juror who plays the medic.

### Team page

- `/team/<id>`. Every second, find the team in `GET /api/state`. With no case: "Waiting". With a case: sound an alert once, then show it.
- The case: what, where, the note, and `GET /api/cases/<id>/route` every second: the map with the route, "enter from <entry's name>, <metres_in> m in", and the `minutes`. Show the time, not the distance.
- When `changed_because` is not null, show it prominently. It stays for ten seconds.
- "Look for the <colour> phone", when the case's `blink` is true.
- Two buttons: "With the person" and then "Closed" with an optional note, both through `POST /api/cases/<id>/status`.

### The agent (after the draft)

The three jobs in the plan: a voice note or typed line to two lines in English for the team, words to a place on the map, and several cases to one incident. They need addresses that are not in the contract yet. When you reach them, open an issue labelled `for-rotar` with the body and the answer you want, and they are added to both files.

## Things to keep for the hand-in

The hackathon description must list every library and AI tool and what was AI-made. Keep the list as you go: the library that draws the codes on the hub, any icon set, any sound file.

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
