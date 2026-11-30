import json
import boto3
import base64

# Initialize Rekognition
rekognition = boto3.client('rekognition', region_name='us-west-2')

def lambda_handler(event, context):
    try:
        # 1. Extract the Base64 image from the POST body
        body = json.loads(event.get('body', '{}'))
        image_b64 = body.get('image')
        
        if not image_b64:
            return build_response(400, {'error': 'No image data provided'})

        # 2. Decode Base64 to Bytes for Rekognition
        image_bytes = base64.b64decode(image_b64)

        # 3. Search the Collection for matching faces
        response = rekognition.search_faces_by_image(
            CollectionId='ardor-photo-collection',
            Image={'Bytes': image_bytes},
            FaceMatchThreshold=90,  # High accuracy for race photos
            MaxFaces=20             # Return up to 20 matches
        )

        # 4. Process matches and rebuild S3 URLs
        photos = []
        for match in response.get('FaceMatches', []):
            external_id = match['Face'].get('ExternalImageId')
            if external_id:
                # Convert '---' back to '/' for the URL
                s3_key = external_id.replace('---', '/')
                photos.append({
                    'url': f"https://ardor-photos.s3.us-west-2.amazonaws.com/{s3_key}",
                    'location': 'Face Match',
                    'similarity': round(match['Similarity'], 1)
                })

        return build_response(200, {'photos': photos, 'count': len(photos)})

    except Exception as e:
        return build_response(500, {'error': str(e)})

def build_response(status_code, body):
    return {
        'statusCode': status_code,
        'headers': {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'Content-Type,X-Amz-Date,Authorization,X-Api-Key,X-Amz-Security-Token',
            'Access-Control-Allow-Methods': 'OPTIONS,POST',
            'Content-Type': 'application/json'
        },
        'body': json.dumps(body)
    }