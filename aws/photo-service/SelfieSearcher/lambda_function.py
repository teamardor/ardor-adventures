import json
import base64
import boto3

# Face search for race photos (API Gateway: POST /selfie  {"image": <base64 JPEG>, "event": "<RACE|RESULT id>", "consent": true}).
#
# Privacy rules:
# - The selfie is only held in memory for this one search: it is never written to S3, DynamoDB or logs.
# - Only searches the requested race: results from other events are dropped.
# - Needs "consent": true from the page (the visitor ticked the consent box).
# Photos are indexed by BibTagger as <event-slug>-<eventId>/<year>/<Location>/<file>, with '/' stored as '---'.

COLLECTION_ID = 'ardor-photo-collection'
BUCKET_URL = 'https://ardor-photos.s3.us-west-2.amazonaws.com/'
WEB_URL = 'https://ardor-photos-web.s3.us-west-2.amazonaws.com/'  # web/ and thumb/ copies from `npm run photos`
MATCH_THRESHOLD = 90      # % similarity
MAX_CANDIDATES = 500      # the collection holds every event, so look wide, then keep only this event
MAX_IMAGE_BYTES = 5 * 1024 * 1024   # Rekognition limit for image bytes

rekognition = boto3.client('rekognition', region_name='us-west-2')


def lambda_handler(event, context):
    try:
        body = json.loads(event.get('body') or '{}')
    except (TypeError, ValueError):
        return build_response(400, {'error': 'Invalid request'})

    image_b64 = body.get('image')
    event_id = str(body.get('event') or '').strip()
    if not image_b64:
        return build_response(400, {'error': 'No image data provided'})
    if not event_id.isdigit():
        return build_response(400, {'error': 'event is required'})
    if body.get('consent') is not True:
        return build_response(400, {'error': 'consent is required'})

    try:
        image_bytes = base64.b64decode(image_b64, validate=True)
    except (ValueError, TypeError):
        return build_response(400, {'error': 'Invalid image'})
    if len(image_bytes) > MAX_IMAGE_BYTES:
        return build_response(400, {'error': 'Image too large'})

    try:
        response = rekognition.search_faces_by_image(
            CollectionId=COLLECTION_ID,
            Image={'Bytes': image_bytes},
            FaceMatchThreshold=MATCH_THRESHOLD,
            MaxFaces=MAX_CANDIDATES,
        )
    except rekognition.exceptions.InvalidParameterException:
        # No face found in the selfie
        return build_response(200, {'photos': [], 'count': 0, 'reason': 'no_face'})
    except rekognition.exceptions.InvalidImageFormatException:
        return build_response(400, {'error': 'Invalid image'})
    except Exception as e:  # log the type only; never the image
        print(f"Search failed: {type(e).__name__}")
        return build_response(500, {'error': 'Face search is temporarily unavailable.'})

    return build_response(200, matches_for_event(response.get('FaceMatches', []), event_id))


def matches_for_event(face_matches, event_id):
    """Keep matches from this race only, one entry per photo, best match first."""
    best = {}
    for match in face_matches:
        external_id = (match.get('Face') or {}).get('ExternalImageId') or ''
        event_folder = external_id.split('---', 1)[0]          # e.g. turkey-trot-420621
        if not event_folder.endswith(f'-{event_id}'):
            continue
        key = external_id.replace('---', '/')
        similarity = round(float(match.get('Similarity', 0)), 1)
        if key not in best or similarity > best[key]['similarity']:
            parts = key.split('/')
            best[key] = {
                'url': BUCKET_URL + key,
                'web': WEB_URL + 'web/' + key,
                'thumb': WEB_URL + 'thumb/' + key,
                'location': parts[2] if len(parts) > 3 else 'Face Match',
                'similarity': similarity,
            }
    photos = sorted(best.values(), key=lambda p: -p['similarity'])
    return {'photos': photos, 'count': len(photos), 'event_id': event_id}


def build_response(status_code, body):
    return {
        'statusCode': status_code,
        'headers': {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Allow-Methods': 'OPTIONS,POST',
            'Content-Type': 'application/json',
        },
        'body': json.dumps(body),
    }
