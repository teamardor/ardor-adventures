# Ardor photo service (AWS, us-west-2)

| Function | Trigger | Job |
|---|---|---|
| `BibTagger` | S3 upload to `ardor-photos` | Reads bibs (Rekognition text) and saves rows to DynamoDB `ArdorPhotoIndex`; indexes faces for selfie search, **except** Kids-Run photos and faces estimated under 16 |
| `PhotoSearcher` | `GET /photos?bib=` or `?location=` + `&event=` | Bib search and browse-by-location, one entry per photo |
| `SelfieSearcher` | `POST /selfie {image, event, consent: true}` | Face search within one race; the selfie is never stored |
| `Ardor-Face-Cleanup` | Every day at 3:00 AM Pacific (EventBridge Scheduler `Ardor-Face-Cleanup-Daily`) | Deletes each race's face prints **two months after its photos were first uploaded** (dates in DynamoDB `ArdorFaceExpiry`). Photos and all bib tags stay; only face search stops. `{"dry_run": true}` reports without deleting. |
| `Ardor-Identity-Propagator` / `-Worker` | `npm run photos -- ... --match-faces` / SQS | Tags photos with no bib by face, from photos of the same race with exactly one bib (read or hand-tagged); saved as `Source = face` with the match score |

Upload path: `<event-slug>-<raceresultEventId>/<year>/<Location>/<file>.jpg`, e.g. `turkey-trot-420621/2026/Kids-Run/IMG_001.jpg`.
Locations in use: `Pre-Race`, `Start-Line`, `On-Course`, `Finish-Line`, `Post-Race`, `Costume`, `Champs`, `Kids-Run`.
File names: `<event>-<year>-<photographer>-<frame>.jpg`, e.g. `turkey-trot-2026-trishna-0145.jpg` (Turkey Trot 2026's On-Course photos kept their original `IMG_….JPG` names).

## Adding photos (`npm run photos`)
Put the photos in one folder per spot (`Finish-Line`, `Kids-Run`, ...), **with no logo on them**, then:

```
npm run photos -- "D:\Photos\Turkey Trot 2026" --event turkey-trot --year 2026            # make copies, check them
npm run photos -- "D:\Photos\Turkey Trot 2026" --event turkey-trot --year 2026 --upload   # upload
npm run photos -- --event shamrock-run --year 2026 --from-s3 --upload                       # photos already in S3
```

| Copy | Size | Watermark | Bucket |
|---|---|---|---|
| original | up to 3000px | none (bib tagging reads it) | `ardor-photos/<slug>-<id>/<year>/<Spot>/` |
| web | 2048px | Ardor logo + "EVENT YEAR", bottom right | `ardor-photos-web/web/<same path>` |
| thumb | 640px | none | `ardor-photos-web/thumb/<same path>` |

The search returns all three links; the page shows the thumbnail in the grid and the web copy in the viewer, and falls back to the original for photos that have no copies yet.
`<id>` is the year's RACE|RESULT event id; years before RACE|RESULT use `<slug without dashes><year>`, e.g. `turkey-trot-turkeytrot2018/2018/...`.
To make a year searchable on the site, give it `"photos": { "provider": "ardor" }` in `data/events/<slug>.json`; the photos page then shows a button for each year.

### One-time setup for the web copies (done 2026-12-01)
1. Created the bucket `ardor-photos-web` (us-west-2) with public read for `web/*` and `thumb/*` only, and no upload trigger (so the tagger never sees these copies).
2. Deployed the updated `PhotoSearcher` and `SelfieSearcher` (they add `web` and `thumb` links), after publishing rollback versions.

## Tagging by hand (`npm run review`)
```
npm run review -- --event turkey-trot --year 2026
```
This opens a page on this computer only (http://127.0.0.1:8097) that reads and writes `ArdorPhotoIndex` with your AWS sign-in. It has three views:
- **No bib**: type the bib(s) you can see, or choose "No bib visible" to set the photo aside.
- **Check these**: photos tagged with a number that isn't a runner's bib.
- **All photos**: filter by bib or name to fix a runner's photos.

Hand tags are saved with `Source = manual`. BibTagger keeps them when a photo is uploaded again; the face worker only replaces "no bib" rows.
Run face matching first (`--match-faces` on the upload, or `npm run photos -- --event <slug> --year <year> --match-faces` on its own), then review what's left. In **All photos**, tick "face matches only" to spot-check them: they have a purple FACE label, and hovering shows the match score.

## Face search
Turn it on per race year in `data/events/<slug>.json` with `"faceSearch": true` and `"faceSearchUntil"` set to the day before the cleanup date:
first upload date + 2 months - 1 day (Turkey Trot 2026: uploaded Dec 1, so `"2027-01-31"`). The page hides face search after that date by itself.
Face matching for tagging (`--match-faces`) also needs the face prints, so do it within the two months.
Small or distant faces aren't stored (Rekognition's quality filter): about 9 in 10 Turkey Trot photos have at least one searchable face.

## Deploying
Code here is what runs in Lambda. Before changing a function, publish its current code as a version (rollback point), then upload:

```
aws lambda publish-version --function-name <name> --region us-west-2 --description "rollback point"
```

Rollback points made so far: PhotoSearcher v1, SelfieSearcher v1, BibTagger v1 (all the code before the 2026-11-30 fixes).
PhotoSearcher v2 and SelfieSearcher v2: the code before the web/thumb links (2026-12-01).
BibTagger v2: the code before it kept hand tags (2026-12-01).
Ardor-Identity-Propagator v1 and Ardor-Identity-Worker v1: the code before the face-matching fixes (2026-12-01). The worker's timeout went from 3 s to 120 s at the same time.
