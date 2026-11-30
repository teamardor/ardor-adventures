import boto3
import json

rekognition = boto3.client('rekognition')
dynamodb = boto3.resource('dynamodb')
table = dynamodb.Table('ArdorPhotoIndex')

def lambda_handler(event, context):
    # SQS sends a 'Records' list. By default, it's 10 messages at a time.
    for record in event['Records']:
        data = json.loads(record['body'])
        
        anchor_key = data['photo_key']
        bib = data['bib']
        event_id = data['event_id']

        try:
            # Search for the face
            response = rekognition.search_faces_by_image(
                CollectionId='ardor-photo-collection',
                Image={'S3Object': {'Bucket': 'ardor-photos', 'Name': anchor_key}},
                FaceMatchThreshold=96,
                MaxFaces=50
            )

            for match in response['FaceMatches']:
                matched_key = match['Face']['ExternalImageId'].replace('---', '/')
                
                # Check if it needs a tag
                check = table.get_item(Key={'PhotoKey': matched_key, 'BibNumber': '0'}).get('Item')
                
                if check and str(check.get('EventID')) == str(event_id):
                    # Tag it!
                    table.delete_item(Key={'PhotoKey': matched_key, 'BibNumber': '0'})
                    table.put_item(Item={
                        'PhotoKey': matched_key,
                        'BibNumber': str(bib),
                        'EventID': str(event_id),
                        'Location': check['Location']
                    })
                    print(f"Propagated Bib {bib} to {matched_key}")

        except Exception as e:
            print(f"Worker Error for {anchor_key}: {e}")

    return {"status": "Batch Processed"}