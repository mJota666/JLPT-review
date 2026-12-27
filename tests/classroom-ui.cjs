// Run from project root with playwright-core available. All network requests are intercepted.
const path = require('node:path'), fs = require('node:fs'), assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
(async()=>{
 const browser = await chromium.launch();
 try{
 const page=await browser.newPage();
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(3000);
 const base='https://mjota666.github.io/JLPT-review/';
 await page.route("**/*",route=>route.abort());
 await page.route(base+'**',r=>r.fulfill({path:path.resolve('dist',decodeURIComponent(new URL(r.request().url()).pathname.split('/JLPT-review/')[1]))}));
 const bank=require('node:vm').runInNewContext(fs.readFileSync('dist/n3-data.js','utf8')+';questions');
 const qs=bank.map((q,i)=>({id:'q'+i,type:q.type,prompt:q.prompt,hint:q.hint,choices:q.choices&&{...q.choices},parts:q.parts&&{...q.parts}}));
 const s={name:'student01',uid:'test-s',questions:qs,role:'student',version:'V#1'};
 const state={phase:'PENDING',autoEarned:26,autoMax:30,manualMax:10};
 const r={...s,state,scores:{},solutions:{},answers:{},marks:{},revision:0};
 bank.forEach((q,i)=>{
   const k='q'+i;
   r.scores[k]=i<4?0:1;r.solutions[k]={answer:q.answer,why:q.why};
   r.answers[k]=q.parts?q.parts.map((p,i)=>String(i)):q.choices?'0':q.answer;
 });
 const t={name:'teacher01',role:'teacher',students:[
   {name:'student01',uid:'test-s',attemptId:'try-2',state:{...state,attemptNumber:2}},
   {name:'student01',uid:'test-s',attemptId:'try-1',state:{...state,phase:'RELEASED',totalEarned:37,attemptNumber:1}},
   {name:'student02',uid:'test2',state:{...state,phase:'RELEASED',totalEarned:37}},{name:'student03',uid:'test3'},
   {name:'student04',uid:'test4'},{name:'student05',uid:'test5'}]};
 const tasks=[{number:'01',title:'Ôn ngữ pháp',manual:10,count:40,version:s.version},
   ...["Thời điểm và trình tự","Mục đích và nỗ lực","Suy đoán và truyền đạt","Điều kiện và nhượng bộ","Nguyên nhân và kết quả"].map((title,i)=>({
     number:'0'+(i+3),title,manual:0,count:10,version:'V#0'+(i+3)+'-1'}))];
 const results={};
 const people=[{name:'test-student',uid:'test-s',active:true},{name:'delete-student',uid:'delete-s',active:false}];
 const edits={};
 for(const task of tasks.slice(1)) edits[task.number]={title:task.title,locked:false,revision:0,
   questions:bank.slice(0,10).map(q=>({prompt:q.prompt,choices:q.choices,correct:q.choices.indexOf(q.answer),why:q.why}))};
 let record=s;
 let emailVerified=false,profileEmail='';

 await page.addInitScript(()=>sessionStorage.setItem('jlpt:class:login',JSON.stringify({state:'demo',verifier:'demo'})));
 await page.route('**/oauth2/token',route=>route.fulfill({json:{access_token:'demo'}}));

 await page.route('https://*.execute-api.ap-southeast-1.amazonaws.com/**',route=>{
   const req=route.request(),key=new URL(req.url()).pathname;
   if(req.method()==='OPTIONS')return route.fulfill({status:204});

   if(key==='/profile'&&req.method()==='GET')return route.fulfill({json:{email:profileEmail,emailVerified}});
   if(key==='/profile'){
     profileEmail=req.postDataJSON().email.toLowerCase();
     return route.fulfill({json:{email:profileEmail,emailVerified:false}});
   }
   if(key==='/profile/verify'){
     assert.equal(req.postDataJSON().code,'123456');
     emailVerified=true;
     return route.fulfill({json:{email:profileEmail,emailVerified:true}});
   }

   if(key==='/students' && req.postDataJSON().permanent){
     assert.equal(record.role,'teacher');
     const index=people.findIndex(s=>s.uid===req.postDataJSON().uid);
     assert.ok(index>=0&&!people[index].active);
     const [deleted]=people.splice(index,1);
     return route.fulfill({json:{deleted:true,username:deleted.name}});
   }
   if(key==='/students' && 'active' in req.postDataJSON()){
     assert.equal(record.role,'teacher');
     const person=people.find(s=>s.uid===req.postDataJSON().uid);
     person.active=req.postDataJSON().active;
     return route.fulfill({json:{active:person.active}});
   }
   if(key==='/students'){
     assert.equal(record.role,'teacher');
     const {username,password}=req.postDataJSON();
     assert.ok(password.length>=8 && /[a-z]/.test(password) && /[0-9]/.test(password));
     assert.deepEqual(Object.keys(req.postDataJSON()).sort(),['password','username']);
     return username==='taken'?route.fulfill({status:409}):route.fulfill({json:{username}});
   }
   const params=new URL(req.url()).searchParams;
   const number=params.get('assignment');
   const attempt=params.get('attempt');
   if(number==='all')return route.fulfill({json:{name:record.name,role:record.role,uid:record.uid,people,
     assignments:tasks.map(task=>({...task,...(record===t?{submitted:task.manual?2:0,pending:task.manual?1:0}:
       task.manual?{state:record.state,feedback:record.state?.phase==='RELEASED'}:{state:results[task.number]?.state,
         history:results[task.number]?[{...results[task.number].state,attemptId:'older',attemptNumber:1},
           {...results[task.number].state,attemptId:results[task.number].attemptId,attemptNumber:2}]:undefined})}))}});
   const task=tasks.find(task=>task.number===number);
   assert.ok(task);
   if(key==='/assignment'){
     assert.equal(record.role,'teacher');
     if(req.method()==='POST'){
       edits[number]=req.postDataJSON();
       task.title=edits[number].title;
       task.locked=edits[number].locked;
     }
     return route.fulfill({json:edits[number]});
   }
   if(key==='/class'){
     const clean=task.manual?{...s,questions:qs}:{...s,questions:qs.slice(0,10)};
     const detail=attempt==='new'?clean:task.manual||record===t?record:results[number]||clean;
     return route.fulfill({json:{...detail,...task}});
   }
   if(key==='/submit'&&!task.manual){
     const {answers,version,types}=req.postDataJSON();
     assert.equal(version,task.version);
     assert.deepEqual(types,['choice']);
     assert.equal(Object.keys(answers).length,10);
     results[number]={...s,...task,questions:qs.slice(0,10),answers,solutions:r.solutions,
       scores:Object.fromEntries(Object.keys(answers).map(k=>[k,1])),
       attemptId:req.postDataJSON().requestId,attemptNumber:1,selectedTypes:types,
       state:{phase:'RELEASED',autoEarned:10,totalEarned:10,manualMax:0,autoMax:10,attemptNumber:1}};
     return route.fulfill({json:results[number]});
   }
   if(key==='/submit') {
     assert.deepEqual(req.postDataJSON().types,['choice','fill','order','write']);
     assert.equal(Object.keys(req.postDataJSON().answers).length,40);
     return route.fulfill({json:{...r,...task,attemptNumber:1,attemptId:req.postDataJSON().requestId}})
   }
   if(req.method()==='POST'){
      const b=req.postDataJSON();r.revision++;r.marks=b.marks;
      if(b.release){assert.equal(Object.keys(r.marks).length,10);r.state={...state,phase:'RELEASED',totalEarned:36,manualEarned:10}}
   }
   return route.fulfill({json:{...r,...task}});
 });
 const start=async data=>{
   record=data;
   await page.goto(base+'classroom.html?code=fake&state=demo');
   await page.waitForSelector('#identity:not(:empty)');
 };
 const w=async width=>{await page.setViewportSize({width,height:width>900?860:840});await page.waitForTimeout(100);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width)};
 const click=async s=>page.locator(s).first().click();
 await w(1360);
 await page.goto(base+'index.html');
 assert.equal(await page.locator('.hero').getAttribute('href'),'./classroom.html#n3');
 assert.equal(await page.locator('article:visible').count(),0);
 await click('.shelf');
 await page.waitForSelector('#bai-hoc:visible');
 assert.equal(await page.locator('article:visible').count(),4);
 assert.equal(await page.locator('a[href="./n3.html"]').count(),0);
 await click('.waves button');
 await click('button[value=saved]');
 assert.equal(await page.locator('article:visible').count(),1);
 await click('#home-link');
 await page.waitForSelector('.hero:visible');
 await page.goto(base+'classroom.html');
 await page.waitForURL(base+'index.html');
 await page.route('https://*.amazoncognito.com/oauth2/authorize?**',route=>route.fulfill({body:'Login'}));
 await click('.hero');
 await page.waitForURL('https://*.amazoncognito.com/oauth2/authorize?**');
 assert.equal(new URL(page.url()).searchParams.get('redirect_uri'),base+'classroom.html');

 await start(s);
 await page.waitForSelector('#email-setup[open]');
 await page.fill('#student-email','Student@Example.org');
 await click('#email-setup .email-step .primary');
 await page.fill('#student-email-code','123456');
 await click('#email-setup .code-step .primary');
 await page.waitForSelector('#email-setup[open]',{state:'detached'});
 assert.equal(profileEmail,'student@example.org');
 await page.evaluate(()=>document.querySelector('#app').setAttribute('aria-busy','true'));
 assert.equal(await page.locator('.classroom-loader').isVisible(),true);
 assert.match(await page.locator('.classroom-loader').innerText(),/Đang mở lớp học/);
 await page.evaluate(()=>document.querySelector('#app').removeAttribute('aria-busy'));
 assert.equal(await page.locator('.task').count(),6);
 assert.equal(await page.locator('.add-student').count(),0);
 const openTask=async n=>{
   await page.getByRole('button',{name:'Làm bài · Bài '+n,exact:true}).click();
   await page.waitForSelector('.editor');
 };
 const back=async()=>{await page.goBack();await page.waitForSelector('.dashboard')};
 await openTask(3);
 assert.equal(await page.locator('#attempt-types[open]').count(),0);
 assert.equal(await page.locator('.classroom-back').getAttribute('href'),'./classroom.html');
 assert.equal(await page.locator('.classroom-back').textContent(),'JLPT N3');
 await click('.classroom-back');
 await page.waitForSelector('.dashboard');
 await openTask(3);
 await click('.answers label');
 await back();
 await openTask(4);
 assert.equal(await page.locator('.answers input:checked').count(),0);
 await back();
 await page.getByRole('button',{name:'Làm tiếp · Bài 3'}).click();
 await page.waitForSelector('.answers input:checked');
 for(let i=1;i<10;i++){await click('.controls .primary');await click('.answers label')}
 await click('.commands .primary');await click('#confirm .primary');
 await page.waitForSelector('.score');
 assert.equal(await page.locator('.score strong').textContent(),'10/10');
 assert.match(await page.locator('.verdict.good').textContent(),/Đúng · 1\/1/);
 assert.equal(await page.locator('.comparison .response').count(),1);
 await back();
 await click('.attempt-history');
 await page.waitForSelector('#attempt-history[open]');
 assert.equal(await page.locator('.attempt-history-row').count(),2);
 await click('#attempt-history form button');
 await page.getByRole('button',{name:'Làm lại · Bài 3'}).click();
 await page.waitForSelector('.editor');
 assert.equal(await page.locator('.answers input:checked').count(),0);
 await back();
 for(const n of [5,6,7]){await openTask(n);await back()}
 assert.equal(await page.locator('.editor').count(),0);
 assert.equal(await page.locator('.library').isVisible(),false);
 await click('.dashboard-actions .primary');
 await page.waitForSelector('#attempt-types[open]');
 assert.equal(await page.locator('.attempt-option').count(),5);
 await page.check('#attempt-types input[value=fill]');
 await click('#attempt-types .primary');
 await page.waitForSelector('.editor');
 assert.equal(await page.locator('.numbers button').count(),10);
 await page.getByText('Về lớp',{exact:true}).click();
 await page.waitForSelector('.dashboard');
 await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.includes(':n3:01:')).forEach(k=>sessionStorage.removeItem(k)));
 await click('.dashboard-actions .primary');
 await page.waitForSelector('#attempt-types[open]');
 await click('#attempt-types .primary');
 await page.waitForSelector('.editor');
 assert.equal(await page.locator('.library').isVisible(),true);
 await click('.answers label:nth-child(2)');
 await click('.controls .primary');await click('.prev');
 assert.equal(await page.locator('.answers input:checked').count(),1);
 await page.getByText('Về lớp',{exact:true}).click();
 await page.waitForSelector('.dashboard');
 assert.equal(await page.locator('.dashboard-actions .primary').first().textContent(),'Làm tiếp');
 await click('.dashboard-actions .primary');
 assert.equal(await page.locator('.answers input:checked').count(),1);
 await w(390);
 await click('.mobile');await click('#menu .map button:nth-child(3)');
 await click('.bank button');await click('.line button');
 await w(1360);
 await start(t);
 await click('.members');
 await click('.member .remove');
 await click('#confirm .primary');
 await page.waitForSelector('.member .secondary:not(.remove)');
 await page.locator('.member').filter({hasText:'test-student'}).getByRole('button',{name:/Thêm lại/}).click();
 await click('#confirm .primary');
 await page.waitForSelector('.member .remove');
 const deleting=page.locator('.member').filter({hasText:'delete-student'});
 await deleting.getByRole('button',{name:/Xóa vĩnh viễn/}).click();
 await page.waitForSelector('#delete-student[open]');
 await page.fill('#delete-student input','wrong');
 assert.equal(await page.locator('#delete-student .danger').isDisabled(),true);
 await page.fill('#delete-student input','delete-student');
 await click('#delete-student .danger');
 await page.waitForSelector('#delete-student[open]',{state:'detached'});
 assert.equal(await page.locator('.member').filter({hasText:'delete-student'}).count(),0);
 await click('#members .secondary');
 assert.equal(await page.locator('.edit-task').count(),5);
 await click('.edit-task');
 await page.waitForSelector('#edit-task[open]');
 await w(390);
 await page.fill('#edit-task [name=title]','Bài mới');
 await page.check('[name=locked]');
 await page.fill('.edit-fields textarea:first-of-type >> nth=0','問題');
 await click('.edit-option:nth-child(3) [type=radio]');
 await page.locator('.edit-option label input').nth(2).fill('選択肢');
 await page.locator('.edit-fields textarea').last().fill('Giải thích mới');
 await click('.edit-numbers button:nth-child(2)');
 await click('.edit-numbers button');
 await click('#edit-task .primary');
 await click('#confirm .primary');
 await page.waitForSelector('.locked-label');
 assert.equal(edits['03'].questions[0].correct,2);
 assert.equal(edits['03'].questions[0].why,'Giải thích mới');
 assert.equal(edits['03'].questions[0].choices[2],'選択肢');
 await start(s);
 assert.equal(await page.locator('.members,.edit-task').count(),0);
 const heading=await page.locator('.locked h2').boundingBox();
 await page.mouse.click(heading.x+5,heading.y+5);
 await page.waitForSelector('#confirm[open]');
 assert.match(await page.locator('#confirm h2').innerText(),/Bài 3 đang khóa/);
 await click('#confirm .primary');
 await start(t);
 await click('.edit-task');
 await page.uncheck('#edit-task [name=locked]');
 await click('#edit-task .primary');
 await page.waitForSelector('.locked-label',{state:'detached'});
 await w(1360);
 await click('.add-student');
 await w(320);
 await page.fill('#username','taken');
 await click('#generate');
 assert.match(await page.inputValue('#temporary'),/^[a-z0-9]{12}$/);
 await click('#enroll .primary');
 await page.waitForSelector('#enroll [role=status]:not(:empty)');
 await page.fill('#username','test-student');
 for (const value of ['abcd123','abcdefgh','12345678','abc 1234']) {
   await page.fill('#temporary',value);
   await click('#enroll .primary');
   assert.equal(await page.locator('#temporary').isEditable(),true);
 }
 await page.fill('#temporary','abcd1234');
 await click('#enroll .primary');
 await page.waitForSelector('#temporary[readonly]');
 await page.waitForSelector('text=Đã thêm học viên');
 await click('#enroll .secondary');
 await click('.add-student');
 assert.equal(await page.inputValue('#temporary'),'');
 await click('#enroll .secondary');
 await w(1360);
 await click('.dashboard-actions .primary');
 assert.equal(await page.locator('.student').count(),5);
 assert.equal(await page.locator('.student').first().locator('.attempt-select option').count(),2);
 assert.equal(await page.locator('.student').first().locator('.avatar').textContent(),'ST');
 await w(390);
 assert.equal(await page.locator('.student-columns').isVisible(),false);
 await w(1360);
 await click('.student .primary');await page.waitForSelector('.grade');

 await click('.grade button:nth-of-type(2)');
await page.locator('textarea').fill('Nhận xét riêng');
await click('.commands .secondary');
await page.waitForSelector('text=Đã lưu bản nháp.');
for(let i=1;i<10;i++){await click('.controls .primary');await click('.grade button:nth-of-type(2)')}
await click('.commands .primary');await click('#confirm .primary');
await page.waitForSelector('text=Điểm chính thức');
await w(390);
await w(1360);
await start(s);
await click('.dashboard-actions .primary');
await click('.commands button');
await page.waitForSelector('.warning');
await page.evaluate(()=>sessionStorage.clear());
await start(s);
await click('.dashboard-actions .primary');
await page.waitForSelector('#attempt-types[open]');
await click('#attempt-types .primary');
for(const [i,q] of qs.entries()){
 if(q.choices)await click('.answers label');
 else if(q.parts)for(let j=0;j<5;j++)await click('.bank button:enabled');
 else await page.locator('.editor input,.editor textarea').fill('日本語');
 if(i!==39)await click('.controls .primary');
}
await click('.commands button');await click('#confirm .primary');
await page.waitForSelector('.score');
assert.match(await page.locator('.verdict.bad').textContent(),/Chưa đúng · 0\/1/);
assert.equal(await page.locator('.comparison .response + .response .jp').textContent(),bank[0].answer);
assert.equal(await page.locator('.reason p').textContent(),bank[0].why);

for (const size of [320,375,768,920,1360]) {
 await w(size);
 for(let i=0;i<40;i++){
    if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error('overflow '+size+' '+i);
    if(i<39)await click('.controls .primary');
 }
 await start(r);
 await click('.dashboard-actions .primary');
 await page.waitForSelector('.score');
}
await page.goBack();
await page.waitForSelector('.dashboard');
assert.equal(await page.locator('.library').isVisible(),false);
await click('.dashboard-actions .secondary');
await page.waitForSelector('text=Nhận xét riêng');
await start({...r,state,marks:{}});
assert.equal(await page.getByRole('button',{name:'Xem nhận xét'}).count(),0);
assert.ok(await page.locator('.retry-task').count());
assert.ok(await page.locator('.dashboard').getByText('26/30').count());
assert.deepEqual(errors,[]);console.log('Classroom rendering, navigation, submission and teacher review passed');}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
