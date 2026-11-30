import { sections } from './irodori-05.js';

export const typeLabels = {
  particle: 'Điền trợ từ',
  phrase: 'Điền cụm từ',
  sentence: 'Viết câu',
  'multi-select': 'Chọn nhiều đáp án',
  'table-response': 'Đọc bảng và viết câu'
};

const normalize = value => value.normalize('NFKC').replace(/[\s、。,.!?…・]/gu, '');

export function grade(field, response) {
  if (field.type === 'multi-select') {
    if (!response?.length) return 'empty';
    return response.length === field.answers.length && field.answers.every(answer => response.includes(answer)) ? 'correct' : 'retry';
  }
  const value = normalize(response?.text ?? '');
  if (!value) return 'empty';
  if (field.answers.some(answer => normalize(answer) === value)) return 'correct';
  return field.review ? 'review' : 'retry';
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}


const itemList = section => section.rows.flatMap(row => row.line?.filter(part => typeof part !== 'string') ?? [row.field]);
const fields = sections.flatMap(itemList);
const fieldById = Object.fromEntries(fields.map(field => [field.id, field]));
const draftKey = 'jlpt-homework:irodori-starter-05:v1';
const feedback = {
  correct: 'Đúng',
  retry: 'Xem lại câu này',
  review: 'Chưa khớp câu mẫu · Có thể có cách diễn đạt khác',
  empty: 'Chưa trả lời'
};

function start() {
  const worksheet = document.querySelector('#worksheet');
  const navigation = document.querySelector('#sections-nav');
  const select = document.querySelector('#section-select');
  const results = document.querySelector('#results');
  const progress = document.querySelector('#homework-progress');
  const count = document.querySelector('#homework-count');
  const saveNote = document.querySelector('#save-status');
  const previous = document.querySelector('#previous');
  const next = document.querySelector('#next');
  const check = document.querySelector('#check');
  let state = {};
  let active = 0;
  let checked = false;


  try {
    const saved = JSON.parse(localStorage.getItem(draftKey) || '{}');
    for (const field of fields) {
      const response = saved[field.id];
      if (!response) continue;
      state[field.id] = field.type === 'multi-select'
        ? [...new Set(Array.isArray(response) ? response : [])].filter(value => typeof value === 'string' && value.length < 30)
        : { text: typeof response.text === 'string' ? response.text.slice(0, 300) : '',
            ...(Array.isArray(response.ink) ? { ink: response.ink } : {}) };
    }
    if (Object.keys(state).length) saveNote.textContent = 'Đã mở lại bản nháp trên trình duyệt này.';
  } catch {
    saveNote.textContent = 'Không mở được bản nháp đã lưu trên trình duyệt này.';
  }

  progress.max = fields.length;
  function updateProgress() {
    progress.value = fields.filter(field => grade(field, state[field.id]) !== 'empty').length;
    count.textContent = `${progress.value}/${progress.max} ô có câu trả lời`;
  }

  function update(id, value) {
    state[id] = value;
    if (checked) renderResults(false);
    updateProgress();
    try {
      localStorage.setItem(draftKey, JSON.stringify(state));
      saveNote.textContent = 'Đã lưu bản nháp trên trình duyệt này.';
    } catch {
      saveNote.textContent = 'Chưa lưu được bản nháp. Hãy giữ trang này mở.';
    }
  }

  const info = field => el('small', { class: 'field-feedback', 'data-feedback': field.id, hidden: '' });

  function textField(field, inline = false) {
    const attrs = { id: field.id, lang: 'ja', maxlength: inline ? '30' : '300',
      autocomplete: 'off', spellcheck: 'false', 'aria-label': field.prompt };
    const input = inline
      ? el('input', { ...attrs, type: 'text', class: field.type === 'particle' ? 'particle-input' : 'phrase-input' })
      : el('textarea', { ...attrs, rows: '2' });
    input.value = state[field.id]?.text ?? '';
    input.addEventListener('input', () => update(field.id, { ...state[field.id], text: input.value }));
    const tag = el('label', { class: 'type-label', for: field.id }, inline ? field.prompt : typeLabels[field.type]);
    return el(inline ? 'span' : 'div', { class: inline ? 'inline-field' : 'text-field', 'data-type': field.type },
      tag, input, info(field));
  }

  function choiceField(field, choices) {
    const inputs = choices.map(option => {
      const input = el('input', { type: 'checkbox', value: option });
      input.checked = state[field.id]?.includes(option) ?? false;
      input.addEventListener('change', () => update(field.id, inputs.filter(item => item.checked).map(item => item.value)));
      return input;
    });
    return el('fieldset', { class: 'option-field', 'data-type': field.type },
      el('legend', { class: 'type-label' }, typeLabels[field.type]),
      el('div', { class: 'option-grid' }, ...choices.map((option, i) =>
        el('label', { lang: 'ja' }, inputs[i], el('span', {}, option)))),
      info(field));
  }

  function mealTable(values) {
    const days = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN'];
    return el('dl', { class: 'meal-table', 'aria-label': 'Bữa sáng trong tuần' }, ...days.map((day, i) =>
      el('div', {}, el('dt', {}, day), el('dd', { lang: 'ja' }, values[i]))));
  }

  function renderRow(row, choices) {
    const title = row.number ? el('span', { class: 'row-number', 'aria-label': 'Câu ' + row.number }, String(row.number).padStart(2, '0')) : '';
    const prompt = el('p', { class: 'row-prompt', lang: 'ja' }, row.prompt);
    const response = row.line
      ? el('div', { class: 'response-line' }, ...row.line.map(part =>
        typeof part === 'string' ? el('span', { lang: 'ja' }, part)
          : part.type === 'sentence' ? textField(part) : textField(part, true)))
      : choices ? choiceField(row.field, choices) : textField(row.field);
    return el(row.number ? 'article' : 'div', { class: row.number ? 'work-row' : 'work-row continuation' },
      el('div', { class: 'row-heading' }, title, prompt),
      ...(row.hint ? [el('p', { class: 'row-hint' }, 'Dùng: ', el('span', { lang: 'ja' }, row.hint))] : []),
      ...(row.table ? [mealTable(row.table)] : []),
      response,
      ...(row.after ? [el('p', { class: 'row-prompt row-after', lang: 'ja' }, row.after)] : []));
  }

  function renderResults(focus) {
    const totals = { correct: 0, retry: 0, review: 0, empty: 0 };
    for (const field of fields) totals[grade(field, state[field.id])]++;
    for (const node of worksheet.querySelectorAll('[data-feedback]')) {
      const outcome = grade(fieldById[node.dataset.feedback], state[node.dataset.feedback]);
      node.dataset.result = outcome;
      node.hidden = false;
      node.textContent = feedback[outcome];
    }
    const title = el('h2', { id: 'result-title', tabindex: '-1' }, 'Kết quả tự kiểm tra');
    const stats = { 'Đúng theo đáp án': totals.correct, 'Cần sửa': totals.retry, 'Cần đối chiếu': totals.review, 'Chưa làm': totals.empty };
    results.replaceChildren(title, el('dl', { class: 'result-grid' }, ...Object.entries(stats).map(([label, value]) =>
      el('div', {}, el('dt', {}, label), el('dd', {}, String(value))))),
    el('p', {}, 'Bản nháp được lưu trên thiết bị này. Câu có cách diễn đạt khác đáp án mẫu có thể cần đối chiếu.'),
    el('div', { class: 'review-links' }, ...sections.flatMap((section, index) => {
      const outstanding = itemList(section).filter(field => grade(field, state[field.id]) !== 'correct').length;
      if (!outstanding) return [];
      const button = el('button', { type: 'button' }, `Phần ${index + 1} · ${outstanding} ô cần xem`);
      button.addEventListener('click', () => showSection(index, true));
      return [button];
    })));
    results.hidden = false;
    if (focus) title.focus();
  }

  function showSection(index, moveFocus = false) {
    if (index < 0 || index >= sections.length) return;
    active = index;
    const section = sections[index];
    const title = el('h2', { id: 'section-title', tabindex: '-1' }, section.title);
    const tags = [...new Set(itemList(section).map(field => field.type))];
    worksheet.replaceChildren(el('section', { class: 'homework-card', 'aria-labelledby': 'section-title' },
      el('header', { class: 'work-heading' },
        el('p', { class: 'homework-kicker' }, `Phần ${index + 1}/${sections.length}`),
        title, el('p', { class: 'grammar-pattern', lang: 'ja' }, section.pattern),
        el('p', {}, section.instruction),
        el('div', { class: 'type-tags' }, ...tags.map(tag => el('span', { class: 'type-tag' }, typeLabels[tag])))),
      el('div', { class: 'work-example' }, el('strong', {}, 'Ví dụ'), el('span', { lang: 'ja' }, section.example)),
      el('div', { class: 'work-rows' }, ...section.rows.map(row => renderRow(row, section.choices)))));
    for (const [i, button] of [...navigation.children].entries()) {
      if (i === index) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    }
    select.value = String(index);
    previous.disabled = index === 0;
    next.hidden = index === sections.length - 1;
    check.classList.toggle('work-primary', next.hidden);
    if (checked) renderResults(false);
    if (moveFocus) title.focus();
    if (location.hash !== `#phan-${index + 1}`) history.replaceState(null, '', `#phan-${index + 1}`);
  }

  for (const [index, section] of sections.entries()) {
    const button = el('button', { type: 'button' }, el('span', {}, String(index + 1).padStart(2, '0')), section.title);
    button.addEventListener('click', () => showSection(index, true));
    navigation.append(button);
    select.append(el('option', { value: String(index) }, `${index + 1}. ${section.title}`));
  }

  select.addEventListener('change', () => showSection(Number(select.value), true));
  previous.addEventListener('click', () => showSection(active - 1, true));
  next.addEventListener('click', () => showSection(active + 1, true));
  check.addEventListener('click', () => { checked = true; renderResults(true); });
  function readLocation() {
    const number = Number(/^#phan-([1-9]\d*)$/.exec(location.hash)?.[1] ?? 1);
    showSection(number <= sections.length ? number - 1 : 0);
  }
  window.addEventListener('hashchange', readLocation);
  updateProgress();
  readLocation();
}

if (typeof document !== 'undefined') start();
