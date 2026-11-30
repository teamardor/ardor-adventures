# Ardor photo service (AWS, us-west-2)

| Function | Trigger | Job |
|---|---|---|
| `BibTagger` | S3 upload to `ardor-photos` | Reads bibs (Rekognition text) and saves rows to DynamoDB `ArdorPhotoIndex`; indexes faces for selfie search, **except** Kids-Run photos and faces estimated under 16 |
| `PhotoSearcher` | `GET /photos?bib=` or `?location=` + `&event=` | Bib search and browse-by-location, one entry per photo |
| `SelfieSearcher` | `POST /selfie {image, event, consent: true}` | Face search within one race; the selfie is never stored |
| `Ardor-Identity-Propagator` / `-Worker` | Run by hand / SQS | Tags photos where the bib wasn't readable, using face matches with tagged photos |

Upload path: `<event-slug>-<raceresultEventId>/<year>/<Location>/<file>.jpg`, e.g. `turkey-trot-420621/2026/Kids-Run/IMG_001.jpg`.
Locations in use: `Pre-Race`, `Start-Line`, `On-Course`, `Finish-Line`, `Post-Race`, `Champs`, `Kids-Run`.

## Deploying
Code here is what runs in Lambda. Before changing a function, publish its current code as a version (rollback point), then upload:

```
aws lambda publish-version --function-name <name> --region us-west-2 --description "rollback point"
```

Rollback points made so far: PhotoSearcher v1, SelfieSearcher v1, BibTagger v1 (all the code before the 2026-11-30 fixes).

## Still to do
- One face collection per race, deleted ~60 days after it (face data currently never expires).
- Remove children's faces from older Run Love Run / Shamrock photos indexed before the fix.
- Thumbnails at upload, so galleries load fast on phones.
