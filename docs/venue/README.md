# Venue playbook

How an Ardor race site looks and flows, from the parking lot to the finish. One kit for every event: wayfinding signs carry no dates and no event names. Per-event pieces are the site plan and, later, a hero backdrop.

## The rules

1. **Physical colors are Ardor blue and orange**, matching the flags and barricade banners we own. Blue `#2F6DB5`, orange `#F39A3D`, dark text `#14284B`. Give the printer a physical sample (a banner) to match.
2. **Race colors mark races only:** Half `#1f4e9c`, 10K `#c8102e`, 5K `#0a7f3f`. They're used on the bib bins, corral signs, tablets and LED slides. Services (check-in, bags, warming tent) are never race colored.
3. **Signs go high and say one word.** Flags and tent headers are read from the parking lot. Details go on A-frames at the tent.
4. **One QR code:** `ardoradventures.com/live/` (schedule, find a runner, results, photos).
5. **Personal first.** The tech does the typing, so volunteers can greet people, and hand medals over by name (it's on the bib label).

## Resolution Run, Plan A: South Beach State Park

![Plan A site plan](resolution-run-plan-a.png)

`resolution-run-plan-a.svg` is a schematic, not to scale. The tent row sits by the restrooms, around 44.60149, -124.06515.

| Where | What |
|---|---|
| Overflow lot | S1 "Runners →" at its exit. A blue flag where the path meets the road. Walk about 4 min. |
| Main lot south end | S2 map board. |
| Main lot | Orange and blue flags about 30 ft apart, leading to the tents. **START** at the north end. **Trailer** in front of the restrooms (power for hub, printers, LED). |
| Tent row | **Check-in → Results** (10×20, facing the lot, S3 queue sign at the line). **Registration** (10×10, orange header, its own line). **Bag drop** (10×10). |
| Grass by the beach path | **Warming tent** with changing rooms. Results screen faces the finish path. |
| Beach | Finish chute on **sand** (barricades with sandbags). Ground LED with names before the finish. Plunge at the water. |

**Plan B (South Beach Marina, asphalt):** same kit. Barricades need ballast, not stakes. Site plan still to draw.

## Tents (owned: 4 × 10×20, 4 × 10×10)

| Tent | Size | Header |
|---|---|---|
| Check-in, then Results | 10×20 | CHECK-IN, swapped for RESULTS when the tablets switch |
| Warming tent | 10×20 (×2 if needed), sidewalls | WARMING TENT (orange) |
| Registration (walk-ups) | 10×10 | REGISTRATION (orange) |
| Bag drop | 10×10 | BAG DROP |
| Timing / spare | 10×10 | none |

Wind on the coast: **40 lb per leg** on every tent. Water or sand weights, plus stakes on grass.

## Print files

`node docs/venue/make-signs.js` writes these to `signs/`: an SVG at print size, and a PNG preview.

| File | Size | Material |
|---|---|---|
| `header-check-in`, `header-results` | 10 ft × 2 ft | 13 oz vinyl, hemmed, grommets every 2 ft, bungees |
| `header-registration`, `header-bags`, `header-warming` | 10 ft × 2 ft | same |
| `s3-check-in-queue` | 24 × 36 in | 4 mm coroplast in an A-frame |
| `s1-runners-right`, `s1-runners-left` | 24 × 18 in | coroplast on an H-stake |

**Before printing:** the logo in these files is a 509 px PNG, fine for previews but too small for a 10 ft banner. Ask whoever printed the barricade banners for the **vector logo** (AI, EPS, SVG or PDF), and I'll swap it in. The printer gets PDFs with the fonts outlined.

## Order list

| # | Item | Qty | For | Order by |
|---|---|---|---|---|
| 1 | Tent headers (files above) | 5 | Resolution Run | Dec 10 |
| 2 | Coroplast: S3 queue sign + A-frame, 2× S1 arrows, S2 map board 36×24 | 4 | Resolution Run | Dec 21 (with bibs) |
| 3 | Bib bin signs in race colors (HALF, 10K, 5K), 11×8.5 coroplast | 3 | Resolution Run | Dec 21 |
| 4 | **Word feather flags**, 15 ft, blue/orange to match: CHECK-IN, RESULTS, REGISTRATION, BAG DROP, WARMING TENT, START, FINISH. Ground spike (sand, grass) and cross base + water bag (asphalt) for each. Replace the generic yellow ones. | 7 | Resolution Run if in time, else Shamrock | Dec 10 |
| 5 | **Printed hi-vis vests**: ARDOR CREW on the back, "Ask me" on the front | 20 | Resolution Run if in time | Dec 10 |
| 6 | **Barricades** to replace the PVC: aluminum or steel bike-rack style with flat feet (work on sand and asphalt). About 26 panels × 7.5 ft covers your 200 ft of banners. Sandbags. Check trailer weight. | ~26 | ASAP | now |
| 7 | **Barricade scrims**: reprint the chute banners one per panel, mixing brand, sponsors and "Almost there!" near the finish | ~26 | Shamrock | Feb |
| 8 | **Heavy-duty tents** (commercial aluminum frame), logo-only printed valances, so the job words stay on swappable headers | 2–4 | Shamrock | Jan |

## Still open
- Plan B site plan (marina layout and where the trailer parks).
- Vector logo from the banner printer.
- Does Marathon Printing do large format (vinyl, flags), or do we need a second vendor?
