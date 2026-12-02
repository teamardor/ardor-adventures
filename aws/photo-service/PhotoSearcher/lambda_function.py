import json
import boto3
from boto3.dynamodb.conditions import Key, Attr

# Photo search for race photos (API Gateway: GET /photos?bib=<bib>&event=<id>  or  ?location=<Location>&event=<id>).
# Table ArdorPhotoIndex has one row per photo per bib found in it; index names are case-sensitive.
TABLE = 'ArdorPhotoIndex'
BIB_INDEX = 'BibNumber-index'
LOCATION_INDEX = 'Location-Index'
BUCKET_URL = 'https://ardor-photos.s3.us-west-2.amazonaws.com/'
# Web copies (watermarked, 2048px) and thumbnails (640px) made by `npm run photos`, same path under web/ and thumb/.
# Photos uploaded before those copies existed fall back to the original in the browser.
WEB_URL = 'https://ardor-photos-web.s3.us-west-2.amazonaws.com/'
MAX_PHOTOS = 1000

dynamodb = boto3.resource('dynamodb')
table = dynamodb.Table(TABLE)


def lambda_handler(event, context):
    params = event.get('queryStringParameters') or {}
    bib = (params.get('bib') or '').strip()
    location = (params.get('location') or '').strip()
    target_event_id = (params.get('event') or '').strip()

    if not target_event_id:
        return build_response(400, {'error': 'event is required'})
    if not bib and not location:
        return build_response(400, {'error': 'Either bib or location is required'})

    try:
        # Only photos for THIS race
        filter_exp = Attr('EventID').eq(str(target_event_id))
        if bib:
            query = {'IndexName': BIB_INDEX, 'KeyConditionExpression': Key('BibNumber').eq(str(bib)), 'FilterExpression': filter_exp}
        else:
            query = {'IndexName': LOCATION_INDEX, 'KeyConditionExpression': Key('Location').eq(str(location)), 'FilterExpression': filter_exp}

        # DynamoDB returns at most 1 MB per call: keep reading until every page is in
        items = []
        while True:
            response = table.query(**query)
            items.extend(response.get('Items', []))
            if 'LastEvaluatedKey' not in response or len(items) >= MAX_PHOTOS * 3:
                break
            query['ExclusiveStartKey'] = response['LastEvaluatedKey']

        # A photo with several runners in it has a row per bib: list each photo once
        seen = set()
        photo_data = []
        for item in sorted(items, key=lambda i: i.get('PhotoKey', '')):
            photo_key = item.get('PhotoKey')
            if not photo_key or photo_key in seen:
                continue
            seen.add(photo_key)
            photo_data.append({
                'url': BUCKET_URL + photo_key,
                'web': WEB_URL + 'web/' + photo_key,
                'thumb': WEB_URL + 'thumb/' + photo_key,
                'location': item.get('Location', 'Course'),
            })
            if len(photo_data) >= MAX_PHOTOS:
                break

        return build_response(200, {
            'photos': photo_data,
            'count': len(photo_data),
            'event_id': target_event_id,
            'search_type': 'bib' if bib else 'location'
        })

    except Exception as e:
        print(f"Error: {str(e)}")  # CloudWatch logs
        return build_response(500, {'error_detail': 'Photo vault temporarily locked. Please try again.'})


def build_response(status, body):
    return {
        'statusCode': status,
        'headers': {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Allow-Methods': 'OPTIONS,GET',
            'Content-Type': 'application/json'
        },
        'body': json.dumps(body)
    }
