"""HTTP API Lambda. Identity comes exclusively from the API Gateway JWT authorizer."""
import json
import os
import re
import unicodedata
from datetime import datetime, timezone
from decimal import Decimal

import boto3
from boto3.dynamodb.types import TypeSerializer, TypeDeserializer

db = boto3.client('dynamodb')
table = os.environ['TABLE']
encode = TypeSerializer().serialize
decode = TypeDeserializer().deserialize
roster = 'CLASS#n3'


class Invalid(Exception):
    pass


def require(ok, status=400):
    if not ok:
        raise Invalid(status)


def fields(**values):
    return {k: encode(v) for k,v in values.items()}


def read(pk, sk):
    item = db.get_item(TableName=table, Key=fields(PK=pk,SK=sk), ConsistentRead=True).get('Item', {})
    return {k:decode(v) for k,v in item.items()}


def listing(pk, prefix):
    page = {}
    while True:
        rows = db.query(TableName=table, ConsistentRead=True,
                        KeyConditionExpression='PK = :pk AND begins_with(SK, :p)',
                        ExpressionAttributeValues={':pk':encode(pk), ':p':encode(prefix)}, **page)
        for item in rows['Items']:
            yield {k:decode(v) for k,v in item.items()}
        if not rows.get('LastEvaluatedKey'):
            return
        page = {'ExclusiveStartKey':rows['LastEvaluatedKey']}


def guard(pk, sk, condition, values):
    return {'ConditionCheck':dict(TableName=table, Key=fields(PK=pk,SK=sk),
                                  ConditionExpression=condition, ExpressionAttributeValues=values)}


def put(work, sk, **attributes):
    return {'Put':dict(TableName=table, Item=fields(PK=work, SK=sk, **attributes),
                       ConditionExpression='attribute_not_exists(PK)')}


def normalize(value):
    return re.sub(r'[\s、。,.]', '', unicodedata.normalize('NFKC',value))


def grade(questions, rules, answers):
    require(isinstance(answers,dict) and set(answers) == set(rules))
    scores = {}
    for q in questions:
        i, kind = q['id'], q['type']
        value = answers[i]
        if kind == 'choice':
            require(isinstance(value,str) and value in q['choices'])
        elif kind == 'order':
            require(isinstance(value,list) and all(isinstance(v,str) for v in value)
                    and sorted(value) == sorted(q['parts']))
        elif kind in ('fill','write'):
            require(isinstance(value,str) and len(value) <= (60 if kind == 'fill' else 300) and normalize(value))
            if kind == 'write':
                continue
            value = normalize(value)
        else:
            raise Invalid(400)
        scores[i] = int(value in rules[i]['accepted'])
    return scores


def unique(pairs):
    require(len(dict(pairs)) == len(pairs))
    return dict(pairs)


def overview(uid, teacher, active):
    for task in listing(roster, 'ASSIGN#'):
        number = task['SK'].split('#')[1]
        partition = roster + '#' + task['SK']
        item = dict(number=number, title=task.get('title','Ôn ngữ pháp'), version=task['quizVersion'],
                    count=task.get('questionCount',40), manual=task.get('writingCount',10))
        item['locked'] = task['phase']=='LOCKED'
        if teacher:
            phases = [row['phase'] for row in listing(partition, 'STATE#') if row['SK'][6:] in active]
            item.update(submitted=len(phases), pending=phases.count('PENDING'))
        else:
            state = read(partition, 'STATE#'+uid)
            if not state and task['phase'] not in ('OPEN','LOCKED'):
                continue
            if state:
                item['state'] = {k:v for k,v in state.items() if k not in ('PK','SK','releasedBy')}
                if state['phase']=='RELEASED' and state['manualMax']:
                    marks = read(partition,'REVIEW#'+uid).get('marks',{})
                    item['feedback'] = any(m['feedback'].strip() for m in marks.values())
        yield item


def payload(event):
    raw = event.get('body') or ''
    require(not event.get('isBase64Encoded') and len(raw)<=32000)
    body = json.loads(raw, object_pairs_hook=unique)
    require(isinstance(body,dict))
    return body


def enroll_student(body, auth, uid):
    require(set(body)=={'username','password'})
    name, password = body['username'], body['password']
    require(isinstance(name,str) and re.fullmatch('[a-z][a-z0-9-]{2,31}',name))
    require(not name.startswith(('teacher','admin')))
    require(isinstance(password,str) and re.fullmatch('[!-~]{8,64}',password)
            and re.search('[a-z]',password) and re.search('[0-9]',password))
    pool = boto3.client('cognito-idp')
    try:
        user = pool.admin_create_user(UserPoolId=os.environ['POOL'], Username=name,
                                      TemporaryPassword=password, MessageAction='SUPPRESS')['User']
    except pool.exceptions.UsernameExistsException:
        raise Invalid(409)
    except (pool.exceptions.InvalidPasswordException, pool.exceptions.InvalidParameterException):
        raise Invalid(400)
    except pool.exceptions.TooManyRequestsException:
        raise Invalid(429)
    require(user['UserStatus']=='FORCE_CHANGE_PASSWORD',503)
    sub = next(a['Value'] for a in user['Attributes'] if a['Name']=='sub')
    try:
        db.transact_write_items(TransactItems=[auth,
            put(roster,'MEMBER#'+sub,classRole='student',displayName=name,createdBy=uid),
            put('USER#'+sub,roster)])
    except db.exceptions.ClientError:
        # Cognito already owns the name. Fail closed until an admin reconciles membership.
        raise Invalid(503)
    return {'username':name}


def edit_assignment(event, method, auth, task, number):
    require(number in ('03','04','05','06','07') and task['phase'] in ('OPEN','LOCKED'),400)
    quiz, version = task.get('quizPK','QUIZ#n3'), task['quizVersion']
    prompts = read(quiz,version+'#PROMPTS')['questions']
    rules = read(quiz,version+'#KEY')['rules']
    rev = task.get('revision',0)
    bank = []
    for q in prompts:
        options = sorted(q['choices'])
        rule = rules[q['id']]
        bank.append(dict(prompt=q['prompt'], choices=[q['choices'][k] for k in options],
                         correct=options.index(rule['accepted'][0]), why=rule['why']))
    if method=='GET':
        return dict(title=task['title'], locked=task['phase']=='LOCKED', revision=rev, questions=bank)
    body = payload(event)
    require(set(body)=={'title','locked','revision','questions'})
    title, locked, questions = body['title'], body['locked'], body['questions']
    require(isinstance(title,str) and 1<=len(title.strip())<=80 and title.isprintable())
    require(type(locked) is bool and type(body['revision']) is int)
    require(body['revision']==rev,409)
    require(isinstance(questions,list) and len(questions)==len(prompts)==10)
    writes = [auth]
    for prompt, q in zip(prompts,questions):
        require(isinstance(q,dict) and set(q)=={'prompt','choices','correct','why'})
        opts, correct = q['choices'], q['correct']
        require(isinstance(opts,list) and len(opts)==4 and type(correct) is int and 0<=correct<4)
        for val,limit in [(q['prompt'],400),(q['why'],600),*((v,100) for v in opts)]:
            require(isinstance(val,str) and val.strip() and len(val)<=limit)
        require(len({unicodedata.normalize('NFKC',s.strip()) for s in opts})==4)
        prompt.update(prompt=q['prompt'],choices={'opt'+str(i):v for i,v in enumerate(opts)})
        rules[prompt['id']] = dict(accepted=['opt'+str(correct)],answer=opts[correct],why=q['why'])
    if questions!=bank:
        version = f'V#{number}-edit-{rev+1}'
        writes.extend([put(quiz,version+'#PROMPTS',questions=prompts),put(quiz,version+'#KEY',rules=rules)])
    condition = 'revision = :old' if 'revision' in task else 'attribute_not_exists(revision)'
    values = {':title':encode(title.strip()),':phase':encode('LOCKED' if locked else 'OPEN'),
              ':next':encode(rev+1),':version':encode(version)}
    if 'revision' in task:
        values[':old'] = encode(rev)
    writes.append({'Update':dict(TableName=table,Key=fields(PK=roster,SK=task['SK']),
        ConditionExpression='attribute_exists(PK) AND '+condition,
        UpdateExpression='SET title = :title, phase = :phase, revision = :next, quizVersion = :version',
        ExpressionAttributeValues=values)})
    db.transact_write_items(TransactItems=writes)
    return {'revision':rev+1}


def route(event):
    ctx = event['requestContext']
    claims = ctx['authorizer']['jwt']['claims']
    require(claims.get('token_use') == 'access',403)
    uid = claims['sub']
    user = read(roster,'MEMBER#'+uid)
    role = user.get('classRole')
    require(role in ('teacher','student'),403)
    teacher = role == 'teacher'
    auth = guard(roster,'MEMBER#'+uid,'classRole = :r',{':r':encode(role)})
    path, method = event['rawPath'],ctx['http']['method']
    if (method,path)==('POST','/students'):
        require(teacher,403)
        body = payload(event)
        if set(body)=={'uid','active'}:
            target, active = body['uid'], body['active']
            require(isinstance(target,str) and re.fullmatch('[a-zA-Z0-9-]{1,64}',target) and type(active) is bool)
            require(target!=uid,403)
            change = {'Update':dict(TableName=table, Key=fields(PK=roster,SK='MEMBER#'+target),
                ConditionExpression='classRole = :old', UpdateExpression='SET classRole = :new',
                ExpressionAttributeValues={':old':encode('removed' if active else 'student'),
                                           ':new':encode('student' if active else 'removed')})}
            db.transact_write_items(TransactItems=[auth,change])
            return {'active':active}
        return enroll_student(body,auth,uid)
    info = {'role':role,'name':user['displayName'],'uid':uid}
    number = (event.get('queryStringParameters') or {}).get('assignment','01')
    if number=='all' and (method,path)==('GET','/class'):
        active = set()
        if teacher:
            info['people'] = [dict(uid=row['SK'][7:], name=row['displayName'], active=row['classRole']=='student')
                              for row in listing(roster,'MEMBER#') if row['classRole'] in ('student','removed')]
            active = {s['uid'] for s in info['people'] if s['active']}
        info['assignments'] = list(overview(uid,teacher,active))
        return info
    require(re.fullmatch('[0-9]{2,4}', number),400)
    assignment = 'ASSIGN#'+number
    work = roster + '#' + assignment
    task = read(roster,assignment)
    require(task,404)
    if path=='/assignment' and method in ('GET','POST'):
        require(teacher,403)
        return edit_assignment(event,method,auth,task,number)
    if not teacher:
        require(task['phase']!='LOCKED',423)
    info.update(number=number,title=task.get('title','Ôn ngữ pháp'))
    quiz = task.get('quizPK','QUIZ#n3')
    if teacher and (method,path) == ('GET','/class'):
        states = {row['SK'][6:]:row for row in listing(work,'STATE#')}
        info['students'] = [dict(uid=row['SK'][7:], name=row['displayName'],
                                 state=states.get(row['SK'][7:])) for row in listing(roster,'MEMBER#')
                            if row['classRole']=='student']
        return info

    if teacher:
        match = re.fullmatch('/review/([a-zA-Z0-9-]{1,64})',path)
        require(match and method in ('GET','POST'),404)
        target = match[1]
        student = read(roster,'MEMBER#'+target)
        require(student.get('classRole')=='student',404)
        info['name'] = student['displayName']
    else:
        require((method,path) in [('GET','/class'),('POST','/submit')],403)
        target = uid

    version = task['quizVersion']
    stateKey, workKey, reviewKey = 'STATE#'+target,'WORK#'+target,'REVIEW#'+target
    state = read(work,stateKey)
    require(not teacher or state,404)
    require(teacher or state or task['phase']=='OPEN',403)
    saved = read(work,workKey) if state else {}
    if saved:
        version = saved['quizVersion']
    questions = read(quiz,version+'#PROMPTS')['questions']
    info.update(questions=questions, version=version)
    if not teacher and method=='GET' and not state:
        return info
    rules = read(quiz,version+'#KEY')['rules']
    now = datetime.now(timezone.utc).isoformat()
    if method=='POST':
        body = payload(event)
        if not teacher:
            require(set(body)=={'answers','requestId','version'})
            require(body['version']==version,409)
            token = body['requestId']
            require(isinstance(token,str) and re.fullmatch('[a-zA-Z0-9-]{1,64}',token))
            if state:
                require(saved['requestId']==token and saved['answers']==body['answers'],409)
            else:
                scores = grade(questions,rules,body['answers'])
                saved = dict(quizVersion=version,answers=body['answers'],autoScores=scores,submittedAt=now,requestId=token)
                state = dict(phase='PENDING',autoEarned=sum(scores.values()),autoMax=len(scores),
                             manualMax=len(rules)-len(scores),submittedAt=now)
                if not state['manualMax']:
                    state.update(phase='RELEASED',manualEarned=0,totalEarned=state['autoEarned'],releasedAt=now)
                taskGuard = guard(roster,assignment,'phase = :s AND quizVersion = :v AND (attribute_not_exists(dueAt) OR dueAt >= :now)',
                                  {':s':encode('OPEN'),':v':encode(version),':now':encode(now)})
                lesson = 'Bài 1 & 2' if number=='01' else 'Bài '+str(int(number))
                notice = put('MAIL#n3',number+'#'+uid,student=user['displayName'],lesson=lesson,title=info['title'],
                             submittedAt=now,phase=state['phase'])
                db.transact_write_items(TransactItems=[auth,taskGuard,put(work,workKey,**saved),put(work,stateKey,**state),notice])
        else:
            require(state['phase']=='PENDING' and state['manualMax'],409)
            require(set(body)=={'marks','revision','release'} and type(body['release']) is bool)
            marks, rev = body['marks'],body['revision']
            require(type(rev) is int and 0<=rev<100000 and isinstance(marks,dict))
            manual = {q['id'] for q in questions if q['type']=='write'}
            require(set(marks)<=manual and (not body['release'] or set(marks)==manual))
            for mark in marks.values():
                require(isinstance(mark,dict) and set(mark)=={'points','feedback'})
                require(type(mark['points']) is int and mark['points'] in (0,1))
                require(isinstance(mark['feedback'],str) and len(mark['feedback'])<=500)
            review = put(work,reviewKey,revision=rev+1,reviewer=uid,marks=marks,updatedAt=now)
            if rev:
                review['Put'].update(ConditionExpression='revision = :r',ExpressionAttributeValues={':r':encode(rev)})
            pending = {':p':encode('PENDING')}
            action = guard(work,stateKey,'phase = :p',pending)
            if body['release']:
                total = sum(m['points'] for m in marks.values())
                action = {'Update':dict(TableName=table,Key=fields(PK=work,SK=stateKey),
                    ConditionExpression='phase = :p',
                    UpdateExpression='SET phase = :done, manualEarned = :m, totalEarned = autoEarned + :m, releasedBy = :u, releasedAt = :t',
                    ExpressionAttributeValues={**pending,':done':encode('RELEASED'),':m':encode(total),':u':encode(uid),':t':encode(now)})}
            db.transact_write_items(TransactItems=[auth,review,action])
            state = read(work,stateKey)

    info.update(state={k:v for k,v in state.items() if k not in ('PK','SK','releasedBy')},
                answers=saved['answers'],scores=saved['autoScores'])
    released = state['phase']=='RELEASED'
    info['solutions'] = {i:{'answer':rule['answer'],'why':rule['why']} for i,rule in rules.items()
                         if teacher or released or i in saved['autoScores']}
    if (teacher or released) and state['manualMax']:
        review = read(work,reviewKey)
        info['marks'] = review.get('marks',{})
        if teacher:
            info['revision'] = review.get('revision',0)
    return info


def handler(event,context):
    try:
        data = route(event)
        status = 200
    except Invalid as e:
        status,data = e.args[0],{}
    except (json.JSONDecodeError,UnicodeError,RecursionError):
        status,data = 400,{}
    except db.exceptions.TransactionCanceledException:
        status,data = 409,{}
    return {'statusCode':status,'headers':{'content-type':'application/json','cache-control':'no-store'},
            'body':json.dumps(data,default=lambda v:int(v) if isinstance(v,Decimal) else str(v),ensure_ascii=False)}
