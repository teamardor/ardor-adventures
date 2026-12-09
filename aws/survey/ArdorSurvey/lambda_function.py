import json
import os
import re
import secrets
import time
from datetime import datetime, timezone, timedelta

import boto3

# Post-race survey for ardoradventures.com (API Gateway: POST /survey).
# Stores one anonymous response per submit in DynamoDB. No IP address, no browser details.
# The optional email (only for people who want a reply) is stored, never sent anywhere.
#
# Environment variables:
#   TABLE            DynamoDB table, e.g. ArdorSurveyResponses (partition key "survey", sort key "id")
#   SURVEYS          JSON: {"resolution-run-2027": {"opens": "2027-01-02", "closes": "2027-01-10"}}
#                    Production answers are accepted only inside that window (Oregon dates, inclusive).
#   ALLOWED_ORIGINS  comma-separated, e.g. "https://www.ardoradventures.com,https://staging.ardoradventures.com,http://127.0.0.1:8080"
#   LIVE_ORIGINS     origins whose answers count (production); answers from any other allowed origin are stored as tests

table = boto3.resource('dynamodb').Table(os.environ.get('TABLE', 'ArdorSurveyResponses'))
EMAIL = re.compile(r'^[^@\s]{1,64}@[^@\s]{1,255}\.[A-Za-z]{2,}$')
KEY = re.compile(r'^[a-z][a-z0-9_]{0,31}$')
SURVEY_ID = re.compile(r'^[a-z0-9-]{3,80}$')
MIN_SECONDS = 5          # surveys sent faster than this are bots
MAX_ANSWERS = 20
MAX_TEXT = 1000


def oregon_today():
    # Pacific time without tz data: PDT (UTC-7) from the 2nd Sunday of March to the 1st Sunday of November
    now = datetime.now(timezone.utc)
    y = now.year
    mar = datetime(y, 3, 8, 10, tzinfo=timezone.utc)
    mar += timedelta(days=(6 - mar.weekday()) % 7)
    nov = datetime(y, 11, 1, 9, tzinfo=timezone.utc)
    nov += timedelta(days=(6 - nov.weekday()) % 7)
    offset = -7 if mar <= now < nov else -8
    return (now + timedelta(hours=offset)).strftime('%Y-%m-%d')


def lambda_handler(event, context):
    origin = (event.get('headers') or {}).get('origin', '')
    allowed = [o.strip() for o in os.environ.get('ALLOWED_ORIGINS', '').split(',') if o.strip()]
    live = [o.strip() for o in os.environ.get('LIVE_ORIGINS', '').split(',') if o.strip()]
    cors_origin = origin if origin in allowed else (allowed[0] if allowed else '*')
    method = ((event.get('requestContext') or {}).get('http') or {}).get('method', 'POST')
    if method == 'OPTIONS':
        return respond(204, None, cors_origin)
    if allowed and origin not in allowed:
        return respond(403, {'error': 'Not allowed'}, cors_origin)

    try:
        body = json.loads(event.get('body') or '{}')
    except (TypeError, ValueError):
        return respond(400, {'error': 'Invalid request'}, cors_origin)
    if not isinstance(body, dict):
        return respond(400, {'error': 'Invalid request'}, cors_origin)

    # Bots: hidden field filled in, or sent too fast. Pretend it worked.
    started = body.get('started')
    if body.get('website') or not isinstance(started, (int, float)) or time.time() * 1000 - started < MIN_SECONDS * 1000:
        return respond(200, {'ok': True}, cors_origin)

    survey = str(body.get('survey') or '')
    try:
        surveys = json.loads(os.environ.get('SURVEYS') or '{}')
    except ValueError:
        surveys = {}
    if not SURVEY_ID.match(survey) or survey not in surveys:
        return respond(400, {'error': 'This survey is not open.'}, cors_origin)

    is_test = origin not in live
    if not is_test:
        win = surveys[survey]
        today = oregon_today()
        if win.get('opens') and today < win['opens']:
            return respond(400, {'error': 'This survey opens after the race.'}, cors_origin)
        if win.get('closes') and today > win['closes']:
            return respond(400, {'error': 'This survey has closed. Thank you!'}, cors_origin)

    answers = body.get('answers')
    if not isinstance(answers, dict) or not answers or len(answers) > MAX_ANSWERS:
        return respond(400, {'error': 'Please answer at least one question.'}, cors_origin)
    clean = {}
    for k, v in answers.items():
        if not KEY.match(str(k)):
            return respond(400, {'error': 'Invalid request'}, cors_origin)
        if isinstance(v, bool):
            return respond(400, {'error': 'Invalid request'}, cors_origin)
        if isinstance(v, int) and 0 <= v <= 10:
            clean[k] = v
        elif isinstance(v, str) and v.strip():
            clean[k] = v.strip()[:MAX_TEXT]
        else:
            return respond(400, {'error': 'Invalid request'}, cors_origin)

    item = {
        'survey': survey,
        'id': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ') + '#' + secrets.token_hex(4),
        'answers': clean,
        'test': is_test,
    }
    email = str(body.get('email') or '').strip()[:200]
    if email:
        if not EMAIL.match(email):
            return respond(400, {'error': "That email address doesn't look right. Fix it or leave it blank."}, cors_origin)
        item['email'] = email

    try:
        table.put_item(Item=item)
    except Exception as e:  # noqa: BLE001
        print('put_item failed:', repr(e))
        return respond(502, {'error': 'Your answers could not be saved. Please try again in a few minutes.'}, cors_origin)
    return respond(200, {'ok': True}, cors_origin)


def respond(code, body, origin):
    headers = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'content-type',
        'Vary': 'Origin',
    }
    if body is None:
        return {'statusCode': code, 'headers': headers}
    headers['Content-Type'] = 'application/json'
    return {'statusCode': code, 'headers': headers, 'body': json.dumps(body)}
