# Live start lists (AWS, us-west-2)

`ArdorStartList` (Lambda, Python 3.13) reads each race in `ArdorStartList/sources.json` every 5 minutes, from the
RunSignup API or, for races registered elsewhere, from a RACE|RESULT Simple API list (`"source": "raceresult"`),  and writes `data/live/<slug>/start-list.json` to both site buckets (`ardoradventures-site`, `ardoradventures-staging`).
The start list page (`src/events/_types/start-list.html` + `src/js/start-list.js`) and the momentum line on the event
overview read that file. If it's missing, the page shows the RACE|RESULT list instead.

| Piece | Value |
|---|---|
| Schedule | EventBridge rule `ArdorStartListEvery5Min`, `rate(5 minutes)` |
| Role | `ArdorStartListRole`: read `/ardor/runsignup/*` parameters, write `data/live/*` in the two buckets, its own logs |
| Secrets | SSM SecureString: `/ardor/runsignup/api-reg`, `/ardor/runsignup/api-reg-secret` (API caller registration), `/ardor/runsignup/race-<raceId>-key` and `-secret` (each race's own key) |
| Logs | `/aws/lambda/ArdorStartList`, kept 30 days |
| API host | `https://api.runsignup.com` (required from Jan 1, 2027) |
| Cost | pennies a month |

**Public fields only:** first and last name (under 18: last initial), city, state, distance and team, plus totals.
No ages, birthdays, emails, phones or street addresses leave the function.

**Small lists stay private:** below `minShown` sign-ups (default 25; set it in `sources.json` to match the event file's `minShown`)
the file holds only the total, no names or details, until a week before the race.

**After a race** the function stops updating that race's list (the day after its date) and leaves the last file in place.

## Add a race
1. RunSignup race dashboard → Race → **Secure Access/Info Sharing** → API Keys: copy the race API key and secret.
2. Store them (Git Bash needs `MSYS_NO_PATHCONV=1` so the `/ardor/...` names aren't rewritten):
   ```
   MSYS_NO_PATHCONV=1 aws ssm put-parameter --region us-west-2 --type SecureString --name /ardor/runsignup/race-<raceId>-key --value <key>
   MSYS_NO_PATHCONV=1 aws ssm put-parameter --region us-west-2 --type SecureString --name /ardor/runsignup/race-<raceId>-secret --value <secret>
   ```
3. Add the race to `sources.json` (slug as on the site, race date, last year's date, and a `match` word for each distance's RunSignup event name), then deploy.
4. Each new year: update `date` and `lastYearDate`.

A one-distance timed loop race (Super El Niño: `course.lapHours` and `lapMilestones`) gets its own version of the page:
what the laps add up to instead of distances, and no Race column. Set `registration.liveStartList: "runsignup"` so the page
is built before the race has a RACE|RESULT event, and `minShown` in the event file for a small field (default 25).

## RACE|RESULT source (UltraSignup races)
UltraSignup has no API: registrations are imported into RR14 with `raceday/ultrasignup/import.js`, and the start list reads
the event's Simple API list (fields Bib, FirstName, Lastname, City, State, Race, Gender, Age, Club, Created). Store its key as
`/ardor/raceresult/<eventId>`, add the race with `"source": "raceresult"`, `"rrEvent"` and `"keyParam"`, and set
`registration.liveStartList: "raceresult"` in the event's data file so the page uses it. "Last 7 days" counts by the date
each runner was entered in RR14. Perpetua Fat Ass 2027 (420625) works this way.

## Deploy
```
cd aws/start-list/ArdorStartList
python -m zipfile -c ../startlist.zip lambda_function.py sources.json
aws lambda update-function-code --region us-west-2 --function-name ArdorStartList --zip-file fileb://../startlist.zip
```
Test without writing anything: invoke with the event `{"dry": true}` and read the log.
