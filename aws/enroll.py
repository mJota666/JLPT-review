"""Initialize N3 v1 and issue invite-only pilot accounts. Run at repository root."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import unicodedata
import re

stack = 'jlpt-pilot'
region = 'ap-southeast-1'
private = Path(os.environ['LOCALAPPDATA']) / 'JLPT-Pilot'


def aws(service, operation, **args):
    # Keep credentials out of process arguments and source control.
    with tempfile.TemporaryDirectory(dir=private) as folder:
        request = Path(folder) / 'input.json'
        request.write_text(json.dumps(args), encoding='ascii')
        p = subprocess.run(['aws',service,operation,'--cli-input-json','file://'+str(request),
                            '--region',region,'--output','json','--no-cli-pager'],capture_output=True)
        if p.returncode:
            code = re.search(rb'\(([A-Za-z]+)\)',p.stderr)
            raise RuntimeError(operation + ' failed: ' + (code[1].decode() if code else 'CLI error'))
        return json.loads(p.stdout or '{}')


def value(v):
    if isinstance(v,str):
        return {'S':v}
    if isinstance(v,list):
        return {'L':[value(x) for x in v]}
    if isinstance(v,dict):
        return {'M':{k:value(x) for k,x in v.items()}}
    return {'N':str(v)}


def create(pk,sk,**data):
    return {'Put':{'TableName':config['TableName'],'Item':value(dict(PK=pk,SK=sk,**data))['M'],
                   'ConditionExpression':'attribute_not_exists(PK)'}}


def seed():
    bank = json.loads(subprocess.check_output(['node','-e',
        "const fs=require('node:fs'),vm=require('node:vm');console.log(JSON.stringify(vm.runInNewContext(fs.readFileSync('dist/n3-data.js','utf8')+';questions')))"]))
    assert len(bank)==40
    prompts,rules = compile_questions(bank)
    aws('dynamodb','transact-write-items',TransactItems=[
        create('CLASS#n3','META',name='JLPT N3'),
        create('CLASS#n3','ASSIGN#01',quizVersion='V#1',phase='OPEN'),
        create('QUIZ#n3','V#1#PROMPTS',questions=prompts),
        create('QUIZ#n3','V#1#KEY',rules=rules)])


def compile_questions(bank):
    prompts,rules = [],{}
    for n,q in enumerate(bank,1):
        i = f'q{n:03}'
        kind = q['type']
        prompt = dict(id=i,type=kind,schemaVersion=1,maxPoints=1,grading='teacher' if kind=='write' else 'auto')
        for key in ('prompt','hint'):
            if key in q:
                prompt[key] = q[key]
        rule = dict(answer=q['answer'],why=q['why'])
        accepted = [q['answer'],*q.get('variants',[])]
        if kind=='choice':
            prompt['choices'] = {'opt'+str(j):s for j,s in enumerate(q['choices'])}
            rule['accepted'] = [k for k,v in prompt['choices'].items() if v==q['answer']]
        elif kind=='order':
            prompt['parts'] = {'p'+str(j):s for j,s in enumerate(q['parts'])}
            rule['accepted'] = [sorted(prompt['parts'],key=lambda k:a.index(prompt['parts'][k])) for a in accepted]
        elif kind=='fill':
            rule['accepted'] = [re.sub(r'[\s、。,.]','',unicodedata.normalize('NFKC',a)) for a in accepted]
        elif kind!='write':
            raise ValueError(kind)
        prompts.append(prompt)
        rules[i] = rule
    return prompts,rules


def publish_choices(source):
    connect()
    writes = []
    for task in json.loads(source.read_text(encoding='utf8')):
        number, bank = task['number'], task['questions']
        if not re.fullmatch('[0-9]{2,4}',number) or not task['title'].strip() or len(bank)!=10:
            raise ValueError('Invalid assignment')
        for q in bank:
            if (q['type']!='choice' or not q['prompt'].strip() or not q['why'].strip()
                    or len(q['choices'])!=4 or len(set(q['choices']))!=4 or q['answer'] not in q['choices']):
                raise ValueError('Invalid question in assignment '+number)
        prompts,rules = compile_questions(bank)
        version = 'V#'+number+'-1'
        writes.extend([
            create('CLASS#n3','ASSIGN#'+number,quizVersion=version,phase='OPEN',
                   title=task['title'],questionCount=len(prompts),writingCount=0),
            create('QUIZ#n3',version+'#PROMPTS',questions=prompts),
            create('QUIZ#n3',version+'#KEY',rules=rules)])
    aws('dynamodb','transact-write-items',TransactItems=writes)


def enroll(username,role):
    pool = config['PoolId']
    dest = private / (username+'.txt')
    if not re.fullmatch('[a-z0-9-]{3,32}',username) or role not in ('teacher','student'):
        raise ValueError('Invalid account')
    if not dest.exists():
        password = secrets.token_urlsafe(21)+'aA9!'
        with dest.open('x',encoding='utf8') as f:
            f.write(f'{username}\n{password}\nhttps://mjota666.github.io/JLPT-review/classroom.html\n')
    try:
        user = aws('cognito-idp','admin-get-user',UserPoolId=pool,Username=username)
    except RuntimeError as err:
        if 'UserNotFoundException' not in str(err):
            raise
        aws('cognito-idp','admin-create-user',UserPoolId=pool,Username=username,MessageAction='SUPPRESS',
            TemporaryPassword=dest.read_text(encoding='utf8').splitlines()[1])
        user = aws('cognito-idp','admin-get-user',UserPoolId=pool,Username=username)
    uid = next(a['Value'] for a in user['UserAttributes'] if a['Name']=='sub')
    prior = aws('dynamodb','get-item',TableName=config['TableName'],ConsistentRead=True,
                Key=value(dict(PK='CLASS#n3',SK='MEMBER#'+uid))['M']).get('Item')
    if prior:
        if prior['classRole']['S']!=role:
            raise ValueError('Conflicting role')
    else:
        aws('dynamodb','transact-write-items',TransactItems=[
            create('CLASS#n3','MEMBER#'+uid,classRole=role,displayName=username),
            create('USER#'+uid,'CLASS#n3')])
    print(username,role,user['UserStatus'],flush=True)


def connect():
    global config
    if not private.is_dir():
        raise RuntimeError('Create a restricted local credential folder first')
    outputs = aws('cloudformation','describe-stacks',StackName=stack)['Stacks'][0]['Outputs']
    config = {v['OutputKey']:v['OutputValue'] for v in outputs}


if __name__=='__main__':
    connect()
    task = aws('dynamodb','get-item',TableName=config['TableName'],ConsistentRead=True,
               Key=value(dict(PK='CLASS#n3',SK='ASSIGN#01'))['M'])
    if not task.get('Item'):
        seed()
    if os.environ.get('JLPT_INITIAL_TEACHER'):
        enroll(os.environ['JLPT_INITIAL_TEACHER'],'teacher')
