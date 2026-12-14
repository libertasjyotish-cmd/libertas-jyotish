// 入力待ち（needs_info）の流れの検証（ネットワーク・シート・メールには接続しない）。
//   node scripts/check-needs-info.js
const assert = require('assert');
process.env.ETSY_DOWNLOAD_SECRET = process.env.ETSY_DOWNLOAD_SECRET || 'check-secret';

const { parsePersonalization } = require('../api/_etsy-parse');
const storage = require('../api/_etsy-storage');

// 時刻が無い・午前午後が曖昧でも止めずに正午で計算する
for (const text of ['1990-05-14, Tokyo, Japan', '1990-05-14 3:30 Tokyo, Japan']) {
  const p = parsePersonalization(text);
  assert.ok(!p.missing.includes('tob'), text);
  assert.strictEqual(p.tob, '12:00', text);
  assert.strictEqual(p.tobUnknown, true, text);
}

// 補完リンクの署名
const url = storage.fixUrl('web-abc123');
const token = new URL(url).searchParams.get('fix');
assert.deepStrictEqual(storage.verifyFixToken(token), { receiptId: 'web-abc123' });
assert.strictEqual(storage.verifyFixToken(token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), null);
assert.strictEqual(storage.verifyFixToken(storage.uploadToken('web-abc123')), null);

// 催促: 24h・72h に 1 回ずつ、7 日で運営者に 1 回。それ以上は送らない
const sent = [];
const mailPath = require.resolve('../api/_etsy-mail');
const realMail = require(mailPath);
require.cache[mailPath].exports = {
  ...realMail,
  sendNeedsInfo: async (m) => { sent.push(['customer', m.reminder, m.language, m.missing.join(',')]); },
  sendUploadLink: async (m) => { sent.push(['photos', m.reminder]); },
  notifyOwner: async (subject) => { sent.push(['owner', subject]); }
};
const { sendInfoReminders } = require('../api/_etsy-fulfill');
const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString();
const rows = {};
const store = { upsertOrder: async (id, fields) => { rows[id] = { ...(rows[id] || {}), ...fields }; } };
const order = { receipt_id: 'web-1', status: 'needs_info', buyer_email: 'a@b.com', buyer_name: 'A', language: 'ja', product: 'karma', place: 'x', last_error: 'unknown_birthplace[g3]: x', info_asked_at: hoursAgo(1), info_reminders: '0' };
const run = async (ageH) => { order.info_asked_at = hoursAgo(ageH); return sendInfoReminders({ orders: [order], store, mail: true, log: () => {} }); };

(async () => {
  assert.strictEqual(await run(1), 0);
  assert.strictEqual(await run(25), 1);
  assert.strictEqual(await run(30), 0);
  assert.strictEqual(await run(73), 1);
  assert.strictEqual(await run(100), 0);
  await run(24 * 7 + 1);
  await run(24 * 9);
  assert.deepStrictEqual(sent.map((s) => s[0]), ['customer', 'customer', 'owner']);
  assert.deepStrictEqual(sent[0], ['customer', true, 'ja', 'place']);
  assert.strictEqual(rows['web-1'].info_reminders, '2');

  // メール本文にリンクが入り、返信を求めない
  const html = realMail.needsInfoHtml({ name: '川上', personalization: '兵庫県', missing: ['place'], notes: [], language: 'ja', fixUrl: url });
  assert.ok(html.includes(url) && html.includes('出生データを入力する') && !html.includes('返信'));
  const en = realMail.needsInfoHtml({ name: 'A', personalization: 'x', missing: ['place'], notes: [], language: 'en', fixUrl: url });
  assert.ok(en.includes(url) && !/reply to this email with/i.test(en));
  console.log('check:needs-info OK');
})().catch((err) => { console.error(err); process.exit(1); });
