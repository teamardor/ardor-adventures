# Post-race surveys

The 2027 goal: really understand what matters to our runners. Every race gets the same short survey the day after, so answers compare across events and years. Once a year the results feed a "what runners value" review.

## What runners see

`/events/<slug>/survey/`: one page, about two minutes, anonymous. Not in the menu or search engines; it's linked from the day-after email.

**Core questions (every event, from `data/surveys.json`).** Keep the wording steady: a changed question can't be compared with last year's.

1. How likely are you to recommend {event} to a friend? (0–10, the only required one)
2. What did you do? (the year's races, plus event extras such as "Just the plunge")
3. What's the main reason you came? (one pick)
4. How did you first hear about this race? (one pick)
5. What's one thing we should never change?
6. What's one thing we should change or add?

Plus 1–2 questions of the event's own, and an optional email for anyone who wants a reply.

## Adding the survey to an event

In the event file, inside the year:

```json
"survey": {
  "closes": "2027-01-10",
  "raceOptions":   [{ "id": "plunge-only", "label": "Just the Otter Plunge" }],
  "reasonOptions": [{ "id": "plunge", "label": "The Otter Plunge" }],
  "heardOptions":  [],
  "questions": [
    { "id": "plunge", "type": "choice", "label": "The Otter Plunge: how did it go?",
      "options": [{ "id": "loved", "label": "I plunged and loved it" }] }
  ]
}
```

- `opens` defaults to race day, `closes` to 8 days later. Question types: `choice`, `text`, `scale`.
- Option `id`s are what gets stored. Keep them stable; change labels freely.
- Then add the survey to the `SURVEYS` setting of the AWS function (see `aws/survey/README.md`), or production answers are refused.
- `npm run check`, then try it on 127.0.0.1 or staging: answers from there are saved as tests and left out of the report.

## Sending

| When | What | How |
|---|---|---|
| Day after the race, 9 AM | "2 minutes, how did we do?" from the race director | RunSignup: email participants (schedule it) |
| 3 days later | One short reminder to everyone ("if you already answered, thank you") | RunSignup |
| 8 days after the race | Survey closes by itself | |

Link with UTM tags: `https://ardoradventures.com/events/<slug>/survey/?utm_source=runsignup&utm_medium=email&utm_campaign=<slug>-<year>-survey`. No prize: we don't promise extras, and a personal ask works at our size. The page works only after production has been published with the survey in it.

## Results

```
npm run survey -- resolution-run 2027 --invited 412
```

`--invited` is the number of people emailed (from RunSignup), for the response rate. The script reads the answers with your AWS login and writes into `docs/marketing/surveys/` (git-ignored, never committed):

- `<slug>-<year>.md`: response rate, recommend score (NPS) overall and by distance, every choice question as a table, all comments, and anyone who asked for a reply.
- `<slug>-<year>.csv`: raw answers.
- `core-metrics.csv`: one row per survey (responses, NPS, top reason, top source), the cross-event view for the yearly review.

Within a week of closing, Claude fills in "What I take from it" (themes, surprises, three things to do) and you reply to anyone who asked. Answers and emails stay private: quote comments only without anything that identifies someone.

**NPS** = % who score 9–10 minus % who score 0–6. It runs from -100 to +100; the trend from year to year, and between our own events, matters more than the number itself.

## Analytics

GA4 gets `survey_start` and `survey_submit` with `event_slug` only, never answers.
