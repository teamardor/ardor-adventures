# Race playbook

The same steps for every race, so each one starts from "copy last year and change the dates" instead of from memory.

**The rule we work by: promise only what we're sure of, and let the extras be surprises.**
- Everything written on the site or in an email is something we deliver every time.
- Hot noodles, names read at the finish and photos by Sunday are better as surprises than as promises.
- Write as yourself ("I", "we"), not as a company. Short beats polished.

Every step below says where it lives:
- **event file:** `data/events/<event>.json` (edit on GitHub, in VS Code, or ask Claude)
- **RR14:** RACE|RESULT 14
- **RunSignup**
- **email**

After any event-file change: push, check staging, then Actions → **Publish to production** → update.

---

## The countdown

### About 120 days out: the race exists
- [ ] **Event file:** add the new year under `years`:
  - `date`;
  - each race's `start` time (24-hour, e.g. `"09:20"`), so the `/live/` countdown runs to the minute;
  - prices, and `registration.url`, `opens`, `closes`, `priceIncrease`.
- [ ] **Event file:** replace `keyDates` with this year's (see *Standard key dates* below). Past dates drop off the site automatically.
- [ ] **Event file:** check `schedule`, `faq` and `checklist` for last year's details: dates, times, the beneficiary, anything new.
- [ ] **RunSignup:** open registration and match the prices and deadlines to the event file.
- [ ] **RunSignup:** add our Google Analytics ID (`G-6P0QWN603F`) to the race, so registrations show up in Analytics next to the site's Register clicks. Easy to miss on a new race.
- [ ] **RR14:** create the event and put its ID in `years.<year>.timing.raceresultEventId`.

### 60 days out
- [ ] **Event file:** set `momentum` (`registered`, `lastYear`, `asOf`) and update it about once a week. The overview and `/live/` show "N runners registered, X% ahead of this time last year". The "% ahead" part only shows when we're ahead, so a slow week never shows as bad news.
- [ ] Order medals. Confirm the shirt deadline with the printer.
- [ ] Line up volunteers (volunteer link in the event file).

### 3 weeks out: email 1, "two dates"
- [ ] **Email:** shirt deadline, price change, what's new, the beneficiary.
- [ ] **RR14:** turn on the participants report so the start list ("Find your bib") works.

### Shirt deadline / price change
- [ ] Place the shirt order. Prices change on the site by themselves on `priceIncrease`.

### 5 days out: email 2, "know before you go"
- [ ] **Email:** pickup, start times, what to bring, parking, check-in, the start list link, course maps.
- [ ] `/live/` switches to race week on its own (7 days out). Check it on your phone.
- [ ] Courses marked, permits in hand, timing gear charged and tested.

### 2–3 days out (events with a weather call): email 3, "the plan"
- [ ] **Event file:** `finishPlan.current` = `"A"` or `"B"`, then publish. The overview, course maps and `/live/` all show it.
- [ ] **Email:** one clear sentence, a map link, and what changes.

### Race day

The race-day hub (`raceday/hub/`, setup in its README) runs check-in, the results kiosk, the big screen and the finish-line names. The timing laptop runs RR14 only.

### The week before
- [ ] **Bibs** (order by the Monday of race week at the latest; Marathon Printing takes about 4 days): same size, with a name panel and a barcode. Number ranges per distance go into the hub's `config.json`.
- [ ] Map chips to bibs in RR14. Runners keep their virtual bibs until check-in.
- [ ] RR14: the two Simple API lists (participants, results) and the announcer exporter. Paste the links into `config.json`.
- [ ] Practice run at home: `npm run mock` in `raceday/hub`, with the tablets on the same Wi-Fi.
- [ ] Charge the tablets. Course flyover videos go in `raceday/hub/media/`.

### Setup (about 90 minutes before pickup)
- [ ] Trailer power up, then the venue switch and Wi-Fi, the M2000, the timing laptop (Wi-Fi to the M2000, cable to the venue network) and the Hub PC (`npm start`).
- [ ] `/control` on your phone: RR14 should show "read a few seconds ago", with the registered count right.
- [ ] Tablets: open the home-screen app and check it shows **Check-in**. Bib piles go next to the tablets, color by distance, lowest number on top.
- [ ] Big screen on `/screen`, ground LED on `/names`. Send a test name from `/control`.

### Pickup
- [ ] One volunteer floats by the tablets. Walk-ups go to the walk-up table.
- [ ] Every 15 minutes: check `/control` for check-ins waiting for RR14, or download the CSV and import it.

### Racing
- [ ] The tablets switch to **Find your result** 15 minutes after the last start (or switch them from `/control`).
- [ ] Post announcements from `/control` (awards time, plunge, delays).

### After
- [ ] Download the check-in CSV from `/control` for the records.
- [ ] Post-race survey ([docs/surveys.md](surveys.md)): before race day, add `survey` to the event year and to the AWS `SURVEYS` setting, and publish. Email the link the day after the race at 9 AM, remind 3 days later; it closes 8 days after the race. Then `npm run survey -- <slug> <year> --invited N` and read the summary within a week.
