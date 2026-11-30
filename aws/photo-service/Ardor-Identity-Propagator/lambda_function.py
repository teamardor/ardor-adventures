import boto3
import json
import os
from boto3.dynamodb.conditions import Attr  # <--- THIS WAS MISSING

sqs = boto3.client('sqs')
dynamodb = boto3.resource('dynamodb')
table = dynamodb.Table('ArdorPhotoIndex')

# MAKE SURE TO PASTE YOUR ACTUAL QUEUE URL HERE
QUEUE_URL = 'https://sqs.us-west-2.amazonaws.com/183180554650/ArdorPropagationQueue'

def lambda_handler(event, context):
    target_event_id = event.get('target_event_id') or os.environ.get('CURRENT_EVENT_ID') or '359069'
    
    print(f"📡 Dispatching tasks for Event: {target_event_id}")

    anchors = []
    # 1. Scan for photos that DO have bibs
    response = table.scan(
        FilterExpression=Attr('EventID').eq(str(target_event_id)) & Attr('BibNumber').ne('0')
    )
    anchors.extend(response.get('Items', []))
    
    # 2. Push them to the queue
    for anchor in anchors:
        sqs.send_message(
            QueueUrl=QUEUE_URL,
            MessageBody=json.dumps({
                'photo_key': anchor['PhotoKey'],
                'bib': anchor['BibNumber'],
                'event_id': target_event_id
            })
        )
    
    return {
        "statusCode": 200,
        "body": json.dumps(f"Sent {len(anchors)} tasks to SQS.")
    }