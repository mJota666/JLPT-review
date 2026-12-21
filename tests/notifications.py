"""Offline regression check. Run python tests/notifications.py at repository root."""
import os
import runpy
import sys
from unittest.mock import Mock, patch

db, sns = Mock(), Mock()
with patch.dict(sys.modules, boto3=Mock(client={'dynamodb':db,'sns':sns}.get)), \
     patch.dict(os.environ, TABLE='local', TOPIC='test', CLASS_URL='https://example.org/classroom'), \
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
print('Notification privacy, failure retry and replay checks passed.')
