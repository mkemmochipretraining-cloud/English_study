// 会話の学び（conv.js）のロジックのテスト。実行: node --test tests/conv.test.js
const test = require('node:test');
const assert = require('node:assert');
const C = require('../conv.js');

const DAY = 86400000;

test('extract: fenced json', () => {
  const r = C.convExtractJson('## Summary\nblah\n```json\n{"topic":"Small talk","vocab":[]}\n```\nthanks');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.topic, 'Small talk');
});

test('extract: smart quotes and trailing comma', () => {
  const r = C.convExtractJson('{“topic”: “x”, “next”: [“a”,], }');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.topic, 'x');
  assert.deepStrictEqual(r.data.next, ['a']);
});

test('extract: no json', () => {
  const r = C.convExtractJson('just a summary without data');
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /JSON/);
});

test('normalize: missing sections become []', () => {
  const rec = C.convNormalize({topic: 'T'}, '2026-11-30', 'md');
  assert.deepStrictEqual(rec.listening, []);
  assert.deepStrictEqual(rec.vocab, []);
  assert.strictEqual(rec.date, '2026-11-30');
  assert.strictEqual(rec.md, 'md');
  assert.ok(rec.id.startsWith('2026-11-30-'));
});

test('normalize: kind defaults', () => {
  const rec = C.convNormalize({topic: 'T', corrections: [
    {original: 'a', corrected: 'b'},
    {original: 'c', corrected: 'd', kind: 'improvement'},
  ]}, '2026-11-30', '');
  assert.strictEqual(rec.corrections[0].kind, 'mistake');
  assert.strictEqual(rec.corrections[1].kind, 'improvement');
});

test('cards: skip mastered', () => {
  const rec = C.convNormalize({topic: 'T',
    vocab: [{en: 'commute', ja: '通勤'}, {en: 'hello', ja: 'こんにちは'}],
    expressions: [{en: 'touch base', ja: '軽く連絡を取る'}],
    corrections: [{original: 'I go yesterday', corrected: 'I went yesterday'}]}, '2026-11-30', '');
  const cards = C.convCardsFromRecord(rec, en => en === 'hello');
  const ids = cards.map(c => c.id);
  assert.ok(ids.includes('vocab:commute'));
  assert.ok(!ids.includes('vocab:hello'));
  assert.ok(ids.includes('expr:touch base'));
  assert.ok(ids.includes('fix:i went yesterday'));
});

test('grade: again/good/easy', () => {
  const now = 1000 * DAY;
  const g = C.convGrade(undefined, 'good', now);
  assert.strictEqual(g.box, 1);
  assert.strictEqual(g.due, now + 1 * DAY);
  const e = C.convGrade(undefined, 'easy', now);
  assert.strictEqual(e.box, 2);
  assert.strictEqual(e.due, now + 3 * DAY);
  const a = C.convGrade({box: 3, due: 0, seen: 2}, 'again', now);
  assert.strictEqual(a.box, 0);
  assert.strictEqual(a.due, now);
  assert.strictEqual(a.seen, 3);
});

test('pick: due first and limited', () => {
  const now = 1000 * DAY;
  const cards = Array.from({length: 30}, (_, i) => ({id: 'vocab:w' + i}));
  const states = {'vocab:w29': {box: 1, due: now - DAY}, 'vocab:w0': {box: 2, due: now + 5 * DAY}};
  const pick = C.convPickSession(cards, states, now, 5);
  assert.strictEqual(pick.length, 20);
  assert.strictEqual(pick[0].id, 'vocab:w29');
  assert.ok(!pick.some(c => c.id === 'vocab:w0'));   // まだ期限が来ていない
});

test('markdown: 9 headings in order', () => {
  const md = C.convRecordToMarkdown(C.convNormalize({topic: 'T', summary: 's'}, '2026-11-30', ''));
  const heads = ["Today's Conversation Summary", 'New Vocabulary', 'Useful Expressions', 'Grammar Corrections',
    'Natural Sentence Alternatives', 'Speaking Practice', 'Listening Practice', 'Review Quiz', 'Recommended Next Steps'];
  let last = -1;
  for (const h of heads) {
    const at = md.indexOf(h);
    assert.ok(at > last, h);
    last = at;
  }
});

test('search: matches vocab ja', () => {
  const recs = [
    C.convNormalize({topic: 'A', vocab: [{en: 'commute', ja: '通勤'}]}, '2026-11-30', ''),
    C.convNormalize({topic: 'B'}, '2026-11-29', ''),
  ];
  assert.deepStrictEqual(C.convSearch(recs, '通勤').map(r => r.topic), ['A']);
  assert.strictEqual(C.convSearch(recs, '').length, 2);
});

test('chunks: parse slash text into pairs', () => {
  const p = C.convParseChunks('I usually catch / the 8:15 train / to work.', '私はいつも乗る / 8時15分の電車に / 仕事へ');
  assert.deepStrictEqual(p, [['I usually catch', '私はいつも乗る'], ['the 8:15 train', '8時15分の電車に'], ['to work.', '仕事へ']]);
});

test('chunks: uneven ja is padded, empty en gives []', () => {
  assert.deepStrictEqual(C.convParseChunks('a / b', 'x'), [['a', 'x'], ['b', '']]);
  assert.deepStrictEqual(C.convParseChunks('', 'x'), []);
});

test('normalize: chunks from ChatGPT json', () => {
  const rec = C.convNormalize({topic: 'T', chunks: [
    {en: 'I usually catch / the 8:15 train.', ja: '私はいつも乗る / 8時15分の電車に'},
    {en: '', ja: ''},
  ]}, '2026-12-03', '');
  assert.strictEqual(rec.chunks.length, 1);
  assert.strictEqual(rec.chunks[0].text, 'I usually catch the 8:15 train.');
  assert.strictEqual(rec.chunks[0].pairs.length, 2);
});
