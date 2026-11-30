import json
import os
import re
import time
import boto3

# Contact form for ardoradventures.com (API Gateway: POST /contact).
# Sends the message to the Ardor inbox through Amazon SES. The inbox address lives only here
# (environment variable CONTACT_TO), never in the website, so it can't be scraped.
#
# Environment variables:
#   CONTACT_TO    inbox that receives messages (e.g. the info@ address)
#   CONTACT_FROM  verified SES sender, e.g. "Ardor Adventures website <no-reply@ardoradventures.com>"
#   ALLOWED_ORIGINS  comma-separated, e.g. "https://ardoradventures.com,https://www.ardoradventures.com,http://127.0.0.1:8080"

ses = boto3.client('sesv2', region_name=os.environ.get('SES_REGION', 'us-west-2'))
TOPICS = {
    'race': 'Race question', 'registration': 'Registration', 'volunteer': 'Volunteering',
    'sponsor': 'Sponsorship', 'photos': 'Photos', 'results': 'Results & timing', 'other': 'Other',
}
EMAIL = re.compile(r'^[^@\s]{1,64}@[^@\s]{1,255}\.[A-Za-z]{2,}$')
MIN_SECONDS = 3          # forms filled faster than this are bots
MAX_MESSAGE = 5000


def lambda_handler(event, context):
    origin = (event.get('headers') or {}).get('origin', '')
    allowed = [o.strip() for o in os.environ.get('ALLOWED_ORIGINS', '').split(',') if o.strip()]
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

    # Spam traps: a hidden field people never see, and a minimum time on the page
    if body.get('website'):
        return respond(200, {'ok': True}, cors_origin)   # pretend success to bots
    try:
        started = int(body.get('started') or 0) / 1000
    except (TypeError, ValueError):
        started = 0
    if not started or time.time() - started < MIN_SECONDS:
        return respond(400, {'error': 'Please take a moment and try again.'}, cors_origin)

    name = clean(body.get('name'), 100)
    email = clean(body.get('email'), 200)
    topic = body.get('topic') if body.get('topic') in TOPICS else 'other'
    event_name = clean(body.get('event'), 120)
    message = (body.get('message') or '').strip()[:MAX_MESSAGE]
    if not name or not EMAIL.match(email) or len(message) < 5:
        return respond(400, {'error': 'Please fill in your name, a valid email and a message.'}, cors_origin)

    subject = f"[Website] {TOPICS[topic]}{' - ' + event_name if event_name else ''} - {name}"
    text = f"From: {name} <{email}>\nTopic: {TOPICS[topic]}\n" + (f"Event: {event_name}\n" if event_name else '') + f"\n{message}\n"
    try:
        ses.send_email(
            FromEmailAddress=os.environ['CONTACT_FROM'],
            Destination={'ToAddresses': [os.environ['CONTACT_TO']]},
            ReplyToAddresses=[email],
            Content={'Simple': {'Subject': {'Data': subject[:200]}, 'Body': {'Text': {'Data': text}}}},
        )
    except Exception as e:
        print(f"Send failed: {type(e).__name__}")
        return respond(502, {'error': 'Your message could not be sent right now. Please try again later.'}, cors_origin)
    return respond(200, {'ok': True}, cors_origin)


def clean(value, limit):
    return re.sub(r'[\r\n\t]+', ' ', str(value or '')).strip()[:limit]


def respond(status, body, origin):
    return {
        'statusCode': status,
        'headers': {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Allow-Methods': 'OPTIONS,POST',
            'Content-Type': 'application/json',
            'Vary': 'Origin',
        },
        'body': json.dumps(body) if body is not None else '',
    }
