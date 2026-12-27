"""Send committed submission and released-grade alerts."""
import json
import os
import time
from base64 import b64decode, urlsafe_b64encode
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.policy import SMTP
from html import escape
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import boto3

db = boto3.client('dynamodb')
sns = boto3.client('sns')
sender = os.getenv('MAIL_FROM')
recipients = [value.strip() for value in os.getenv('MAIL_TO','').split(',') if value.strip()]
ses = boto3.client('sesv2') if sender else None
parameter = os.getenv('GMAIL_PARAMETER')
ssm = boto3.client('ssm') if parameter else None
header = b64decode('')  # Filled by pilot.py for the inline Lambda.


def content(notice):
    student, lesson, title = (notice[k]['S'] for k in ('student','lesson','title'))
    graded = notice.get('kind',{}).get('S') == 'GRADED'
    attempt = notice.get('attemptNumber',{}).get('N')
    if attempt:
        lesson += ' · Lần ' + attempt
    url = os.environ['CLASS_URL']
    when = notice.get('releasedAt' if graded else 'submittedAt',{}).get('S')
    if when:
        when = datetime.fromisoformat(when).astimezone(timezone(timedelta(hours=7))).strftime('%H:%M · %d/%m/%Y')
    status = ('Giáo viên đã trả điểm và nhận xét' if graded else
      {'PENDING':'Có phần tự luận cần chấm', 'RELEASED':'Đã chấm tự động'}.get(notice.get('phase',{}).get('S'),'Đã nhận bài'))
    subject = f'JLPT N3 | {lesson} đã được chấm' if graded else f'JLPT N3 | {student} đã nộp {lesson}'
    text = ((f'{lesson} – {title} đã được giáo viên chấm.\n{status}.\n' if graded else
      f'{student} đã nộp {lesson} – {title}.\n{status}.\n')+
      (f'{when} (giờ Việt Nam)\n' if when else '')+f'\nĐăng nhập để xem:\n{url}')
    name, assignment, link = map(escape,(student,lesson+' · '+title,url))
    stamp = f'<br>{when} (giờ Việt Nam)' if when else ''
    eyebrow = 'ĐÃ TRẢ ĐIỂM' if graded else 'BÀI NỘP MỚI'
    event_line = 'Giáo viên đã chấm xong bài của bạn' if graded else f'<strong>{name}</strong> đã nộp bài'
    button = 'Xem điểm và nhận xét' if graded else 'Vào lớp xem bài nộp'
    footer = ('Đăng nhập bằng tài khoản học viên để xem điểm và nhận xét riêng.' if graded else
              'Đăng nhập bằng tài khoản giáo viên để xem bài làm và nhận xét riêng cho học viên.')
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
<p style="margin:0 0 8px;color:#993357;font-size:12px;font-weight:bold;letter-spacing:1.5px">JLPT N3 &nbsp; / &nbsp; {eyebrow}</p>
<h1 style="margin:0 0 22px;font-size:26px;line-height:1.35;color:#412637">{assignment}</h1>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#fff5f8" style="border-radius:12px">
<tr><td style="padding:18px 20px;font:16px/1.6 Arial,sans-serif;color:#412637;overflow-wrap:anywhere">
{event_line}<span style="color:#725567;font-size:14px">{stamp}</span>
<div style="margin-top:10px;font-size:14px;font-weight:bold;color:#993357">{status}</div></td></tr>
</table>
<table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:24px"><tr><td bgcolor="#ac3569" style="border-radius:10px">
<a href="{link}" style="display:inline-block;padding:14px 24px;font:bold 16px Arial,sans-serif;color:#fff;text-decoration:none">{button} &nbsp; &#8594;</a>
</td></tr></table>
<p style="margin:24px 0 0;padding-top:18px;border-top:1px solid #f0d8e2;font:14px/1.6 Arial,sans-serif;color:#725567">{footer}</p>
</td></tr></table>
<p style="margin:16px 0 0;font:13px Arial,sans-serif;color:#725567">JLPT Review &nbsp; · &nbsp; Thông báo tự động từ lớp JLPT N3</p>
</td></tr></table></body></html>"""
    return subject, text, html


def gmail(subject, text, html, recipient):
    try:
        value = ssm.get_parameter(Name=parameter, WithDecryption=True)['Parameter']['Value']
    except ssm.exceptions.ParameterNotFound:
        return False
    auth = json.loads(value)
    if auth['email'] != sender:
        return False
    form = {k:auth[k] for k in ('refresh_token','client_id','client_secret')}
    form['grant_type'] = 'refresh_token'
    try:
        with urlopen('https://oauth2.googleapis.com/token', urlencode(form).encode(), timeout=4) as res:
            token = json.load(res)['access_token']
    except OSError:
        print('Gmail authorization unavailable. Using SES.')
        return False
    msg = EmailMessage(policy=SMTP)
    msg['From'] = f'JLPT Review <{sender}>'
    msg['To'] = recipient
    msg['Subject'] = subject
    msg.set_content(text)
    msg.add_alternative(html, subtype='html')
    msg.get_payload(1).add_related(header, 'image', 'jpeg', cid='<jlpt-header>', disposition='inline')
    body = json.dumps({'raw':urlsafe_b64encode(msg.as_bytes()).decode()}).encode()
    req = Request('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', body,
                  {'Authorization':'Bearer '+token, 'Content-Type':'application/json'})
    try:
        with urlopen(req, timeout=6):
            print('Gmail accepted submission alert.')
            return True
    except HTTPError as error:
        if error.code not in (400,401,403,429):
            raise
        print('Gmail rejected submission alert.', error.code, 'Using SES.')
        return False


def deliver(notice):
    subject, text, html = content(notice)
    student_recipient = notice.get('recipient',{}).get('S')
    if student_recipient:
        if ssm and gmail(subject,text,html,student_recipient):
            return
        print('Student grade alert could not be delivered through Gmail.')
        return
    if ses:
        failed = False
        for recipient in recipients:
            if ssm and gmail(subject,text,html,recipient):
                continue
            try:
                ses.send_email(FromEmailAddress=f'JLPT Review <{sender}>',
                    Destination={'ToAddresses':[recipient]},
                    Content={'Simple':{'Subject':{'Data':subject,'Charset':'UTF-8'},
                        'Body':{'Text':{'Data':text,'Charset':'UTF-8'},'Html':{'Data':html,'Charset':'UTF-8'}},
                        'Attachments':[dict(FileName='jlpt.jpg',ContentId='jlpt-header',ContentType='image/jpeg',
                                            ContentDisposition='INLINE',ContentTransferEncoding='BASE64',RawContent=header)]}})
            except (ses.exceptions.MessageRejected, ses.exceptions.TooManyRequestsException):
                failed = True
                print('SES rejected submission alert for',recipient)
        if not failed:
            return
        # Keep confirmed SNS alerts during SES verification or sandbox throttling.
        print('Using SNS fallback.')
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
