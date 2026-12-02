import json
import os

import boto3
from boto3.dynamodb.conditions import Attr

# Face matching, step 1: queue every photo of one race that has a bib, so the worker can look for the
# same face in that race's photos that have no bib.
# Run with {"target_event_id": "420621"} (npm run photos -- ... --match-faces does this after an upload).

sqs = boto3.client('sqs')
dynamodb = boto3.resource('dynamodb')
table = dynamodb.Table('ArdorPhotoIndex')

QUEUE_URL = 'https://sqs.us-west-2.amazonaws.com/183180554650/ArdorPropagationQueue'
NO_FACE_LOCATIONS = {'kids-run'}   # never face-matched (same rule as BibTagger)


def lambda_handler(event, context):
    target_event_id = str(event.get('target_event_id') or os.environ.get('CURRENT_EVENT_ID') or '').strip()
    if not target_event_id:
        return {'statusCode': 400, 'body': json.dumps('target_event_id is required')}
    print(f"Dispatching face-match tasks for event {target_event_id}")

    # Read the WHOLE index for this race: a scan returns at most 1 MB per call, so keep going.
    rows = []
    scan = {'FilterExpression': Attr('EventID').eq(target_event_id)}
    while True:
        response = table.scan(**scan)
        rows.extend(response.get('Items', []))
        if 'LastEvaluatedKey' not in response:
            break
        scan['ExclusiveStartKey'] = response['LastEvaluatedKey']

    bibs_per_photo = {}
    for row in rows:
        if row['BibNumber'] != '0':
            bibs_per_photo.setdefault(row['PhotoKey'], []).append(row)

    # Anchors: photos with exactly ONE bib, read from the photo or tagged by hand.
    # Skipped: photos with several bibs (which face goes with which bib is unclear),
    # tags that came from face matching themselves (no chains of guesses), and Kids Run.
    sent = skipped = 0
    batch = []
    for photo_key, tags in bibs_per_photo.items():
        tag = tags[0]
        if len(tags) != 1 or tag.get('Source') == 'face' or str(tag.get('Location', '')).lower() in NO_FACE_LOCATIONS:
            skipped += 1
            continue
        batch.append({
            'Id': str(len(batch)),
            'MessageBody': json.dumps({'photo_key': photo_key, 'bib': tag['BibNumber'], 'event_id': target_event_id}),
        })
        if len(batch) == 10:
            sqs.send_message_batch(QueueUrl=QUEUE_URL, Entries=batch)
            sent += len(batch)
            batch = []
    if batch:
        sqs.send_message_batch(QueueUrl=QUEUE_URL, Entries=batch)
        sent += len(batch)

    msg = f"Event {target_event_id}: {len(rows)} index rows, sent {sent} photos to match, skipped {skipped}."
    print(msg)
    return {'statusCode': 200, 'body': json.dumps(msg)}
