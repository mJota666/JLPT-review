const $ = selector => document.querySelector(selector);
const labels = ['Chọn đáp án đúng', 'Điền ngữ pháp', 'Sắp xếp câu', 'Đặt câu'];
const storageKey = 'jlpt:n3:v1';
const normalize = text => text.normalize('NFKC').replace(/[\s、。,.]/gu, '');
const answers = [];
const checked = [];
let current = 0;

function valid(q, value) {
  if (q.parts) return Array.isArray(value) && new Set(value).size === value.length &&
    value.every(i => Number.isInteger(i) && i >= 0 && i < q.parts.length);
  return typeof value === 'string' && value.length <= 300 && (!q.choices || q.choices.includes(value));
}
function complete(i) {
  return questions[i].parts ? answers[i].length === questions[i].parts.length : !!normalize(answers[i]);
}
function result(i) {
  if (!checked[i]) return 'pending';
  const q = questions[i];
  if (q.type === 'write') return 'sample';
  const text = q.parts ? answers[i].map(n => q.parts[n]).join('') : answers[i];
  return [q.answer, ...(q.variants || [])].some(a => normalize(a) === normalize(text)) ? 'correct' : 'retry';
}

let draft;
try { draft = JSON.parse(localStorage.getItem(storageKey)); }
catch { $('#save').textContent = 'Không mở được bản lưu trên thiết bị này.'; }
if (Number.isInteger(draft?.current) && questions[draft.current]) current = draft.current;
questions.forEach((q,i) => {
  const value = draft?.answers?.[i];
  answers[i] = valid(q,value) ? value : q.parts ? [] : '';
  checked[i] = draft?.checked?.[i] === true && complete(i);
});
function save() {
  try { localStorage.setItem(storageKey, JSON.stringify({answers,checked,current})); }
  catch { $('#save').textContent = 'Không lưu được. Hãy giữ trang này mở.'; }
}

function el(tag,text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}
function button(text,action) {
  const b = el('button',text);
  b.type = 'button';
  b.onclick = action;
  return b;
}
function japanese(text) {
  const p = el('p');
  p.lang = 'ja';
  for (const bit of text.split(/(\p{Script=Han}+（[ぁ-ん]+）|（　+）)/u)) {
    if (/^（　/.test(bit)) p.append(el('span','　　　'));
    else if (bit.endsWith('）') && bit.includes('（')) {
      const [kanji,reading] = bit.slice(0,-1).split('（');
      const ruby = el('ruby',kanji);
      ruby.append(el('rt',reading));
      p.append(ruby);
    } else p.append(bit);
  }
  return p;
}

function progress() {
  const n = checked.filter(Boolean).length;
  $('#count').textContent = n + ' / ' + questions.length;
  $('progress').value = n;
  $('#parts').replaceChildren(...labels.map((label,k) => {
    const b = button(label, () => show(k*10));
    b.append(el('small',checked.slice(k*10,k*10+10).filter(Boolean).length + '/10'));
    b.setAttribute('aria-pressed',Math.floor(current/10) === k);
    return b;
  }));
  const start = current - current%10;
  $('#numbers').replaceChildren(...Array.from({length:10}, (_,n) => {
    const i = start+n;
    const b = button(String(i+1), () => show(i));
    b.className = result(i);
    b.setAttribute('aria-label','Câu ' + (i+1) + ', ' + statusText[b.className]);
    if (i === current) b.setAttribute('aria-current','step');
    return b;
  }));
}
const statusText = {pending:'Chưa kiểm tra', correct:'Chính xác', retry:'Cần xem lại', sample:'Tự đối chiếu'};
function update(refreshProgress = true) {
  const q = questions[current];
  const state = result(current);
  const checkedNow = checked[current];
  $('#check').hidden = checkedNow;
  $('#check').textContent = q.type === 'write' ? 'Xem câu mẫu' : 'Kiểm tra';
  $('#check').disabled = !complete(current);
  $('#next').className = checkedNow ? 'primary' : 'secondary';
  const panel = $('#feedback');
  panel.className = state;
  panel.replaceChildren();
  document.querySelectorAll('.choices label').forEach((label,i) => {
    const choice = q.choices[i];
    label.className = !checkedNow ? '' : choice === q.answer ? 'correct' : choice === answers[current] ? 'retry' : '';
  });
  if (checkedNow) {
    const heading = state === 'retry' && q.parts ? 'Chưa khớp mẫu' : statusText[state];
    panel.append(el('strong',heading),japanese(q.answer),el('p',q.why));
  }
  if (refreshProgress) progress();
  save();
}

function change(value) {
  const wasChecked = checked[current];
  answers[current] = value;
  checked[current] = false;
  update(wasChecked);
}

function arrange(q) {
  const selected = answers[current];
  const line = el('div');
  const bank = el('div');
  line.className = 'line';
  bank.className = 'bank';
  line.lang = bank.lang = 'ja';
  const refresh = (list,n) => {
    change(selected);
    arrange(q);
    (document.querySelectorAll(list+' button:not(:disabled)')[n] || $(list+' button:not(:disabled)') || $('#check')).focus();
  };
  for (const [position,i] of selected.entries()) {
    const b = button(q.parts[i], () => {
      selected.splice(position,1);
      refresh('.line',position);
    });
    b.setAttribute('aria-label','Bỏ ' + q.parts[i]);
    line.append(b);
  }
  q.parts.forEach((part,i) => {
    const b = button(part,() => {
      selected.push(i);
      refresh('.bank',0);
    });
    b.disabled = selected.includes(i);
    bank.append(b);
  });
  const hint = el('details');
  hint.append(el('summary','Gợi ý cách đọc'),japanese(q.hint));
  $('#question').replaceChildren(el('p','Chọn từng cụm theo thứ tự. Bấm lại cụm đã xếp để gỡ.'),line,bank,hint);
}

function show(i,focus = true) {
  current = i;
  $('#summary').hidden = true;
  $('form').hidden = false;
  $('#title').textContent = labels[Math.floor(i/10)];
  $('#number').textContent = 'Câu ' + (i+1) + ' / 40';
  $('#prev').disabled = !i;
  $('#next').textContent = i === questions.length-1 ? 'Kết quả' : 'Câu sau';
  const q = questions[i];
  const area = $('#question');
  area.replaceChildren();
  if (q.prompt) area.append(japanese(q.prompt));
  if (q.choices) {
    const grid = el('div');
    grid.className = 'choices';
    q.choices.forEach((choice,n) => {
      const label = el('label');
      const radio = el('input');
      radio.type = 'radio';
      radio.name = 'choice';
      radio.checked = answers[i] === choice;
      radio.onchange = () => change(choice);
      label.append(radio,el('b','ABCD'[n]),japanese(choice));
      grid.append(label);
    });
    area.append(grid);
  } else if (q.parts) arrange(q);
  else {
    const write = q.type === 'write';
    const input = el(write ? 'textarea' : 'input');
    input.value = answers[i];
    input.maxLength = write ? 300 : 60;
    input.lang = 'ja';
    input.placeholder = write ? 'ここに文を書いてください。' : '答え';
    input.autocomplete = 'off';
    input.setAttribute('aria-label',$('#title').textContent);
    input.oninput = () => change(input.value);
    area.append(input);
    if (write) area.insertBefore(el('p',q.hint),input);
    else {
      const hint = el('details');
      hint.append(el('summary','Xem gợi ý'),japanese(q.hint));
      area.append(hint);
    }
  }
  update();
  if (focus) $('#title').focus();
}
$('form').onsubmit = event => {
  event.preventDefault();
  if (!complete(current)) return;
  checked[current] = true;
  update();
  $('#next').focus({preventScroll:true});
};
$('#prev').onclick = () => show(current-1);
$('#next').onclick = () => current+1 === questions.length ? summary() : show(current+1);
function summary() {
  $('form').hidden = true;
  $('#number').textContent = '';
  $('#title').textContent = 'Kết quả tự học';
  const panel = $('#summary');
  panel.hidden = false;
  const states = questions.map((_,i) => result(i));
  const count = state => states.filter(s => s === state).length;
  panel.replaceChildren(el('h3',count('correct') + ' câu đúng · ' + count('retry') + ' câu cần xem lại'),
    el('p',count('sample') + '/10 câu đặt câu đã đối chiếu. Phần này không tính đúng sai.'));
  for (const state of ['retry','pending','sample','correct']) {
    if (!count(state)) continue;
    const row = el('div');
    row.className = state;
    row.append(el('b',statusText[state]));
    states.forEach((s,i) => { if (s === state) row.append(button(String(i+1),() => show(i))); });
    panel.append(row);
  }
  const back = button('Về câu đang làm', () => show(current));
  back.className = 'primary';
  const reset = button('Làm lại từ đầu', () => {
    if (!confirm('Xóa câu trả lời và kết quả N3 trên trình duyệt này để làm lại từ đầu?')) return;
    questions.forEach((q,i) => { answers[i] = q.parts ? [] : ''; });
    checked.fill(false);
    show(0);
  });
  reset.className = 'secondary';
  panel.append(back,reset);
  $('#title').focus();
}
$('#results').onclick = summary;
show(current,false);
