# Course maps

Every race's course map comes from one GPX route plus a few details kept with the race in `data/events/<slug>.json`.
The course maps page, race cards, GPX download and (later) race-day and print maps all use the same data.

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

## Checks
Every build lists course problems for each event's newest year (and the editor shows them per race):
- route file missing, or changed but not processed (`npm run courses`)
- measured route more than 3% off the advertised distance (10% for untimed "-ish" events)
- points past the finish, surfaces with gaps or overlaps, surfaces that stop before the finish
- a course carried over from last year and not confirmed within 60 days of race day

## New year, same course
Nothing to redraw: the new year keeps last year's route and points. Open the race in the editor, check the points
(aid stations move sometimes), tick "Course confirmed for <year>" and save.
