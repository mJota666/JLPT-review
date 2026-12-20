"""Integration check against DynamoDB Local only. Uses fake identities and answers."""
import json
import subprocess
from pathlib import Path
from uuid import uuid4

import botocore.session
from botocore.config import Config

root = Path(__file__).resolve().parents[1]
schema = json.loads((root / 'aws/classroom.json').read_text())['Resources']['Classroom']['Properties']
questions = json.loads(subprocess.check_output([
    'node', '-e', "const fs=require('node:fs'),vm=require('node:vm');"
    "console.log(JSON.stringify(vm.runInNewContext(fs.readFileSync('dist/n3-data.js','utf8')+';questions')))"
], cwd=root))
assert len(questions) == 40
db = botocore.session.get_session().create_client(
    'dynamodb', region_name='us-east-1', endpoint_url='http://127.0.0.1:8000',
    aws_access_key_id='local', aws_secret_access_key='local', config=Config(proxies={}))
table = 'jlpt-test-' + uuid4().hex
roster = 'CLASS#n3'
assignment = 'ASSIGN#01'
work = roster + '#' + assignment


def attrs(**fields):
    return {k: {'N': str(v)} if isinstance(v, int) else {'S': v} for k, v in fields.items()}


def key(pk, sk):
    return attrs(PK=pk, SK=sk)


def create(pk, sk, **fields):
    return {'Put': dict(TableName=table, Item={**key(pk, sk), **fields},
                        ConditionExpression='attribute_not_exists(PK)')}


def require(pk, sk, condition, **values):
    return {'ConditionCheck': dict(TableName=table, Key=key(pk, sk),
                                   ConditionExpression=condition,
                                   ExpressionAttributeValues={':' + k: v for k, v in attrs(**values).items()})}


def member(user, role):
    return require(roster, 'MEMBER#' + user, 'classRole = :r', r=role)


def get(sk):
    return db.get_item(TableName=table, Key=key(work, sk), ConsistentRead=True).get('Item')


def transact(*items, reject=False):
    try:
        db.transact_write_items(TransactItems=list(items))
    except db.exceptions.TransactionCanceledException as err:
        if not reject or not any(r['Code'] == 'ConditionalCheckFailed' for r in err.response['CancellationReasons']):
            raise
    else:
        assert not reject, 'Invalid write was accepted'


def dashboard():
    rows, page = [], {}
    while True:
        result = db.query(TableName=table, ConsistentRead=True, Limit=13,
                          KeyConditionExpression='PK = :pk AND begins_with(SK, :prefix)',
                          ExpressionAttributeValues={':pk': {'S': work}, ':prefix': {'S': 'STATE#'}}, **page)
        rows.extend(result['Items'])
        if not result.get('LastEvaluatedKey'):
            return rows
        page = {'ExclusiveStartKey': result['LastEvaluatedKey']}


def student_result(sub):
    # Fixture for an authenticated student. Only the released projection may include writing feedback.
    state = get('STATE#' + sub)
    if state['phase']['S'] == 'RELEASED':
        return state, get('REVIEW#' + sub)['marks']
    return state, None


def run():
    transact(create(roster, assignment, **attrs(phase='OPEN', quizVersion='n3-v1')),
             create(roster, 'MEMBER#teacher', **attrs(classRole='teacher')))
    answers, scores, marks = {}, {}, {}
    for index, q in enumerate(questions):
        qid = f'q{index+1:03}'
        if q['type'] == 'choice':
            answers[qid] = {'S': 'opt' + str((q['choices'].index(q['answer']) + (index < 4)) % 4)}
        elif q['type'] == 'order':
            order = sorted(range(len(q['parts'])), key=lambda n: q['answer'].index(q['parts'][n]))
            answers[qid] = {'L': [{'S': 'p' + str(n)} for n in order]}
        else:
            answers[qid] = {'S': q['answer']}
        if q['type'] == 'write':
            marks[qid] = {'M': attrs(points=int(len(marks) < 8), feedback='Nhận xét riêng')}
        else:
            scores[qid] = {'N': str(int(index >= 4))}
    assert len(scores) == 30 and len(marks) == 10

    def submit(user, reject=False):
        transact(member(user, 'student'),
                 require(roster, assignment, 'phase = :s AND quizVersion = :v', s='OPEN', v='n3-v1'),
                 create(work, 'STATE#' + user, **attrs(phase='PENDING', autoEarned=26, autoMax=30, manualMax=10)),
                 create(work, 'WORK#' + user, answers={'M': answers}, autoScores={'M': scores},
                        **attrs(quizVersion='n3-v1', requestId=user + '-request')), reject=reject)

    submit('outsider', reject=True)
    assert get('WORK#outsider') is None and get('STATE#outsider') is None
    for n in range(1, 101):
        user = f's{n:03}'
        transact(create(roster, 'MEMBER#' + user, **attrs(classRole='student')),
                 create('USER#' + user, roster))
        submit(user)
        if n in (5, 100):
            rows = dashboard()
            assert len(rows) == n and all('answers' not in r for r in rows)
            print(n, 'students,', len(rows), 'dashboard records')
    submit('s001', reject=True)
    assert len(get('WORK#s001')['answers']['M']) == 40

    draft = create(work, 'REVIEW#s001', marks={'M': marks}, **attrs(revision=1, reviewer='teacher'))
    pending = require(work, 'STATE#s001', 'phase = :s', s='PENDING')
    transact(member('s002', 'teacher'), pending, draft, reject=True)
    transact(member('teacher', 'teacher'), pending, draft)
    assert student_result('s001')[1] is None

    def release(revision, reject=False):
        transact(member('teacher', 'teacher'),
                 require(work, 'REVIEW#s001', 'revision = :r', r=revision),
                 {'Update': dict(TableName=table, Key=key(work, 'STATE#s001'),
                                 ConditionExpression='phase = :pending',
                                 UpdateExpression='SET phase = :done, manualEarned = :m, totalEarned = autoEarned + :m',
                                 ExpressionAttributeValues={':pending': {'S': 'PENDING'}, ':done': {'S': 'RELEASED'},
                                                            ':m': {'N': '8'}})}, reject=reject)

    release(0, reject=True)
    assert student_result('s001')[1] is None
    release(1)
    release(1, reject=True)
    state, feedback = student_result('s001')
    assert state['totalEarned']['N'] == '34' and len(feedback['M']) == 10
    assert student_result('s002')[1] is None
    assert sum(row['phase']['S'] == 'PENDING' for row in dashboard()) == 99
    print('Duplicate, membership, draft, stale review, release and pagination checks passed.')


if __name__ == '__main__':
    db.create_table(TableName=table, AttributeDefinitions=schema['AttributeDefinitions'],
                    KeySchema=schema['KeySchema'], ProvisionedThroughput=schema['ProvisionedThroughput']['Fn::If'][1])
    try:
        run()
    finally:
        db.delete_table(TableName=table)
