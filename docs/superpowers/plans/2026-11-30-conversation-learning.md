# 会話の学び Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ChatGPT 英会話の「まとめ＋JSON」を貼って保存し、記録の検索・書き出しと、通勤中の 5〜15 分復習ができる「会話」タブを作る。

**Architecture:** 純粋なロジック（取り込み・正規化・カード生成・間隔反復・Markdown 化・検索）を `conv.js` の前半に置き、Node でテストする。画面（取り込み・一覧・詳細・復習）は `conv.js` の後半で DOM を組む。index.html はスクリプト読み込み、パネルの枠、FEATURES・Export/Import・今日やることへの登録だけ足す。

**Tech Stack:** 素の HTML/CSS/JS（ビルドなし）、localStorage（`load`/`save`、接頭辞 `eng_`）、Web Speech API（既存 `speakEn`）、テストは `node --test`。

**Spec:** docs/superpowers/specs/2026-11-30-conversation-learning-design.md

## Global Constraints
- アプリから AI を呼ばない。取り込みは貼り付けた ChatGPT の返事だけ
- 保存キー: `convRecords`（記録の配列）、`convCards`（カード id → 覚えた度合い）。Export/Import に含める
- 本当の間違いは `kind:'mistake'`、任意の改善は `kind:'improvement'`。画面で区別して表示する
- 覚えた単語・表現（convCards で box>=4、または vocabState で easy>=2）は復習カードに入れない（記録には残す）
- 復習時間は 5 / 10 / 15 分。目安 1 分 4 枚（20 / 40 / 60 枚）
- 書き出し: 1 件 Markdown、全件 JSON。`navigator.share` があれば共有、なければダウンロード
- 画面の文言は日本語。スマホ幅（375px）で横にはみ出さない
- conv.js は Node でも読み込めること（読み込み時に DOM・localStorage に触らない）

## Review Focus
- 返事の JSON が壊れている（末尾カンマ、全角の引用符 “ ”、```json の囲み無し） → 直せるものは直して読み、無理なら「JSON が読めない」と理由を出す
- 同じ会話を 2 回貼る → 同じ日付・同じ話題なら「上書きしますか」と聞き、カードは重複させない
- 項目が欠けている（listening 無し、ipa 無しなど） → 空として扱い、画面に空の見出しを出さない
- 読み上げが使えない端末 → 🔊 やリピートを押しても止まらず、メッセージだけ出す
- 記録 0 件 / 復習カード 0 枚 → 空の案内を出し、例外にならない

---

### Task 1: 取り込み・正規化・カード・間隔反復・Markdown（ロジック）

**Files:**
- Create: `conv.js`（ロジック部分）
- Test: `tests/conv.test.js`

**Interfaces:**
- Produces（すべて `conv.js` のトップレベル関数。Node では `module.exports` でも出す）:
  - `convExtractJson(text: string) -> {ok: true, data: object} | {ok: false, error: string}`
  - `convNormalize(data: object, today: string, md: string) -> Record`
    Record = `{id, date, topic, summary, vocab:[{en,ja,pos,meaning,example,ipa}], expressions:[{en,ja,usage,dialogue}], corrections:[{original,corrected,kind,explanation,why}], alternatives:[{original,corrected,natural,ja}], speaking:[string], listening:[{text,question,answer}], repeat:[string], business:[string], quiz:[{q,choices,answer}], next:[string], md}`
    `id` = `date + '-' + 短いハッシュ(topic)`
  - `convCardsFromRecord(rec: Record, isMastered: (en:string)=>boolean) -> Card[]`
    Card = `{id, recId, kind:'vocab'|'expr'|'fix', en, ja, note, example}`。id は `kind + ':' + en 小文字`（fix は corrected）
  - `convGrade(state: {box,due}|undefined, grade:'again'|'good'|'easy', now: number) -> {box, due, seen}`
    box 0〜5、間隔（日）= [0, 1, 3, 7, 14, 30][box]。again → box 0・due=now、good → +1、easy → +2
  - `convPickSession(cards: Card[], states: object, now: number, minutes: 5|10|15) -> Card[]`（期限が来たもの優先、次に未学習、最大 minutes*4 枚）
  - `convRecordToMarkdown(rec: Record) -> string`（仕様 5 の 9 見出しの順）
  - `convSearch(records: Record[], q: string) -> Record[]`（話題・まとめ・全項目の英日を小文字で部分一致）

- [ ] **Step 1: テストを書く** — `tests/conv.test.js`（`node:test` と `assert`）
  - `extract: fenced json` — ```json {...} ``` を含む文から data.topic を読む
  - `extract: smart quotes and trailing comma` — `{“topic”: “x”, }` を読める
  - `extract: no json` — ok:false、error に「JSON」を含む
  - `normalize: missing sections become []` — listening 無しで `rec.listening` が `[]`
  - `normalize: kind defaults` — kind 無しの correction は `'mistake'`、`'improvement'` はそのまま
  - `cards: skip mastered` — isMastered が true の単語はカードにならない、fix は常に入る
  - `grade: again/good/easy` — box0→good で box1・due=now+1日、easy で box2、again で box0・due=now
  - `pick: due first and limited` — 5 分で最大 20 枚、期限切れが先頭
  - `markdown: 9 headings in order`
  - `search: matches vocab ja`
- [ ] **Step 2: 実行して失敗を確認** — `node --test tests/` → conv.js が無いので FAIL
- [ ] **Step 3: `conv.js` のロジックを書く** — 末尾に `if (typeof module !== 'undefined') module.exports = {...}`
- [ ] **Step 4: 実行して通ることを確認** — `node --test tests/` → 全 PASS
- [ ] **Step 5: コミット** — `add: 会話の学びの取り込み・カード・間隔反復のロジック`

### Task 2: 「会話」タブ（依頼文・取り込み・一覧・詳細・書き出し）

**Files:**
- Modify: `conv.js`（画面部分）
- Modify: `index.html`（`<script src="conv.js">`、パネル `p-conv`、FEATURES に `{id:'p-conv', nav:'会話', label:'会話の学び', sub:'ChatGPT 英会話を復習カードに', icon:'memo'系}`、Export/Import に convRecords・convCards、todoItems に任意項目「会話の復習」、APP_VERSION を上げる）

**Interfaces:**
- Consumes: Task 1 の全関数、既存 `load`/`save`/`escHtml`/`speakEn`/`today`/`vocabByWord`/`load('vocabState')`
- Produces: `renderConv()`（タブを開いたとき呼ぶ）、`CONV_PROMPT: string`、`convSave(text)`、`convOpen(recId)`、`convExportMd(recId)`、`convExportAll()`

- [ ] **Step 1: `CONV_PROMPT`** — 仕様の 1〜6 を ChatGPT 向けにまとめ、「最後に ```json で次の形を出す」と Record の形（id・md 以外）を示す。守らせること（作り話禁止、mistake/improvement、意味を保つ、優先順位、実用例）を入れる
- [ ] **Step 2: 取り込み** — コピー、貼り付け欄、話題欄（JSON の topic を初期値）、保存。同日同話題は confirm で上書き。失敗は error を赤字で表示
- [ ] **Step 3: 一覧と詳細** — 検索欄、日付の新しい順。詳細は 9 項目（空の項目は出さない）、直しは mistake=赤「間違い」/ improvement=緑「改善」、英文に 🔊
- [ ] **Step 4: 書き出し** — 1 件 Markdown、全件 JSON。`navigator.share`（files 対応なら File、無ければ text）→ 無ければダウンロード
- [ ] **Step 5: 確認** — ローカル（http://127.0.0.1:8771）で見本の返事を貼って保存・詳細・検索・書き出しを操作。375px で横にはみ出さない（`scrollWidth === innerWidth`）。コンソールにエラーなし
- [ ] **Step 6: コミット** — `add: 会話の学びタブ（取り込み・記録・書き出し）`

### Task 3: 通勤の復習モード

**Files:**
- Modify: `conv.js`（復習画面）

**Interfaces:**
- Consumes: `convCardsFromRecord`、`convGrade`、`convPickSession`、`speakEn`
- Produces: `convStartReview(minutes)`、`convReviewHtml()`、`convRepeat(text)`（3 回、間 2 秒）

- [ ] **Step 1: 開始画面** — 5/10/15 分ボタン、英→日 / 日→英 切り替え、期限のカード数と覚えた数
- [ ] **Step 2: カード** — 表を見せ、タップで裏。🔊、リピート、Again/Good/Easy で `convGrade` して保存
- [ ] **Step 3: リスニングとクイズ** — カードの後に、記録の listening から 1〜2 問（音だけ → 答えを見る）、quiz から 2〜3 問（選択肢があれば選ぶ、無ければ答えを見る）
- [ ] **Step 4: 確認** — ローカルで 5 分セッションを最後まで操作、Again のカードが同じセッション内で後ろに再登場、convCards に box が保存される。読み上げを止めた状態（`speechSynthesis` を差し替え）でも止まらない
- [ ] **Step 5: README・コミット・push** — README の機能一覧に「会話の学び」を追加。`add: 会話の学びの通勤復習モード`
