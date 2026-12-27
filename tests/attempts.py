"""Offline check for multiple attempts and attempt-scoped teacher grading."""
import copy
import json
import os
import runpy
import sys
import types


class Serializer:
    def serialize(self, value):
        return value


class Deserializer:
    def deserialize(self, value):
        return value


fake_boto3 = types.ModuleType('boto3')
fake_boto3.client = lambda _name: None
fake_types = types.ModuleType('boto3.dynamodb.types')
fake_types.TypeSerializer = Serializer
fake_types.TypeDeserializer = Deserializer
sys.modules.update({'boto3': fake_boto3, 'boto3.dynamodb': types.ModuleType('boto3.dynamodb'),
                    'boto3.dynamodb.types': fake_types})
os.environ['TABLE'] = 'local'
os.environ['POOL'] = 'local'
api = runpy.run_path('aws/api.py')


class TransactionCanceledException(Exception):
    pass


class FakePool:
    exceptions = types.SimpleNamespace(UserNotFoundException=KeyError,TooManyRequestsException=TimeoutError,
        CodeMismatchException=ValueError,ExpiredCodeException=EOFError,AliasExistsException=FileExistsError,
        LimitExceededException=OverflowError,InvalidParameterException=TypeError)

    def __init__(self):
        self.deleted = []
        self.users = {}

    def add(self, username, email='', verified=False):
        self.users[username] = {'email':email,'email_verified':'true' if verified else 'false'}

    @staticmethod
    def username(token):
        return token.split(':',1)[1]

    def attributes(self, username):
        return [{'Name':key,'Value':value} for key,value in self.users[username].items() if value]

    def get_user(self, AccessToken):
        username = self.username(AccessToken)
        return {'Username':username,'UserAttributes':self.attributes(username)}

    def update_user_attributes(self, AccessToken, UserAttributes):
        username = self.username(AccessToken)
        self.users[username].update({item['Name']:item['Value'] for item in UserAttributes})
        self.users[username]['email_verified'] = 'false'

    def verify_user_attribute(self, AccessToken, AttributeName, Code):
        if Code!='123456':
            raise ValueError()
        self.users[self.username(AccessToken)][AttributeName+'_verified'] = 'true'

    def admin_get_user(self, UserPoolId, Username):
        return {'Username':Username,'UserAttributes':self.attributes(Username)}

    def admin_delete_user(self, **request):
        self.deleted.append(request)


class FakeDB:
    exceptions = types.SimpleNamespace(TransactionCanceledException=TransactionCanceledException,
                                       ClientError=RuntimeError)

    def __init__(self):
        self.items = {}

    def seed(self, pk, sk, **values):
        self.items[(pk, sk)] = {'PK': pk, 'SK': sk, **values}

    def get_item(self, TableName, Key, **_kwargs):
        item = self.items.get((Key['PK'], Key['SK']))
        return {'Item': copy.deepcopy(item)} if item else {}

    def query(self, ExpressionAttributeValues, **_kwargs):
        pk, prefix = ExpressionAttributeValues[':pk'], ExpressionAttributeValues[':p']
        rows = [copy.deepcopy(v) for (item_pk, sk), v in sorted(self.items.items())
                if item_pk == pk and sk.startswith(prefix)]
        return {'Items': rows}

    def scan(self, **_kwargs):
        return {'Items':[{'PK':pk,'SK':sk} for pk,sk in self.items]}

    def batch_write_item(self, RequestItems):
        for request in RequestItems['local']:
            key = request['DeleteRequest']['Key']
            self.items.pop((key['PK'],key['SK']),None)
        return {}

    @staticmethod
    def check(item, expression, values):
        values = values or {}
        if expression == 'attribute_not_exists(PK)':
            return item is None
        if expression == 'attribute_exists(PK) AND attribute_not_exists(attemptNumber)':
            return item is not None and 'attemptNumber' not in item
        if expression == 'classRole = :r':
            return item and item.get('classRole') == values[':r']
        if expression == 'classRole = :removed':
            return item and item.get('classRole') == values[':removed']
        if expression == 'attemptNumber = :previous':
            return item and item.get('attemptNumber') == values[':previous']
        if expression == 'revision = :r':
            return item and item.get('revision') == values[':r']
        if expression == 'phase = :p':
            return item and item.get('phase') == values[':p']
        if expression == 'attemptId = :a AND phase = :p':
            return item and item.get('attemptId') == values[':a'] and item.get('phase') == values[':p']
        if expression.startswith('phase = :s AND quizVersion = :v'):
            return item and item.get('phase') == values[':s'] and item.get('quizVersion') == values[':v']
        raise AssertionError('Unsupported condition: ' + expression)

    def transact_write_items(self, TransactItems):
        changed = copy.deepcopy(self.items)
        for operation in TransactItems:
            kind, request = next(iter(operation.items()))
            key = request.get('Key') or request.get('Item')
            item_key = (key['PK'], key['SK'])
            current = changed.get(item_key)
            condition = request.get('ConditionExpression')
            if condition and not self.check(current, condition, request.get('ExpressionAttributeValues')):
                raise TransactionCanceledException()
            if kind == 'Put':
                changed[item_key] = copy.deepcopy(request['Item'])
            elif kind == 'Update':
                values = request['ExpressionAttributeValues']
                current.update(phase=values[':done'], manualEarned=values[':m'],
                               totalEarned=current['autoEarned'] + values[':m'],
                               releasedBy=values[':u'], releasedAt=values[':t'])
            elif kind == 'Delete':
                changed.pop(item_key,None)
        self.items = changed


db = FakeDB()
pool = FakePool()
fake_boto3.client = lambda name: pool if name=='cognito-idp' else db
api['route'].__globals__['db'] = db
roster = 'CLASS#n3'
work = roster + '#ASSIGN#01'
questions = [
    {'id':'q1','type':'choice','prompt':'Q1','choices':{'a':'A','b':'B'}},
    {'id':'q2','type':'fill','prompt':'Q2'},
    {'id':'q3','type':'order','prompt':'Q3','parts':{'a':'A','b':'B'}},
    {'id':'q4','type':'write','prompt':'Q4','hint':'Viết câu'},
]
rules = {
    'q1': {'accepted':['a'],'answer':'A','why':'Choice'},
    'q2': {'accepted':['正解'],'answer':'正解','why':'Fill'},
    'q3': {'accepted':[['a','b']],'answer':'AB','why':'Order'},
    'q4': {'accepted':[],'answer':'例文','why':'Write'},
}
db.seed(roster,'MEMBER#student',classRole='student',displayName='student')
db.seed(roster,'MEMBER#legacy-student',classRole='student',displayName='legacy-student')
db.seed(roster,'MEMBER#profile-student',classRole='student',displayName='profile-student')
db.seed(roster,'MEMBER#teacher',classRole='teacher',displayName='teacher')
db.seed(roster,'MEMBER#delete-me',classRole='removed',displayName='delete-me')
db.seed('USER#delete-me',roster)
db.seed(roster,'ASSIGN#01',phase='OPEN',quizVersion='v1',title='Ôn tập')
db.seed('QUIZ#n3','v1#PROMPTS',questions=questions)
db.seed('QUIZ#n3','v1#KEY',rules=rules)
db.seed(work,'STATE#legacy-student',phase='RELEASED',autoEarned=1,autoMax=1,manualMax=0,
        manualEarned=0,totalEarned=1,submittedAt='2026-01-01T00:00:00+00:00')
db.seed(work,'WORK#legacy-student',quizVersion='v1',answers={'q1':'a'},autoScores={'q1':1},
        submittedAt='2026-01-01T00:00:00+00:00',requestId='old-request')
db.seed(work,'STATE#delete-me',phase='RELEASED',autoEarned=1,autoMax=1,manualMax=0,totalEarned=1)
db.seed(work,'WORK#delete-me#attempt',answers={'q1':'a'})
db.seed('MAIL#n3','01#delete-me#notice',student='delete-me')
pool.add('student','student@example.org',True)
pool.add('legacy-student','legacy@example.org',True)
pool.add('profile-student')
pool.add('delete-me')


def event(uid, role, method, path, query=None, body=None):
    return {'rawPath':path, 'queryStringParameters':query or {},
            'headers':{'authorization':'Bearer token:'+uid},
            'body':json.dumps(body,ensure_ascii=False) if body is not None else None,
            'requestContext':{'http':{'method':method},'authorizer':{'jwt':{'claims':{
                'token_use':'access','sub':uid}}}}}


first = api['route'](event('student','student','POST','/submit',{'assignment':'01'},
    {'answers':{'q1':'a'},'requestId':'try-1','version':'v1','types':['choice']}))
assert first['attemptNumber'] == 1 and first['state']['totalEarned'] == 1
assert first['selectedTypes'] == ['choice'] and len(first['questions']) == 1

profile = api['route'](event('profile-student','student','GET','/profile'))
assert profile == {'email':'','emailVerified':False}
try:
    api['route'](event('profile-student','student','POST','/submit',{'assignment':'01'},
        {'answers':{'q1':'a'},'requestId':'blocked','version':'v1','types':['choice']}))
except api['Invalid'] as error:
    assert error.args == (428,)
else:
    raise AssertionError('Unverified student submitted work')
api['route'](event('profile-student','student','POST','/profile',body={'email':'Learner@Example.org'}))
verified = api['route'](event('profile-student','student','POST','/profile/verify',body={'code':'123456'}))
assert verified == {'email':'learner@example.org','emailVerified':True}

second = api['route'](event('student','student','POST','/submit',{'assignment':'01'},
    {'answers':{'q4':'私の文です'},'requestId':'try-2','version':'v1','types':['write']}))
assert second['attemptNumber'] == 2 and second['state']['phase'] == 'PENDING'

roster_view = api['route'](event('teacher','teacher','GET','/class',{'assignment':'01'}))
attempts = [row for row in roster_view['students'] if row['uid'] == 'student']
assert {row['attemptId'] for row in attempts} == {'try-1','try-2'}

review = api['route'](event('teacher','teacher','GET','/review/student',
                            {'assignment':'01','attempt':'try-2'}))
assert review['attemptId'] == 'try-2' and [q['id'] for q in review['questions']] == ['q4']
released = api['route'](event('teacher','teacher','POST','/review/student',
    {'assignment':'01','attempt':'try-2'},
    {'marks':{'q4':{'points':1,'feedback':'Tốt'}},'revision':0,'release':True}))
assert released['state']['totalEarned'] == 1 and released['marks']['q4']['feedback'] == 'Tốt'
grade_notice = db.items[('MAIL#n3','GRADE#01#student#try-2')]
assert grade_notice['recipient'] == 'student@example.org' and grade_notice['kind'] == 'GRADED'

latest = api['route'](event('student','student','GET','/class',{'assignment':'01'}))
assert latest['attemptId'] == 'try-2' and latest['state']['phase'] == 'RELEASED'
fresh = api['route'](event('student','student','GET','/class',{'assignment':'01','attempt':'new'}))
assert 'state' not in fresh and len(fresh['questions']) == 4

legacy = api['route'](event('legacy-student','student','POST','/submit',{'assignment':'01'},
    {'answers':{'q2':'正解'},'requestId':'legacy-try-2','version':'v1','types':['fill']}))
assert legacy['attemptNumber'] == 2
assert db.items[(work,'ATTEMPT#legacy-student#legacy')]['attemptNumber'] == 1
assert db.items[(work,'WORK#legacy-student#legacy')]['answers'] == {'q1':'a'}
legacy_overview = api['route'](event('legacy-student','student','GET','/class',{'assignment':'all'}))
legacy_task = legacy_overview['assignments'][0]
assert legacy_task['attempts'] == 2 and len(legacy_task['history']) == 2

deleted = api['route'](event('teacher','teacher','POST','/students',body={'uid':'delete-me','permanent':True}))
assert deleted == {'deleted':True,'username':'delete-me'}
assert pool.deleted == [{'UserPoolId':'local','Username':'delete-me'}]
assert not any('delete-me' in pk or 'delete-me' in sk for pk,sk in db.items)
print('Multiple attempts, scoped scores and teacher grading verified.')
