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
- [ ] **Race-day operations:** see *Race day* below (still being planned).
- [ ] `/live/` switches to race day at midnight: Now/Next schedule and the RACE|RESULT live results. Web Forwarding from RR14 feeds it.

### Day after: email 4, "thank you"
- [ ] Check the results and fix anything people report.
- [ ] **Results:** `npm run archive -- <event> <year>`, with `years.<year>.results.final: false` while they're provisional; remove it when they're final.
- [ ] **Photos:**
  - [ ] `npm run photos -- D:\LoadPhotos\<folder> --event <event> --year <year> --upload --match-faces`
  - [ ] **Event file:** `years.<year>.photos` with `provider: "ardor"`, `faceSearch: true` and `faceSearchUntil` (about 4–8 weeks out). Face data is deleted automatically two months after upload.
  - [ ] Tag the misses when you have time: `npm run review -- --event <event> --year <year>`.
- [ ] **Email:** thank you, results, photos, finisher card, and the three-question survey.
- [ ] **RR14:** add the "Your race photos" link in the participant details (`year=` this year).

### A week after
- [ ] Read the survey answers. Put next year's fixes in `needsReview` in the event file, and save the best quote for next year's page.
- [ ] Add next year's date as soon as you know it. A "save the date" keeps the event in the "Coming up" list.

---

## Standard key dates

Use the same labels every year, so runners learn them:

| Key date | Label |
|---|---|
| Shirt deadline | Last day for a guaranteed race shirt |
| Price change | Last day for early {{race}} prices |
| Transfer deadline | Last day to transfer your entry |
| Weather call (if any) | Plan A or B announced by {{time}} |

Leave out dates that don't apply. Race day is added automatically on `/live/`.

---

## The four emails

Templates with the real wording: `docs/emails/resolution-run-2027.md`. Copy that file for each race, change the facts, and delete what doesn't apply.

| # | When | What |
|---|---|---|
| 1 | ~3 weeks out | Shirt deadline, price change, what's new, the beneficiary |
| 2 | ~5 days out | Know before you go |
| 3 | Weather-call day | Plan A or B (only for events with a backup plan) |
| 4 | Day after (once photos are tagged) | Thank you, results, photos, survey |

---

## Race day

*To be written with the race-day operations plan: check-in, the results kiosk, the selfie screen, announcer names, and the finish-line QR code.*
