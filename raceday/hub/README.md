# Race-day hub

A small app on the **hub laptop** (not the timing laptop). Tablets, the big screen and the finish-line
name display open its pages over the venue Wi-Fi. It needs no internet.

```
Timing laptop (RR14 only)  ──LAN──▶  Hub laptop (this app, port 8800)  ──Wi-Fi──▶  4 tablets  /tablet
   Simple API lists  ◀── reads every 10 s                                         Big screen /screen
   bib changes       ◀── sends each check-in                                      Ground LED /names
   announcer exporter ──▶ /api/passing?bib=…                                      Your phone /control
```

RR14 stays the timing master. If the hub goes down, timing doesn't notice. If RR14 stops answering,
check-in keeps working and bib changes wait in a queue.

## Pages

| Page | For | What it does |
|---|---|---|
| `/tablet` | the 4 tablets | **Check-in** before the races, **Find your result** after (switches by itself 15 min after the last start, or from `/control`) |
| `/screen` | big screen / LED wall | Countdown, announcements, course flyovers, start times; then finishers ticker, latest finishers, leaderboards |
| `/names` | ground LED before the finish | "Go Maria!" from the announcer timing point |
| `/control` | your phone (staff PIN) | Tablet mode, announcements, check-in log with undo, CSV for RR14, RR14 status |

Practice options: `/screen?clock=08:45` runs the screen as if it were 8:45, and `/screen?names=1` also flashes names on the big screen.

## Practice mode (no RR14 needed)

```
cd raceday/hub
npm install
npm run mock
```

Open http://localhost:8800. Last year's Resolution Run runners stand in as this year's runners (virtual bibs 9001+),
and last year's finishes replay 30× fast. Everything resets each time it starts.

## Race-day setup

### Hub laptop (once)
1. Install **Node.js 20 LTS** and Git. Clone the repo, then `cd raceday/hub` and `npm install`.
2. Copy `config.example.json` to `config.json`. It is not in Git, because it holds the Simple API keys. Then set:
   - `staffPin`;
   - `event` (name, slug, year, date);
   - `races`: names exactly as in RR14, `start`, `bibs` [first, last] for each pile, and `color`.
3. Windows: allow Node through the firewall on **Private** networks. Pause Windows Update for race week, and set power to never sleep.
4. Start it with `npm start`. It prints the address for the tablets, e.g. `http://192.168.1.20:8800/tablet`.

### RR14 (each event)
1. **Simple API, list "Hub participants":** ID, Bib, FirstName, LastName, Contest, Gender, Age, City, plus a shirt size field if you have one. Copy its JSON link into `rr.participantsUrl`.
2. **Simple API, list "Hub results":** Bib, Name, Contest (or Race), Gender, ChipTime, GunTime, Pace, OverallPlace, GenderPlace, AgeGroup, AgeGroupPlace, City/CityState. Copy its JSON link into `rr.resultsUrl`.
   Any of these column names work (see `ALIASES` in `server.js`).
3. **Announcer names:** add an exporter on the announcer timing point (the 5000S after the start) that calls
   `http://<hub-ip>:8800/api/passing?bib=[Bib]` on each read.
4. **Bib changes from check-in:** `rr.bibChangeUrl` is empty until we confirm how RR14 takes a bib change over the network.
   Until then, `/control` → **Download CSV for RR14 import** gives ID, old (virtual) bib and new bib for every check-in.

### Tablets (Galaxy Tab A11+)
1. Join the venue Wi-Fi, open Chrome at `http://<hub-ip>:8800/tablet`, then ⋮ → **Add to home screen**.
2. Open it from the home screen. It runs full screen, with no address bar.
3. Settings → Security → **App pinning** on, then pin the app, so runners can't leave it.
4. Display: screen timeout 30 minutes, brightness high.

### Big screen and finish-line LED
- A laptop or Raspberry Pi with Chrome in kiosk mode: `chrome --kiosk http://<hub-ip>:8800/screen` (or `/names`).
- Course flyovers: put `half.mp4`, `10k.mp4` and `5k.mp4` in `raceday/hub/media/` (not in Git). Names are set in `config.json` → `screen.courseVideos`.

### Printing
"Print my result" on a tablet prints a plain-text receipt on the **hub laptop's default printer**. Turn it off with `printer.results: false`.

## Check-in rules (what the tablet enforces)
- The runner picks their name. A runner whose bib is already in their race's range is shown as checked in.
- The bib they type must be in **their race's** range ("Bib 520 is a 10K bib…") and not already taken.
- Every check-in is saved in `var/checkins.json` as it happens, so a restart loses nothing.
- **Undo** in `/control` reverses a mistake.

## Bibs: what to order
Same Tyvek size (7.5" × 5.875"). Add:
1. A **white name panel**, about 2.6" × 1.1", to take a 62 mm name label (DK-22212 white film).
2. The **bib number as a barcode** (Code 128), small, in a bottom corner. This gets scanners ready.

No year on the bib, so leftovers carry over to next year.
