import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const data = readFileSync(new URL('../dist/n3-data.js', import.meta.url), 'utf8');
const questions = vm.runInNewContext(data + '\nquestions');
assert.equal(questions.length, 40);
for (const [i, q] of questions.entries()) {
  assert.equal(q.type, ['choice', 'fill', 'order', 'write'][Math.floor(i / 10)]);
  assert.ok(q.answer && q.why && (q.prompt || q.parts));
  if (q.type === 'choice') {
    assert.equal(new Set(q.choices).size, 4);
    assert.ok(q.choices.includes(q.answer));
  }
  if (q.type === 'order') {
    for (const text of [q.answer, ...(q.variants || [])]) {
      const parts = [...q.parts];
      let rest = text.replace(/[、。]/gu, '');
      while (parts.length) {
        const index = parts.findIndex(part => rest.startsWith(part));
        assert.notEqual(index, -1, text);
        rest = rest.slice(parts.splice(index, 1)[0].length);
      }
      assert.equal(rest, '');
    }
  }
}
console.log('N3: 40 questions, keys and all sentence orders verified.');
