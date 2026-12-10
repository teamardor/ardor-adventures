# Race-day hub

A small app on the **Hub PC** (not the timing laptop). Tablets, the big screen and the finish-line
name display open its pages over the venue network. It needs no internet.

```
                 M2000 hotspot (internet)
                        │ Wi-Fi
                        ▼
Timing laptop (RR14 only) ── Ethernet ──▶ venue network (switch + Wi-Fi, no router, no internet)
  RR14 Web Forwarding                         │
  to the internet                             ├── Hub PC (this app, port 8800)
                                              ├── 4 tablets          /tablet
                                              ├── big screen         /screen
                                              ├── ground LED         /names
                                              ├── label printers A, B
                                              └── your phone         /control
```

- **Only the timing laptop uses the internet**, and only to forward results. Nothing else touches the hotspot's data.
- **The Hub PC reads RR14 on the timing laptop** over the cable (Simple API lists every 10 s). RR14's announcer exporter calls the Hub PC on each read.
- **Everything else talks only to the Hub PC.**

RR14 stays the timing master. If the hub goes down, timing doesn't notice. If RR14 stops answering,
check-in keeps working and bib changes wait in a queue.

## Venue network

### Addresses

There is **no router**: every device has its address **typed in by hand**, with no gateway and no DNS.
Use **192.168.50.x** for the venue network (if your devices already use another range, keep it, as long as it differs from the M2000's). The M2000 uses its own range (usually 192.168.1.x or 192.168.0.x).
The timing laptop sits on both networks at once, and two networks with the same range confuse Windows.

| Address | Device | How |
|---|---|---|
| 192.168.50.2 | timing laptop (Ethernet) | by hand, **no gateway** (below) |
| 192.168.50.10 | Hub PC | by hand, no gateway |
| 192.168.50.21–24 | tablets 1–4 | by hand (below) |
| 192.168.50.31 | big screen player | by hand |
| 192.168.50.32 | ground LED player | by hand |
| 192.168.50.51, .52 | label printers A, B | on the printer's own menu |

Subnet mask 255.255.255.0 everywhere. Keep this table taped inside the trailer: with no router, nothing hands out
addresses, so two devices given the same address knock each other off.

Turn off **client (AP) isolation** on the Wi-Fi access point, so tablets can reach the Hub PC.

**Tablets (Galaxy Tab A11+):** Settings → Connections → Wi-Fi → ⚙ on the venue network → View more →
IP settings **Static**: IP 192.168.50.21 (…22, 23, 24), prefix length 24, and leave Gateway and DNS empty
(if Android insists on a gateway, enter 192.168.50.1: nothing is there, which is fine).

### Timing laptop: keep the internet on the hotspot

Windows prefers a cable over Wi-Fi. If the laptop's Ethernet has a gateway set, Windows sends internet
traffic down the cable to a network with no internet, and **RR14 Web Forwarding stops**. To prevent it:

1. Ethernet adapter → IPv4 → **Use the following IP address**: 192.168.50.2, mask 255.255.255.0.
   Leave **Default gateway and DNS empty.**
2. Wi-Fi to the M2000 stays automatic. It is then the laptop's only way out.
3. Check: `route print -4` shows one `0.0.0.0` line, through the M2000.
4. Allow RR14's web server (and RustDesk, port 21118) through Windows Firewall from **192.168.50.0/24 only**.

### Hub PC and the "no internet" network

- Windows calls a network with no internet **Unidentified** and treats it as **Public**, where the firewall
  blocks the hub. Allow Node on **Public** and Private, limited to 192.168.50.0/24, or set the network to Private.
- Tablets show "Wi-Fi has no internet". Tap **Stay connected** and **Don't ask again**, or they may drop it.

### RR14 links on the Hub PC

RR14 gives Simple API links that start with `http://localhost/…`. On the Hub PC, **replace `localhost` with
`192.168.50.2`** (the timing laptop). The hub warns at startup if a link still says localhost.
The announcer exporter on the timing laptop calls `http://192.168.50.10:8800/api/passing?bib=[Bib]`.

### Remote help (RustDesk)

- **On site:** connect by IP, no internet needed: Hub PC 192.168.50.10, timing laptop 192.168.50.2.
  Turn on **Enable direct IP access** on both (Settings → Security), with a permanent password.
- **From home:** only the timing laptop is online, so connect to it by its RustDesk ID, then from it to the Hub PC by IP.

## Pages

| Page | For | What it does |
|---|---|---|
| `/tablet` | the 4 tablets | **Check-in** before the races, **Find your result** after (switches by itself 15 min after the last start, or from `/control`) |
| `/screen` | big screen / LED wall | Countdown, announcements, course flyovers, start times; then finishers ticker, latest finishers, leaderboards |
| `/flyover` | big screen, on its own | The course flyovers in a loop, without the other slides. `?plan=B`, `?race=5K` |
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

### Hub PC (once)
1. Install **Node.js 20 LTS** and Git. Clone the repo, then `cd raceday/hub` and `npm install`.
2. Copy `config.example.json` to `config.json`. It is not in Git, because it holds the Simple API keys. Then set:
   - `staffPin`;
   - `event` (name, slug, year, date);
   - `races`: names exactly as in RR14, `start`, `bibs` [first, last] for each pile, and `color`.
3. Windows: allow Node through the firewall (see **Venue network**). Pause Windows Update for race week, and set power to never sleep.
4. Start it with `npm start`. It prints the address for the tablets, e.g. `http://192.168.50.10:8800/tablet`.

### RR14 (each event)
1. **Simple API, list "Hub participants":** ID, Bib, FirstName, LastName, Contest, Gender, Age, City, plus a shirt size field if you have one. Copy its JSON link into `rr.participantsUrl`, with `localhost` changed to `192.168.50.2`.
2. **Simple API, list "Hub results":** Bib, Name, Contest (or Race), Gender, ChipTime, GunTime, Pace, OverallPlace, GenderPlace, AgeGroup, AgeGroupPlace, City/CityState. Copy its JSON link into `rr.resultsUrl` (same change).
   Any of these column names work (see `ALIASES` in `server.js`).
3. **Announcer names:** add an exporter on the announcer timing point (the 5000S after the start) that calls
   `http://192.168.50.10:8800/api/passing?bib=[Bib]` on each read.
4. **Bib changes from check-in:** `rr.bibChangeUrl` is empty until we confirm how RR14 takes a bib change over the network.
   Until then, `/control` → **Download CSV for RR14 import** gives ID, old (virtual) bib and new bib for every check-in.

### Tablets (Galaxy Tab A11+)
1. Join the venue Wi-Fi, open Chrome at `http://192.168.50.10:8800/tablet`, then ⋮ → **Add to home screen**.
2. Open it from the home screen. It runs full screen, with no address bar.
3. Settings → Security → **App pinning** on, then pin the app, so runners can't leave it.
4. Display: screen timeout 30 minutes, brightness high.

### Big screen and finish-line LED
- A laptop or Raspberry Pi with Chrome in kiosk mode: `chrome --kiosk http://192.168.50.10:8800/screen` (or `/names`).

### Course flyovers
`/screen` flies every course in 3D before the races. It is drawn on the screen's own computer from files on the Hub PC, with **no internet**.

1. **At home:** `npm run flyover -- resolution-run` in the main folder. It saves about 6 MB in `raceday/hub/media/flyover/resolution-run/` (not in Git). Run it again after any course change.
2. **Record the fallback videos:** start the hub, open `http://127.0.0.1:8800/flyover?record=1` in Chrome on the same PC, and leave it in front until it says "All videos saved" (about 6 minutes for three races and two plans).
3. **Copy** the `media/flyover` folder to the Hub PC.
4. **Plan A or B:** pick it in `/control` → **Race plan**. The big screen changes straight away. Until you pick, it uses `event.plan` in `config.json`, then the website's plan from the day the files were made.

If the screen's computer can't draw 3D, or manages under 12 frames a second, it switches to the videos by itself. A video only plays if it was
recorded from the same version of that course, and a course from the other plan is never shown: with nothing to show, the slide is skipped.
In the last 5 minutes before a start there are no flyovers, so the countdown keeps coming round.

**Test on site, with the hotspot off:** open `/screen?clock=08:05`, and `/flyover?plan=B`.

Events without flyover files can still use plain videos: put them in `raceday/hub/media/` and name them in `config.json` → `screen.courseVideos`.

### Printing
Tablets never print directly. Every print goes through the hub.

```
Tablets 1–2 ──▶ hub ──▶ label printer A      Tablets 3–4 ──▶ hub ──▶ label printer B
All 4 tablets (results) ──▶ hub ──▶ results printer (USB on the Hub PC)
```

**Name labels (Brother QL-820NWB, 62 mm DK-22212 white film):**
1. Put each printer on the venue network: Wi-Fi, or a cable to the switch.
2. Give each one a **fixed IP address** on the printer's own menu (see **Venue network**).
3. In `config.json`, set `labels.enabled: true`, the printer IPs under `labels.printers`, and which printer each kiosk uses under `labels.kiosks`.
4. Open each tablet once as `/tablet?kiosk=1` … `?kiosk=4`. It remembers its number and shows "Kiosk 2" in the corner.
5. In `/control` → **Label printers**, check the printers show OK. **Show label** previews the design.

The hub sends the label straight to the printer (port 9100), so no Windows driver is needed. It asks the printer's status first:
- If the printer reports a problem (out of labels, cover open, jam) or doesn't answer, the label goes to the other printer. The tablet then says "at the other table".
- Check-in never waits more than a few seconds on a printer.
- Every check-in row in `/control` has a **Label** button to reprint.

In practice mode the two printers are pretend ones: labels are saved as PNGs in `var/practice/labels/`.

**Result receipts:** "Print my result" prints a plain-text receipt on the **Hub PC's default printer**. Your current printer is USB-only, so it sits next to the Hub PC. Turn it off with `printer.results: false`.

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
