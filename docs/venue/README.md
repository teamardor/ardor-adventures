# Venue playbook

How an Ardor race site looks and flows, from the parking lot to the finish. One kit for every event: wayfinding signs carry no dates and no event names. Per-event pieces are the site plan and, later, a hero backdrop.

## The rules

1. **Outdoor colors come from the logo's Pantones, used for distance:**
   - **PANTONE 7685 C** blue (about `#1D4F91`) is the main field color on flags, barricade covers and tent headers. It stays strong under gray coastal skies, and white text on it reads from far away.
   - **PANTONE 144 C** orange (about `#ED8B00`) is the accent and the second flag color. Text on orange is blue, never white: white on orange is hard to read at a distance.
   - **PANTONE 549 C** teal (about `#5E9CAE`) is a third color for small areas only. It's soft and turns grayish on overcast days and in sun-faded fabric, so it shouldn't be the main color of anything big.
   - Hex values are screen approximations. The printer matches the **Pantone numbers**, and we ask for a printed sample (strike-off) before the full run.
2. **Distance colors are the same at every event:** 5K green `#0a7f3f`, 10K red `#c8102e`, Half purple `#6B3FA0` (not blue, so it never looks like a brand sign). They're used on the bib bins, corral signs, tablets and LED slides. Add new distances in `make-signs.js`. Services (check-in, bags, warming tent) never use a distance color.
3. **Signs go high and say one word.** Flags and tent headers are read from the parking lot. Details go on A-frames at the tent.
4. **One QR code:** `ardoradventures.com/live/` (schedule, find a runner, results, photos).
5. **Personal first.** The tech does the typing, so volunteers can greet people, and hand medals over by name (it's on the bib label).

## Resolution Run, Plan A: South Beach State Park

![Plan A site plan](resolution-run-plan-a.png)

`resolution-run-plan-a.svg` is a schematic, not to scale. Runners come back from the north and pass the restrooms on their way down the beach path, so **everything for people stays south of the restrooms and the path**. The north side is runners only.
The trailer stays in the lot in front of the restrooms.

| Where | What |
|---|---|
| Overflow lot (lot, driving and walking routes: `south-beach-overflow.gpx`) | S1 "Runners →" at its exit. A blue flag where the path meets the road. Walk about 4 min. |
| Main lot south end | S2 map board. |
| Main lot | Orange and blue flags about 30 ft apart, leading to the tents. **START** at the north end; courses go north. **Trailer** in front of the restrooms (timing, hub, power). |
| North of the restrooms | **Runners only.** The way back from the north to the beach path. No tents, no spectators. |
| South of the restrooms | **Check-in → Results** (10×20, facing the lot, S3 queue sign at the line). **Registration** (10×10, its own line) and **Bag drop** (10×10) behind it. **Warming tent** near the beach path. **LED** facing the path: announcements, then results. |
| Beach | Finish chute on **sand** (barricades with sandbags). Spectators on the south side. Ground LED with names before the finish. Plunge at the water. |

**Plan B (South Beach Marina, asphalt):** same kit. Barricades need ballast, not stakes. Site plan still to draw.

## Tents (owned: 4 × 10×20, 4 × 10×10)

| Tent | Size | Header |
|---|---|---|
| Check-in, then Results | 10×20 | CHECK-IN, swapped for RESULTS when the tablets switch |
| Warming tent | 10×20 (×2 if needed), sidewalls | WARMING TENT (orange) |
| Registration (walk-ups) | 10×10 | REGISTRATION (orange), plus the S4 "Skip the line" QR sign in front |
| Bag drop | 10×10 | BAG DROP |
| Timing / spare | 10×10 | none |

Wind on the coast: **40 lb per leg** on every tent. Water or sand weights, plus stakes on grass.

## Print files

`node docs/venue/make-signs.js` writes each sign three ways:
- **`print/*.pdf`: send these to the printer.** Full size, vector, logo and fonts embedded.
- `signs/*.svg`: editable source at print size.
- `signs/*.png`: previews.

| File | Size | Material |
|---|---|---|
| `header-check-in`, `header-results` | 10 ft × 2 ft | 13 oz vinyl, hemmed, grommets every 2 ft, bungees |
| `header-registration`, `header-bags`, `header-warming` | 10 ft × 2 ft | same |
| `s3-check-in-queue` | 24 × 36 in | 4 mm coroplast in an A-frame. Generic: works at every event |
| `s4-registration-qr` | 24 × 36 in | 4 mm coroplast in an A-frame at the registration tent: "Skip the line, register on your phone". The QR opens /live/, which shows **Register now** on race morning until online registration closes. **Take it down when online closes** (7:00 AM at the Resolution Run): after that the tent is the only way in. Scan the preview with a phone before ordering. |
| `bin-5k`, `bin-10k`, `bin-half` | 11 × 8.5 in | coroplast, one per bib pile |
| `s1-runners-right`, `s1-runners-left` | 24 × 18 in | coroplast on an H-stake |

**Logo:** vector, from the original Illustrator EPS files. `docs/brand/eps2svg.py` converts them, and `docs/brand/logo/` holds the versions in Pantone colors:
- `wordmark-white.svg`, `wordmark-blue.svg` (7685) and `wordmark-orange.svg` (144);
- `badge.svg` and `badge-outline.svg` (the full-color circle logo).

When ordering, ask the printer to match **PANTONE 7685 C** and **144 C**, and to send a printed sample first. If they want fonts outlined, they can do it in one step on their end. Otherwise ask and I'll outline them.

## Order list

| # | Item | Qty | For | Order by |
|---|---|---|---|---|
| 1 | Tent headers (files above) | 5 | Resolution Run | Dec 10 |
| 2 | Coroplast: S3 queue sign + A-frame, S4 registration QR sign + A-frame, 2× S1 arrows, S2 map board 36×24 | 5 | Resolution Run | Dec 21 (with bibs) |
| 3 | Bin signs (5K, 10K, HALF), files above | 3 | Resolution Run | Dec 21 |
| 4 | **Feather flags**, 15 ft, in 7685 blue and 144 orange. Word flags: CHECK-IN, RESULTS, REGISTRATION, BAG DROP, WARMING TENT, START, FINISH. Plus logo flags to replace the worn ones. Ground spike (sand, grass) and cross base + water bag (asphalt) for each. Retire the generic yellow ones. | 7 + replacements | Resolution Run if in time, else Shamrock | Dec 10 |
| 5 | **Printed hi-vis vests**: ARDOR CREW on the back, "Ask me" on the front | 20 | Resolution Run if in time | Dec 10 |
| 6 | **Barricades** to replace the PVC: **steel** bike-rack style, 7.5 ft, flat feet, hook-and-loop joints (e.g. SONCO LightGuard S-700 or heavy-duty S-500). Steel weight keeps them standing without sandbags in normal wind; keep sandbags in the trailer for storm days. Set up as a U, not straight lines. See **Finish chute** below. | 16 | ASAP | now |
| 7 | **Barricade covers** (replace the mesh banners): one per panel, **mesh that lets wind through** (not solid vinyl), 7685 blue field, mixing logo, sponsors and "Almost there!" on the panels nearest the line | 16 | Shamrock | Feb |
| 8 | **Heavy-duty tents** (commercial aluminum frame), logo-only printed valances, so the job words stay on swappable headers | 2–4 | Shamrock | Jan |

## Finish chute

16 panels of 7.5 ft:
- **Before the line: 6 per side (45 ft).** Long enough for the last push, photos and spectators along both sides.
- **After the line: 2 per side (15 ft).** Room to slow down and get a medal handed over by name, then out to the plunge or the warming tent.
- About 10–12 ft wide at the mats.

The announcer timing point (5000S) and the ground LED go **before the chute starts, about 100 ft out**. Runners see their name, then run into the chute. The LED stays out of the funnel and out of the finish photos.

## Still open
- Plan B site plan (marina layout and where the trailer parks).
- Vector logo from the banner printer.
- Does Marathon Printing do large format (vinyl, flags), or do we need a second vendor?
