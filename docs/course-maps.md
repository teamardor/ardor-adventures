# Course maps

Every race's course map comes from one GPX route plus a few details kept with the race in `data/events/<slug>.json`.
The course maps page, race cards, GPX download, printed maps, crew maps and the big-screen flyover all use the same data.
**Resolution Run is the model for every other event.**

## Edit a course (no code)
1. Start the local preview (`npm run dev`, or the "site" preview) and open **http://aa:8080/tools/course-editor/**
   (or 127.0.0.1:8080). It only runs on this computer and is never published.
2. Pick the event and race. Races marked ⚠ have something to fix; "(no map)" have no route yet.
3. **Route:** "Upload route (GPX)" or "Replace route (GPX)". Draw it in Plotaroute, Strava or Garmin Connect and
   export GPX, or record it on the course. The editor saves the file, measures it and looks up elevation (USGS).
   If an older year still uses the old file, the new one is saved as `<race>-<year>.gpx`, so old results keep their map.
4. **Cursor:** click the route on the map or the elevation profile.
5. **Points:** pick a type and "Add at cursor". Points on the route are kept by mile (they survive small reroutes);
   drag a marker along the route to move it. Parking and restrooms can be "Off route": drag them anywhere.
6. **Surfaces:** "Split at cursor" starts a new stretch there; pick Paved / Trail / Gravel / Sand / Boardwalk.
7. **Summary and facts:** short text shown with the map.
8. Tick **Course confirmed for <year>** once you've checked it for this year, then **Save**.
9. **Rebuild preview**, check "View course page", then publish as usual.

## A new event, start to finish
1. **Routes:** upload a GPX per race in the course editor (below). With a Plan A / Plan B finish, each race that has a
   `planB` block also shows up as "(Plan B)" in the editor's race list, with its own route, points and confirmation.
2. **Points:** start, turnaround, aid, restrooms, finish, parking, and "Turn" for a corner people miss. Then the photos (below).
3. **Printed maps:** `npm run basemap -- <slug>` once. Every race and plan then gets a one-page map at
   `/events/<slug>/course-maps/print/<race>[-plan-a]/`, and a **Print map** button. Optional place names: `mapLabels` in the event file.
4. **Crew maps:** add `crew` to the year in the event file (below).
5. **Big screen:** `npm run flyover -- <slug>`, then copy `raceday/hub/media/flyover/` to the Hub PC (see `raceday/hub/README.md`).
6. Confirm each course in the editor, `npm run check`, and look at it on a phone and on paper.

After any route change: run step 5 again. Steps 1 to 4 follow by themselves.

## Photos of the course
**The standard set, 8 to 10 per plan:** start, finish, every turnaround, confusing corners, aid stations, the parking entrance, and one or two
viewpoints with a line of local story. More than that buries the aid stations. No photos for restrooms.

**Taking them:** stand where the runner comes from, phone sideways, the whole spot in view. No kids' faces: these are public.

**Adding them:** in the course editor, drop the photo on the point (or "Add photo…"), say in a few words what it shows, **Save**, **Rebuild preview**.
- The editor shrinks it to about 200 KB and removes the hidden details (location, time, phone). It saves as
  `static/events/<slug>/assets/images/course/<point>-<code>.jpg`. Replace or remove a photo and the old file is deleted.
- **Add each spot once.** Every race and plan with the same kind of point within 40 meters shows the same photo.
- iPhone photos that arrive as HEIC don't open: email them as JPG, or set Camera > Formats > Most Compatible.
- Pins with a photo get a small camera badge. "Checks" lists the spots that still have none; it never blocks a build.

**Crew cards:** aid stations, turnarounds and corners use the runner map's photo. For anyone else, or a better angle for the crew, open
"Crew photos" at the bottom of the editor: it saves right away. Then `npm run pdfs`. The files are public too, so show the place, not people.

## Links to share
`…/course-maps/#map-10k-plana` and `#map-10k-planb` always open that exact race and plan. `#map-10k` opens the race-day plan
(`finishPlan.current`). The **Share** button copies the exact link.

## Crew maps
`/events/<slug>/crew/`: an overview, a close-up of the race site, a list of signs, and one printable card per station, for each plan.
It isn't linked from anywhere and search engines are told to skip it, but **anyone with the link can open it, and the event file is public on
GitHub. Roles only: no names, phone numbers, radio channels, pay or safety plans.** Cards have blank lines for those, to fill in by hand.

**Approve it:** `npm run approve` asks which spots are right and whether the plan is final, then remakes the PDFs without "Draft".
Approving changes only the labels. The page stays off staging and production until the event file has `"crew": { "online": true }`.

```json
"crew": {
  "approved": false,
  "emergency": "Call 911 first …",
  "paces": { "10k": [5.5, 18] },
  "stations": [
    { "id": "road-aid", "type": "aid", "role": "Road aid station", "at": { "lng": -124.0479, "lat": 44.616 },
      "where": "…", "shift": "…", "people": "3", "jobs": ["…"], "approx": true }
  ]
}
```
- `type`: venue, finish, aid, marshal, medical, plunge, sweep, sign (signs get a number like S1 and no card).
- `at`: a position, or `{ "race": "half", "mile": 3.12 }` (or `"at": "finish"`). `atB`, `whereB`, `shiftB`, `jobsB` replace them for Plan B;
  `"atB": null` means "waits for the Plan B route". `plans: ["A"]` limits a station to one plan. `approx` / `approxB`: "Exact spot to confirm".
- Which races pass, at which mile, and the first and last runner are worked out from the routes, the start times and `paces`
  (fastest and slowest minutes per mile; take them from last year's results).

## Maps for partners (port, city, state park)
A PDF for one partner: what Plan A and Plan B mean for them, the whole course, a close-up of their area, and when runners pass.

1. Copy a file in `docs/marketing/course-packets/` (kept on this computer, not in Git) and change `for`, the text, the `closeUp` centre and the `spots`.
2. `npm run packet -- <file name without .json>` makes the PDF next to it. `npm run packet` lists them.

**Lots, driving and walking routes:** draw them at gpsvisualizer.com/draw, give each track a name, save the GPX in `docs/venue/`, and list the
tracks in a close-up as `area` (a lot), `drive` or `walk`. `resolution-run-state-parks.json` with `docs/venue/south-beach-overflow.gpx` is the example.
A plan can have several close-ups (`closeUps`).

Maps, start times and "runners there" come from the event file and the routes, so after any course change just run it again.
The text is yours: say only what is agreed, and read the PDF before sending it.

## All the PDFs at once
`npm run pdfs` remakes every crew and partner PDF for the next event (`npm run pdfs -- <slug>` for another).

## Crew map as PDFs
`npm run crew -- <slug>` makes, in `docs/marketing/crew/` (kept on this computer): a **course lead** PDF to talk through (per plan: map, worksheet
with room for names and gear, signs and decisions) and the **station cards** for each plan. The questions on it come from
`docs/marketing/crew/<slug>.json`. Change stations in the event file, then run it again.

## Where each map comes from, and why
| Map | Source | Why |
|---|---|---|
| On the website | Mapbox | Best interactive map |
| Printed maps, crew maps, partner PDFs | OpenStreetMap | Mapbox's Product Terms (section 1.7, October 2026 version) don't allow its maps on paper beyond narrow exceptions |
| Big-screen flyover and its videos | USGS / USDA aerial photos, USGS terrain | Mapbox allows video only over internet, cable or satellite, and no saving of its maps (1.7, 1.9). These are free to use and work offline |

So: **don't print or screen-record the Mapbox map.** Keep the credit lines on every map ("© OpenStreetMap contributors", "Aerial photos: USGS, USDA").

## Checks
Every build lists course problems for each event's newest year (and the editor shows them per race):
- route file missing, or changed but not processed (`npm run courses`)
- measured route more than 3% off the advertised distance (10% for untimed "-ish" events)
- points past the finish, surfaces with gaps or overlaps, surfaces that stop before the finish
- a Plan B without a route, within 60 days of race day
- a course carried over from last year and not confirmed within 60 days of race day

## New year, same course
Nothing to redraw: the new year keeps last year's route and points. Open the race in the editor, check the points
(aid stations move sometimes), tick "Course confirmed for <year>" and save.
