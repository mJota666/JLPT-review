"""Authorize the configured sender locally using a Google Desktop OAuth client."""
import hashlib
import json
import secrets
import sys
import webbrowser
from base64 import urlsafe_b64encode
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen

import boto3


def authorize(client, sender):
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
    challenge = urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
    result = {}

    class Callback(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass  # The URL contains a single-use authorization code.

        def do_GET(self):
            url = urlsplit(self.path)
            query = parse_qs(url.query)
            if url.path != '/' or query.get('state') != [state]:
                self.send_error(400)
                return
            result.update(query)
            self.send_response(200)
            self.send_header('Content-Type','text/plain; charset=utf-8')
            self.send_header('Cache-Control','no-store')
            self.end_headers()
            self.wfile.write('JLPT Review · Đóng thẻ này và kiểm tra kết quả trong cửa sổ lệnh.'.encode())

    scope = 'https://www.googleapis.com/auth/gmail.send'
    with HTTPServer(('127.0.0.1',0), Callback) as server:
        redirect = f'http://127.0.0.1:{server.server_port}/'
        args = dict(client_id=client['client_id'],redirect_uri=redirect,response_type='code',
                    scope=scope+' https://www.googleapis.com/auth/userinfo.email',login_hint=sender,
                    state=state,access_type='offline',prompt='consent',code_challenge=challenge,
                    code_challenge_method='S256')
        if not webbrowser.open('https://accounts.google.com/o/oauth2/v2/auth?'+urlencode(args)):
            raise SystemExit('Could not open the browser.')
        server.timeout = 600
        server.handle_request()
    if not result.get('code'):
        raise SystemExit('Consent cancelled or timed out. No change.')
    config = {k:client[k] for k in ('client_id','client_secret')}
    form = urlencode(dict(config,code=result['code'][0],redirect_uri=redirect,
                          code_verifier=verifier,grant_type='authorization_code'))
    with urlopen('https://oauth2.googleapis.com/token',form.encode(),timeout=15) as res:
        token = json.load(res)
    if scope not in token['scope'].split() or not token.get('refresh_token') or token.get('refresh_token_expires_in'):
        raise SystemExit('Persistent Gmail send access required. Check consent and publishing status.')
    req = Request('https://www.googleapis.com/oauth2/v2/userinfo',
                  headers={'Authorization':'Bearer '+token['access_token']})
    with urlopen(req,timeout=15) as res:
        user = json.load(res)
    if not user.get('verified_email') or user['email'].lower()!=sender.lower():
        raise SystemExit('Wrong Google account. No change.')
    return dict(config,email=sender,refresh_token=token['refresh_token'])


if __name__ == '__main__':
    session = boto3.Session(region_name='ap-southeast-1')
    env = session.client('lambda').get_function_configuration(
        FunctionName='jlpt-pilot-notify')['Environment']['Variables']
    if env.get('GMAIL_PARAMETER')!='/jlpt-pilot/gmail' or not env.get('MAIL_FROM'):
        raise SystemExit('Deploy the classroom notification stack first.')
    client = json.loads(Path(sys.argv[1]).read_text(encoding='utf8'))['installed']
    config = authorize(client,env['MAIL_FROM'])
    session.client('ssm').put_parameter(Name=env['GMAIL_PARAMETER'], Type='SecureString',
        Tier='Standard', Value=json.dumps(config), Overwrite=True)
    print('Gmail connected. No email sent.')
