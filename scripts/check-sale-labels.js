// 「区分」列の判定と一括書き込みの検証（ネットワーク・シートには接続しない）。
//   node scripts/check-sale-labels.js
const assert = require('assert');
const { orderLabel, memberLabel, reportLabel, writeLabels, LABEL_COLUMN } = require('../api/_sale-labels');

assert.strictEqual(orderLabel({ receipt_id: '4178979952', status: 'ready', buyer_name: '山口哲央' }), '購入');
assert.strictEqual(orderLabel({ receipt_id: '4166659391', status: 'ready', buyer_name: 'Koichi Sano' }), 'テスト');
assert.strictEqual(orderLabel({ receipt_id: 'web-test-45e8', status: 'delivered', buyer_email: 'a@b.com' }), 'テスト');
assert.strictEqual(orderLabel({ receipt_id: 'web-1', status: 'awaiting_payment', buyer_email: 'a@b.com' }), '未払い');
assert.strictEqual(orderLabel({ receipt_id: 'web-1', status: 'new', buyer_email: 'a@b.com' }), '購入');
assert.strictEqual(orderLabel({ receipt_id: 'web-2', status: 'awaiting_payment', buyer_email: 'LordNorioYamaguchi@gmail.com' }), 'テスト');
assert.strictEqual(orderLabel({ receipt_id: 'web-2', status: 'new', buyer_email: 'lordnorioyamaguchi@gmail.com' }), '購入');
assert.strictEqual(orderLabel({ receipt_id: 'web-1', status: 'refunded', buyer_email: 'a@b.com' }), '返金');
assert.strictEqual(orderLabel({ receipt_id: 'web-1', status: 'delivered', buyer_email: 'probe@libertas-jyotish.com' }), 'テスト');

assert.strictEqual(memberLabel({ email: 'a@b.com', status: 'free', pdf_purchased: '' }), '無料');
assert.strictEqual(memberLabel({ email: 'a@b.com', status: 'paid', pdf_purchased: 'TRUE' }), '購入（生涯鑑定書・プレミアム）');
assert.strictEqual(memberLabel({ email: 'a@b.com', status: 'paid', pdf_purchased: 'false' }), '購入（プレミアム）');
assert.strictEqual(memberLabel({ email: 'Sanokoichi@gmail.com', status: 'paid' }), 'テスト');
assert.strictEqual(memberLabel({ email: 'a@b.com', status: 'paid', billing: 'play', play_test: 'true' }), 'テスト');
assert.strictEqual(memberLabel({ email: 'a@b.com', status: 'paid', billing: 'play', play_test: 'false' }), '購入（プレミアム）');
assert.strictEqual(memberLabel({ email: 'a@b.com', status: 'paid', billing: 'play', play_test: 'true', pdf_purchased: 'TRUE' }), '購入（生涯鑑定書）');
assert.strictEqual(memberLabel({ email: 'a@b.com', status: 'free', pdf_purchased: 'TRUE', pdf_play_test: 'true' }), 'テスト');
assert.strictEqual(orderLabel({ receipt_id: 'web-3', status: 'new', buyer_email: 'a@b.com', transaction_id: 'play-test:GPA.1' }), 'テスト');
assert.strictEqual(orderLabel({ receipt_id: 'web-3', status: 'new', buyer_email: 'a@b.com', transaction_id: 'play:GPA.1' }), '購入');

assert.strictEqual(reportLabel({ email: 'a@b.com', hasChapters: false }, false), 'お試し（無料プレビュー）');
assert.strictEqual(reportLabel({ email: 'a@b.com', hasChapters: true }, true), '購入');
assert.strictEqual(reportLabel({ email: 'a@b.com', hasChapters: true }, false), '購入取消');
assert.strictEqual(reportLabel({ email: 'libertasjyotish@gmail.com', hasChapters: true }, false), 'テスト');

(async () => {
  const cells = new Map();
  let saves = 0;
  let loaded = null;
  const sheet = {
    title: 't',
    headerValues: ['email', LABEL_COLUMN],
    loadHeaderRow: async () => {},
    loadCells: async (range) => { loaded = range; },
    getCell: (r, c) => {
      const key = `${r}:${c}`;
      if (!cells.has(key)) cells.set(key, {});
      return cells.get(key);
    },
    saveUpdatedCells: async () => { saves += 1; }
  };
  const row = (n, label) => ({ rowNumber: n, get: (h) => (h === LABEL_COLUMN ? label : '') });
  const rows = [row(2, '購入'), row(5, ''), row(9, '無料')];
  const count = await writeLabels(sheet, rows, () => '購入');
  assert.strictEqual(count, 2, 'only changed rows are written');
  assert.strictEqual(saves, 1, 'one batch save');
  assert.deepStrictEqual(loaded, { startRowIndex: 4, endRowIndex: 9, startColumnIndex: 1, endColumnIndex: 2 });
  assert.strictEqual(cells.get('4:1').value, '購入');
  assert.strictEqual(cells.get('8:1').value, '購入');
  assert.strictEqual(cells.has('1:1'), false);
  assert.strictEqual(await writeLabels(sheet, [row(2, '購入')], () => '購入'), 0, 'no write when unchanged');
  assert.strictEqual(saves, 1);
  console.log('check:sale-labels ok');
})().catch((err) => { console.error(err); process.exit(1); });
