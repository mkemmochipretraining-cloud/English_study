// 会話の学び: ChatGPT との英会話の「まとめ＋JSON」を貼って保存し、通勤中に復習する。
// 前半 = ロジック（Node でもテストできるよう、読み込み時に DOM や localStorage に触らない）
// 後半 = 画面（ブラウザのときだけ使う）

// ───────── ロジック ─────────

const CONV_DAY = 86400000;
const CONV_INTERVALS = [0, 1, 3, 7, 14, 30];     // box ごとの次の復習までの日数
const CONV_CARDS_PER_MIN = 4;
const CONV_MASTERED_BOX = 4;

// 貼り付けた返事から JSON を取り出す。```json の囲みを優先し、無ければ最初の { から最後の } まで
function convExtractJson(text) {
  const src = String(text || '');
  const fences = [...src.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(m => m[1]).filter(s => s.trim().startsWith('{'));
  let body = fences.length ? fences[fences.length - 1] : '';
  if (!body) {
    const a = src.indexOf('{'), b = src.lastIndexOf('}');
    if (a < 0 || b <= a) return {ok: false, error: 'JSON が見つかりません。ChatGPT の返事の最後にある ```json の部分も含めて貼ってください。'};
    body = src.slice(a, b + 1);
  }
  const tries = [
    body,
    // よくある崩れ: 全角の引用符、末尾のカンマ
    body.replace(/[“”„]/g, '"').replace(/,\s*([}\]])/g, '$1'),
  ];
  let lastErr = '';
  for (const t of tries) {
    try {
      const data = JSON.parse(t);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return {ok: false, error: 'JSON の形が違います（{ ... } のまとまりが必要です）。'};
      return {ok: true, data};
    } catch (e) { lastErr = e.message; }
  }
  return {ok: false, error: 'JSON が読めませんでした: ' + lastErr};
}

function convStr(v) { return v == null ? '' : String(v).trim(); }
function convArr(v) { return Array.isArray(v) ? v : []; }
function convHash(s) {
  let h = 0;
  for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h.toString(36);
}

// 「a / b / c」形式の英文と和訳を、かたまりごとの組 [[英, 日], ...] にする（チャンク聞き取り用）
function convParseChunks(en, ja) {
  const es = convStr(en).split('/').map(x => x.trim()).filter(Boolean);
  const js = convStr(ja).split('/').map(x => x.trim());
  return es.map((e, i) => [e, js[i] || '']);
}

// ChatGPT の JSON を、アプリで扱う決まった形（Record）にそろえる。欠けた項目は空にする
function convNormalize(data, today, md) {
  const d = data || {};
  const date = /^\d{4}-\d{2}-\d{2}$/.test(convStr(d.date)) ? convStr(d.date) : today;
  const topic = convStr(d.topic) || '（話題なし）';
  const strList = v => convArr(v).map(x => typeof x === 'string' ? x.trim() : convStr(x && (x.text || x.q || x.question))).filter(Boolean);
  return {
    id: date + '-' + convHash(topic),
    date, topic,
    summary: convStr(d.summary),
    vocab: convArr(d.vocab).map(x => ({en: convStr(x.en || x.word), ja: convStr(x.ja), pos: convStr(x.pos),
      meaning: convStr(x.meaning), example: convStr(x.example), ipa: convStr(x.ipa)})).filter(x => x.en),
    expressions: convArr(d.expressions).map(x => ({en: convStr(x.en || x.expression), ja: convStr(x.ja),
      usage: convStr(x.usage), dialogue: convStr(x.dialogue)})).filter(x => x.en),
    corrections: convArr(d.corrections).map(x => ({original: convStr(x.original), corrected: convStr(x.corrected),
      kind: x.kind === 'improvement' ? 'improvement' : 'mistake',
      explanation: convStr(x.explanation), why: convStr(x.why)})).filter(x => x.corrected),
    alternatives: convArr(d.alternatives).map(x => ({original: convStr(x.original), corrected: convStr(x.corrected),
      natural: convStr(x.natural), ja: convStr(x.ja)})).filter(x => x.original || x.natural),
    speaking: strList(d.speaking),
    listening: convArr(d.listening).map(x => ({text: convStr(x.text), question: convStr(x.question), answer: convStr(x.answer)})).filter(x => x.text),
    repeat: strList(d.repeat),
    business: strList(d.business),
    quiz: convArr(d.quiz).map(x => ({q: convStr(x.q || x.question), choices: convArr(x.choices).map(convStr).filter(Boolean),
      answer: convStr(x.answer)})).filter(x => x.q),
    next: strList(d.next),
    chunks: convArr(d.chunks).map(x => {
      const pairs = convParseChunks(x && x.en, x && x.ja);
      return {text: pairs.map(p => p[0]).join(' '), pairs};
    }).filter(x => x.pairs.length),
    md: md || '',
  };
}

// 記録から復習カードを作る。覚えた単語・表現は入れない。直しは毎回入れる
function convCardsFromRecord(rec, isMastered) {
  const mastered = isMastered || (() => false);
  const cards = [];
  for (const v of rec.vocab) {
    if (mastered(v.en)) continue;
    cards.push({id: 'vocab:' + v.en.toLowerCase(), recId: rec.id, kind: 'vocab', en: v.en, ja: v.ja,
      note: [v.pos, v.ipa, v.meaning].filter(Boolean).join(' ・ '), example: v.example});
  }
  for (const x of rec.expressions) {
    if (mastered(x.en)) continue;
    cards.push({id: 'expr:' + x.en.toLowerCase(), recId: rec.id, kind: 'expr', en: x.en, ja: x.ja, note: x.usage, example: x.dialogue});
  }
  for (const c of rec.corrections) {
    cards.push({id: 'fix:' + c.corrected.toLowerCase(), recId: rec.id, kind: 'fix', en: c.corrected,
      ja: c.original, note: [c.kind === 'mistake' ? '間違い' : '改善', c.explanation].filter(Boolean).join(' ・ '), example: c.why});
  }
  return cards;
}

// 覚えた度合い（box）と次に出す日を決める
function convGrade(state, grade, now) {
  const s = state || {box: 0, due: now, seen: 0};
  let box = s.box || 0;
  if (grade === 'again') box = 0;
  else if (grade === 'good') box = Math.min(box + 1, CONV_INTERVALS.length - 1);
  else if (grade === 'easy') box = Math.min(box + 2, CONV_INTERVALS.length - 1);
  return {box, due: now + CONV_INTERVALS[box] * CONV_DAY, seen: (s.seen || 0) + 1};
}

// 今回の復習に出すカード: 期限切れ（古い順）→ 未学習。時間に合わせて枚数を切る
function convPickSession(cards, states, now, minutes) {
  const max = (minutes || 5) * CONV_CARDS_PER_MIN;
  const seen = new Set();
  const uniq = cards.filter(c => !seen.has(c.id) && seen.add(c.id));
  const due = uniq.filter(c => states[c.id] && states[c.id].due <= now).sort((a, b) => states[a.id].due - states[b.id].due);
  const fresh = uniq.filter(c => !states[c.id]);
  return due.concat(fresh).slice(0, max);
}

// 1 件の記録を Markdown にする（仕様の 9 項目の順）
function convRecordToMarkdown(rec) {
  const L = [];
  const h = t => L.push('', '## ' + t, '');
  L.push(`# ${rec.date} ${rec.topic}`);
  h("1. Today's Conversation Summary");
  L.push(rec.summary || '-');
  h('2. New Vocabulary');
  rec.vocab.forEach(v => L.push(`- **${v.en}**${v.ipa ? ' ' + v.ipa : ''}${v.pos ? ' (' + v.pos + ')' : ''} — ${v.ja}${v.meaning ? '：' + v.meaning : ''}${v.example ? '\n  - ' + v.example : ''}`));
  h('3. Useful Expressions');
  rec.expressions.forEach(x => L.push(`- **${x.en}** — ${x.ja}${x.usage ? '\n  - 使い方: ' + x.usage : ''}${x.dialogue ? '\n  - 例: ' + x.dialogue : ''}`));
  h('4. Grammar Corrections');
  rec.corrections.forEach(c => L.push(`- [${c.kind === 'mistake' ? '間違い' : '改善'}] ${c.original} → **${c.corrected}**${c.explanation ? '\n  - ' + c.explanation : ''}${c.why ? '\n  - ' + c.why : ''}`));
  h('5. Natural Sentence Alternatives');
  rec.alternatives.forEach(a => L.push(`- 元: ${a.original}\n  - 直し: ${a.corrected}\n  - 自然: **${a.natural}**${a.ja ? '\n  - ' + a.ja : ''}`));
  h('6. Speaking Practice');
  rec.speaking.forEach(s => L.push('- ' + s));
  rec.repeat.forEach(s => L.push('- (Repeat) ' + s));
  rec.business.forEach(s => L.push('- (Business) ' + s));
  h('7. Listening Practice');
  rec.listening.forEach(x => L.push(`- ${x.text}\n  - Q: ${x.question}\n  - A: ${x.answer}`));
  (rec.chunks || []).forEach(c => L.push(`- (Chunks) ${c.pairs.map(p => p[0]).join(' / ')}\n  - ${c.pairs.map(p => p[1]).join(' / ')}`));
  h('8. Review Quiz');
  rec.quiz.forEach(q => L.push(`- ${q.q}${q.choices.length ? ' (' + q.choices.join(' / ') + ')' : ''}\n  - 答え: ${q.answer}`));
  h('9. Recommended Next Steps');
  rec.next.forEach(s => L.push('- ' + s));
  return L.join('\n') + '\n';
}

// 記録の検索（話題・まとめ・各項目の英語と日本語）
function convSearch(records, q) {
  const s = convStr(q).toLowerCase();
  if (!s) return records.slice();
  return records.filter(r => JSON.stringify([r.topic, r.summary, r.vocab, r.expressions, r.corrections, r.alternatives,
    r.speaking, r.listening, r.repeat, r.business, r.quiz, r.next]).toLowerCase().includes(s));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {convParseChunks, convExtractJson, convNormalize, convCardsFromRecord, convGrade, convPickSession, convRecordToMarkdown, convSearch};
}
