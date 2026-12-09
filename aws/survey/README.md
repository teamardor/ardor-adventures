# Post-race survey (AWS, us-west-2)

`ArdorSurvey` (Lambda, Python 3.13) behind `POST /survey` on the HTTP API `u6vbjhwx96` (same API as the contact form and photo search). It saves each response, anonymously, to the DynamoDB table `ArdorSurveyResponses`. How the whole survey program works: [docs/surveys.md](../../docs/surveys.md).

| Setting | Value |
|---|---|
| Role | `ArdorSurveyRole` (PutItem on `ArdorSurveyResponses` + its own logs only; it cannot read answers back) |
| Table | `ArdorSurveyResponses`, on-demand, point-in-time recovery on. Keys: `survey` (e.g. `resolution-run-2027`) + `id` (time#random) |
| `SURVEYS` | JSON of open surveys and their windows, e.g. `{"resolution-run-2027":{"opens":"2027-01-02","closes":"2027-01-10"}}` |
| `ALLOWED_ORIGINS` | https://ardoradventures.com, https://www.ardoradventures.com, https://staging.ardoradventures.com, http://127.0.0.1:8080 |
| `LIVE_ORIGINS` | https://ardoradventures.com, https://www.ardoradventures.com (answers from any other allowed site are saved with `test: true`) |

Stored per response: the answers (option ids, 0–10 score, short texts up to 1,000 characters), `test`, and an email only when the runner typed one to get a reply. No IP address, browser or name.

Spam protection: hidden trap field, at least 5 s on the page, size limits, allowed websites only, production answers only inside the survey window.

## Each new event

Add its survey to `SURVEYS` (keep the old ones; an entry past its `closes` date simply refuses answers):

```
aws lambda get-function-configuration --function-name ArdorSurvey --region us-west-2 --query Environment > env.json
# edit env.json: add "super-el-nino-2027":{"opens":"2027-01-30","closes":"2027-02-07"} inside SURVEYS
aws lambda update-function-configuration --function-name ArdorSurvey --environment file://env.json --region us-west-2
```

## Deploy code changes

Publish a version first (rollback point), then:

```
aws lambda update-function-code --function-name ArdorSurvey --zip-file fileb://survey.zip --region us-west-2
```

## Rollback / removal

Everything here was added on 2026-12-09 without changing anything that existed. API snapshots from before are in `.secrets/rollback/`. To remove: delete the `POST /survey` route and its integration from the API, then the function, the role and (after exporting the answers) the table.
