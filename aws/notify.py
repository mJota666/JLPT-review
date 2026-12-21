"""Send a teacher alert only for a committed N3 submission."""
import os
import time
from base64 import b64decode
from datetime import datetime, timedelta, timezone
from html import escape

import boto3

db = boto3.client('dynamodb')
sns = boto3.client('sns')
sender = os.getenv('MAIL_FROM')
recipients = os.getenv('MAIL_TO','').split(',')
ses = boto3.client('sesv2') if sender else None
header = b64decode('')  # Filled by pilot.py for the inline Lambda.


def content(notice):
    student, lesson, title = (notice[k]['S'] for k in ('student','lesson','title'))
    url = os.environ['CLASS_URL']
    when = notice.get('submittedAt',{}).get('S')
    if when:
        when = datetime.fromisoformat(when).astimezone(timezone(timedelta(hours=7))).strftime('%H:%M · %d/%m/%Y')
    status = {'PENDING':'Có phần tự luận cần chấm', 'RELEASED':'Đã chấm tự động'}.get(notice.get('phase',{}).get('S'),'Đã nhận bài')
    subject = f'JLPT N3 | {student} đã nộp {lesson}'
    text = f'{student} đã nộp {lesson} – {title}.\n{status}.\n' + (f'{when} (giờ Việt Nam)\n' if when else '') + f'\nVào lớp xem bài nộp:\n{url}'
    name, assignment, link = map(escape,(student,lesson+' · '+title,url))
    stamp = f'<br>{when} (giờ Việt Nam)' if when else ''
    html = f"""<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#fff5f8;color:#412637;font:16px/1.55 Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">{assignment} · {status}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#fff5f8">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="max-width:600px;border:1px solid #efd9e2;border-radius:20px;overflow:hidden;text-align:left">
<tr><td bgcolor="#ffe5ef" style="border-radius:19px 19px 0 0">
<img src="cid:jlpt-header" width="600" alt="JLPT Review" style="display:block;width:100%;height:auto;border-radius:19px 19px 0 0;font:bold 24px Arial;color:#412637"></td></tr>
<tr><td style="padding:30px 6%;font-family:Arial,sans-serif">
<p style="margin:0 0 8px;color:#993357;font-size:12px;font-weight:bold;letter-spacing:1.5px">JLPT N3 &nbsp; / &nbsp; BÀI NỘP MỚI</p>
<h1 style="margin:0 0 22px;font-size:26px;line-height:1.35;color:#412637">{assignment}</h1>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#fff5f8" style="border-radius:12px">
<tr><td style="padding:18px 20px;font:16px/1.6 Arial,sans-serif;color:#412637;overflow-wrap:anywhere">
<strong>{name}</strong> đã nộp bài<span style="color:#725567;font-size:14px">{stamp}</span>
<div style="margin-top:10px;font-size:14px;font-weight:bold;color:#993357">{status}</div></td></tr>
</table>
<table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:24px"><tr><td bgcolor="#ac3569" style="border-radius:10px">
<a href="{link}" style="display:inline-block;padding:14px 24px;font:bold 16px Arial,sans-serif;color:#fff;text-decoration:none">Vào lớp xem bài nộp &nbsp; &#8594;</a>
</td></tr></table>
<p style="margin:24px 0 0;padding-top:18px;border-top:1px solid #f0d8e2;font:14px/1.6 Arial,sans-serif;color:#725567">Đăng nhập bằng tài khoản giáo viên để xem bài làm và nhận xét riêng cho học viên.</p>
</td></tr></table>
<p style="margin:16px 0 0;font:13px Arial,sans-serif;color:#725567">JLPT Review &nbsp; · &nbsp; Thông báo tự động từ lớp JLPT N3</p>
</td></tr></table></body></html>"""
    return subject, text, html


def deliver(notice):
    subject, text, html = content(notice)
    if ses:
        try:
            ses.send_email(FromEmailAddress=f'JLPT Review <{sender}>',
                Destination={'BccAddresses':recipients},
                Content={'Simple':{'Subject':{'Data':subject,'Charset':'UTF-8'},
                    'Body':{'Text':{'Data':text,'Charset':'UTF-8'},'Html':{'Data':html,'Charset':'UTF-8'}},
                    'Attachments':[dict(FileName='jlpt.jpg',ContentId='jlpt-header',ContentType='image/jpeg',
                                        ContentDisposition='INLINE',ContentTransferEncoding='BASE64',RawContent=header)]}})
            return
        except (ses.exceptions.MessageRejected, ses.exceptions.TooManyRequestsException):
            # Keep the confirmed SNS alerts during SES verification or sandbox throttling.
            print('SES rejected submission alert. Using SNS.')
    sns.publish(TopicArn=os.environ['TOPIC'],Subject=subject,Message=text)


def handler(event, context):
    for record in event['Records']:
        key = record['dynamodb']['Keys']
        if record['eventName'] != 'INSERT' or key['PK']['S'] != 'MAIL#n3':
            continue
        row = dict(TableName=os.environ['TABLE'], Key=key)
        notice = db.get_item(**row, ConsistentRead=True).get('Item')
        if not notice:
            continue
        deliver(notice)
        db.delete_item(**row)
        # One record per invocation. The SES sandbox allows one recipient per second.
        time.sleep(len(recipients) if ses else 0.15)
