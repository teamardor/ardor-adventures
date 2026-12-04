# Live start lists (AWS, us-west-2)

`ArdorStartList` (Lambda, Python 3.13) reads each race in `ArdorStartList/sources.json` from the RunSignup API every
5 minutes and writes `data/live/<slug>/start-list.json` to both site buckets (`ardoradventures-site`, `ardoradventures-staging`).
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

## Deploy
```
cd aws/start-list/ArdorStartList
python -m zipfile -c ../startlist.zip lambda_function.py sources.json
aws lambda update-function-code --region us-west-2 --function-name ArdorStartList --zip-file fileb://../startlist.zip
```
Test without writing anything: invoke with the event `{"dry": true}` and read the log.
