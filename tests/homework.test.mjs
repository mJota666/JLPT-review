import assert from 'node:assert/strict';
import { sections } from '../dist/homework/irodori-05.js';
import { grade, typeLabels } from '../dist/homework/homework.js';

const fields = sections.flatMap(section => section.rows.flatMap(row =>
  row.line?.filter(part => typeof part !== 'string') ?? [row.field]));

assert.equal(sections.length, 6);
assert.equal(fields.length, 44);
assert.equal(new Set(fields.map(field => field.id)).size, fields.length);
assert.deepEqual(new Set(fields.map(field => field.type)), new Set(Object.keys(typeLabels)));

for (const field of fields) {
  assert.equal(grade(field, undefined), 'empty');
  if (field.type === 'multi-select') {
    assert.equal(grade(field, [...field.answers].reverse()), 'correct');
    assert.equal(grade(field, [...field.answers, '余分']), 'retry');
  } else {
    for (const answer of field.answers) assert.equal(grade(field, { text: answer }), 'correct');
    assert.equal(grade(field, { text: '別の答え' }), field.review ? 'review' : 'retry');
  }
}

const find = id => fields.find(field => field.id === id);
assert.equal(grade(find('ask-1'), { ink: [[[1, 2]]] }), 'empty');
assert.equal(grade(find('ask-1'), { ink: [[[1, 2]]], text: 'ビール、飲む？' }), 'correct');
assert.equal(grade(find('ask-1'), { text: 'ビール、飲む？' }), 'correct');
assert.equal(grade(find('ask-1'), { text: 'ビール、食べる？' }), 'retry');
assert.equal(grade(find('refuse-1'), { text: 'うめぼしはちょっと…' }), 'correct');
assert.equal(grade(find('choose-3'), ['水']), 'correct');
assert.equal(grade(find('frequency-5'), { text: '朝ご飯は食べないです。水を飲みます。' }), 'correct');
console.log('Irodori 05: 44 unique answer fields, five tags and grading variants verified.');
