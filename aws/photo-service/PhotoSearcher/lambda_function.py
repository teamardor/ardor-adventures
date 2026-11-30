import json
import boto3
from boto3.dynamodb.conditions import Key, Attr

def lambda_handler(event, context):
    dynamodb = boto3.resource('dynamodb')
    table = dynamodb.Table('ArdorPhotoIndex')
    
    params = event.get('queryStringParameters') or {}
    bib = params.get('bib')
    location = params.get('location')
    target_event_id = params.get('event', '359069') 
    
    try:
        # Use a FilterExpression to ensure we only get photos for THIS race
        filter_exp = Attr('EventID').eq(str(target_event_id))
        
        # 1. Logic for Bib Search
        if bib:
            response = table.query(
                IndexName='BibNumber-index',
                KeyConditionExpression=Key('BibNumber').eq(str(bib)),
                FilterExpression=filter_exp
            )
        
        # 2. Logic for Gallery Browsing (Location)
        elif location:
            # Note: Ensure index name matches exactly what is in your AWS Console
            response = table.query(
                IndexName='Location-index', 
                KeyConditionExpression=Key('Location').eq(str(location)),
                FilterExpression=filter_exp
            )
            
        else:
            return build_response(400, {'error': 'Either bib or location is required'})

        items = response.get('Items', [])
        photo_data = []
        
        for item in items:
            photo_key = item.get('PhotoKey')
            if photo_key:
                photo_data.append({
                    'url': f"https://ardor-photos.s3.us-west-2.amazonaws.com/{photo_key}",
                    'location': item.get('Location', 'Course')
                })

        return build_response(200, {
            'photos': photo_data, 
            'count': len(photo_data),
            'event_id': target_event_id,
            'search_type': 'bib' if bib else 'location'
        })

    except Exception as e:
        print(f"Error: {str(e)}") # Useful for CloudWatch logs
        return build_response(500, {'error_detail': "Photo vault temporarily locked. Please try again."})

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