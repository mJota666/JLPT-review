// Public OAuth client, no application secret. Cognito hosts password entry.
const login = 'https://jlpt-jlpt-pilot-992382372052.auth.ap-southeast-1.amazoncognito.com';
const client = '1qi1rhi7o7k76c18r7kt9qm67o';
const api = 'https://feqcu093x2.execute-api.ap-southeast-1.amazonaws.com';
const redirect = 'https://mjota666.github.io/JLPT-review/classroom.html';
const app = document.querySelector('#app');
const message = document.querySelector('#status');
const logout = document.querySelector('#logout');
const prefix = 'jlpt:class:';
const labels = {choice:'Chọn đáp án đúng',fill:'Điền ngữ pháp',order:'Sắp xếp câu',write:'Đặt câu'};
let token;
const base64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const random = () => base64(crypto.getRandomValues(new Uint8Array(32)));

async function begin() {
  const verifier = random(), state = random();
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  sessionStorage.setItem(prefix+'login',JSON.stringify({verifier,state}));
  location.assign(login+'/oauth2/authorize?'+new URLSearchParams({
    response_type:'code',client_id:client,redirect_uri:redirect,scope:'openid',state,
    code_challenge_method:'S256',code_challenge:base64(new Uint8Array(digest))
  }));
}

function signOut() {
  token = null;
  for (const key of Object.keys(sessionStorage)) if (key.startsWith(prefix)) sessionStorage.removeItem(key);
  app.replaceChildren();
  location.replace(login+'/logout?'+new URLSearchParams({client_id:client,logout_uri:redirect}));
}
logout.onclick = signOut;
window.addEventListener('pageshow',e => { if (e.persisted) location.reload(); });

async function request(path, body) {
  const response = await fetch(api+path,{
    method:body ? 'POST' : 'GET', cache:'no-store',
    headers:{Authorization:'Bearer '+token,...(body && {'Content-Type':'application/json'})},
    body:body && JSON.stringify(body)
  });
  if (response.status === 401) throw Error('Phiên đã hết hạn. Tải lại trang rồi đăng nhập lại trong thẻ này.');
  if (response.status === 403) throw Error('Bạn không có quyền truy cập nội dung này.');
  if (response.status === 409) throw Error('Dữ liệu đã thay đổi. Tải lại bài để kiểm tra trước khi thử lại.');
  if (!response.ok) throw Error('Không thể hoàn tất yêu cầu. Hãy kiểm tra kết nối và thử lại.');
  return response.json();
}

function el(tag,text='',cls='') {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
function error(e) {
  message.textContent = e instanceof TypeError ? 'Không thể kết nối. Hãy thử lại.' : e.message;
  message.scrollIntoView({block:'center'});
}
function bind(button,fn) {
  button.type = 'button';
  button.onclick = async () => {
    message.textContent = '';
    button.disabled = true;
    try { await fn(); } catch (e) { error(e); }
    finally { button.disabled = false; }
  };
  return button;
}
const action = (text,fn,cls='secondary') => bind(el('button',text,cls),fn);
function jp(text) {
  const p = el('p','','jp');
  p.lang = 'ja';
  for (const part of text.split(/(\p{Script=Han}+（[ぁ-ん]+）)/u)) {
    const match = part.match(/^(\p{Script=Han}+)（([ぁ-ん]+)）$/u);
    if (!match) p.append(part);
    else {
      const ruby = el('ruby',match[1]);
      ruby.append(el('rt',match[2]));
      p.append(ruby);
    }
  }
  return p;
}
function block(title) {
  const s = el('section');
  s.append(el('h2',title));
  app.append(s);
  return s;
}
function outcome(s) {
  if (!s) return 'Chưa nộp';
  if (s.phase==='PENDING') return s.autoEarned+'/'+s.autoMax+' · Chờ chấm '+s.manualMax+' câu';
  return s.totalEarned+'/'+(s.autoMax+s.manualMax)+' · Đã trả điểm';
}
function rowFor(q,n) {
  const row = el('div','','row');
  row.append(el('b','Câu '+(n+1)+' · '+labels[q.type],'pill'));
  if (q.prompt) row.append(jp(q.prompt));
  if (q.hint && q.type==='write') row.append(el('p',q.hint));
  return row;
}
function worksheet(data) {
  const draftKey = prefix+data.uid+':n3:01:'+data.version;
  const draft = JSON.parse(sessionStorage.getItem(draftKey) || 'null') || {requestId:crypto.randomUUID(),answers:{}};
  const answers = draft.answers;
  const count = el('strong');
  const header = block('Bài tập · 40 câu');
  header.append(el('p','Nộp một lần. Xem ngay điểm 30 câu đầu. Giáo viên sẽ chấm và nhận xét 10 câu đặt câu sau.'),
    el('p','Bản nháp chỉ lưu trong thẻ này. Sau 1 giờ, tải lại và đăng nhập lại trong cùng thẻ. Đăng xuất hoặc đóng thẻ sẽ xóa bản nháp.','notice sample'));
  const rows = new Map();
  const answered = q => q.parts ? answers[q.id]?.length===Object.keys(q.parts).length :
    !!answers[q.id]?.replace(/[\s、。,.]/gu,'');
  function save() {
    count.textContent = data.questions.filter(answered).length+' / '+data.questions.length+' câu đã làm';
    sessionStorage.setItem(draftKey,JSON.stringify(draft));
  }
  const nav = el('div','','actions');
  header.append(nav);
  let part, last;
  data.questions.forEach((q,n) => {
    if (q.type!==last) {
      part = block(labels[q.type]);
      const destination = part;
      nav.append(action(labels[q.type],()=>destination.scrollIntoView()));
      last = q.type;
    }
    const row = rowFor(q,n);
    rows.set(q.id,row);
    part.append(row);
    if (q.type==='choice') {
      const grid = el('div','','answers');
      for (const [id,text] of Object.entries(q.choices).sort()) {
        const label = el('label'), radio = el('input');
        radio.type='radio';
        radio.name=q.id;
        radio.checked=answers[q.id]===id;
        radio.onchange=()=>{answers[q.id]=id;save();};
        label.lang='ja';
        label.append(radio,text);
        grid.append(label);
      }
      row.append(grid);
    } else if (q.type==='order') {
      const order = answers[q.id] ||= [];
      const line = el('div','','line'), bank = el('div','','bank');
      line.lang=bank.lang='ja';
      const render = () => {
        line.replaceChildren(...order.map((id,i)=>action(q.parts[id],()=>{order.splice(i,1);render();},'')));
        bank.replaceChildren(...Object.keys(q.parts).sort().map(id=>{
          const b = action(q.parts[id],()=>{order.push(id);render();},'');
          b.disabled=order.includes(id);
          return b;
        }));
        save();
      };
      row.append(el('p','Chọn cụm theo thứ tự. Bấm cụm đã chọn để gỡ.'),line,bank);
      render();
    } else {
      const input = el(q.type==='fill' ? 'input' : 'textarea');
      input.lang='ja';
      input.maxLength=q.type==='fill' ? 60 : 300;
      input.setAttribute('aria-label','Câu '+(n+1));
      input.value=answers[q.id] || '';
      input.oninput=()=>{answers[q.id]=input.value;save();};
      row.append(input);
    }
    if (q.hint && q.type!=='write') {
      const hint=el('details');
      hint.append(el('summary','Gợi ý'),jp(q.hint));
      row.append(hint);
    }
  });
  const footer = el('section','','bar');
  footer.append(count,action('Nộp bài',async()=>{
    const missing = data.questions.find(q=>!answered(q));
    if (missing) {
      const row=rows.get(missing.id);
      row.scrollIntoView({block:'center'});
      row.querySelector('input,textarea,button:not(:disabled)')?.focus({preventScroll:true});
      const notice = el('p','Hãy hoàn thành câu này trước khi nộp.','notice retry');
      notice.setAttribute('role','alert');
      row.querySelector('.retry')?.remove();
      row.append(notice);
      row.addEventListener('input',()=>notice.remove(),{once:true});
      row.addEventListener('click',()=>notice.remove(),{once:true});
      return;
    }
    if (!confirm('Nộp bài ngay? Sau khi nộp, bạn không thể thay đổi câu trả lời.')) return;
    app.inert=true;
    try {
      const result=await request('/submit',{...draft,version:data.version});
      sessionStorage.removeItem(draftKey);
      show(result);
    } finally { app.inert=false; }
  },'primary'));
  app.append(footer);
  save();
}

async function refresh() {
  const data=await request('/class');
  document.querySelector('#identity').textContent=(data.role==='teacher'?'Giáo viên':'Học viên')+' · '+data.name;
  show(data);
}

function roster(students) {
  const list=block('Bài nộp · '+students.filter(s=>s.state).length+'/'+students.length);
  list.append(action('Làm mới',refresh));
  for (const s of students.sort((a,b)=>a.name.localeCompare(b.name))) {
    const row=el('div','','student');
    row.append(el('b',s.name),el('span',outcome(s.state)));
    if (s.state) row.append(action(s.state.phase==='PENDING'?'Chấm bài':'Xem bài',
      async()=>show(await request('/review/'+s.uid),s.uid)));
    list.append(row);
  }
}

function results(data,student) {
  const pending = data.state.phase==='PENDING';
  const edit = student && pending;
  const head=block((student?data.name+' · ':'')+outcome(data.state));
  if (pending) head.append(el('p',student?'Chỉ học viên này thấy nhận xét sau khi trả điểm.':'Giáo viên sẽ chấm phần đặt câu và trả nhận xét riêng sau.'));
  const inputs = {};
  const back = async()=>{
    if (!dirty || confirm('Rời bài và bỏ các thay đổi chưa lưu?')) await refresh();
  };
  let dirty=false;
  const saved=el('span');
  head.append(action(student?'Danh sách bài nộp':'Cập nhật kết quả',back));
  const auto = el('details');
  auto.open=!student;
  auto.append(el('summary','Điểm tự động · '+data.state.autoEarned+'/'+data.state.autoMax));
  head.append(auto);
  const writing = block('Đặt câu');
  data.questions.forEach((q,n)=>{
    const id=q.id, row=rowFor(q,n), answer=data.answers[id], key=data.solutions[id];
    const text=q.parts?answer.map(k=>q.parts[k]).join(''):q.choices?q.choices[answer]:answer;
    row.append(el('p',student?'Bài làm':'Câu trả lời của bạn'),jp(text));
    if (q.type!=='write') {
      const correct=data.scores[id]===1;
      row.append(el('div',(correct?'Đúng · 1/1':'Chưa đúng · 0/1')+'\n'+key.answer+'\n'+key.why,
        'notice '+(correct?'correct':'retry')));
      auto.append(row);
      return;
    }
    writing.append(row);
    if (key) row.append(el('p','Câu mẫu · '+key.answer+'\n'+key.why,'notice sample'));
    const mark=data.marks?.[id];
    if (!edit) {
      if (mark) row.append(el('p',mark.points+'/1 · '+(mark.feedback||'Không có nhận xét thêm.'),'notice correct'));
      return;
    }
    row.classList.add('review');
    const select=el('select'), comment=el('textarea');
    select.append(new Option('Chưa chấm',''),new Option('1 điểm','1'),new Option('0 điểm','0'));
    select.value=mark?.points ?? '';
    select.setAttribute('aria-label','Điểm câu '+(n+1));
    comment.placeholder='Nhận xét riêng cho học viên';
    comment.setAttribute('aria-label','Nhận xét câu '+(n+1));
    comment.maxLength=500;
    comment.value=mark?.feedback||'';
    comment.oninput=select.onchange=()=>{dirty=true;saved.textContent='Chưa lưu.';};
    row.append(select,comment);
    inputs[id]={select,comment};
  });
  if (!edit) return;
  const submit = async release=>{
    const marks={};
    for (const [id,{select,comment}] of Object.entries(inputs)) {
      if (!select.value) {
        if (!release && !comment.value) continue;
        select.focus();
        select.setCustomValidity('Chọn điểm cho câu này.');
        select.reportValidity();
        select.setCustomValidity('');
        return;
      }
      marks[id]={points:Number(select.value),feedback:comment.value};
    }
    if (release && !confirm('Trả điểm và nhận xét cho '+data.name+'? Không thể sửa sau khi trả điểm.')) return;
    app.inert=true;
    try {
      const result=await request('/review/'+student,{marks,release,revision:data.revision});
      dirty=false;
      if (release) show(result,student);
      else {data.revision=result.revision; saved.textContent='Đã lưu bản nháp.';}
    } finally {app.inert=false;}
  };
  saved.setAttribute('role','status');
  const actions=el('div','','actions');
  actions.append(action('Lưu nháp',()=>submit(false)),action('Trả điểm',()=>submit(true),'primary'),saved);
  writing.append(actions);
}
function show(data,student) {
  app.replaceChildren();
  if (data.students) roster(data.students);
  else if (data.state) results(data,student);
  else worksheet(data);
  window.scrollTo(0,0);
}

bind(document.querySelector('#login'),begin);
const params=new URLSearchParams(location.search);
if (location.search) history.replaceState(null,'',location.pathname);
if (params.has('code')) {
  try {
    const requestState=JSON.parse(sessionStorage.getItem(prefix+'login'));
    sessionStorage.removeItem(prefix+'login');
    if (!requestState || requestState.state!==params.get('state')) throw Error('Liên kết đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    const res=await fetch(login+'/oauth2/token',{method:'POST',body:new URLSearchParams({
      grant_type:'authorization_code',client_id:client,code:params.get('code'),code_verifier:requestState.verifier,redirect_uri:redirect
    })});
    if (!res.ok) throw Error('Không thể đăng nhập. Hãy thử lại.');
    token=(await res.json()).access_token;
    logout.hidden=false;
    await refresh();
  } catch(e) { error(e); }
} else if (params.has('error')) message.textContent='Đăng nhập chưa hoàn tất.';
