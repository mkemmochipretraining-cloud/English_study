// 会話の学び: 画面（取り込み・記録・書き出し・通勤の復習）。ロジックは conv.js
// index.html の load / save / escHtml / speakEn / today / EN_VOICE を使う

// ChatGPT に貼る依頼文。ユーザーの仕様（目的・抜き出すもの・優先順位・守ること・出力の形）をまとめたもの
const CONV_PROMPT = [
  'Please turn our English conversation above into study material for me.',
  'I am a Japanese engineer preparing to work in the United States. My goal is to speak naturally, understand native speakers, and communicate confidently at work.',
  '',
  'Rules:',
  '- Use ONLY vocabulary, expressions and mistakes that actually appeared in this conversation. Do not invent anything.',
  '- Distinguish real mistakes ("mistake") from optional improvements ("improvement").',
  '- Keep my original meaning and context.',
  '- Priorities: 1) everyday conversation 2) listening 3) speaking fluency 4) American workplace communication 5) business/technical English 6) grammar and vocabulary.',
  '- Use practical examples, not textbook-style explanations. Explain in Japanese where helpful.',
  '- Do not just label a sentence as wrong: explain the difference and why the corrected version sounds more natural.',
  '- For "chunks": pick 4-8 natural sentences from this conversation (prefer the corrected / native-sounding versions) and split each into sense groups with " / ". Give Japanese for each chunk in the same order, front to back, without reordering (I am practicing understanding English in English word order).',
  '',
  'First, write a readable summary with these sections:',
  "1. Today's Conversation Summary",
  '2. New Vocabulary',
  '3. Useful Expressions',
  '4. Grammar Corrections',
  '5. Natural Sentence Alternatives',
  '6. Speaking Practice',
  '7. Listening Practice',
  '8. Review Quiz',
  '9. Recommended Next Steps',
  '',
  'Then, at the very end, output the same content as ONE JSON code block (```json ... ```) with exactly this shape (use [] for empty sections):',
  '{',
  '  "date": "YYYY-MM-DD",',
  '  "topic": "short topic",',
  '  "summary": "2-3 sentence summary in Japanese",',
  '  "vocab": [{"en": "word", "ja": "和訳", "pos": "noun", "meaning": "この会話での意味（日本語）", "example": "example sentence", "ipa": "/ipa/"}],',
  '  "expressions": [{"en": "natural expression", "ja": "和訳", "usage": "いつ・どう使うか（日本語）", "dialogue": "A: ... / B: ..."}],',
  '  "corrections": [{"original": "my sentence", "corrected": "corrected sentence", "kind": "mistake or improvement", "explanation": "文法の説明（日本語）", "why": "なぜ自然か（日本語）"}],',
  '  "alternatives": [{"original": "my sentence", "corrected": "corrected sentence", "natural": "more natural native alternative", "ja": "日本語の説明"}],',
  '  "speaking": ["question for speaking practice"],',
  '  "listening": [{"text": "sentence to listen to", "question": "comprehension question", "answer": "answer"}],',
  '  "repeat": ["repeat-after-me sentence"],',
  '  "business": ["A: ... / B: ... (US workplace example)"],',
  '  "quiz": [{"q": "question", "choices": ["a", "b", "c"], "answer": "a"}],',
  '  "next": ["recommended next step (Japanese)"],',
  '  "chunks": [{"en": "I usually catch / the 8:15 train / to get to the office.", "ja": "私はいつも乗る / 8時15分の電車に / 会社に着くために"}]',
  '}',
].join('\n');

let convView = 'add';         // add | list | review
let convDetailId = null;
let convQuery = '';
let convDir = 'en';           // 復習の表: en = 英→日, ja = 日→英
let convSession = null;       // 復習中の状態 {steps, i, shown, done}

function convRecords() { return load('convRecords', []); }
function convStates() { return load('convCards', {}); }
// 単語カード（3,300 語）の方で覚えた単語は、会話の復習カードに入れない
function convIsMastered(en) {
  const vs = load('vocabState', {});
  const s = vs[en] || vs[String(en).toLowerCase()];
  return !!(s && s.easy >= 2 && !(s.hard > s.easy));
}
function convAllCards() {
  return convRecords().slice().sort((a, b) => a.date < b.date ? -1 : 1)
    .flatMap(r => convCardsFromRecord(r, convIsMastered));
}
function convEsc(s) { return escHtml(convStr(s)); }
function convSay(text, cls) {
  return text ? `<button class="say ${cls == null ? 'say-sm' : cls}" title="発音を聞く" data-say="${convEsc(text)}" onclick="event.stopPropagation();speakEn(this.dataset.say, 0.9)">🔊</button>` : '';
}

let convDirLoaded = false;
function renderConv() {
  if (!convDirLoaded) { convDir = load('convDir', 'en'); convDirLoaded = true; }   // 保存した向き（英→日 / 日→英）
  const views = document.getElementById('conv-views');
  if (!views) return;
  const n = convRecords().length;
  const due = convPickSession(convAllCards(), convStates(), Date.now(), 15).length;
  views.innerHTML = [['add', '取り込み'], ['list', `記録（${n}）`], ['review', `復習${due ? '（' + due + '）' : ''}`]]
    .concat([['listen', '聞き取り']])
    .map(([k, l]) => `<button class="btn btn-ghost btn-sm ${convView === k ? 'on' : ''}" onclick="convSetView('${k}')">${l}</button>`).join('');
  const body = document.getElementById('conv-body');
  if (convView === 'add') body.innerHTML = convAddHtml();
  else if (convView === 'list') body.innerHTML = convDetailId ? convDetailHtml(convDetailId) : convListHtml();
  else if (convView === 'listen') body.innerHTML = listenSession ? listenHtml() : listenStartHtml();
  else body.innerHTML = convSession ? convReviewHtml() : convReviewStartHtml();
}
function convSetView(v) {
  if (convSession && v !== 'review') convSession = null;
  if (listenSession && v !== 'listen') listenEnd();
  convView = v; convDetailId = null;
  renderConv(); window.scrollTo(0, 0);
}

// ───────── 取り込み ─────────
function convAddHtml() {
  return `
  <div class="card">
    <div class="card-title">1. 会話の最後に、ChatGPT に依頼文を貼る</div>
    <div class="conv-help">ChatGPT が、読むためのまとめと、アプリ用の JSON を返します。</div>
    <button class="btn btn-p btn-full" onclick="convCopyPrompt(this)">依頼文をコピー</button>
  </div>
  <div class="card">
    <div class="card-title">2. ChatGPT の返事を丸ごと貼って保存</div>
    <textarea id="conv-paste" rows="8" placeholder="ChatGPT の返事を、最後の json の部分まで含めて貼り付け"></textarea>
    <div id="conv-msg" class="conv-help"></div>
    <button class="btn btn-g btn-full" onclick="convSave(document.getElementById('conv-paste').value)">保存</button>
  </div>`;
}
function convCopyPrompt(btn) {
  const done = () => { btn.textContent = 'コピーしました'; setTimeout(() => { btn.textContent = '依頼文をコピー'; }, 1500); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(CONV_PROMPT).then(done, convPromptFallback);
  else convPromptFallback();
}
function convPromptFallback() {
  const t = document.getElementById('conv-paste');
  t.value = CONV_PROMPT; t.focus(); t.select();
  const m = document.getElementById('conv-msg');
  m.style.color = 'var(--orange)';
  m.textContent = 'コピーできなかったので、貼り付け欄に入れました。全部選んでコピーしてから、欄を空にしてください。';
}
function convSave(text) {
  const msg = document.getElementById('conv-msg');
  const r = convExtractJson(text);
  if (!r.ok) { msg.style.color = 'var(--red)'; msg.textContent = r.error; return; }
  // 貼った文から JSON の部分を除いた残りを、読むためのまとめとして残す
  const md = String(text).replace(/```(?:json)?\s*\{[\s\S]*?```/gi, '').trim();
  const rec = convNormalize(r.data, today(), md);
  const recs = convRecords();
  const at = recs.findIndex(x => x.id === rec.id);
  if (at >= 0) {
    if (!confirm(`${rec.date}「${rec.topic}」はもう保存してあります。上書きしますか？`)) return;
    recs[at] = rec;
  } else recs.push(rec);
  save('convRecords', recs);
  const st = convStates();
  const cards = convCardsFromRecord(rec, convIsMastered);
  const old = cards.filter(c => st[c.id]).length;
  convView = 'list'; convDetailId = rec.id;
  renderConv(); window.scrollTo(0, 0);
  const head = document.getElementById('conv-saved');
  if (head) head.textContent = `保存しました。復習カード ${cards.length} 枚${old ? `（うち ${old} 枚は前の会話にも出た表現）` : ''}`;
  if (typeof renderTodo === 'function') renderTodo();
}

// ───────── 記録 ─────────
function convListRows() {
  const recs = convSearch(convRecords(), convQuery).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const st = convStates();
  if (!recs.length) return `<div class="empty">${convRecords().length ? '見つかりませんでした。' : 'まだ記録がありません。「取り込み」から ChatGPT の返事を保存してください。'}</div>`;
  return recs.map(r => {
    const cards = convCardsFromRecord(r, () => false);
    const got = cards.filter(c => st[c.id] && st[c.id].box >= CONV_MASTERED_BOX).length;
    return `<div class="neta-row" style="cursor:pointer" onclick="convOpen('${r.id}')">
      <div class="nr-en">${convEsc(r.topic)}</div>
      ${r.summary ? `<div class="nr-ja">${convEsc(r.summary.slice(0, 90))}</div>` : ''}
      <div class="nr-meta"><span>${r.date}</span><span>単語 ${r.vocab.length}・表現 ${r.expressions.length}・直し ${r.corrections.length}</span>
        <span style="margin-left:auto">覚えた ${got} / ${cards.length}</span></div>
    </div>`;
  }).join('');
}
function convListHtml() {
  return `
  <input id="conv-q" placeholder="検索（英語・日本語・話題）" value="${convEsc(convQuery)}" oninput="convQuery=this.value;document.getElementById('conv-rows').innerHTML=convListRows()">
  <div class="card" id="conv-rows">${convListRows()}</div>
  ${convRecords().length ? `<button class="btn btn-ghost btn-full" onclick="convExportAll()">全部の記録を JSON で書き出す</button>` : ''}`;
}
function convOpen(id) { convDetailId = id; renderConv(); window.scrollTo(0, 0); }

function convDetailHtml(id) {
  const r = convRecords().find(x => x.id === id);
  if (!r) { convDetailId = null; return convListHtml(); }
  const sec = (title, inner) => inner ? `<div class="card"><div class="card-title">${title}</div>${inner}</div>` : '';
  const rows = (arr, fn) => arr.map(x => `<div class="neta-row">${fn(x)}</div>`).join('');
  return `
  <div id="conv-saved" style="color:var(--green);font-size:0.85rem;margin-bottom:6px"></div>
  <div class="conv-bar">
    <button class="btn btn-ghost btn-sm" onclick="convOpen(null)">← 一覧</button>
    <span style="flex:1"></span>
    <button class="btn btn-ghost btn-sm" onclick="convExportMd('${r.id}')">Markdown</button>
    <button class="btn btn-ghost btn-sm" onclick="convDelete('${r.id}')">削除</button>
  </div>
  ${sec(`${r.date}　${convEsc(r.topic)}`, r.summary ? `<div style="white-space:pre-wrap;font-size:0.9rem">${convEsc(r.summary)}</div>` : '<div class="conv-help">まとめなし</div>')}
  ${sec('New Vocabulary（単語）', rows(r.vocab, v => `
    <div class="nr-en">${convEsc(v.en)}${convSay(v.en)} <span class="conv-sub">${convEsc(v.ipa)} ${convEsc(v.pos)}</span></div>
    <div class="nr-ja" style="color:var(--green)">${convEsc(v.ja)}${v.meaning ? '：' + convEsc(v.meaning) : ''}</div>
    ${v.example ? `<div class="nr-ja" style="font-style:italic">${convEsc(v.example)}${convSay(v.example)}</div>` : ''}`))}
  ${sec('Useful Expressions（表現）', rows(r.expressions, x => `
    <div class="nr-en">${convEsc(x.en)}${convSay(x.en)}</div>
    <div class="nr-ja" style="color:var(--green)">${convEsc(x.ja)}</div>
    ${x.usage ? `<div class="nr-ja">${convEsc(x.usage)}</div>` : ''}
    ${x.dialogue ? `<div class="nr-ja" style="font-style:italic">${convEsc(x.dialogue)}${convSay(x.dialogue)}</div>` : ''}`))}
  ${sec('Grammar Corrections（直し）', rows(r.corrections, c => `
    <span class="tag ${c.kind === 'mistake' ? 'conv-mis' : 'conv-imp'}">${c.kind === 'mistake' ? '間違い' : '改善'}</span>
    ${c.original ? `<div class="nr-ja" style="text-decoration:line-through">${convEsc(c.original)}</div>` : ''}
    <div class="nr-en">${convEsc(c.corrected)}${convSay(c.corrected)}</div>
    ${c.explanation ? `<div class="nr-ja">${convEsc(c.explanation)}</div>` : ''}
    ${c.why ? `<div class="nr-ja">${convEsc(c.why)}</div>` : ''}`))}
  ${sec('Natural Sentence Alternatives（言い換え）', rows(r.alternatives, a => `
    ${a.original ? `<div class="nr-ja">元: ${convEsc(a.original)}</div>` : ''}
    ${a.corrected ? `<div class="nr-ja">直し: ${convEsc(a.corrected)}</div>` : ''}
    ${a.natural ? `<div class="nr-en">${convEsc(a.natural)}${convSay(a.natural)}</div>` : ''}
    ${a.ja ? `<div class="nr-ja">${convEsc(a.ja)}</div>` : ''}`))}
  ${sec('Speaking Practice（話す練習）',
    rows(r.speaking, s => `<div class="nr-en">${convEsc(s)}${convSay(s)}</div>`) +
    rows(r.repeat, s => `<div class="nr-en">🔁 ${convEsc(s)}${convSay(s)}<button class="btn btn-ghost btn-sm" style="margin-left:6px" data-say="${convEsc(s)}" onclick="convRepeat(this.dataset.say)">3 回</button></div>`) +
    rows(r.business, s => `<div class="nr-en" style="font-weight:400">💼 ${convEsc(s)}${convSay(s)}</div>`))}
  ${sec('Listening Practice（聞く練習）', rows(r.listening, x => `
    <div class="nr-en">${convSay(x.text, '')} ${convEsc(x.question)}</div>
    <details><summary class="conv-help">文と答えを見る</summary>
      <div class="nr-ja" style="font-style:italic">${convEsc(x.text)}</div><div class="nr-ja">答え: ${convEsc(x.answer)}</div></details>`))}
  ${sec('Review Quiz（確認クイズ）', rows(r.quiz, q => `
    <div class="nr-en">${convEsc(q.q)}</div>
    ${q.choices.length ? `<div class="nr-ja">${q.choices.map(convEsc).join(' / ')}</div>` : ''}
    <details><summary class="conv-help">答え</summary><div class="nr-ja">${convEsc(q.answer)}</div></details>`))}
  ${sec('Recommended Next Steps（次にやること）', rows(r.next, s => `<div class="nr-ja" style="color:var(--text)">${convEsc(s)}</div>`))}
  ${r.md ? `<details class="card"><summary class="card-title" style="cursor:pointer">ChatGPT のまとめ（全文）</summary><div style="white-space:pre-wrap;font-size:0.85rem">${convEsc(r.md)}</div></details>` : ''}`;
}
function convDelete(id) {
  if (!confirm('この記録を削除しますか？（復習の進み具合は残ります）')) return;
  save('convRecords', convRecords().filter(r => r.id !== id));
  convDetailId = null; renderConv();
}

// ───────── 書き出し（スマホは共有、パソコンはダウンロード） ─────────
function convShare(filename, text, mime) {
  const blob = new Blob([text], {type: mime});
  try {
    const file = new File([blob], filename, {type: mime});
    if (navigator.canShare && navigator.canShare({files: [file]})) {
      navigator.share({files: [file], title: filename}).catch(() => {});
      return;
    }
  } catch (e) { /* File が使えない古いブラウザはダウンロードへ */ }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename; a.click();
}
function convExportMd(id) {
  const r = convRecords().find(x => x.id === id);
  if (r) convShare(`conversation_${r.date}.md`, convRecordToMarkdown(r), 'text/markdown');
}
function convExportAll() {
  convShare(`conversation_records_${today()}.json`,
    JSON.stringify({records: convRecords(), cards: convStates(), exportedAt: new Date().toISOString()}, null, 2), 'application/json');
}

// ───────── リピート（後について言う練習）: 同じ文を 3 回、間をあけて読む ─────────
function convRepeat(text, times) {
  if (!('speechSynthesis' in window)) { alert('このブラウザは読み上げに対応していません'); return; }
  try {
    speechSynthesis.cancel();
    const n = times || 3;
    for (let i = 0; i < n; i++) {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      if (typeof EN_VOICE !== 'undefined' && EN_VOICE) u.voice = EN_VOICE;
      u.rate = 0.9;
      speechSynthesis.speak(u);
      if (i < n - 1) {
        const gap = new SpeechSynthesisUtterance(text);   // 同じ長さの無音で「自分が言う時間」をつくる
        gap.lang = 'en-US'; gap.volume = 0; gap.rate = 0.9;
        speechSynthesis.speak(gap);
      }
    }
  } catch (e) { alert('読み上げできませんでした: ' + e.message); }
}

// ───────── 通勤の復習 ─────────
function convReviewStartHtml() {
  const cards = convAllCards(), st = convStates(), now = Date.now();
  const uniq = new Map(cards.map(c => [c.id, c]));
  const got = [...uniq.keys()].filter(id => st[id] && st[id].box >= CONV_MASTERED_BOX).length;
  const due = convPickSession(cards, st, now, 15).length;
  if (!uniq.size) return '<div class="empty">まだ復習カードがありません。「取り込み」から会話の記録を保存すると、単語・表現・直しがカードになります。</div>';
  return `
  <div class="card">
    <div class="card-title">何分やりますか？</div>
    <div class="conv-mins">${[5, 10, 15].map(m => `<button class="btn btn-p" onclick="convStartReview(${m})">${m} 分</button>`).join('')}</div>
    <div class="conv-help">今出せるカード ${due} 枚（1 分 ${CONV_CARDS_PER_MIN} 枚の目安）。最後に聞く練習と短いクイズがあります。</div>
  </div>
  <div class="card">
    <div class="card-title">表に出すのは</div>
    <div class="neta-views conv-views" style="margin:0">
      <button class="btn btn-ghost btn-sm ${convDir === 'en' ? 'on' : ''}" onclick="convSetDir('en')">英語 → 日本語</button>
      <button class="btn btn-ghost btn-sm ${convDir === 'ja' ? 'on' : ''}" onclick="convSetDir('ja')">日本語 → 英語</button>
    </div>
  </div>
  <div class="card"><div class="card-title">進み具合</div>
    <div class="conv-help" style="margin:0">カード ${uniq.size} 枚のうち、覚えた ${got} 枚・記録 ${convRecords().length} 件</div></div>`;
}
function convSetDir(d) { convDir = d; save('convDir', d); renderConv(); }

function convStartReview(minutes) {
  const now = Date.now();
  const cards = convPickSession(convAllCards(), convStates(), now, minutes);
  const recs = convRecords();
  // 聞く練習とクイズは、今回のカードが出てきた会話（無ければ新しい会話）から選ぶ
  const recIds = [...new Set(cards.map(c => c.recId))];
  const src = recIds.length ? recs.filter(r => recIds.includes(r.id))
    : recs.slice().sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 2);
  const listen = src.flatMap(r => r.listening).slice(0, minutes >= 10 ? 2 : 1);
  const quiz = src.flatMap(r => r.quiz).slice(0, minutes >= 10 ? 3 : 2);
  const steps = cards.map(c => ({t: 'card', card: c}))
    .concat(listen.map(x => ({t: 'listen', item: x})), quiz.map(x => ({t: 'quiz', item: x})));
  if (!steps.length) { alert('今出せるカードがありません。新しい会話を取り込むか、明日また開いてください。'); return; }
  convSession = {steps, i: 0, shown: false, again: new Set(), graded: 0, picked: null};
  renderConv(); window.scrollTo(0, 0);
  convAutoPlay();
}

function convReviewHtml() {
  const s = convSession;
  if (s.i >= s.steps.length) {
    return `<div class="card" style="text-align:center">
      <div style="font-size:1.2rem;font-weight:700;color:var(--green);margin:8px 0">おつかれさまでした！</div>
      <div class="conv-help">カード ${s.graded} 枚を復習しました。</div>
      <button class="btn btn-p" onclick="convEndReview()">終わる</button></div>`;
  }
  const step = s.steps[s.i];
  const bar = `<div class="conv-bar"><span class="conv-help" style="margin:0">${s.i + 1} / ${s.steps.length}</span><span style="flex:1"></span>
    <button class="btn btn-ghost btn-sm" onclick="convEndReview()">やめる</button></div>`;
  if (step.t === 'card') return bar + convCardHtml(step.card, s.shown);
  if (step.t === 'listen') return bar + convListenHtml(step.item, s.shown);
  return bar + convQuizHtml(step.item, s.shown, s.picked);
}
function convEndReview() {
  convSession = null;
  try { speechSynthesis.cancel(); } catch (e) { /* 読み上げなし */ }
  renderConv();
  if (typeof renderTodo === 'function') renderTodo();
}

function convIsEnglish(t) { return !!t && !/[぀-ヿ一-鿿]/.test(t); }
function convCardHtml(c, shown) {
  const kind = {vocab: '単語', expr: '表現', fix: '直し：正しく言うと？'}[c.kind];
  // 直しのカードは、向きに関係なく「元の文 → 正しい文」
  const front = c.kind === 'fix' ? c.ja : (convDir === 'en' ? c.en : c.ja);
  const back = c.kind === 'fix' ? c.en : (convDir === 'en' ? c.ja : c.en);
  const frontEn = c.kind !== 'fix' && convDir === 'en';
  const repeatText = convIsEnglish(c.example) && c.kind !== 'fix' ? c.example : c.en;
  return `
  <div class="conv-card" onclick="convShow()">
    <div class="cc-kind">${kind}</div>
    <div class="cc-front">${convEsc(front)}${frontEn ? convSay(c.en, 'say') : ''}</div>
    ${shown ? `
      <div class="cc-back">${convEsc(back)}${!frontEn ? convSay(c.en, 'say') : ''}</div>
      ${c.note ? `<div class="cc-note">${convEsc(c.note)}</div>` : ''}
      ${c.example ? `<div class="cc-ex">${convEsc(c.example)}${convIsEnglish(c.example) ? convSay(c.example) : ''}</div>` : ''}
      <div style="margin-top:10px"><button class="btn btn-ghost btn-sm" data-say="${convEsc(repeatText)}" onclick="event.stopPropagation();convRepeat(this.dataset.say)">🔁 3 回リピート</button></div>`
    : '<div class="cc-note">タップで答え</div>'}
  </div>
  ${shown ? `<div class="conv-grade">
    <button class="btn btn-d" onclick="convGradeCard('again')">もう一度</button>
    <button class="btn btn-o" onclick="convGradeCard('good')">言えた</button>
    <button class="btn btn-g" onclick="convGradeCard('easy')">簡単</button></div>` : ''}`;
}
function convListenHtml(x, shown) {
  return `
  <div class="conv-card" style="cursor:default">
    <div class="cc-kind">聞く練習：音だけで聞いて答える</div>
    <div>${convSay(x.text, 'say')} <button class="btn btn-ghost btn-sm" data-say="${convEsc(x.text)}" onclick="convRepeat(this.dataset.say, 2)">もう一度（2 回）</button></div>
    <div class="cc-front" style="font-size:1.05rem;margin-top:12px">${convEsc(x.question)}</div>
    ${shown ? `<div class="cc-ex" style="font-size:0.95rem">${convEsc(x.text)}</div><div class="cc-back">答え: ${convEsc(x.answer)}</div>` : ''}
  </div>
  <button class="btn ${shown ? 'btn-p' : 'btn-ghost'} btn-full" onclick="${shown ? 'convNext()' : 'convShow()'}">${shown ? '次へ' : '文と答えを見る'}</button>`;
}
function convQuizHtml(q, shown, picked) {
  const choices = q.choices.length ? `<div style="display:flex;flex-direction:column;gap:8px;width:100%;margin-top:12px">${q.choices.map((ch, i) => {
    const right = ch === q.answer;
    const style = shown ? (right ? 'btn-g' : (picked === i ? 'btn-d' : 'btn-ghost')) : 'btn-ghost';
    return `<button class="btn ${style}" ${shown ? '' : `onclick="convPick(${i})"`}>${convEsc(ch)}</button>`;
  }).join('')}</div>` : '';
  return `
  <div class="conv-card" style="cursor:default">
    <div class="cc-kind">確認クイズ</div>
    <div class="cc-front" style="font-size:1.05rem">${convEsc(q.q)}</div>
    ${choices}
    ${shown && (!q.choices.length || !q.choices.includes(q.answer)) ? `<div class="cc-back">答え: ${convEsc(q.answer)}</div>` : ''}
  </div>
  ${shown ? '<button class="btn btn-p btn-full" onclick="convNext()">次へ</button>'
    : (q.choices.length ? '' : '<button class="btn btn-ghost btn-full" onclick="convShow()">答えを見る</button>')}`;
}

function convShow() { if (!convSession || convSession.shown) return; convSession.shown = true; renderConv(); }
function convPick(i) { convSession.picked = i; convShow(); }
function convNext() {
  convSession.i++; convSession.shown = false; convSession.picked = null;
  renderConv(); window.scrollTo(0, 0);
  convAutoPlay();
}
function convGradeCard(grade) {
  const s = convSession, c = s.steps[s.i].card;
  const st = convStates();
  st[c.id] = convGrade(st[c.id], grade, Date.now());
  save('convCards', st);
  s.graded++;
  // 「もう一度」はこの回のカードの最後にもう 1 回だけ出す（聞く練習の前）
  if (grade === 'again' && !s.again.has(c.id)) {
    s.again.add(c.id);
    const lastCard = s.steps.map(x => x.t).lastIndexOf('card');
    s.steps.splice(lastCard + 1, 0, {t: 'card', card: c});
  }
  convNext();
}
// 英語が表のカードと聞く練習は、出したときに自動で読み上げる
function convAutoPlay() {
  const s = convSession;
  if (!s || s.i >= s.steps.length) return;
  const st = s.steps[s.i];
  try {
    if (st.t === 'listen') speakEn(st.item.text, 0.9);
    else if (st.t === 'card' && st.card.kind !== 'fix' && convDir === 'en') speakEn(st.card.en, 0.9);
  } catch (e) { /* 読み上げが使えなくても復習は続ける */ }
}
