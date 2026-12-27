"""Build the pilot stack locally. Contains no credentials or student data."""
import json
from base64 import b64encode
from pathlib import Path

here = Path(__file__).parent
stack = json.loads((here / 'classroom.json').read_text())
stack.setdefault('Metadata',{}).setdefault('AWSToolsMetrics',{})['AWSAgentToolkit']='aws-cloudformation@3'
resources = stack['Resources']
site = 'https://mjota666.github.io'
page = site + '/JLPT-review/classroom.html'


def ref(name):
    return {'Ref': name}


def sub(value):
    return {'Fn::Sub': value}


def add(name, kind, **properties):
    resources[name] = {'Type': 'AWS::' + kind, 'Properties': properties}


add('Pool', 'Cognito::UserPool', UserPoolTier='LITE',
    AdminCreateUserConfig={'AllowAdminCreateUserOnly': True},
    AutoVerifiedAttributes=['email'],
    UsernameConfiguration={'CaseSensitive': False},
    AccountRecoverySetting={'RecoveryMechanisms': [{'Name': 'verified_email', 'Priority': 1}]},
    Policies={'PasswordPolicy': dict(MinimumLength=8, RequireLowercase=True, RequireUppercase=False,
                                     RequireNumbers=True, RequireSymbols=False, TemporaryPasswordValidityDays=7)})
resources['Pool'].update(DeletionPolicy='Retain', UpdateReplacePolicy='Retain')
add('Login', 'Cognito::UserPoolDomain', UserPoolId=ref('Pool'), ManagedLoginVersion=1,
    Domain=sub('jlpt-${AWS::StackName}-${AWS::AccountId}'))
add('Client', 'Cognito::UserPoolClient', UserPoolId=ref('Pool'), GenerateSecret=False,
    AllowedOAuthFlowsUserPoolClient=True, AllowedOAuthFlows=['code'],
    AllowedOAuthScopes=['openid','aws.cognito.signin.user.admin'],
    SupportedIdentityProviders=['COGNITO'], ExplicitAuthFlows=['ALLOW_REFRESH_TOKEN_AUTH'],
    CallbackURLs=[page], LogoutURLs=[page], PreventUserExistenceErrors='ENABLED',
    EnableTokenRevocation=True, AccessTokenValidity=1, IdTokenValidity=1, RefreshTokenValidity=1,
    TokenValidityUnits=dict(AccessToken='hours', IdToken='hours', RefreshToken='days'))
add('Logs', 'Logs::LogGroup', LogGroupName=sub('/aws/lambda/${AWS::StackName}-api'), RetentionInDays=7)
add('Role', 'IAM::Role', AssumeRolePolicyDocument={'Version':'2012-10-17', 'Statement': [
    dict(Effect='Allow', Principal={'Service':'lambda.amazonaws.com'}, Action='sts:AssumeRole')]},
    Policies=[dict(PolicyName='ClassroomData', PolicyDocument={'Version':'2012-10-17', 'Statement': [
        dict(Effect='Allow', Action=['dynamodb:GetItem','dynamodb:Query','dynamodb:Scan','dynamodb:PutItem','dynamodb:DeleteItem',
                                     'dynamodb:UpdateItem','dynamodb:ConditionCheckItem','dynamodb:BatchWriteItem'],
             Resource=sub('${Classroom.Arn}')),
        dict(Effect='Allow', Action=['cognito-idp:AdminCreateUser','cognito-idp:AdminDeleteUser','cognito-idp:AdminGetUser'],
             Resource=sub('${Pool.Arn}')),
        dict(Effect='Allow', Action=['logs:CreateLogStream','logs:PutLogEvents'], Resource=sub('${Logs.Arn}'))]})])
add('Function', 'Lambda::Function', FunctionName=sub('${AWS::StackName}-api'),
    Role=sub('${Role.Arn}'), Runtime='python3.13', Handler='index.handler', MemorySize=256, Timeout=15,
    Environment={'Variables':{'TABLE':ref('Classroom'), 'POOL':ref('Pool')}},
    Code={'ZipFile':(here / 'api.py').read_text(encoding='utf8')})
# Keep teacher subscriptions separate from deployments and out of source control.
topic = sub('arn:${AWS::Partition}:sns:${AWS::Region}:${AWS::AccountId}:${AWS::StackName}-submissions')
stack['Parameters'].update(MailFrom=dict(Type='String',Default='',NoEcho=True),
                           MailTo=dict(Type='String',Default='',NoEcho=True))
stack['Conditions']['EmailEnabled'] = {'Fn::And':[
    {'Fn::Not':[{'Fn::Equals':[ref(key),'']}]} for key in ('MailFrom','MailTo')]}
mail_policy = dict(Effect='Allow',Action='ses:SendEmail',
    Resource=sub('arn:${AWS::Partition}:ses:${AWS::Region}:${AWS::AccountId}:identity/*'),
    Condition={'StringEquals':{'ses:FromAddress':ref('MailFrom')},
               'ForAllValues:StringEquals':{'ses:Recipients':{'Fn::Split':[',',ref('MailTo')]}},
               'Null':{'ses:Recipients':'false'}})
image = b64encode((here / 'email-header.jpg').read_bytes()).decode('ascii')
worker = (here / 'notify.py').read_text(encoding='utf8').replace("b64decode('')",f"b64decode('{image}')")
# ponytail: Inline template stays under CloudFormation's direct-upload limit; move Lambda code to S3 when it grows again.
resources['Classroom']['Properties']['StreamSpecification'] = {'StreamViewType':'KEYS_ONLY'}
stream = sub('${Classroom.StreamArn}')
add('NotifyLogs', 'Logs::LogGroup', LogGroupName=sub('/aws/lambda/${AWS::StackName}-notify'), RetentionInDays=7)
add('NotifyRole', 'IAM::Role', AssumeRolePolicyDocument=resources['Role']['Properties']['AssumeRolePolicyDocument'],
    Policies=[dict(PolicyName='SubmissionAlerts', PolicyDocument={'Version':'2012-10-17', 'Statement': [
        dict(Effect='Allow', Action=['dynamodb:DescribeStream','dynamodb:GetShardIterator','dynamodb:GetRecords',
                                     'dynamodb:ListStreams'], Resource=stream),
        dict(Effect='Allow', Action=['dynamodb:GetItem','dynamodb:DeleteItem'], Resource=sub('${Classroom.Arn}'),
             Condition={'ForAllValues:StringEquals':{'dynamodb:LeadingKeys':['MAIL#n3']},
                        'Null':{'dynamodb:LeadingKeys':'false'}}),
        dict(Effect='Allow', Action='sns:Publish', Resource=topic),
        dict(Effect='Allow', Action='ssm:GetParameter',
             Resource=sub('arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}:parameter/${AWS::StackName}/gmail')),
        {'Fn::If':['EmailEnabled',mail_policy,ref('AWS::NoValue')]},
        dict(Effect='Allow', Action=['logs:CreateLogStream','logs:PutLogEvents'], Resource=sub('${NotifyLogs.Arn}'))]})])
resources['NotifyRole']['Metadata'] = {'com.aws.cloudformation.Context':{
    'why':'Read only the classroom Gmail credential. SES sandbox also checks recipient identities.',
    'must':['Restrict From to MailFrom and every recipient, including BCC, to MailTo.']}}
add('Notify', 'Lambda::Function', FunctionName=sub('${AWS::StackName}-notify'),
    Role=sub('${NotifyRole.Arn}'), Runtime='python3.13', Handler='index.handler', Timeout=20,
    Environment={'Variables':{'TABLE':ref('Classroom'),'TOPIC':topic,'CLASS_URL':page+'#n3',
                              'GMAIL_PARAMETER':sub('/${AWS::StackName}/gmail'),
                              'MAIL_FROM':{'Fn::If':['EmailEnabled',ref('MailFrom'),'']},'MAIL_TO':ref('MailTo')}},
    Code={'ZipFile':worker})
resources['Notify']['Metadata'] = {'com.aws.cloudformation.Context':{
    'why':'Prefer Gmail after sender consent. Keep SES available during setup.',
    'must':['Keep OAuth credentials in an encrypted parameter outside the template.']}}
add('SubmissionStream', 'Lambda::EventSourceMapping', EventSourceArn=stream, FunctionName=ref('Notify'),
    StartingPosition='TRIM_HORIZON', BatchSize=1,
    FilterCriteria={'Filters':[{'Pattern':json.dumps({'dynamodb':{'Keys':{'PK':{'S':['MAIL#n3']}}}})}]})

add('Api', 'ApiGatewayV2::Api', ProtocolType='HTTP', Name=ref('AWS::StackName'),
    CorsConfiguration=dict(AllowOrigins=[site], AllowHeaders=['authorization','content-type'],
                           AllowMethods=['GET','POST'], MaxAge=300))
add('Jwt', 'ApiGatewayV2::Authorizer', ApiId=ref('Api'), Name='Login', AuthorizerType='JWT',
    IdentitySource=['$request.header.Authorization'],
    JwtConfiguration=dict(Audience=[ref('Client')], Issuer=sub('https://cognito-idp.${AWS::Region}.amazonaws.com/${Pool}')))
add('Integration', 'ApiGatewayV2::Integration', ApiId=ref('Api'), IntegrationType='AWS_PROXY',
    IntegrationUri=sub('${Function.Arn}'), PayloadFormatVersion='2.0', IntegrationMethod='POST')
add('Invoke', 'Lambda::Permission', FunctionName=ref('Function'), Action='lambda:InvokeFunction',
    Principal='apigateway.amazonaws.com',
    SourceArn=sub('arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/*'))
routes = {'ClassRoute':'GET /class', 'SubmitRoute':'POST /submit', 'EnrollRoute':'POST /students',
          'EditRoute':'POST /assignment', 'EditorRoute':'GET /assignment',
          'ProfileRoute':'GET /profile', 'ProfileUpdateRoute':'POST /profile',
          'ProfileVerifyRoute':'POST /profile/verify',
          'ReadReviewRoute':'GET /review/{student}', 'GradeRoute':'POST /review/{student}'}
for name, route in routes.items():
    add(name, 'ApiGatewayV2::Route', ApiId=ref('Api'), RouteKey=route,
        Target=sub('integrations/${Integration}'), AuthorizationType='JWT',
        AuthorizationScopes=['openid'], AuthorizerId=ref('Jwt'))
add('Stage', 'ApiGatewayV2::Stage', ApiId=ref('Api'), StageName='$default', AutoDeploy=True,
    DefaultRouteSettings=dict(ThrottlingBurstLimit=20,ThrottlingRateLimit=10))
resources['Stage']['DependsOn'] = [*routes,'Invoke']
for k,v in dict(PoolId=ref('Pool'), ClientId=ref('Client'), ApiUrl=sub('${Api.ApiEndpoint}'),
                LoginUrl=sub('https://${Login}.auth.${AWS::Region}.amazoncognito.com')).items():
    stack['Outputs'][k] = {'Value':v}
print(json.dumps(stack,separators=(',',':')))
