"""Send a teacher alert only for a committed N3 submission."""
import os
import time

import boto3

db = boto3.client('dynamodb')
sns = boto3.client('sns')


def handler(event, context):
    for record in event['Records']:
        key = record['dynamodb']['Keys']
        if record['eventName'] != 'INSERT' or key['PK']['S'] != 'MAIL#n3':
            continue
        row = dict(TableName=os.environ['TABLE'], Key=key)
        notice = db.get_item(**row, ConsistentRead=True).get('Item')
        if not notice:
            continue
        lesson = notice['lesson']['S']
        student = notice['student']['S']
        title = notice['title']['S']
        sns.publish(TopicArn=os.environ['TOPIC'], Subject=f'JLPT N3 | {student} đã nộp {lesson}',
                    Message=f'{student} đã nộp {lesson} – {title}.\n\nXem bài nộp trong lớp JLPT N3:\n'+os.environ['CLASS_URL'])
        db.delete_item(**row)
        # One ordered partition, one record per invocation. Stay below SNS email's 10 messages/s.
        time.sleep(0.15)
