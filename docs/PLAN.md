# Sylo: the help line for a festival crowd

Written Saturday 12 December 2026, in Alex's session. A proposal to change direction, for Dragoș to read and agree or reject. Nothing here is built yet.

**Decided by Alex, 16:00: this is built in a new repository, from zero. No code is taken from the production office app.** This file is the only thing that moves across.

**Decided by Alex, later the same day:** no site data is copied either. The site is new and sized for 150,000 people at the peak. Dragoș does the frontend and the festival schematic, Alex does the backend, then the two are joined. The working sheets are `docs/FRONTEND.md` and `docs/BACKEND.md`. Where they differ from this file (who owns the site file, the number of places and dots, the shapes and addresses), they are right and this file is the older text.

## In one sentence

**A fan in trouble scans the code on their wristband and taps one button; the nearest medic or security team gets the case on their phone with the fastest way through the crowd, and the fan's phone blinks so the team can find them.**

## Why change

- Sylo for the production office works, but its users are not on the jury and it does not grow audience or serve fans. We both feel it is bland.
- This idea has a problem anyone understands in one sentence.
- It is small enough to build from zero: three phone pages, one hub screen, one route calculation, one simulated crowd.

**The honest risk:** the rules define Impact (30%) as audience, engagement, views, or service to artists and clients. Safety fits as service to fans and the festival. Ask a mentor from the festival side before we commit (questions at the end).

## The flow, start to finish

| # | Step | Who | What happens |
|---|---|---|---|
| 1 | Awareness | Festival | Code and short number on every wristband. Shown on the screens between sets. In the ticket email and an SMS the day before |
| 2 | Ask for help | Fan, or anyone next to them | Scan the code. A page opens with large buttons. One tap sends the case with the location. No app, no account |
| 3 | Add detail (optional) | Fan | A voice note or a typed line, in Romanian or English. The agent turns it into two lines for the team |
| 4 | Hub sees it | Control room | A card: what, where on the map, how long ago, the suggested team |
| 5 | Assign | Dispatcher | One tap accepts the suggested team, or picks another. A person always decides |
| 6 | Team is told | Medic or security team | The case opens on the team's phone with the fastest route and the time to get there |
| 7 | Fan hears back | Fan | "A medic team is 2 minutes away. Stay where you are. Hold your phone up." |
| 8 | Find them | Both | The fan's screen blinks in the case's colour. The team's phone says "look for the green phone" |
| 9 | Close | Team | "With the person", then "Closed", with a note. Everything is in the log |

## The open questions, answered

### Which buttons the fan sees

Six, each with a word and an icon. The button decides the kind of team and the urgency.

| Button | Goes to | Notes |
|---|---|---|
| Someone collapsed or can't breathe | Medics, highest urgency | The page also shows "Call 112" at once |
| Someone is hurt or sick | Medics | |
| I feel unsafe | Security | No blinking unless the fan turns it on. Text only, no call back |
| It's too tight here | Hub, as a crowd report | Several from one zone raise a crowd warning |
| I'm lost / I lost someone | Stewards | Low urgency |
| Something else | Hub | Voice note or text is asked for |

### How the teams are told

- Each team opens its own page at the start of the shift (a link or a code at the hub). It is a web page, so a festival phone and a personal phone both work.
- The page checks for a new case every second and sounds an alert.
- Later, as a backup: an SMS with the link.
- The hub can also show a code on its screen for a team standing there. In the demo, a juror scans it and becomes the medic.

### How we know where the person is

**The cameras never locate the person. The person's phone does.** Cameras only tell us how full each zone is.

| Source | When | How exact |
|---|---|---|
| The phone's own location, shared by the page with one tap | Real use, outdoors | About 5 to 20 m; worse in a dense crowd |
| "Where are you?" with the zones as a short list or a tap on the map | When the phone gives no location | The zone |
| What the person says ("left of Scena 2, by the burger stand") | With a voice note or text | The agent matches it to a place on the map |
| The blinking screen | The last 20 metres | Exact, by eye |

For real use the map needs two reference points with real coordinates, so a phone location becomes an x and y on the site. In the hall the phone's location is meaningless, so **in the demo the caller is placed on a dot in the simulated crowd**, in the zone we choose. We say so.

### The blinking

- The **screen** blinks in one bright colour per case (green, blue, magenta, orange). This works on every phone. The camera flash is added on Android where the browser allows it; as far as we know iPhones do not allow it from a web page.
- Slow: one or two blinks a second. Fast strobing can cause seizures.
- No Morse sentence. Nobody reads Morse, and the colour is what the team looks for. If we want a pattern, the plain SOS rhythm is enough.
- It starts when a team is assigned, not before.

## The fastest path (the hard part)

### The idea

The site is a network: places joined by paths, each path with a length and a use (public, emergency lane, service road). A standard shortest-path search (Dijkstra) over that network gives the shortest way.

The fastest way needs one change: **each path costs time, not metres, and the time depends on how full the zone is right now.**

```
time for one path = its length ÷ walking speed in that zone now
```

### Step 1: how full is each zone

One function answers for every place on the map: a level from 1 to 5.

| Level | People per m² | What it looks like |
|---|---|---|
| 1 | under 0.5 | Open ground |
| 2 | 0.5 to 1 | Easy walking |
| 3 | 1 to 2 | Weaving between people |
| 4 | 2 to 4 | Shoulder to shoulder |
| 5 | over 4 | Packed; also raises a crowd warning at the hub |

The function takes the best source it has, in this order:

1. **A camera reading** for that zone (later: one frame every few seconds, graded 1 to 5 by a vision model or a crowd-counting model).
2. **The simulated crowd** (tonight): count the dots inside the place, divide by its area.
3. **The schedule** (always available): the expected crowd of the set that is on.

Because all three give the same kind of answer, the route code does not care which one is used. Tonight we build source 2 and 3. Source 1 is one slide.

### Step 2: how fast a team walks

Starting values, to be tuned by eye. They follow the general shape of published walking speed against density curves, but **these exact numbers are ours and not measured.**

| Level | Speed on a public path |
|---|---|
| 1 | 80 m a minute (a brisk walk) |
| 2 | 60 |
| 3 | 35 |
| 4 | 15 |
| 5 | 6 |

- A **service road** is fenced from the public: always 80, whatever the crowd.
- An **emergency lane** is kept partly clear: one level better than the zone around it.
- A path between two places uses the fuller of the two.

This is what makes the result interesting: a longer way round by a service road beats the short way through a packed arena.

### Step 3: from the team to the edge of the crowd

The shortest-path search, with minutes as the cost in place of metres. The team starts from its post or from the last location its phone reported, snapped to the nearest place.

### Step 4: the last leg, into the crowd

The person is a point inside a zone, not a place on the network. So:

1. List the ways into that zone: every place joined to it by a path.
2. For each, add the time of the straight line from that entry to the person, at the zone's own speed.
3. Take the entry with the lowest total.

The team is then told which side to go in from: "enter from Main Arena Left, 40 m in". In a packed arena that choice matters more than the rest of the route.

### Step 5: keep it right

- Work it out again every five seconds and whenever the person moves.
- When the route changes, the team's phone shows the new one and says why: "Central Crossing is now packed. New way by the service road, 3 minutes."
- Show the time to arrive, not the distance.

### What is AI and what is plain code

| Plain code | AI |
|---|---|
| Density per zone from the dots or the schedule | Turning a voice note or text into two clear lines, in English for the team |
| Speeds, the route, the last leg, the time | Matching "by the burger stand" to a place on the map |
| Which free team is nearest | Noticing that several cases are one incident, and saying so in words |
| The crowd warning at level 5 | Later: grading a camera frame from 1 to 5 |

The route is never the AI's guess. It can be tested with fixed inputs like every other check we have.

## The simulated crowd

We have no festival and no camera footage, so the crowd is simulated on our own map and labelled as simulated.

- About 800 dots, each standing for a group of people, so the totals match the expected crowd in the schedule.
- Each dot has a target place and walks to it along the public paths, with some randomness. Inside a place it spreads out, denser toward a stage.
- Targets follow the schedule: when a set starts, a share of the dots head for that stage; when it ends, they spread to food, toilets and the other stage.
- It runs on the server, one step a second, so every screen sees the same crowd.
- Buttons on a hidden control page drive the story: "Headliner starts on Main Stage", "Set ends", "Surge at Scena 2".

Why simulate instead of using video:

- The arena fills at the moment we need it, every rehearsal.
- The jury sees the crowd, the zone turning red and the route bending, on one screen.
- No footage and no rights to worry about.

If there is time, one tile on the hub screen shows a single real crowd clip being graded 1 to 5, to prove a camera can feed the same function.

## What we build, from zero

One web app in a new repository. Next.js with TypeScript, because both of us and both Claude Code sessions are fast in it. The state lives in the server's memory and is saved to one JSON file, so there is no database to set up. Screens ask the server for news once a second. A tunnel gives the phones a public address.

| Part | What it is | Size |
|---|---|---|
| The site | One data file: places (with position and size) and paths (with use and width). Invented, about 20 places | Small |
| The map | One drawing of the site in the browser (SVG): places, paths, crowd dots, zone colours, pins, routes | Medium |
| The crowd | The simulation on the server and its control page | Medium |
| The route | Density, speeds, route in minutes, last leg, nearest free team. With tests | Medium |
| Cases and teams | The rows, and the steps open → assigned → with person → closed, with a log line for each | Small |
| Fan page | Buttons, location, status, blinking; voice note later | Medium |
| Hub screen | Case cards beside the live map; assign | Medium |
| Team page | The case, the route, "with the person", "closed" | Small |
| The agent | Voice note or text to two lines; words to a place; grouping cases. After the draft | Small |

**What we lose by starting from zero, said plainly:** real phone calls and SMS, the 3D map, and the tested confirm-and-undo engine. Calls and SMS can come back after the draft if there is time. The rest is not needed for this story.

**Answered by Alex:** the invented site file is not copied. Dragoș writes a new one for a bigger festival.

## Who builds what

The same line as before: one side owns the screens and the AI, the other owns the plain code. No file has two owners.

| | Alex | Dragoș |
|---|---|---|
| Data | The site file; `case` and `team` rows; the server routes that take a case in and change its status | |
| Sums | Density, speeds, route in minutes, last leg, nearest team. Tests with fixed crowds | |
| Crowd | The simulation and its control page | |
| Screens | | The map drawing, fan page, hub screen, team page |
| Agent | | Voice note or text to two lines; matching words to a place; grouping cases |

**First, on one Mac only (30 minutes):** the empty app, the site file, and the shapes below. Parallel work starts after that is pushed.

**The agreed shapes:**

```
place: name, type, x, y, width, height
path:  from, to, use (public | emergency | service), width
case:  id, kind, urgency, x, y, place, note, colour, status, team, opened_at
       status: open → assigned → with_person → closed
team:  id, kind (medic | security | steward), x, y, place, status (free | busy)

POST /api/cases                 a fan's tap           → the case
POST /api/cases/<id>/assign     the hub's choice      → the case
POST /api/cases/<id>/status     the team's step       → the case
GET  /api/state                 → { cases, teams, dots: [{x, y}], level: { "<place>": 1..5 } }
GET  /api/cases/<id>/route      → { stops, entry, metres_in, minutes, changed_because }
```

## Time plan

The draft freeze is 19:30 and the draft is shown from 20:00. Starting from zero at about 16:30 leaves three hours, so the draft version is deliberately thin.

**Before any code:** Dragoș agrees, and a mentor has heard the idea (questions at the end).

| When | Done when |
|---|---|
| 16:30–17:00 | New repository. The empty app runs. Site file and shapes pushed. One Mac |
| 17:00–18:00 | Alex: cases and teams on the server; the crowd moves. Dragoș: the map draws the site and the dots; the fan page sends a tap |
| 18:00–19:00 | Alex: the route in minutes with the last leg. Dragoș: hub card and assign; team page draws the route; fan page says help is coming |
| 19:00–19:30 | The route changes when the arena fills. The fan's screen blinks. One full run on two real phones through the tunnel. Freeze |

**If it is not working end to end at 19:15,** we show the production office app at the draft, say we are changing direction, and carry on. A broken draft is worse than an old one.

After the draft, in this order: design pass on the three phone pages; voice note and text through the agent; several cases grouped into one incident; the crowd warning; Romanian and English everywhere; the real-location setup; SMS and a fan calling a number; one real clip graded; the report from the log.

**For the hand-in:** the description must list the libraries and AI tools and what was AI-made (rules, Art. 5.2). Keep that list from the first commit.

## The demo, four minutes

1. **(0:00)** The problem in two sentences. The map with the crowd moving. "The crowd is simulated; the rest is live."
2. **(0:30)** A juror scans the code and taps "Someone collapsed". The card appears at the hub.
3. **(1:00)** Assign. A second juror scans the hub's code and is the medic: the route is on their phone.
4. **(1:40)** "Headliner starts." The arena fills, the direct way turns red, the route changes to the service road and says why.
5. **(2:20)** The first juror's phone blinks green. "Look for the green phone."
6. **(2:50)** Three "It's too tight here" taps from one zone become one crowd warning.
7. **(3:20)** What it needs from a festival: a print on the wristband. What comes next: cameras. Close.

Keep a recorded run as the fallback.

## Risks and how we answer them

| Risk | Answer |
|---|---|
| "What if the AI gets it wrong?" | The AI never decides. A tap is enough to send help, a person assigns the team, plain code makes the route |
| "This replaces 112" | It does not. The most urgent button shows "Call 112" at once. This is the festival's own line for its own teams |
| Mobile data fails in a crowd | A real weakness of a web page. The answer is a number that takes calls and SMS, which usually get through. Built after the draft if there is time; otherwise said as "next" |
| False alarms and pranks | One case per phone at a time; the hub can call back; every case is logged |
| Phone location is poor in a crowd | The zone, the words and the blinking screen cover it |
| Off the brief | Fans who feel safe come back, and one serious incident can end a festival. Confirm with a mentor |
| Similar tools exist | Control-room software and staffed welfare lines exist. We have not found one that joins the fan, the map and the crowd. Not checked today; do not claim "first" |

## Questions for a mentor, before we start

1. How does a fan ask for help at the festival today, and how long does a team take to reach them?
2. Do medic and security teams carry phones, radios, or both?
3. Are there cameras over the arenas, and does anyone watch crowd density from them?
4. Would you put a code on the wristband?
