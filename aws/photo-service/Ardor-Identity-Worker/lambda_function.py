import json
from decimal import Decimal

import boto3

# Face matching, step 2 (SQS, from Ardor-Identity-Propagator): for one photo with a known bib, find the
# same face in that race's photos that have no bib yet, and tag them with the bib.
# Tags made here are saved with Source = "face" (and the match score), so the photo review page can show
# them apart and they are never used as anchors themselves. Hand tags and read bibs are never changed:
# only "no bib" (0) rows are replaced.

rekognition = boto3.client('rekognition')
dynamodb = boto3.resource('dynamodb')
table = dynamodb.Table('ArdorPhotoIndex')

COLLECTION_ID = 'ardor-photo-collection'
THRESHOLD = 96
RETRY = ('ThrottlingException', 'ProvisionedThroughputExceededException', 'LimitExceededException')


def lambda_handler(event, context):
    for record in event['Records']:
        data = json.loads(record['body'])
        anchor_key = data['photo_key']
        bib = str(data['bib'])
        event_id = str(data['event_id'])
        race_folder = anchor_key.split('/', 1)[0] + '---'   # e.g. "turkey-trot-420621---"

        try:
            # Rekognition searches with the largest face in the anchor photo
            response = rekognition.search_faces_by_image(
                CollectionId=COLLECTION_ID,
                Image={'S3Object': {'Bucket': 'ardor-photos', 'Name': anchor_key}},
                FaceMatchThreshold=THRESHOLD,
                MaxFaces=100,
            )
        except Exception as e:
            if getattr(e, 'response', {}).get('Error', {}).get('Code') in RETRY:
                raise   # let SQS try this batch again later
            print(f"Worker error for {anchor_key}: {e}")   # e.g. no face in the anchor photo
            continue

        tagged = set()
        for match in response.get('FaceMatches', []):
            external_id = match['Face'].get('ExternalImageId') or ''
            if not external_id.startswith(race_folder):
                continue   # another race
            matched_key = external_id.replace('---', '/')
            if matched_key == anchor_key or matched_key in tagged:
                continue
            row = table.get_item(Key={'PhotoKey': matched_key, 'BibNumber': '0'}).get('Item')
            if not row or str(row.get('EventID')) != event_id:
                continue   # already has a bib (read, by hand or by face)
            table.put_item(Item={
                'PhotoKey': matched_key,
                'BibNumber': bib,
                'EventID': event_id,
                'Location': row.get('Location', ''),
                'Source': 'face',
                'Similarity': Decimal(str(round(match.get('Similarity', 0), 1))),
                'MatchedFrom': anchor_key,
            })
            table.delete_item(Key={'PhotoKey': matched_key, 'BibNumber': '0'})
            tagged.add(matched_key)
            print(f"Bib {bib} -> {matched_key} (face match {match.get('Similarity', 0):.1f}%)")

    return {'status': 'Batch processed'}
