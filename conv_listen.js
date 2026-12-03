// チャンク聞き取り: 英語の語順のまま、意味のかたまりごとに前から理解する練習
// 1 文を 3 段階で聞く: ① かたまりごと（英語＋前からの和訳） ② 間をあけて通しで ③ 普通の速さで、文字なし
// 教材: 単語カードの例文（vocab_chunks.js の VOCAB_CHUNKS）と、会話の学びの記録（rec.chunks）
// 使うもの: conv.js（convGrade / convPickSession / convStr）、conv_ui.js（convRecords / convEsc / renderConv）、index.html（load / save / todayWords / unknownWords / vocabByWord / EN_VOICE）

const LISTEN_PER_SESSION = 10;
const LISTEN_GAP_MS = 1200;          // ② で、かたまりの間にあける時間
let listenSession = null;            // {items, i, phase, shown, src}
let listenRate = null;               // 読み上げの速さ（0.8 ゆっくり / 1.0 ふつう）
let listenHideJa = false;            // ② で和訳を隠す
let listenToken = 0;                 // 読み上げの途中で次へ進んだら、前の続きを止めるための番号

function listenStates() { return load('chunkStates', {}); }
function listenRateNow() { if (listenRate == null) listenRate = load('listenRate', 0.9); return listenRate; }

// 教材の文を集める: {id, text, pairs, from}
function listenVocabItems(words) {
  const table = typeof VOCAB_CHUNKS !== 'undefined' ? VOCAB_CHUNKS : {};
  const seen = new Set();
  const out = [];
  for (const w of words) {
    const v = vocabByWord(w);
    const pairs = v && v.example && table[v.example];
    if (!pairs || seen.has(v.example)) continue;
    seen.add(v.example);
    out.push({id: 'chunk:' + v.example, text: v.example, pairs, from: v.word});
  }
  return out;
}
function listenConvItems() {
  const out = [], seen = new Set();
  convRecords().slice().sort((a, b) => a.date < b.date ? 1 : -1).forEach(r => (r.chunks || []).forEach(c => {
    if (seen.has(c.text)) return;
    seen.add(c.text);
    out.push({id: 'chunk:' + c.text, text: c.text, pairs: c.pairs, from: r.topic});
  }));
  return out;
}
// 全教材（「わからなかった文」を探すため）
function listenAllItems() {
  const table = typeof VOCAB_CHUNKS !== 'undefined' ? VOCAB_CHUNKS : {};
  const conv = listenConvItems();
  const vocab = Object.keys(table).map(t => ({id: 'chunk:' + t, text: t, pairs: table[t], from: ''}));
  return conv.concat(vocab);
}
function listenSources() {
  const st = listenStates();
  const hard = listenAllItems().filter(x => st[x.id] && st[x.id].box === 0);
  return [
    {key: 'today', label: '今日の単語の例文', items: listenVocabItems(todayWords())},
    {key: 'conv', label: '会話の学び', items: listenConvItems()},
    {key: 'unknown', label: 'わからなかった単語の例文', items: listenVocabItems(unknownWords())},
    {key: 'hard', label: '聞き取れなかった文', items: hard},
  ];
}

function listenStartHtml() {
  const rate = listenRateNow();
  const srcs = listenSources();
  const st = listenStates();
  const done = Object.values(st).filter(s => s.box >= 2).length;
  return `
  <div class="card">
    <div class="card-title">何を聞きますか？（1 回 ${LISTEN_PER_SESSION} 文）</div>
    ${srcs.map(s => `<button class="btn ${s.items.length ? 'btn-p' : 'btn-ghost'} btn-full" style="margin-bottom:8px" ${s.items.length ? `onclick="listenStart('${s.key}')"` : 'disabled'}>${s.label}（${s.items.length} 文）</button>`).join('')}
    ${!srcs[1].items.length ? '<div class="conv-help">会話の学びの文は、これから取り込む会話から使えます（依頼文を新しくしました）。</div>' : ''}
  </div>
  <div class="card">
    <div class="card-title">読み上げの速さ</div>
    <div class="neta-views conv-views" style="margin:0">
      ${[[0.75, 'ゆっくり'], [0.9, 'やや遅め'], [1.0, 'ふつう']].map(([r, l]) => `<button class="btn btn-ghost btn-sm ${rate === r ? 'on' : ''}" onclick="listenSetRate(${r})">${l}</button>`).join('')}
    </div>
  </div>
  <div class="card"><div class="card-title">やり方</div>
    <div class="conv-help" style="margin:0;line-height:1.7">
      ① かたまりごとに聞いて、すぐ意味を取る（英語の語順のままの和訳つき）<br>
      ② かたまりの間に少し間をあけて、通しで聞く。間で意味を取る<br>
      ③ 普通の速さで、文字を見ずに聞く。わかったかを自分で記録<br>
      わかった文ほど間をあけて、わからなかった文はすぐまた出ます。いままでに聞き取れた文: ${done}
    </div></div>`;
}
function listenSetRate(r) { listenRate = r; save('listenRate', r); renderConv(); }

function listenStart(key) {
  const src = listenSources().find(s => s.key === key);
  if (!src || !src.items.length) return;
  // 期限が来た文 → まだ聞いていない文の順に 10 文（convPickSession は 1 分 4 枚なので 2.5 分 = 10 文）
  const items = convPickSession(src.items, listenStates(), Date.now(), LISTEN_PER_SESSION / CONV_CARDS_PER_MIN);
  const pool = items.length ? items : src.items.slice(0, LISTEN_PER_SESSION);   // 全部終わっていたら最初から
  listenSession = {items: pool, i: 0, phase: 1, shown: 1, src: src.label, ok: 0};
  renderConv(); window.scrollTo(0, 0);
  listenPlayPhase();
}

function listenHtml() {
  const s = listenSession;
  if (s.i >= s.items.length) {
    return `<div class="card" style="text-align:center">
      <div style="font-size:1.2rem;font-weight:700;color:var(--green);margin:8px 0">おつかれさまでした！</div>
      <div class="conv-help">${s.items.length} 文のうち、普通の速さでわかった文: ${s.ok}</div>
      <button class="btn btn-p" onclick="listenEnd()">終わる</button></div>`;
  }
  const it = s.items[s.i];
  const bar = `<div class="conv-bar"><span class="conv-help" style="margin:0">${s.src}　${s.i + 1} / ${s.items.length}</span><span style="flex:1"></span>
    <button class="btn btn-ghost btn-sm" onclick="listenEnd()">やめる</button></div>`;
  const steps = ['かたまりごと', '間をあけて通しで', '普通の速さで'];
  const stepBar = `<div class="listen-steps">${steps.map((t, k) => `<span class="${s.phase === k + 1 ? 'on' : s.phase > k + 1 ? 'done' : ''}">${k + 1} ${t}</span>`).join('')}</div>`;

  if (s.phase === 1) {
    const chunks = it.pairs.slice(0, s.shown).map((p, k) => `
      <div class="listen-chunk ${k === s.shown - 1 ? 'now' : ''}" data-k="${k}" onclick="listenSayChunk(${k})">
        <div class="lc-en">${convEsc(p[0])}</div><div class="lc-ja">${convEsc(p[1])}</div></div>`).join('');
    const more = s.shown < it.pairs.length;
    return bar + stepBar + `
      <div class="card">${chunks}</div>
      <button class="btn btn-p btn-full" onclick="${more ? 'listenNextChunk()' : 'listenGoPhase(2)'}">${more ? '次のかたまり' : '② 通しで聞く'}</button>
      <div class="conv-help" style="margin-top:6px;text-align:center">かたまりをタップすると、もう一度読みます</div>`;
  }
  if (s.phase === 2) {
    const boxes = it.pairs.map((p, k) => `<div class="listen-chunk" data-k="${k}">
      <div class="lc-en">${convEsc(p[0])}</div>${listenHideJa ? '' : `<div class="lc-ja">${convEsc(p[1])}</div>`}</div>`).join('');
    return bar + stepBar + `
      <div class="card">${boxes}</div>
      <div class="conv-bar">
        <button class="btn btn-ghost btn-sm" onclick="listenPlayPhase()">もう一度</button>
        <button class="btn btn-ghost btn-sm" onclick="listenHideJa=!listenHideJa;renderConv()">${listenHideJa ? '和訳を出す' : '和訳を隠す'}</button>
        <span style="flex:1"></span>
        <button class="btn btn-p btn-sm" onclick="listenGoPhase(3)">③ 普通の速さで</button>
      </div>`;
  }
  // ③ 文字なし → 自己評価 → 答え合わせ
  const reveal = s.shown === -1;
  return bar + stepBar + `
    <div class="conv-card" style="cursor:default">
      <div class="cc-kind">文字を見ずに聞いて、意味がわかりましたか？</div>
      <div><button class="say" onclick="listenPlayPhase()">🔊</button></div>
      ${reveal ? `<div class="cc-front" style="font-size:1.05rem;margin-top:12px">${convEsc(it.text)}</div>
        <div class="cc-back" style="font-size:0.9rem">${it.pairs.map(p => convEsc(p[1])).join(' / ')}</div>
        ${it.from ? `<div class="cc-note">${convEsc(it.from)}</div>` : ''}` : ''}
    </div>
    ${reveal ? `<button class="btn btn-p btn-full" onclick="listenNext()">次の文へ</button>` : `<div class="conv-grade">
      <button class="btn btn-d" onclick="listenRate3('again')">わからない</button>
      <button class="btn btn-o" onclick="listenRate3('good')">だいたい</button>
      <button class="btn btn-g" onclick="listenRate3('easy')">わかった</button></div>`}`;
}

function listenNextChunk() { listenSession.shown++; renderConv(); listenSayChunk(listenSession.shown - 1); }
function listenGoPhase(p) { listenSession.phase = p; listenSession.shown = p === 1 ? 1 : 0; renderConv(); listenPlayPhase(); }
function listenRate3(grade) {
  const s = listenSession, it = s.items[s.i];
  const st = listenStates();
  st[it.id] = convGrade(st[it.id], grade, Date.now());
  save('chunkStates', st);
  if (grade === 'easy') s.ok++;
  s.shown = -1;                 // 答え合わせを見せる
  renderConv();
}
function listenNext() {
  const s = listenSession;
  s.i++; s.phase = 1; s.shown = 1;
  renderConv(); window.scrollTo(0, 0);
  listenPlayPhase();
}
function listenEnd() {
  listenToken++;
  try { speechSynthesis.cancel(); } catch (e) { /* 読み上げなし */ }
  listenSession = null;
  renderConv();
}

// ───────── 読み上げ ─────────
// 1 つ読み終わるのを待つ。onend が来ない端末もあるので、長さから見積もった時間で打ち切る
function listenSpeak(text, rate) {
  return new Promise(resolve => {
    if (!('speechSynthesis' in window)) return resolve();
    let finished = false;
    const done = () => { if (!finished) { finished = true; resolve(); } };
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      if (typeof EN_VOICE !== 'undefined' && EN_VOICE) u.voice = EN_VOICE;
      u.rate = rate;
      u.onend = done; u.onerror = done;
      speechSynthesis.speak(u);
      setTimeout(done, 1500 + text.length * 90 / rate);
    } catch (e) { done(); }
  });
}
function listenWait(ms) { return new Promise(r => setTimeout(r, ms)); }
function listenMark(k) {
  document.querySelectorAll('.listen-chunk').forEach(el => el.classList.toggle('now', Number(el.dataset.k) === k));
}
function listenSayChunk(k) {
  const s = listenSession;
  if (!s) return;
  const p = s.items[s.i].pairs[k];
  if (!p) return;
  listenToken++;
  try { speechSynthesis.cancel(); } catch (e) { /* 読み上げなし */ }
  listenMark(k);
  listenSpeak(p[0], listenRateNow());
}
async function listenPlayPhase() {
  const s = listenSession;
  if (!s || s.i >= s.items.length) return;
  const it = s.items[s.i];
  const my = ++listenToken;
  try { speechSynthesis.cancel(); } catch (e) { /* 読み上げなし */ }
  const rate = listenRateNow();
  if (s.phase === 1) {
    const p = it.pairs[Math.max(0, s.shown - 1)];
    if (!p) return;
    listenMark(s.shown - 1);
    await listenSpeak(p[0], rate);
    return;
  }
  if (s.phase === 2) {
    for (let k = 0; k < it.pairs.length; k++) {
      if (my !== listenToken) return;         // 途中で別の操作をしたら止める
      listenMark(k);
      await listenSpeak(it.pairs[k][0], rate);
      if (k < it.pairs.length - 1) await listenWait(LISTEN_GAP_MS);
    }
    if (my === listenToken) listenMark(-1);
    return;
  }
  await listenSpeak(it.text, 1.0);            // ③ は普通の速さ
}
