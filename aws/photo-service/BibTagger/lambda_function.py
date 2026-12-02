import boto3
import urllib.parse

rekognition = boto3.client('rekognition')
dynamodb = boto3.resource('dynamodb')
table = dynamodb.Table('ArdorPhotoIndex')

COLLECTION_ID = 'ardor-photo-collection'
NO_FACE_LOCATIONS = {'kids-run'}   # spots whose photos are never face-indexed
ADULT_AGE = 16                     # faces estimated younger than this are removed from the index

def lambda_handler(event, context):
    bucket = event['Records'][0]['s3']['bucket']['name']
    key = urllib.parse.unquote_plus(event['Records'][0]['s3']['object']['key'])
    
    # Path: ardor-photos/shamrock-run-375269/2026/Champs/image.jpg
    parts = key.split('/')
    if len(parts) < 4:
        return

    event_folder = parts[0]
    event_year = parts[1] # DYNAMIC: Automatically gets '2026' from the path
    location = parts[2]
    
    try:
        event_id = event_folder.split('-')[-1]
    except Exception:
        return

    try:
        # 1. Index Faces (for selfie search) - never for children:
        #    Kids-Run photos are not face-indexed at all (found by browsing the Kids-Run spot instead),
        #    and any face estimated to be under ADULT_AGE in other photos is removed right after indexing.
        if location.lower() not in NO_FACE_LOCATIONS:
            indexed = rekognition.index_faces(
                CollectionId=COLLECTION_ID,
                Image={'S3Object': {'Bucket': bucket, 'Name': key}},
                ExternalImageId=key.replace('/', '---'),
                DetectionAttributes=['ALL'],
                QualityFilter='AUTO'
            )
            young = [r['Face']['FaceId'] for r in indexed.get('FaceRecords', [])
                     if (r.get('FaceDetail', {}).get('AgeRange') or {}).get('High', 99) < ADULT_AGE]
            if young:
                rekognition.delete_faces(CollectionId=COLLECTION_ID, FaceIds=young)
                print(f"Removed {len(young)} young face(s) from the index for {key}")

        # 2. Text Detection
        text_response = rekognition.detect_text(Image={'S3Object': {'Bucket': bucket, 'Name': key}})
        
        raw_detections = []
        for t in text_response['TextDetections']:
            text = t['DetectedText'].strip()
            conf = t['Confidence']
            
            # THE ARDOR STANDARD:
            # - Must be numeric
            # - MUST NOT be the race year (ignores '2026' on the plaque)
            if text.isdigit() and text != event_year:
                # Require 90%+ confidence for single digits (Elite Bibs 1-9)
                if len(text) == 1 and conf > 90:
                    raw_detections.append(text)
                # Standard 70% confidence for 2-4 digits (The Real Bibs)
                elif 2 <= len(text) <= 4 and conf > 70:
                    raw_detections.append(text)

        found_bibs = set(raw_detections)
        
        # 3. Cleanup Old Records (tags added by hand in the photo review page are kept)
        manual = clear_old_records(key)
        found_bibs -= manual

        # 4. Save to DynamoDB
        if not found_bibs and manual:
            print(f"No new Bib found for {key}; kept hand tags {manual}.")
        elif not found_bibs:
            save_to_db(key, "0", event_id, location)
            print(f"No Bib found for {key}. Year '{event_year}' ignored.")
        else:
            for bib in found_bibs:
                save_to_db(key, bib, event_id, location)
            print(f"Tagged {key} with Bibs: {found_bibs}")

    except Exception as e:
        print(f"Error processing {key}: {e}")

def clear_old_records(photo_key):
    """Delete this photo's machine-made rows; return the bibs tagged by hand (Source = manual), which stay."""
    manual = set()
    try:
        response = table.query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key('PhotoKey').eq(photo_key)
        )
        for item in response.get('Items', []):
            if item.get('Source') == 'manual':
                manual.add(item['BibNumber'])
                continue
            table.delete_item(
                Key={'PhotoKey': item['PhotoKey'], 'BibNumber': item['BibNumber']}
            )
    except Exception as e:
        print(f"Cleanup error: {e}")
    return manual

def save_to_db(photo_key, bib, event_id, location):
    table.put_item(
        Item={
            'PhotoKey': str(photo_key),
            'BibNumber': str(bib),
            'EventID': str(event_id),
            'Location': str(location)
        }
    )