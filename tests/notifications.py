"""Offline regression check. Run python tests/notifications.py at repository root."""
import json
import os
import runpy
import sys
from base64 import urlsafe_b64decode
from contextlib import redirect_stdout
from email import message_from_bytes, policy as email_policy
from fnmatch import fnmatchcase
from io import StringIO
from urllib.error import HTTPError
from unittest.mock import MagicMock, Mock, patch

with redirect_stdout(StringIO()):
    policy = runpy.run_path('aws/pilot.py')['mail_policy']
for address in ('sender@example.org','one@example.org','two@example.org'):
    assert fnmatchcase('identity/'+address,policy['Resource']['Fn::Sub'].split(':')[-1])
conditions = policy['Condition']
assert conditions['StringEquals']['ses:FromAddress']=={'Ref':'MailFrom'}
assert conditions['ForAllValues:StringEquals']['ses:Recipients']=={'Fn::Split':[',',{'Ref':'MailTo'}]}
assert conditions['Null']['ses:Recipients']=='false'

db, sns = Mock(), Mock()
with patch.dict(sys.modules, boto3=Mock(client={'dynamodb':db,'sns':sns}.get)), \
     patch.dict(os.environ, TABLE='local', TOPIC='test', CLASS_URL='https://example.org/classroom', MAIL_FROM=''), \
     patch('time.sleep'):
    module = runpy.run_path('aws/notify.py')
    send = module['handler']
    key = {'PK':{'S':'MAIL#n3'},'SK':{'S':'03#student'}}

    def event(kind, keys=key):
        return {'Records':[{'eventName':kind,'dynamodb':{'Keys':keys}}]}

    send(event('REMOVE'),None)
    send(event('INSERT',{'PK':{'S':'CLASS#n3'}}),None)
    db.get_item.assert_not_called()
    db.get_item.return_value = {'Item':{'student':{'S':'learner'},'lesson':{'S':'Bài 3'},
                                        'title':{'S':'Ngữ pháp'},'answers':{'S':'private'}}}
    sns.publish.side_effect = RuntimeError('SNS unavailable')
    try:
        send(event('INSERT'),None)
    except RuntimeError:
        pass
    else:
        raise AssertionError('Delivery error must trigger retry')
    db.delete_item.assert_not_called()
    sns.publish.reset_mock(side_effect=True)
    send(event('INSERT'),None)
    db.delete_item.assert_called_once_with(TableName='local', Key=key)
    message = sns.publish.call_args.kwargs['Message']
    assert all(s in message for s in ['learner','Bài 3','Ngữ pháp',os.environ['CLASS_URL']])
    assert 'private' not in message
    graded = {'student':{'S':'learner'},'lesson':{'S':'Bài 1 & 2'},'title':{'S':'Ôn ngữ pháp'},
              'attemptNumber':{'N':'3'},'kind':{'S':'GRADED'},'recipient':{'S':'learner@example.org'},
              'releasedAt':{'S':'2026-12-20T18:15:00+00:00'}}
    subject,grade_text,grade_html = module['content'](graded)
    assert 'đã được chấm' in subject and 'Xem điểm và nhận xét' in grade_html and '2/40' not in grade_text
    db.get_item.return_value = {}
    send(event('INSERT'),None)
    sns.publish.assert_called_once()
    ses = Mock()
    ses.exceptions.MessageRejected = ValueError
    ses.exceptions.TooManyRequestsException = TimeoutError
    sys.modules['boto3'].client = {'dynamodb':db,'sns':sns,'sesv2':ses}.get
    os.environ.update(MAIL_FROM='sender@example.org', MAIL_TO='one@example.org,two@example.org')
    send = runpy.run_path('aws/notify.py')['handler']
    db.get_item.return_value = {'Item':{k:{'S':v} for k,v in dict(student='learner',lesson='Bài 1 & 2',
        title='<img src=bad>',phase='PENDING',submittedAt='2026-12-20T18:15:00+00:00',answers='private').items()}}
    db.get_item.return_value['Item']['attemptNumber'] = {'N':'2'}
    send(event('INSERT'),None)
    message = ses.send_email.call_args.kwargs
    assert ses.send_email.call_count==2
    assert [call.kwargs['Destination'] for call in ses.send_email.call_args_list]==[
        {'ToAddresses':['one@example.org']},{'ToAddresses':['two@example.org']}]
    simple = message['Content']['Simple']
    html = simple['Body']['Html']['Data']
    assert '01:15 · 21/12/2026' in html and 'tự luận' in html
    assert '&lt;img src=bad&gt;' in html and '<img src=bad>' not in html
    assert 'Bài 1 &amp; 2 · Lần 2' in html and 'private' not in str(message)
    assert 'cid:'+simple['Attachments'][0]['ContentId'] in html
    assert os.environ['CLASS_URL'] in simple['Body']['Text']['Data']
    sns.publish.assert_called_once()
    ses.send_email.side_effect = ValueError('unverified')
    send(event('INSERT'),None)
    assert sns.publish.call_count==2
    ssm = Mock()
    ssm.exceptions.ParameterNotFound = KeyError
    sys.modules['boto3'].client = {'dynamodb':db,'sns':sns,'sesv2':ses,'ssm':ssm}.get
    os.environ['GMAIL_PARAMETER'] = '/test/gmail'
    ses.send_email.reset_mock(side_effect=True)
    with patch('urllib.request.urlopen') as post:
        send = runpy.run_path('aws/notify.py')['handler']
        ssm.get_parameter.side_effect = KeyError()
        send(event('INSERT'),None)
        assert ses.send_email.call_count==2
        post.assert_not_called()
        ssm.get_parameter.side_effect = None
        config = dict(email=os.environ['MAIL_FROM'],client_id='client',client_secret='secret',refresh_token='refresh')
        ssm.get_parameter.return_value = {'Parameter':{'Value':json.dumps(config)}}
        token = MagicMock()
        token.__enter__.return_value.read.return_value = b'{"access_token":"demo"}'
        post.side_effect = [token,MagicMock(),token,MagicMock()]
        send(event('INSERT'),None)
        assert ses.send_email.call_count==2
        req = post.call_args_list[1].args[0]
        assert req.get_header('Authorization')=='Bearer demo'
        raw = urlsafe_b64decode(json.loads(req.data)['raw'])
        mail = message_from_bytes(raw,policy=email_policy.default)
        assert mail['To']=='one@example.org' and mail['Bcc'] is None
        second = message_from_bytes(urlsafe_b64decode(json.loads(post.call_args_list[3].args[0].data)['raw']),
                                    policy=email_policy.default)
        assert second['To']=='two@example.org' and second['Bcc'] is None
        assert mail.get_body(('html',)).get_content().strip()==html.strip().replace('\n','\r\n')
        assert any(p['Content-ID']=='<jlpt-header>' and p.get_content_disposition()=='inline' for p in mail.walk())
        db.get_item.return_value = {'Item':graded}
        post.reset_mock(side_effect=True)
        post.side_effect = [token,MagicMock()]
        send(event('INSERT'),None)
        grade_mail = message_from_bytes(urlsafe_b64decode(json.loads(post.call_args_list[1].args[0].data)['raw']),
                                        policy=email_policy.default)
        assert grade_mail['To']=='learner@example.org' and 'đã được chấm' in grade_mail['Subject']
        db.get_item.return_value = {'Item':{k:{'S':v} for k,v in dict(student='learner',lesson='Bài 1 & 2',
            title='<img src=bad>',phase='PENDING',submittedAt='2026-12-20T18:15:00+00:00').items()}}
        db.get_item.return_value['Item']['attemptNumber'] = {'N':'2'}
        post.side_effect = [token,HTTPError(req.full_url,403,'denied',{},None),
                            token,HTTPError(req.full_url,403,'denied',{},None)]
        send(event('INSERT'),None)
        assert ses.send_email.call_count==4
print('Notification privacy, failure retry and replay checks passed.')
