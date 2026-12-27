// @ts-nocheck
let mounted = false;
export async function mountClassroom() {
  if (mounted) return;
  mounted = true;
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
let token, dirty=false, profileVerified, profileEmail='', profilePrompted=false;
const base64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const random = () => base64(crypto.getRandomValues(new Uint8Array(32)));

async function begin() {
  const verifier = random(), state = random();
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  sessionStorage.setItem(prefix+'login',JSON.stringify({verifier,state}));
  location.replace(login+'/oauth2/authorize?'+new URLSearchParams({
    response_type:'code',client_id:client,redirect_uri:redirect,scope:'openid aws.cognito.signin.user.admin',state,
    code_challenge_method:'S256',code_challenge:base64(new Uint8Array(digest))
  }));
}

async function signOut() {
  if ((dirty || Object.keys(sessionStorage).some(k=>k.startsWith(prefix) && k.includes(':n3:'))) && !await confirmAction('Đăng xuất?', 'Bản nháp trong thẻ này và các thay đổi chưa lưu sẽ mất.', 'Đăng xuất')) return;
  dirty=false;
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
  if (response.status === 428) throw Error('Hãy xác minh email trước khi nộp bài.');
  if (response.status===423) throw Object.assign(Error('Bài tập đang khóa.'),{locked:true});
  if (response.status === 403) throw Error('Bạn không có quyền truy cập nội dung này.');
  if (path==='/students' && body?.username) {
    if (response.status===400) throw Error('Kiểm tra tên đăng nhập và mật khẩu tạm.');
    if (response.status===409) throw Error('Tên đăng nhập đã tồn tại. Hãy chọn tên khác.');
    if (response.status===503) throw Error('Chưa thể thêm vào lớp. Liên hệ quản trị viên để kiểm tra tài khoản.');
  }
  if (response.status === 409) throw Error('Dữ liệu đã thay đổi. Tải lại bài để kiểm tra trước khi thử lại.');
  if (path.startsWith('/profile') && response.status===400) throw Error('Email hoặc mã xác minh không hợp lệ.');
  if (path.startsWith('/profile') && response.status===429) throw Error('Bạn thao tác quá nhanh. Hãy đợi một lúc rồi thử lại.');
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
  if (e.locked) {
    if (history.state?.number) {
      app.replaceChildren();
      history.back();
    }
    lockedNotice('Bài tập');
    return;
  }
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
  for (const part of text.split(/(\p{Script=Han}+（[ぁ-ん]+）|（　+）)/u)) {
    const match = part.match(/^(\p{Script=Han}+)（([ぁ-ん]+)）$/u);
    if (/^（　+）$/.test(part)) p.append(el('span','　　　','gap'));
    else if (!match) p.append(part);
    else {
      const ruby = el('ruby',match[1]);
      ruby.append(el('rt',match[2]));
      p.append(ruby);
    }
  }
  return p;
}
const menu = document.querySelector('#menu');
const desktop = matchMedia('(min-width: 901px)');
document.querySelector('#dismiss').onclick=()=>menu.close();
window.addEventListener('beforeunload',e=>{
  if (dirty) { e.preventDefault(); e.returnValue=true; }
});
function confirmAction(title,description,ok,notice=false) {
  const box=document.querySelector('#confirm');
  box.querySelector('.secondary').hidden=notice;
  box.querySelector('h2').textContent=title;
  box.querySelector('p').textContent=description;
  box.querySelector('.primary').textContent=ok;
  box.returnValue='';
  box.showModal();
  return new Promise(resolve=>{box.onclose=()=>resolve(box.returnValue==='ok');});
}
function icon(name) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('class','icon');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#'+name);
  svg.append(use);
  return svg;
}
function group(cls,...children) {
  const box=el('div','',cls);
  box.append(...children);
  return box;
}
function button(text,fn,cls='secondary') {
  const b=el('button',text,cls);
  b.type='button';
  b.onclick=fn;
  return b;
}
function breadcrumb(number) {
  const nav=el('nav','','breadcrumb eyebrow');
  nav.setAttribute('aria-label','Điều hướng bài tập');
  const back=el('a','JLPT N3','classroom-back');
  back.href='./classroom.html';
  back.onclick=e=>{
    e.preventDefault();
    if (history.state?.number) history.back();
    else refresh().catch(error);
  };
  nav.append(back,el('span','/','breadcrumb-separator'),el('span',lessonName(number)));
  return nav;
}
async function refresh() {
  const data=await request('/class?assignment='+(history.state?.number||'all'));
  document.querySelector('#identity').textContent=data.name;
  show(data);
  if (data.role==='student' && profileVerified!==true && !profilePrompted) await loadProfile();
}

async function loadProfile() {
  const profile=await request('/profile');
  profileVerified=profile.emailVerified;
  profileEmail=profile.email||'';
  if (!profileVerified) {
    profilePrompted=true;
    showEmailSetup();
  }
}

function showEmailSetup() {
  const box=document.querySelector('#email-setup');
  const form=box.querySelector('form');
  const emailStep=form.querySelector('.email-step'),codeStep=form.querySelector('.code-step');
  const email=form.querySelector('#student-email'),code=form.querySelector('#student-email-code');
  const target=codeStep.querySelector('strong'),alert=form.querySelector('[role=alert]');
  const later=form.querySelector('.later'),change=form.querySelector('.change-email');
  const showCode=()=>{
    emailStep.hidden=true; codeStep.hidden=false; email.disabled=true; code.disabled=false;
    target.textContent=profileEmail; code.value='';
    code.focus();
  };
  const showEmail=()=>{
    codeStep.hidden=true; emailStep.hidden=false; code.disabled=true; email.disabled=false;
    email.value=profileEmail; email.focus();
  };
  alert.textContent='';
  profileEmail?showCode():showEmail();
  later.onclick=()=>box.close();
  change.onclick=showEmail;
  form.onsubmit=async event=>{
    event.preventDefault();
    form.inert=true;
    alert.textContent='';
    try {
      if (!emailStep.hidden) {
        const result=await request('/profile',{email:email.value.trim()});
        profileEmail=result.email;
        showCode();
      } else {
        const result=await request('/profile/verify',{code:code.value.trim()});
        profileEmail=result.email;
        profileVerified=true;
        box.close();
        message.textContent='Email đã được xác minh. Bạn có thể khôi phục mật khẩu và nhận thông báo trả điểm.';
      }
    } catch (e) {alert.textContent=e.message;}
    finally {form.inert=false;}
  };
  if (!box.open) box.showModal();
}
function outcome(s) {
  if (!s) return 'Chưa nộp';
  return s.phase==='PENDING'?'Chờ chấm':'Đã trả điểm';
}
function points(s) {
  if (!s) return '—';
  return s.phase==='PENDING'?s.autoEarned+'/'+s.autoMax:s.totalEarned+'/'+(s.autoMax+s.manualMax);
}
function roster({students,number,title}) {
  const reload=action('Làm mới',refresh);
  reload.prepend(icon('reload'));
  const header=group('heading',group('',breadcrumb(number),el('h1',title)),button('Về lớp',()=>history.back()),reload);
  const tabs=group('tabs');
  const search=el('input');
  search.type='search';
  search.placeholder='Tìm học viên';
  search.setAttribute('aria-label','Tìm học viên');
  const rows=group('rows');
  const filters=['Tất cả','Chờ chấm','Đã trả điểm','Chưa nộp'];
  const people=[...students.reduce((map,row)=>{
    const person=map.get(row.uid)||{uid:row.uid,name:row.name,attempts:[]};
    if (row.state) person.attempts.push(row);
    map.set(row.uid,person);
    return map;
  },new Map()).values()];
  const personStatus=person=>person.attempts.some(a=>a.state.phase==='PENDING')?'Chờ chấm':
    person.attempts.length?'Đã trả điểm':'Chưa nộp';
  const matches=(person,i)=>!i||personStatus(person)===filters[i];
  const rank={'Chờ chấm':0,'Chưa nộp':1,'Đã trả điểm':2};
  people.sort((a,b)=>rank[personStatus(a)]-rank[personStatus(b)]||a.name.localeCompare(b.name));
  let active=0;
  function draw() {
    [...tabs.children].forEach((b,i)=>b.setAttribute('aria-pressed',i===active));
    rows.replaceChildren();
    const visible=people.filter(person=>matches(person,active)&&person.name.toLowerCase().includes(search.value.toLowerCase().trim()));
    for (const person of visible) {
      const letters=person.name.replace(/[^a-z]/gi,'');
      const identity=group('person-copy',el('b',person.name));
      identity.append(el('small',person.attempts.length?person.attempts.length+' lần làm':'Chưa có bài nộp','note'));
      const attempts=person.attempts.sort((a,b)=>(b.state.attemptNumber||1)-(a.state.attemptNumber||1));
      let selected=attempts.findIndex(a=>a.state.phase==='PENDING');
      if (selected<0) selected=0;
      const attemptCell=group('attempt-cell');
      if (attempts.length>1) {
        const select=el('select','','attempt-select');
        select.setAttribute('aria-label','Chọn lần làm của '+person.name);
        attempts.forEach((attempt,i)=>{
          const option=el('option','Lần '+(attempt.state.attemptNumber||i+1));
          option.value=String(i);
          option.selected=i===selected;
          select.append(option);
        });
        select.onchange=()=>{selected=Number(select.value);renderAttempt();};
        attemptCell.append(select);
      } else if (attempts.length) attemptCell.append(el('span','Lần '+(attempts[0].state.attemptNumber||1),'attempt-number'));
      else attemptCell.append(el('span','—','attempt-number empty-value'));
      const badge=el('span','Chưa nộp','badge');
      const score=el('strong','—','student-score');
      const open=action('',async()=>{
          const attempt=attempts[selected];
          if (!attempt) return;
          app.inert=true;
          const query=attempt.attemptId?'&attempt='+encodeURIComponent(attempt.attemptId):'';
          try {show(await request('/review/'+person.uid+'?assignment='+number+query),person.uid);} finally {app.inert=false;}
      });
      function renderAttempt() {
        const attempt=attempts[selected];
        const pending=attempt?.state.phase==='PENDING';
        badge.textContent=attempt?outcome(attempt.state):'Chưa nộp';
        badge.className='badge '+(attempt?.state.phase||'');
        score.textContent=attempt?points(attempt.state):'—';
        open.hidden=!attempt;
        open.textContent=pending?'Chấm bài':'Xem bài';
        open.className=pending?'primary':'secondary';
      }
      renderAttempt();
      const row=group('student',group('person',el('span',(letters.slice(0,2)||person.name.slice(0,2)).toUpperCase(),'avatar'),identity),
        attemptCell,badge,score,open);
      rows.append(row);
    }
    if (!rows.childElementCount) rows.append(el('p','Không có học viên phù hợp.','empty'));
  }
  filters.forEach((text,i)=>{
    const b=button(text,()=>{active=i;draw();},'tab');
    b.append(el('span',String(people.filter(person=>matches(person,i)).length)));
    tabs.append(b);
  });
  search.oninput=draw;
  const columns=group('student-columns',el('span','Học viên'),el('span','Lần làm'),el('span','Trạng thái'),
    el('span','Điểm'),el('span','Thao tác'));
  app.append(header,group('paper roster',group('filters-row',tabs,search),columns,rows));
  draw();
}

function editor(q,n,answers,change) {
  const area=group('editor');
  const value=answers[q.id];
  if (q.choices) {
    const grid=group('answers');
    Object.entries(q.choices).sort().forEach(([id,text],i)=>{
      const label=el('label'), radio=el('input');
      radio.type='radio';
      radio.name=q.id;
      radio.checked=value===id;
      radio.onchange=()=>change(id);
      label.append(radio,el('b','ABCD'[i]),jp(text));
      grid.append(label);
    });
    area.append(grid);
  } else if (q.parts) {
    const order=value||[];
    const line=group('line'),bank=group('bank');
    line.lang=bank.lang='ja';
    function render() {
      line.replaceChildren(...order.map((id,i)=>{
        const b=button(q.parts[id],()=>{order.splice(i,1);change(order);render();bank.children[Object.keys(q.parts).sort().indexOf(id)].focus();},'chip');
        b.setAttribute('aria-label','Gỡ '+q.parts[id]);
        return b;
      }));
      bank.replaceChildren(...Object.keys(q.parts).sort().map(id=>{
        const b=button(q.parts[id],()=>{
          order.push(id); change(order); render();
          (bank.querySelector('button:enabled')||line.lastChild).focus({preventScroll:true});
        },'chip');
        b.disabled=order.includes(id);
        return b;
      }));
    }
    area.append(el('p','Chọn từng cụm để ghép câu. Bấm lại để gỡ.','guide'),line,bank);
    render();
  } else {
    const fill=q.type==='fill';
    const input=el(fill?'input':'textarea');
    input.lang='ja';
    input.maxLength=fill?60:300;
    input.placeholder=fill?'Điền phần còn thiếu…':'Viết câu của bạn…';
    input.setAttribute('aria-label','Câu '+(n+1));
    input.value=value||'';
    input.oninput=()=>change(input.value);
    area.append(input);
  }
  if (q.hint && q.type!=='write') {
    const hint=el('details');
    hint.append(el('summary','Xem gợi ý'),jp(q.hint));
    area.append(hint);
  }
  return area;
}
function feedback(data,q,edit,update) {
  const id=q.id, value=data.answers[id], key=data.solutions[id];
  const text=q.parts?value.map(k=>q.parts[k]).join(''):q.choices?q.choices[value]:value;
  const mark=data.marks?.[id];
  const mine=group('response',el('b',edit?'Bài làm của học viên':'Câu trả lời','caption'),jp(text));
  if (q.type!=='write') {
    const ok=data.scores[id]===1;
    const verdict=el('strong',ok?'Đúng · 1/1':'Chưa đúng · 0/1','verdict '+(ok?'good':'bad'));
    verdict.prepend(icon(ok?'check':'close'));
    const answers=group(q.parts?'comparison sentences':'comparison',mine);
    if (!ok) answers.append(group('response',el('b','Đáp án đúng','caption'),jp(key.answer)));
    return group('review',group('answer-summary',answers,verdict),
      group('reason',el('b','Giải thích'),el('p',key.why)));
  }
  const area=group('review',mine);
  if (edit) {
    const scores=group('grade',el('b','Chấm điểm'));
    const comment=el('textarea');
    comment.maxLength=500;
    comment.value=mark?.feedback||'';
    comment.placeholder='Nhận xét riêng cho học viên…';
    comment.setAttribute('aria-label','Nhận xét riêng');
    const now=()=>data.marks[id]||={feedback:''};
    [0,1].forEach(v=>{
      const b=button(v+' điểm',()=>{
        now().points=v;
        scores.querySelectorAll('button').forEach(btn=>btn.setAttribute('aria-pressed',btn===b));
        update();
      });
      b.setAttribute('aria-pressed',mark?.points===v);
      scores.append(b);
    });
    comment.oninput=()=>{now().feedback=comment.value;update();};
    area.append(scores,comment);
  } else if (mark) area.append(group('reason',
    el('b','Giáo viên · '+mark.points+'/1','verdict '+(mark.points?'good':'bad')),el('p',mark.feedback||'Không có nhận xét thêm.')));
  else area.append(el('p','Giáo viên sẽ trả điểm và nhận xét sau.','guide'));
  if (key) {
    const details=el('details');
    details.append(el('summary','Câu mẫu và tiêu chí chấm'),jp(key.answer),el('p',key.why));
    area.append(details);
  }
  return area;
}
function draftId(data) {
  return prefix+data.uid+':n3:'+data.number+':'+data.version;
}
function answered(q,value) {
  return q.parts ? value?.length===Object.keys(q.parts).length : !!value?.replace(/[\s、。,.]/gu,'');
}
function lessonName(number) {
  return number==='01'?'Bài 1 & 2':'Bài '+Number(number);
}
function manageStudents(people) {
  const box=document.querySelector('#members');
  const search=box.querySelector('input');
  const list=box.querySelector('.member-list');
  const status=box.querySelector('[role=status]');
  function render() {
    list.replaceChildren();
    const filter=search.value.toLowerCase().trim();
    const matching=people.filter(s=>s.name.toLowerCase().includes(filter));
    matching.sort((a,b)=>b.active-a.active||a.name.localeCompare(b.name));
    for (const s of matching) {
      const label=s.active?'Gỡ khỏi lớp':'Thêm lại';
      const change=button(label,async()=>{
        if (!await confirmAction(label+' · '+s.name+'?',s.active?
          'Học viên sẽ mất quyền truy cập lớp. Bài nộp và điểm vẫn được lưu khi thêm lại.':
          'Học viên sẽ vào được lớp bằng tài khoản hiện có.',label)) return;
        change.disabled=true;
        status.textContent='';
        try {
          const result=await request('/students',{uid:s.uid,active:!s.active});
          s.active=result.active;
          render();
          status.textContent=s.active?'Đã thêm lại '+s.name+'.':'Đã gỡ '+s.name+' khỏi lớp.';
        } catch (e) {status.textContent=e.message;}
        finally {change.disabled=false;}
      },s.active?'secondary remove':'secondary');
      change.setAttribute('aria-label',label+' · '+s.name);
      const actions=group('member-actions',change);
      if (!s.active) {
        const remove=button('Xóa vĩnh viễn',()=>permanentlyDelete(s),'danger delete-member');
        remove.setAttribute('aria-label','Xóa vĩnh viễn · '+s.name);
        actions.append(remove);
      }
      list.append(group('member',el('b',s.name),actions));
    }
    if (!matching.length) list.append(el('p','Không tìm thấy học viên.','note'));
  }
  status.textContent=search.value='';
  search.oninput=render;
  render();
  box.showModal();
  search.focus();

  function permanentlyDelete(student) {
    const confirm=document.querySelector('#delete-student');
    const form=confirm.querySelector('form');
    const input=form.querySelector('input');
    const name=form.querySelector('strong');
    const submit=form.querySelector('.danger');
    const cancel=form.querySelector('.secondary');
    const alert=form.querySelector('[role=alert]');
    name.textContent=student.name;
    input.value=alert.textContent='';
    submit.disabled=true;
    input.oninput=()=>submit.disabled=input.value!==student.name;
    cancel.onclick=()=>confirm.close();
    form.onsubmit=async event=>{
      event.preventDefault();
      if (input.value!==student.name) return;
      form.inert=true;
      alert.textContent='';
      try {
        await request('/students',{uid:student.uid,permanent:true});
        people.splice(people.indexOf(student),1);
        confirm.close();
        render();
        status.textContent='Đã xóa vĩnh viễn '+student.name+' và toàn bộ dữ liệu.';
      } catch (e) {alert.textContent=e.message;}
      finally {form.inert=false;}
    };
    confirm.showModal();
    input.focus();
  }
}
function addStudent() {
  const box=document.querySelector('#enroll');
  const form=box.querySelector('form');
  const name=form.querySelector('#username'), password=form.querySelector('#temporary');
  const generate=form.querySelector('#generate'), reveal=form.querySelector('#reveal');
  const submit=form.querySelector('.primary'), cancel=form.querySelector('.secondary');
  const status=form.querySelector('[role=status]');
  let created=false;
  function render() {
    form.querySelector('h2').textContent=created?'Đã thêm học viên':'Thêm học viên';
    submit.textContent=created?'Sao chép thông tin':'Tạo tài khoản';
    cancel.textContent=created?'Đóng':'Hủy';
    name.readOnly=password.readOnly=created;
    generate.hidden=created;
    for (const help of form.querySelectorAll('small')) help.hidden=created;
  }
  function mask(hide) {
    password.type=hide?'password':'text';
    reveal.textContent=hide?'Hiện':'Ẩn';
  }
  mask(true);
  render();
  reveal.onclick=()=>mask(password.type==='text');
  const validPassword=value=>/^[!-~]{8,64}$/.test(value)&&/[a-z]/.test(value)&&/[0-9]/.test(value);
  generate.onclick=()=>{
    do {
      password.value=random().replace(/[-_]/g,'').slice(0,12).toLowerCase();
    } while (!validPassword(password.value));
    mask(false);
    status.textContent='';
  };
  cancel.onclick=()=>box.close();
  box.oncancel=e=>{if(submit.disabled)e.preventDefault();};
  box.onclose=()=>{
    if (created) refresh().catch(error);
    form.reset();
    mask(true);
    status.textContent='';
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if (submit.disabled) return;
    status.textContent='';
    if (created) {
      try {
        await navigator.clipboard.writeText([redirect+'#n3','Tên đăng nhập: '+name.value,
          'Mật khẩu tạm: '+password.value,'Hãy đăng nhập trong 7 ngày và đổi mật khẩu ngay lần đầu.'].join('\n'));
        submit.textContent='Đã sao chép';
      } catch {status.textContent='Không thể sao chép. Hãy bấm Hiện và sao chép thủ công.';}
      return;
    }
    if (/^(teacher|admin)/.test(name.value)) {
      status.textContent='Tên học viên không được bắt đầu bằng teacher hoặc admin.';
      return;
    }
    const value=password.value;
    if (!validPassword(value)) {
      status.textContent='Kiểm tra yêu cầu mật khẩu hoặc bấm Tạo mật khẩu ngẫu nhiên.';
      return;
    }
    submit.disabled=cancel.disabled=generate.disabled=name.readOnly=password.readOnly=true;
    try {
      await request('/students',{username:name.value,password:value});
      created=true;
      mask(true);
    } catch(e) {status.textContent=e.message;}
    finally {
      submit.disabled=cancel.disabled=generate.disabled=false;
      render();
    }
  };
  box.showModal();
  name.focus();
}
function lockedNotice(name) {
  return confirmAction(name+' đang khóa','Giáo viên đã khóa bài tập này. Khi giáo viên mở lại, hãy bấm Cập nhật để vào bài.','Đã hiểu',true);
}

async function editTask(number) {
  const url='/assignment?assignment='+number;
  const data=await request(url);
  const box=document.querySelector('#edit-task'), form=box.querySelector('form');
  const fields=form.querySelector('.edit-fields'), nav=form.querySelector('.edit-numbers');
  const status=form.querySelector('[role=alert]');
  const save=form.querySelector('.primary'), cancel=form.querySelector('.secondary');
  const title=form.elements.title, lock=form.elements.locked;
  form.querySelector('h2').textContent='Chỉnh sửa '+lessonName(number);
  title.value=data.title;
  lock.checked=data.locked;
  status.textContent='';
  const initial=JSON.stringify(data.questions);
  function showQuestion(index) {
    const q=data.questions[index];
    [...nav.children].forEach((b,i)=>b.setAttribute('aria-pressed',i===index));
    function field(text,value,limit,set,multiline=false) {
      const label=el('label',text);
      const input=el(multiline?'textarea':'input');
      input.value=value;
      input.maxLength=limit;
      input.required=true;
      input.oninput=()=>set(input.value);
      if (limit!==600) input.lang='ja';
      label.append(input);
      return label;
    }
    const options=group('edit-options');
    q.choices.forEach((v,i)=>{
      const radio=el('input');
      radio.type='radio';
      radio.name='correct';
      radio.checked=q.correct===i;
      radio.setAttribute('aria-label','Chọn '+ 'ABCD'[i]+' làm đáp án đúng');
      radio.onchange=()=>q.correct=i;
      options.append(group('edit-option',radio,field('ABCD'[i],v,100,text=>q.choices[i]=text)));
    });
    fields.replaceChildren(field('Câu '+(index+1),q.prompt,400,text=>q.prompt=text,true),
      el('p','Đánh dấu đáp án đúng','note'),options,
      field('Giải thích',q.why,600,text=>q.why=text,true));
  }
  nav.replaceChildren(...data.questions.map((q,i)=>button(String(i+1),()=>showQuestion(i),'')));
  showQuestion(0);
  function close() {
    if (save.disabled) return;
    if ((title.value!==data.title||lock.checked!==data.locked||JSON.stringify(data.questions)!==initial)
        && !confirm('Bỏ các thay đổi chưa lưu?')) return;
    box.close();
  }
  cancel.onclick=close;
  box.oncancel=e=>{e.preventDefault();close();};
  box.onclose=()=>{form.reset();fields.replaceChildren();nav.replaceChildren();};
  form.onsubmit=async e=>{
    e.preventDefault();
    if (save.disabled) return;
    const invalid=data.questions.findIndex(q=>!q.prompt.trim()||!q.why.trim()||q.choices.some(v=>!v.trim())
      ||new Set(q.choices.map(v=>v.trim().normalize('NFKC'))).size!==4);
    if (invalid>=0) {
      showQuestion(invalid);
      status.textContent='Câu '+(invalid+1)+' cần đủ nội dung, giải thích và 4 lựa chọn khác nhau.';
      return;
    }
    if (!title.value.trim()) {title.focus();return;}
    if (JSON.stringify(data.questions)!==initial && !await confirmAction('Lưu đề mới?',
      'Bài đã nộp giữ nguyên đề và điểm. Học viên đang làm dở sẽ phải bắt đầu lại với đề mới.','Lưu đề')) return;
    save.disabled=true;
    form.inert=true;
    try {
      await request(url,{...data,title:title.value.trim(),locked:lock.checked});
      box.close();
    } catch (e) {status.textContent=e.message;return;}
    finally {save.disabled=false;form.inert=false;}
    await refresh();
  };
  box.showModal();
}

function dashboard(data) {
  const teacher=data.role==='teacher';
  const reload=action('Cập nhật',refresh);
  reload.prepend(icon('reload'));
  const head=group('heading',group('',el('div',teacher?'Quản lý bài tập':'Lớp học của bạn','eyebrow'),el('h1','JLPT N3')),reload);
  const list=group('task-list');
  const total=data.assignments.length;
  const completed=data.assignments.filter(a=>a.state).length;
  const progress=group('class-progress',el('strong',teacher?total+' bài tập':completed+'/'+total+' bài đã nộp'));
  if (!teacher) {
    const meter=el('progress');
    meter.max=total;
    meter.value=completed;
    meter.setAttribute('aria-label','Bài đã nộp');
    progress.append(meter);
  }
  head.insertBefore(progress,reload);
  if (teacher) {
    const members=button('Học viên ('+data.people.filter(s=>s.active).length+')',()=>manageStudents(data.people),'secondary members');
    head.replaceChild(members,progress);
    head.append(button('+ Thêm học viên',addStudent,'primary add-student'));
  }
  for (const task of data.assignments) {
    const {number,state}=task;
    const draft=teacher||state?null:JSON.parse(sessionStorage.getItem(draftId({...task,uid:data.uid}))||'null');
    const done=draft?.done??Object.values(draft?.answers||{}).filter(v=>v.length).length;
    const locked=task.locked&&!teacher;
    const label=teacher?'Xem bài nộp':locked?'Đã khóa':state?'Xem kết quả':done?'Làm tiếp':'Làm bài';
    const open=action(label,()=>locked?lockedNotice(lessonName(number)):openTask(number,false,!teacher&&!state),'primary');
    if (!locked) open.append(icon('right'));
    open.setAttribute('aria-label',label+' · '+lessonName(number));
    const art=group('task-art',el('span',lessonName(number)));
    art.dataset.number=number;
    const type=task.manual?'4 dạng bài':'Trắc nghiệm';
    const body=group('assignment',el('h2',task.title),el('p',task.count+' câu · '+type,'description'));
    const detail=group('task-detail');
    if (teacher) {
      detail.append(el('b',task.submitted+' bài nộp'));
      if (task.locked) detail.append(el('span','Đã khóa','badge locked-label'));
      else if (task.pending) detail.append(el('span',task.pending+' chờ chấm','badge PENDING'));
      else detail.append(el('span',task.manual?'Có tự luận':'Chấm tự động','note'));
    } else if (state) {
      detail.append(el('b',points(state)),el('span',outcome(state)+' · Lần '+(task.attempts||1),'badge '+state.phase));
    } else {
      const meter=el('progress');
      meter.max=task.count;
      meter.value=done;
      meter.setAttribute('aria-label',lessonName(number));
      detail.append(el('span',done?done+'/'+task.count+' câu':'Chưa làm'),meter);
    }
    const actions=group('dashboard-actions',open);
    if (!teacher && state && !locked) {
      const retry=action('Làm lại',()=>openTask(number,false,true),'secondary retry-task');
      retry.setAttribute('aria-label','Làm lại · '+lessonName(number));
      actions.prepend(retry);
      if (task.history?.length>1) actions.prepend(action('Lịch sử ('+task.history.length+')',
        ()=>showAttemptHistory(task),'secondary attempt-history'));
    }
    if (teacher && ['03','04','05','06','07'].includes(number)) {
      const edit=action('Chỉnh sửa',()=>editTask(number),'secondary edit-task');
      edit.setAttribute('aria-label','Chỉnh sửa '+lessonName(number));
      actions.prepend(edit);
    }
    if (!locked && task.feedback) actions.prepend(action('Xem nhận xét',()=>openTask(number,true),'secondary'));
    body.append(detail,actions);
    list.append(group(locked?'paper task locked':'paper task',art,body));
  }
  app.append(group('dashboard',head,list));
}
function chooseTypes(questions) {
  const types=[...new Set(questions.map(q=>q.type))];
  if (types.length<=2) return Promise.resolve(types);
  const box=document.querySelector('#attempt-types');
  const options=box.querySelector('.attempt-options');
  const choices=[['all','Làm toàn bộ','Tất cả '+questions.length+' câu'],
    ...types.map(type=>[type,labels[type],questions.filter(q=>q.type===type).length+' câu'])];
  options.replaceChildren(...choices.map(([value,title,count],i)=>{
    const input=el('input');
    input.type='radio'; input.name='attempt-type'; input.value=value; input.checked=i===0;
    const copy=group('attempt-option-copy',el('b',title),el('small',count));
    const label=el('label','','attempt-option');
    label.append(input,copy);
    return label;
  }));
  box.returnValue='';
  box.showModal();
  return new Promise(resolve=>{box.onclose=()=>{
    if (box.returnValue!=='start') return resolve(null);
    const value=options.querySelector(':checked').value;
    resolve(value==='all'?types:[value]);
  }});
}
function showAttemptHistory(task) {
  const box=document.querySelector('#attempt-history');
  const list=box.querySelector('.attempt-history-list');
  list.replaceChildren(...task.history.map(item=>{
    const open=action('Xem kết quả',async()=>{
      box.close();
      app.inert=true;
      try {
        const data=await request('/class?assignment='+task.number+'&attempt='+encodeURIComponent(item.attemptId));
        history.pushState({number:task.number},'','#bai-'+task.number);
        show(data);
      } finally {app.inert=false;}
    },'secondary');
    return group('attempt-history-row',group('',el('b','Lần '+item.attemptNumber),
      el('span',outcome(item)+' · '+points(item),'note')),open);
  }));
  box.showModal();
}
async function openTask(number,notes=false,fresh=false) {
  if (fresh && profileVerified===false) {
    showEmailSetup();
    return;
  }
  app.inert=true;
  try {
    const data=await request('/class?assignment='+number+(fresh?'&attempt=new':''));
    if (!data.state && !data.students) {
      const stored=JSON.parse(sessionStorage.getItem(draftId(data))||'null');
      const selected=stored?.selectedTypes||await chooseTypes(data.questions);
      if (!selected) return;
      data.selectedTypes=selected;
      data.questions=data.questions.filter(q=>selected.includes(q.type));
    }
    history.pushState({number},'','#bai-'+number);
    show(data,null,notes);
  } finally {app.inert=false;}
}
function lesson(data,student,notes) {
  const {questions,state}=data;
  const edit=student&&state.phase==='PENDING';
  const draftKey=draftId(data);
  const draft=(!state && JSON.parse(sessionStorage.getItem(draftKey)||'null')) || {requestId:crypto.randomUUID(),answers:{}};
  const {answers}=draft;
  const groups=[...new Set(questions.map(q=>q.type))];
  const indices=type=>questions.map((q,i)=>q.type===type?i:-1).filter(i=>i>=0);
  function status(q) {
    if (!state) return answered(q,answers[q.id])?'done':'todo';
    const score=q.type==='write'?data.marks?.[q.id]?.points:data.scores[q.id];
    if (score==null) return 'todo';
    return edit&&q.type==='write'?'done':score?'done':'wrong';
  }
  const first=statusName=>questions.findIndex(q=>status(q)===statusName);
  let current=state ? (student&&state.manualMax?indices('write')[0]:Math.max(0,first('wrong'))) : draft.current??0;
  if (notes) current=questions.findIndex(q=>data.marks?.[q.id]?.feedback?.trim());
  if (!Number.isInteger(current)||!questions[current]) current=0;
  if (edit && first('todo')>=0) current=first('todo');

  const open=button('Mục lục',()=>menu.showModal(),'secondary mobile');
  open.setAttribute('aria-haspopup','dialog');
  open.prepend(icon('grid'));
  const head=group('heading',group('',breadcrumb(data.number),
    el('h1',student?data.name:state?'Kết quả của bạn':data.title)),open);
  if (!student) {
    const back=button('Về lớp',()=>history.back(),'secondary');
    back.prepend(icon('left'));
    head.prepend(back);
  }
  const sheet=group('paper sheet'),side=el('aside','','paper');
  if (state) sheet.classList.add('graded');
  const tallies=group('tallies');
  const hint=el('p','','note');
  hint.setAttribute('role','status');
  const map=group('map');
  const grid=group('numbers');
  const panel=group('overview',tallies,map,grid);
  side.append(panel);
  const title=el('h2');
  title.tabIndex=-1;
  const currentLabel=el('span','','counter');
  const reading=button('Furigana',()=>{
    const off=sheet.classList.toggle('hide-readings');
    reading.setAttribute('aria-pressed',!off);
  },'reading');
  reading.setAttribute('aria-pressed','true');
  reading.title='Bật hoặc tắt cách đọc trên chữ Hán';
  const box=group('question');
  const prev=button('Câu trước',()=>go(current-1),'prev');
  prev.prepend(icon('left'));
  const next=button('',()=>go(current+1),'primary');
  const controls=group('controls',prev,next);
  sheet.append(group('tools',currentLabel,reading),title,box,controls);
  const layout=group('layout',sheet,side);
  const save=action('Lưu nháp',()=>submit(false));
  const send=action(edit?'Trả điểm':'Nộp bài',()=>submit(true),'primary');
  const commands=group('commands');
  if (edit) commands.append(save);
  if (!state||edit) commands.append(send);
  if (!state) hint.textContent='Bản nháp lưu trong thẻ này đến khi đóng thẻ hoặc đăng xuất.';
  if (state) {
    const reload=action(student?'Danh sách lớp':'Cập nhật điểm',async()=>{
      if (dirty&&!await confirmAction('Về danh sách lớp?','Nhận xét chưa lưu sẽ mất.','Rời bài')) return;
      await refresh();
    });
    reload.prepend(icon(student?'left':'reload'));
    if (student) head.prepend(reload);
    const score=el('strong',points(state));
    const pending=state.phase==='PENDING';
    const summary=group('score',score,el('span',pending?'Điểm tự động':'Điểm chính thức'));
    summary.append(el('span','Lần '+(data.attemptNumber||1),'badge'));
    if (!student) summary.append(action('Làm lại',()=>openTask(data.number,false,true),'secondary retry-task'));
    if (!student && pending) summary.append(reload);
    if (pending) summary.append(el('span',edit?'Đang chấm phần đặt câu':'Chờ giáo viên chấm '+state.manualMax+' câu viết','badge PENDING'));
    else if (state.manualMax) summary.append(el('span','Đặt câu · '+state.manualEarned+'/'+state.manualMax));
    if (first('wrong')>=0) summary.append(button('Xem câu sai',()=>{
      const i=questions.findIndex((q,n)=>n>current&&status(q)==='wrong');
      go(i<0?first('wrong'):i);
    },'link'));

    app.append(head,summary,layout);
  } else app.append(head,layout);

  function place() {
    if (menu.open) menu.close();
    if (desktop.matches) {
      side.append(panel,commands,hint);
      if (state) side.insertBefore(controls,commands);
    } else {
      menu.append(panel);
      sheet.append(controls,commands,hint);
    }
  }
  desktop.onchange=place;
  place();
  if (!edit&&state) commands.hidden=hint.hidden=true;
  const names={done:state&&!edit?'Đúng':'Đã làm',todo:state?'Chưa chấm':'Chưa làm',wrong:'Chưa đúng'};
  function update() {
    const marked=questions.filter(q=>status(q)!=='todo').length;
    const value=edit?marked-state.autoMax:marked;
    const total=edit?state.manualMax:questions.length;
    if (!state) {
      try {sessionStorage.setItem(draftKey,JSON.stringify({...draft,current,done:marked,selectedTypes:data.selectedTypes||groups}));}
      catch {hint.textContent='Không lưu được bản nháp. Giữ trang này mở.';}
    }
    const meter=el('progress');
    meter.value=value;
    meter.max=total;
    meter.setAttribute('aria-label','Tiến độ');
    tallies.replaceChildren(group('spread',el('b',edit?'Đã chấm câu viết':state?'Đã chấm':'Tiến độ'),el('strong',value+'/'+total)),meter);
    for (const [k,b] of [...map.children].entries()) {
      const list=indices(groups[k]);
      const correct=list.filter(i=>status(questions[i])==='done').length;
      const pending=state&&groups[k]==='write'&&!edit&&state.phase==='PENDING';
      b.lastChild.textContent=pending?'Chờ':correct+'/'+list.length;
      b.lastChild.title=state&&(!edit||groups[k]!=='write')?'Số câu đúng':'Số câu đã làm';
      b.setAttribute('aria-pressed',groups[k]===questions[current].type);
    }
    for (const button of grid.children) {
      const q=questions[Number(button.textContent)-1];
      button.className=status(q);
      button.setAttribute('aria-label','Câu '+button.textContent+' · '+names[status(q)]);
    }
    const last=current===questions.length-1;
    const missing=first('todo')>=0;
    next.hidden=last&&(!missing||state&&!edit);
    next.textContent=last?'Câu còn thiếu':'Câu tiếp';
    next.append(icon('right'));
    next.onclick=()=>go(last?first('todo'):current+1);
    open.lastChild.textContent='Mục lục · '+value+'/'+total;
    if (!state||edit) send.classList.toggle('ready',!missing);
  }

  function go(i,focus=true) {
    if (!questions[i]) return;
    current=i;
    const q=questions[i];
    if (menu.open) menu.close();
    currentLabel.textContent='Câu '+String(i+1).padStart(2,'0')+' / '+questions.length;
    box.replaceChildren();
    if (q.prompt) {
      const prompt=jp(q.prompt);
      const gap=prompt.querySelector('.gap');
      if (gap?.nextSibling?.nodeType===Node.TEXT_NODE && gap.nextSibling.data.startsWith('、')) {
        gap.nextSibling.splitText(1).before(el('br'));
      }
      box.append(prompt);
    }
    title.textContent=state&&q.type==='write'?'':labels[q.type];
    if (state&&q.type==='write') currentLabel.textContent+=' · Đặt câu';
    if (q.type==='write') box.append(el('p',q.hint,'guide'));
    if (state) box.append(feedback(data,q,edit,()=>{
      dirty=true;
      hint.textContent='Chưa lưu thay đổi.';
      update();
    }));
    else box.append(editor(q,i,answers,a=>{answers[q.id]=a;update();}));
    reading.hidden=!box.querySelector('rt');
    prev.disabled=i===0;
    grid.replaceChildren(...indices(q.type).map(n=>{
      const b=button(String(n+1),()=>go(n));
      if (n===i) b.setAttribute('aria-current','step');
      return b;
    }));
    update();
    if (focus) {
      currentLabel.tabIndex=-1;
      currentLabel.focus({preventScroll:true});
      if (sheet.getBoundingClientRect().top<0) sheet.scrollIntoView({block:'start'});
    }
  }
  groups.forEach((type,k)=>{
    const b=button('',()=>{
      const list=indices(type);
      go(list.find(i=>status(questions[i])==='todo')??list[0]);
    },'part');
    b.append(el('span','0'+(k+1)),el('b',labels[type]),el('small'));
    map.append(b);
  });
  async function submit(release) {
    const missing=questions.findIndex(q=>status(q)==='todo'&&(release||data.marks?.[q.id]?.feedback));
    if (missing>=0) {
      go(missing);
      box.prepend(el('p',edit?'Chọn điểm cho câu này để tiếp tục.':'Bạn còn câu chưa làm. Hãy hoàn thành trước khi nộp.','warning'));
      return;
    }
    if (release && !await confirmAction(edit?'Trả điểm cho '+data.name+'?':'Nộp bài ngay?',
      edit?'Học viên sẽ thấy điểm và nhận xét. Sau khi trả điểm, bạn không thể sửa.':
      `Bạn đã làm đủ ${questions.length} câu. Sau khi nộp, bạn không thể sửa câu trả lời. `+
      (groups.includes('write')?'Giáo viên sẽ chấm phần đặt câu.':'Bạn sẽ nhận điểm ngay.'),
      edit?'Trả điểm':'Nộp bài')) return;
    app.inert=true;
    try {
      if (!state) {
        const result=await request('/submit?assignment='+data.number,{answers,requestId:draft.requestId,
          version:data.version,types:data.selectedTypes||groups});
        sessionStorage.removeItem(draftKey);
        show(result);
      } else {
        const marks=Object.fromEntries(Object.entries(data.marks).filter(([,v])=>v.points!=null));
        const attempt=data.attemptId?'&attempt='+encodeURIComponent(data.attemptId):'';
        const result=await request('/review/'+student+'?assignment='+data.number+attempt,{marks,release,revision:data.revision});
        dirty=false;
        if (release) show(result,student);
        else {data.revision=result.revision;hint.textContent='Đã lưu bản nháp.';}
      }
    } finally {app.inert=false;}
  }
  go(current,false);
}

window.addEventListener('popstate',()=>{
  if (dirty && history.state?.number) return;
  if (dirty && !confirm('Nhận xét chưa lưu sẽ mất. Rời bài?')) {
    history.forward();
    return;
  }
  if (token) refresh().catch(error);
});

function show(data,student,notes=false) {
  dirty=false;
  desktop.onchange=null;
  menu.querySelector('.overview')?.remove();
  app.replaceChildren();
  if (data.assignments) dashboard(data);
  else if (data.students) roster(data);
  else lesson(data,student,notes);
  window.scrollTo(0,0);
}
bind(document.querySelector('#login'),begin);
const params=new URLSearchParams(location.search);
if (location.search) history.replaceState(null,'',location.pathname);
if (params.has('code')) {
  app.setAttribute('aria-busy','true');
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
  } catch(e) { error(e); } finally {app.removeAttribute('aria-busy');}
} else if (params.has('error')) message.textContent='Đăng nhập chưa hoàn tất.';
else if (location.hash==='#n3') {
  app.setAttribute('aria-busy','true');
  history.replaceState(null,'',location.pathname);
  try { await begin(); }
  catch(e) { app.removeAttribute('aria-busy'); error(e); }
} else location.replace('./index.html');
}
