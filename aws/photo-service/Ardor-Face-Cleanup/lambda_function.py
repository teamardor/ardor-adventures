import json
from datetime import date, datetime, timedelta, timezone

import boto3

# Automatic face-data cleanup: every race's face prints are deleted TWO MONTHS after its photos were first
# uploaded. Runs every day (EventBridge Scheduler "Ardor-Face-Cleanup-Daily"); nothing to remember.
#
# - The face index holds one face print per adult face, named after its photo path
#   (<race-folder>---<year>---<Spot>---<file>, e.g. turkey-trot-420621---2026---On-Course---IMG_1.JPG).
# - The first time a race shows up, its first upload date is read from S3 and its end date is saved in the
#   DynamoDB table ArdorFaceExpiry: end = first upload + 2 calendar months (uploaded Dec 1 -> deleted Feb 1,
#   so face search "ends January 31"). Photos added later don't move the date.
# - On or after the end date, that race's face prints are deleted (photos uploaded late are cleaned up the
#   next day too). Photos, bib tags, hand tags and face-match tags all stay: only face search stops.
#
# Manual input:
#   {"dry_run": true}                                   report what would happen, change nothing
#   {"race_folder": "turkey-trot-420621", "year": "2026", "now": true}   delete that race's faces today

rekognition = boto3.client('rekognition')
s3 = boto3.client('s3')
table = boto3.resource('dynamodb').Table('ArdorFaceExpiry')

COLLECTION_ID = 'ardor-photo-collection'
BUCKET = 'ardor-photos'
MONTHS = 2
try:
    from zoneinfo import ZoneInfo
    PACIFIC = ZoneInfo('America/Los_Angeles')
except Exception:   # no time zone data: Pacific standard time is close enough for a date
    PACIFIC = timezone(timedelta(hours=-8))


def add_months(d, months):
    m = d.month - 1 + months
    y, m = d.year + m // 12, m % 12 + 1
    days = [31, 29 if y % 4 == 0 and (y % 100 or y % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
    return date(y, m, min(d.day, days))


def first_upload(race_folder, year):
    first = None
    kwargs = {'Bucket': BUCKET, 'Prefix': f'{race_folder}/{year}/'}
    while True:
        page = s3.list_objects_v2(**kwargs)
        for obj in page.get('Contents', []):
            if obj['Size'] and (first is None or obj['LastModified'] < first):
                first = obj['LastModified']
        if not page.get('IsTruncated'):
            break
        kwargs['ContinuationToken'] = page['NextContinuationToken']
    return (first or datetime.now(timezone.utc)).astimezone(PACIFIC).date()


def lambda_handler(event, context):
    event = event or {}
    dry = bool(event.get('dry_run'))
    today = datetime.now(PACIFIC).date()
    force = (f"{event['race_folder']}---{event['year']}" if event.get('now') and event.get('race_folder') and event.get('year') else None)

    # every face print, grouped by race + year
    groups = {}
    kwargs = {'CollectionId': COLLECTION_ID, 'MaxResults': 4096}
    while True:
        page = rekognition.list_faces(**kwargs)
        for face in page.get('Faces', []):
            parts = [p for p in (face.get('ExternalImageId') or '').split('---') if p]   # early uploads had '//' in the path
            key = '---'.join(parts[:2]) if len(parts) >= 2 else '(unnamed)'
            groups.setdefault(key, []).append(face['FaceId'])
        if not page.get('NextToken'):
            break
        kwargs['NextToken'] = page['NextToken']

    report = []
    for key, face_ids in sorted(groups.items()):
        if key == '(unnamed)':
            report.append(f"{len(face_ids)} faces with no photo name: left alone")
            continue
        race_folder, year = key.split('---', 1)
        row = table.get_item(Key={'RaceYear': key}).get('Item')
        if not row:
            uploaded = first_upload(race_folder, year)
            ends = add_months(uploaded, MONTHS)
            row = {'RaceYear': key, 'FirstUpload': uploaded.isoformat(), 'DeleteOn': ends.isoformat()}
            if not dry:
                table.put_item(Item=row)
        due = force == key or today >= date.fromisoformat(row['DeleteOn'])
        if not due:
            report.append(f"{key}: {len(face_ids)} faces, kept until {row['DeleteOn']}")
            continue
        if dry:
            report.append(f"{key}: {len(face_ids)} faces WOULD BE DELETED (due {row['DeleteOn']})")
            continue
        deleted = 0
        for i in range(0, len(face_ids), 1000):
            deleted += len(rekognition.delete_faces(CollectionId=COLLECTION_ID, FaceIds=face_ids[i:i + 1000]).get('DeletedFaces', []))
        table.update_item(Key={'RaceYear': key}, UpdateExpression='SET LastCleanup = :d, DeletedTotal = if_not_exists(DeletedTotal, :z) + :n',
                          ExpressionAttributeValues={':d': today.isoformat(), ':z': 0, ':n': deleted})
        report.append(f"{key}: deleted {deleted} faces (due {row['DeleteOn']})")

    for line in report:
        print(line)
    return {'statusCode': 200, 'dry_run': dry, 'report': report}
