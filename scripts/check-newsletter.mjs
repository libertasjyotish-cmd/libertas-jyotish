// お知らせメール配信（api/_newsletter.js）の検査。シートと Resend は偽物で置き換え、実際には送らない。
//   npm run check:newsletter
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';

process.env.AUTH_SECRET = process.env.AUTH_SECRET || 'check-secret';
const require = createRequire(import.meta.url);
const nl = require('../api/_newsletter.js');

function fakeRow(data, onSave) {
  return {
    data: { ...data },
    get(k) { return this.data[k]; },
    set(k, v) { this.data[k] = v; },
    assign(o) { Object.assign(this.data, o); },
    async save() { onSave && onSave(this.data); }
  };
}

function fakeSheets(members) {
  const logRows = [];
  const logSheet = {
    headerValues: ['campaign_id', 'email', 'status', 'attempts', 'updated_at', 'error'],
    async loadHeaderRow() {},
    async getRows() { return logRows; },
    async addRow(v) { const r = fakeRow(v); logRows.push(r); return r; }
  };
  const memberSheet = {
    _spreadsheet: { sheetsByTitle: { newsletter_log: logSheet } },
    async getRows() { return members.map((m) => fakeRow(m)); }
  };
  return { memberSheet, logRows };
}

// 送信先: 同意者だけ・重複とテスト用アドレスは除く・同意の無いログイン会員は入らない
const members = [
  { email: 'a@gmail.com', language: 'ja', newsletter_opt_in: 'yes', interest_A: 'yes' },
  { email: 'A@gmail.com ', language: 'ja', newsletter_opt_in: 'yes' },
  { email: 'b@gmail.com', language: 'en', newsletter_opt_in: 'yes' },
  { email: 'c@gmail.com', language: 'ja', newsletter_opt_in: 'no' },
  { email: 'd@gmail.com', language: 'ja' },
  { email: 'x@example.com', language: 'ja', newsletter_opt_in: 'yes' },
  { email: 'broken@gmil', language: 'ar', newsletter_opt_in: 'yes' }
];
const recipients = nl.collectRecipients(members.map((m) => fakeRow(m)));
assert.deepEqual(recipients.map((r) => r.email).sort(), ['a@gmail.com', 'b@gmail.com']);

// 本文: 配信停止リンク・運営者情報・ワンクリック解除ヘッダーが必ず付く
const mail = nl.buildMail({ email: 'a@gmail.com', lang: 'ja', content: { subject: 'S', html: '<p>本文</p>', text: '本文' } });
assert.match(mail.html, /api\/newsletter\?e=a%40gmail\.com&amp;t=[0-9a-f]{32}&amp;l=ja/);
assert.match(mail.html, /\/ja\/legal/);
assert.match(mail.text, /配信停止: https:\/\//);
assert.equal(mail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
assert.ok(nl.verifyUnsubToken('A@gmail.com', nl.unsubToken('a@gmail.com')));
assert.ok(!nl.verifyUnsubToken('b@gmail.com', nl.unsubToken('a@gmail.com')));

// 期日: 予定前・8日以上過ぎたものは送らない
const now = Date.parse('2026-11-01T12:00:00Z');
const camp = (id, sendAfter, extra = {}) => ({ id, sendAfter, langs: { ja: { subject: 'S', html: '<p>x</p>', text: 'x' } }, ...extra });
assert.deepEqual(nl.dueCampaigns([camp('future', '2026-11-02T00:00:00Z'), camp('old', '2026-10-20T00:00:00Z'), camp('now', '2026-11-01T00:00:00Z')], now).map((c) => c.id), ['now']);

// 実行: 言語の無い宛先は飛ばし、送信済みは二度送らない
{
  const { memberSheet, logRows } = fakeSheets(members);
  const sent = [];
  const mailer = async (m) => { sent.push(m.to); };
  const s1 = await nl.runCampaigns({ now, campaigns: [camp('c1', '2026-11-01T00:00:00Z')], mailer, gap: 0, memberSheet });
  assert.deepEqual(sent, ['a@gmail.com']);
  assert.equal(s1.sent, 1);
  const s2 = await nl.runCampaigns({ now, campaigns: [camp('c1', '2026-11-01T00:00:00Z')], mailer, gap: 0, memberSheet });
  assert.equal(s2.sent, 0);
  assert.equal(logRows.length, 1);
}

// 関心テーマ指定: interest_A の人だけ
{
  const { memberSheet } = fakeSheets([...members, { email: 'e@gmail.com', language: 'ja', newsletter_opt_in: 'yes' }]);
  const sent = [];
  await nl.runCampaigns({ now, campaigns: [camp('c2', '2026-11-01T00:00:00Z', { interests: ['A'] })], mailer: async (m) => { sent.push(m.to); }, gap: 0, memberSheet });
  assert.deepEqual(sent, ['a@gmail.com']);
}

// 失敗: 1宛先3回で断念し、4回目は送らない。失敗しても次の宛先は送る
{
  const list = [{ email: 'bad@gmail.com', language: 'ja', newsletter_opt_in: 'yes' }, { email: 'ok@gmail.com', language: 'ja', newsletter_opt_in: 'yes' }];
  const { memberSheet } = fakeSheets(list);
  let badCalls = 0;
  const mailer = async (m) => { if (m.to === 'bad@gmail.com') { badCalls += 1; throw new Error('Resend 422: invalid'); } };
  const results = [];
  for (let i = 0; i < 5; i += 1) results.push(await nl.runCampaigns({ now, campaigns: [camp('c3', '2026-11-01T00:00:00Z')], mailer, gap: 0, memberSheet }));
  assert.equal(badCalls, nl.MAX_ATTEMPTS);
  assert.equal(results[0].sent, 1);
  assert.equal(results[2].gaveUp.length, 1);
  assert.equal(results[4].failed + results[4].sent, 0);
}

// 上限: 1回 MAX_PER_RUN 通まで、Resend 429 ならその回は打ち切り
{
  const many = Array.from({ length: nl.MAX_PER_RUN + 5 }, (_, i) => ({ email: `u${i}@gmail.com`, language: 'ja', newsletter_opt_in: 'yes' }));
  const { memberSheet } = fakeSheets(many);
  let calls = 0;
  const s = await nl.runCampaigns({ now, campaigns: [camp('c4', '2026-11-01T00:00:00Z')], mailer: async () => { calls += 1; }, gap: 0, memberSheet });
  assert.equal(calls, nl.MAX_PER_RUN);
  assert.equal(s.remaining, 5);
  const { memberSheet: m2 } = fakeSheets(many);
  let calls2 = 0;
  const s2 = await nl.runCampaigns({ now, campaigns: [camp('c5', '2026-11-01T00:00:00Z')], mailer: async () => { calls2 += 1; if (calls2 === 2) throw new Error('Resend 429: rate limit'); }, gap: 0, memberSheet: m2 });
  assert.equal(calls2, 2);
  assert.equal(s2.stoppedBy, 'resend_rate_limit');
}

// 「今週の空」: 毎週金曜20時に星の計算から自動で作る日本語メール
{
  const weekly = require('../api/_newsletter-weekly.js');
  const at = (iso) => weekly.weeklyCampaign(Date.parse(iso));
  // 金曜20時（JST）より前は前の週の号、後はその週の号
  assert.equal(at('2026-10-23T10:59:00Z').id, 'weekly-2026-10-17');
  assert.equal(at('2026-10-23T11:00:00Z').id, 'weekly-2026-10-24');
  assert.equal(at('2026-10-29T23:00:00Z').id, 'weekly-2026-10-24');
  const w = at('2026-10-23T11:00:00Z');
  assert.equal(w.sendAfter, '2026-10-23T11:00:00.000Z');
  // 言語ごとの送信時刻: 日本語は日本の金曜20時、英語はニューヨークの金曜20時（夏時間の前後）
  assert.equal(w.langs.ja.sendAfter, '2026-10-23T11:00:00.000Z');
  assert.equal(w.langs.en.sendAfter, '2026-10-24T00:00:00.000Z');
  assert.equal(at('2026-11-06T11:00:00Z').langs.en.sendAfter, '2026-11-07T01:00:00.000Z');
  assert.equal(at('2027-03-12T11:00:00Z').langs.en.sendAfter, '2027-03-13T01:00:00.000Z');
  assert.equal(at('2027-03-19T11:00:00Z').langs.en.sendAfter, '2027-03-20T00:00:00.000Z');
  assert.equal(at('2026-10-24T00:30:00Z').id, 'weekly-2026-10-24');
  // ほかの6言語: メキシコシティ・サンパウロ・パリ・ベルリン・ジャカルタ・リヤドの金曜20時（パリ・ベルリンは夏時間の前後）
  assert.deepEqual(['es', 'pt', 'fr', 'de', 'id', 'ar'].map((l) => w.langs[l].sendAfter), [
    '2026-10-24T02:00:00.000Z', '2026-10-23T23:00:00.000Z', '2026-10-23T18:00:00.000Z', '2026-10-23T18:00:00.000Z', '2026-10-23T13:00:00.000Z', '2026-10-23T17:00:00.000Z'
  ]);
  assert.equal(at('2026-11-06T11:00:00Z').langs.fr.sendAfter, '2026-11-06T19:00:00.000Z');
  // 送信時刻のすべてに Vercel Cron が動くこと
  {
    const crons = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).crons.filter((c) => c.path.startsWith('/api/newsletter?run=1'));
    const fires = (d) => crons.some((c) => { const [min, hour, , , dow] = c.schedule.split(' '); return Number(min) === d.getUTCMinutes() && hour.split(',').map(Number).includes(d.getUTCHours()) && dow.split(',').map(Number).includes(d.getUTCDay()); });
    for (const iso of ['2026-10-23T11:00:00Z', '2026-11-06T11:00:00Z', '2027-03-12T11:00:00Z', '2027-03-26T11:00:00Z']) {
      for (const [l, v] of Object.entries(at(iso).langs)) assert.ok(fires(new Date(v.sendAfter)), `${iso} ${l} の送信時刻 ${v.sendAfter} に cron がありません`);
    }
  }
  {
    const { memberSheet } = fakeSheets(members);
    const sent = [];
    const mailer = async (m) => { sent.push(`${m.to}|${m.subject}`); };
    const run = (iso) => nl.runCampaigns({ now: Date.parse(iso), mailer, gap: 0, memberSheet });
    await run('2026-10-23T11:00:00Z');
    assert.deepEqual(sent.map((x) => x.split('|')[0]), ['a@gmail.com']);
    await run('2026-10-24T00:00:00Z');
    await run('2026-10-24T01:00:00Z');
    assert.deepEqual(sent.map((x) => x.split('|')[0]), ['a@gmail.com', 'b@gmail.com']);
    assert.match(sent[1], /This Week's Sky/);
  }
  const ja = w.langs.ja;
  assert.equal(ja.subject, '【今週の空】10月25日、水星が天秤座で逆行に入ります');
  assert.equal(ja.banner, '今週の空 ・ 10月24日（土）〜10月30日（金）');
  for (const s of ['インド占星術の Libertas Jyotish（リベルタス ジョーティシュ）です。', '大事な連絡を、送る前に読み返していますか？', 'この逆行が、あなたのどの分野に効くか', '同じ水星逆行でも', '月額550円でプレミアム会員になる', '/ja/mypage#premium', '今週のおすすめ鑑定書']) {
    assert.ok(ja.html.includes(s) && ja.text.includes(s), `今週の空に「${s}」がありません`);
  }
  // 出来事の無い週は次の節目
  const quiet = at('2026-11-20T11:00:00Z').langs.ja;
  assert.equal(quiet.subject, '【今週の空】次の節目は12月6日、ラーフが山羊座へ');
  // おすすめ鑑定書は6週で6種類すべてが1回ずつ
  const picked = [0, 1, 2, 3, 4, 5].map((i) => weekly.REPORT_PATHS.find((p) => at(new Date(Date.parse('2026-10-23T11:00:00Z') + i * 7 * 86400000).toISOString()).langs.ja.html.includes(`/ja${p}"`)));
  assert.equal(new Set(picked).size, weekly.REPORT_PATHS.length);
  // 2年分の毎週が組み立てられること（件名・本文が空にならない）
  for (let i = 0; i < 104; i += 1) {
    const c = at(new Date(Date.parse('2026-10-23T11:00:00Z') + i * 7 * 86400000).toISOString());
    assert.ok(c.langs.ja.subject.startsWith('【今週の空】') && c.langs.ja.html && c.langs.ja.text, `${c.id} が組み立てられません`);
    assert.ok(c.langs.en.subject.startsWith("[This Week's Sky] ") && c.langs.en.html && c.langs.en.text, `${c.id}/en が組み立てられません`);
    // 価格は国で変わるので、英語には入れない
    assert.ok(!/[$¥€]|\bUSD\b|円/.test(c.langs.en.html + c.langs.en.text), `${c.id}/en に価格があります`);
    for (const [l, prefix] of Object.entries({ es: '[El cielo de esta semana] ', pt: '[O céu desta semana] ', id: '[Langit Minggu Ini] ', fr: '[Le ciel de la semaine] ', de: '[Der Himmel dieser Woche] ', ar: '[سماء هذا الأسبوع] ' })) {
      const v = c.langs[l];
      assert.ok(v.subject.startsWith(prefix) && v.html && v.text, `${c.id}/${l} が組み立てられません`);
      assert.ok(!/[$¥€]|\bUSD\b|円|undefined|NaN|null/.test(v.subject + v.html + v.text), `${c.id}/${l} に価格か未定義の値があります`);
      assert.ok(v.html.includes(`/${l}/mypage#premium`) && v.html.includes(`/${l}/`), `${c.id}/${l} のリンクが違います`);
    }
  }
  // 共通の枠: 公式ロゴ・バナー全体がサイトトップへのリンク・日本語名・配信停止
  const m = nl.buildMail({ email: 'a@gmail.com', lang: 'ja', content: ja });
  assert.ok(m.html.includes('/img/libertas-logo.png'));
  assert.ok(/<a href="https:\/\/www\.libertas-jyotish\.com\/ja\/" style="display:block;[^"]*">\s*<div style="background:#2C221E;/.test(m.html));
  assert.ok(m.html.includes('リベルタス ジョーティシュ ・ インド占星術') && m.html.includes('今週の空 ・ 10月24日（土）〜10月30日（金）'));
  assert.ok(m.html.includes(nl.unsubscribeUrl('a@gmail.com', 'ja').replace(/&/g, '&amp;')) && m.text.includes(nl.unsubscribeUrl('a@gmail.com', 'ja')));
  // 英語版
  const en = w.langs.en;
  assert.equal(en.subject, "[This Week's Sky] On October 25, Mercury turns retrograde in Libra");
  assert.equal(en.banner, "This Week's Sky · Sat, October 24 – Fri, October 30");
  for (const s of ['Vedic astrology', 'Are you rereading important messages before sending them?', 'Which part of your life this retrograde touches', 'Join Premium', '/en/mypage#premium', 'Report of the week']) {
    assert.ok(en.html.includes(s.replace(/'/g, '&#39;')) && en.text.includes(s), `en に「${s}」がありません`);
  }
  assert.equal(at('2026-11-20T11:00:00Z').langs.en.subject, "[This Week's Sky] Next turning point: December 6, Rahu enters Capricorn");
  const me = nl.buildMail({ email: 'a@gmail.com', lang: 'en', content: en });
  assert.ok(me.html.includes('href="https://www.libertas-jyotish.com/en/"') && me.html.includes('Vedic Astrology'));
  // ほかの6言語: 件名と本文の決まった文
  assert.equal(w.langs.es.subject, '[El cielo de esta semana] El 25 de octubre, Mercurio entra en retrógrado en Libra');
  assert.equal(w.langs.de.subject, '[Der Himmel dieser Woche] Am 25. Oktober wird Merkur im Zeichen Waage rückläufig');
  assert.ok(w.langs.de.text.includes('\nLesen Sie wichtige Nachrichten vor dem Senden noch einmal?\n'));
  assert.ok(w.langs.es.text.includes('\n¿Relees los mensajes importantes antes de enviarlos?\n'));
  assert.equal(at('2026-11-20T11:00:00Z').langs.ar.subject, '[سماء هذا الأسبوع] المحطة التالية: 6 ديسمبر، دخول راهو برج الجدي');
  for (const l of ['es', 'pt', 'fr', 'de', 'id', 'ar']) {
    const mail = nl.buildMail({ email: 'a@gmail.com', lang: l, content: w.langs[l] });
    assert.ok(mail.html.includes(`href="https://www.libertas-jyotish.com/${l}/"`) && mail.html.includes(nl.unsubscribeUrl('a@gmail.com', l).replace(/&/g, '&amp;')), `${l} の枠が違います`);
  }
  assert.ok(nl.buildMail({ email: 'a@gmail.com', lang: 'ar', content: w.langs.ar }).html.startsWith('<div dir="rtl"'));
  // 実行時: 決まった原稿に「今週の空」と火曜コラムが加わる
  assert.ok(nl.currentCampaigns(Date.parse('2026-10-23T11:00:00Z')).some((c) => c.id === 'weekly-2026-10-24'));
}

// 火曜「インド占星術コラム」: 毎週火曜20時（現地時間）に12テーマを8言語で順番に配信
{
  const weekly = require('../api/_newsletter-weekly.js');
  const tuesday = require('../api/_newsletter-tuesday.js');
  const at = (iso) => tuesday.tuesdayCampaign(Date.parse(iso));
  // 火曜20時（JST）より前は前の週の号、後はその週の号
  assert.equal(at('2026-12-15T10:59:00Z').id, 'tuesday-2026-12-08');
  assert.equal(at('2026-12-15T11:00:00Z').id, 'tuesday-2026-12-15');
  assert.equal(at('2026-12-18T11:00:00Z').id, 'tuesday-2026-12-15');
  // 画像ファイルがすべて実在すること（通常12テーマ＋季節・星回り特集）
  for (const theme of [...tuesday.THEMES, ...tuesday.TIMELY_THEMES]) {
    assert.ok(existsSync(new URL(`..${theme.image}`, import.meta.url)), `画像がありません: ${theme.image}`);
  }
  // 季節・星回り特集の優先差し込み
  {
    const cal = at('2026-12-22T11:00:00Z');
    assert.equal(cal.themeId, 'next-year-calendar');
    assert.equal(cal.themeKind, 'seasonal');
    assert.ok(cal.langs.ja.subject.includes('2027年') && cal.langs.ja.text.includes('金環日食'));
    assert.ok(cal.langs.en.subject.includes('2027'));
    assert.equal(at('2026-12-29T11:00:00Z').themeId, 'year-end-reset');
    assert.equal(at('2027-01-05T11:00:00Z').themeId, 'new-year-start');
    assert.equal(at('2027-01-12T11:00:00Z').themeId, 'makar-sankranti');
    const ecl = at('2027-01-26T11:00:00Z');
    assert.equal(ecl.themeKind, 'sky_event');
    assert.equal(ecl.themeId, 'upcoming-eclipse-2027-02-06');
  }
  // 送信時刻のすべてに Vercel Cron が動くこと（夏時間前後を含む）
  {
    const crons = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).crons.filter((c) => c.path.startsWith('/api/newsletter?run=1'));
    const fires = (d) => crons.some((c) => { const [min, hour, , , dow] = c.schedule.split(' '); return Number(min) === d.getUTCMinutes() && hour.split(',').map(Number).includes(d.getUTCHours()) && dow.split(',').map(Number).includes(d.getUTCDay()); });
    for (const iso of ['2026-10-20T11:00:00Z', '2026-11-03T11:00:00Z', '2027-03-09T11:00:00Z', '2027-03-30T11:00:00Z']) {
      for (const [l, v] of Object.entries(at(iso).langs)) assert.ok(fires(new Date(v.sendAfter)), `火曜 ${iso} ${l} の送信時刻 ${v.sendAfter} に cron がありません`);
    }
  }
  // 2年分のどの週も同週の金曜おすすめ鑑定書と被らず、季節・星回り・通常テーマすべてが機能すること
  const seenKinds = new Set();
  for (let i = 0; i < 104; i += 1) {
    const tueMs = Date.parse('2026-12-15T11:00:00Z') + i * 7 * 86400000;
    const friMs = tueMs + 3 * 86400000;
    const tc = tuesday.tuesdayCampaign(tueMs);
    const wc = weekly.weeklyCampaign(friMs);
    seenKinds.add(tc.themeKind);
    const friReportPath = weekly.REPORT_PATHS.find((p) => wc.langs.ja.html.includes(`/ja${p}"`));
    const tueReportPath = weekly.REPORT_PATHS[tc.reportIndex];
    assert.notEqual(tueReportPath, friReportPath, `${tc.id} のおすすめ鑑定書が同週金曜と重複しています`);
    for (const [l, prefix] of Object.entries({ ja: '【インド占星術コラム】', en: '[Jyotish Column] ', es: '[Columna Jyotish] ', pt: '[Coluna Jyotish] ', fr: '[Chronique Jyotish] ', de: '[Jyotish-Kolumne] ', id: '[Kolom Jyotish] ', ar: '[مقال جيوتيش] ' })) {
      const v = tc.langs[l];
      assert.ok(v.subject.startsWith(prefix) && v.html && v.text, `${tc.id}/${l} が組み立てられません`);
      assert.ok(v.html.includes('<img '), `${tc.id}/${l} に画像がありません`);
      assert.ok(!/undefined|NaN|null|\{\w+\}/.test(v.subject + v.html + v.text), `${tc.id}/${l} に未定義の値か未置換プレースホルダがあります`);
      if (l !== 'ja') assert.ok(!/[$¥€]|\bUSD\b|円/.test(v.subject + v.html + v.text), `${tc.id}/${l} に価格があります`);
      if (l === 'ja') assert.ok(!/言い切る|名指し|根拠つき|一手|局面/.test(v.subject + v.html + v.text), `${tc.id}/ja に禁止語があります`);
      assert.ok(v.social && v.social.postText.length <= 500 && v.social.replyText.length <= 500, `${tc.id}/${l} のThreads文が500字を超えています`);
    }
  }
  assert.deepEqual([...seenKinds].sort(), ['evergreen', 'seasonal', 'sky_event']);
  // Threads フィード（火曜・金曜の8言語、500字以内・画像URL・UTMリンク）
  for (const [iso, expectedKind] of [['2026-12-22T11:00:00Z', 'tuesday'], ['2026-12-18T11:00:00Z', 'weekly']]) {
    const feed = nl.buildSocialFeed(Date.parse(iso));
    const issue = feed.issues.find((x) => x.kind === expectedKind);
    assert.ok(issue, `${iso} のフィードに ${expectedKind} がありません`);
    assert.equal(Object.keys(issue.langs).length, 8);
    assert.equal(issue.langs.ja.due, true);
    assert.equal(issue.langs.en.due, false);
    for (const [l, item] of Object.entries(issue.langs)) {
      assert.match(item.imageUrl, /^https:\/\/www\.libertas-jyotish\.com\/img\//, `${iso}/${l} の画像URLが不正`);
      assert.ok(item.postText.length > 0 && item.postText.length <= 500, `${iso}/${l} postText 長さ不正`);
      assert.ok(item.replyText.length > 0 && item.replyText.length <= 500, `${iso}/${l} replyText 長さ不正`);
      assert.ok(item.replyText.includes('utm_source=threads'), `${iso}/${l} にUTMリンクがありません`);
      assert.ok(item.x && Array.isArray(item.x.posts) && item.x.posts.length === 3, `${iso}/${l} のX 3連スレッドが不足`);
      for (const p of item.x.posts) {
        assert.ok(p.length > 0 && weekly.xWeightedLength(p) <= 280, `${iso}/${l} X投稿が280重みを超過: ${weekly.xWeightedLength(p)}`);
      }
      assert.ok(item.x.posts[2].includes('utm_source=x'), `${iso}/${l} XスレッドにUTMリンクがありません`);
    }
  }
  // 火曜実行時に先週金曜の号が混ざらず、火曜コラムだけが送られること
  {
    const { memberSheet } = fakeSheets(members);
    const sent = [];
    const mailer = async (m) => { sent.push(`${m.to}|${m.subject}`); };
    await nl.runCampaigns({ now: Date.parse('2026-12-15T11:00:00Z'), mailer, gap: 0, memberSheet });
    assert.equal(sent.length, 1);
    assert.match(sent[0], /^a@gmail\.com\|【インド占星術コラム】/);
    await nl.runCampaigns({ now: Date.parse('2026-12-18T11:00:00Z'), mailer, gap: 0, memberSheet });
    assert.equal(sent.length, 2);
    assert.match(sent[1], /^a@gmail\.com\|【今週の空】/);
  }
  assert.ok(nl.buildMail({ email: 'a@gmail.com', lang: 'ar', content: at('2026-12-15T11:00:00Z').langs.ar }).html.startsWith('<div dir="rtl"'));
}

// キャンペーン定義: 各言語に subject / html / text がそろっていること
const campaigns = JSON.parse(readFileSync(new URL('../data/newsletter/campaigns.json', import.meta.url), 'utf8'));
const ids = new Set();
for (const c of campaigns) {
  assert.ok(c.id && !ids.has(c.id), `campaign id が空か重複: ${c.id}`);
  ids.add(c.id);
  assert.ok(Number.isFinite(Date.parse(c.sendAfter)), `${c.id}: sendAfter が日時ではありません`);
  for (const [lang, v] of Object.entries(c.langs || {})) {
    assert.ok(v.subject && v.html && v.text, `${c.id}/${lang}: subject・html・text のどれかが空です`);
  }
}

console.log(`お知らせメールの検査に合格しました（キャンペーン ${campaigns.length} 件）`);
