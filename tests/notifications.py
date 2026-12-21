"""Offline regression check. Run python tests/notifications.py at repository root."""
import os
import runpy
import sys
from contextlib import redirect_stdout
from fnmatch import fnmatchcase
from io import StringIO
from unittest.mock import Mock, patch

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
    send = runpy.run_path('aws/notify.py')['handler']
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
    send(event('INSERT'),None)
    message = ses.send_email.call_args.kwargs
    assert message['Destination']=={'BccAddresses':['one@example.org','two@example.org']}
    simple = message['Content']['Simple']
    html = simple['Body']['Html']['Data']
    assert '01:15 · 21/12/2026' in html and 'tự luận' in html
    assert '&lt;img src=bad&gt;' in html and '<img src=bad>' not in html
    assert 'Bài 1 &amp; 2' in html and 'private' not in str(message)
    assert 'cid:'+simple['Attachments'][0]['ContentId'] in html
    assert os.environ['CLASS_URL'] in simple['Body']['Text']['Data']
    sns.publish.assert_called_once()
    ses.send_email.side_effect = ValueError('unverified')
    send(event('INSERT'),None)
    assert sns.publish.call_count==2
print('Notification privacy, failure retry and replay checks passed.')
