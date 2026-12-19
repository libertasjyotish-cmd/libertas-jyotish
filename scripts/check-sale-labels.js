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

  // 「利用・売上一覧」の集計・JST変換・テスト除外・差分0書き込みの検証
  const { SUMMARY_HEADERS, formatJst, buildSummaryRows, writeSummaryGrid } = require('../api/_activity-summary');
  assert.strictEqual(formatJst('2026-12-08T11:00:39.283Z'), '2026-12-08 20:00');
  assert.strictEqual(formatJst('2026-12-08'), '2026-12-08 00:00');

  const summaryRows = buildSummaryRows({
    members: [
      { email: 'free@gmail.com', status: 'free', dob: '1992-03-21', city: '宮城県仙台市若林区', language: 'ja', created_at: '2026-12-08T11:02:02.484Z' },
      { email: 'paid@gmail.com', status: 'paid', billing: 'komoju', dob: '1980-05-01', city: '東京都', language: 'ja', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-10T01:00:00Z', paid_at: '2026-12-02T01:00:00Z', pdf_purchased: 'TRUE', pdf_purchased_at: '2026-12-03T02:00:00Z' },
      { email: 'play-legacy@gmail.com', status: 'paid', billing: 'play', dob: '1985-04-01', city: '大阪市', language: 'ja', created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-11T00:00:00Z' },
      { email: 'sanokoichi@gmail.com', status: 'paid', created_at: '2026-12-08T00:00:00Z' },
      { email: 'dummy@example.com', status: 'free', created_at: '2026-12-08T00:00:00Z' }
    ],
    orders: [
      { receipt_id: '4178979952', buyer_name: '山口哲央', product: 'natal', dob: '1969-08-28', place: '日本, 東京', language: 'ja', status: 'ready', created_at: '2026-09-19T05:00:04.993Z' },
      { receipt_id: '4166659391', buyer_name: 'Koichi Sano', status: 'ready', created_at: '2026-09-07T10:13:02.757Z' },
      { receipt_id: 'web-8561137b70ad1046', buyer_email: 'free@gmail.com', personalization: 'web:karma', dob: '1992-03-21', place: '宮城県仙台市若林区', language: 'ja', status: 'awaiting_payment', created_at: '2026-12-08T11:00:39.283Z' },
      { receipt_id: 'web-play1', transaction_id: 'play:GPA.1', buyer_email: 'p@gmail.com', personalization: 'web:yearly:play', product: 'yearly', dob: '1990-01-01', place: 'Osaka', language: 'ja', status: 'delivered', created_at: '2026-12-09T00:00:00Z' },
      { receipt_id: 'web-test-1', buyer_email: 'a@b.com', status: 'delivered', created_at: '2026-12-09T01:00:00Z' }
    ],
    reportPreviews: [
      { date_jst: '2026-12-07', email: 'free@gmail.com', created_at: '2026-12-07T03:00:00Z', product: 'karma' },
      { date_jst: '2026-12-07', email: 'sanokoichi@gmail.com', created_at: '2026-12-07T04:00:00Z', product: 'karma' }
    ],
    pdfPreviews: [
      { date_jst: '2026-12-06', email: 'free@gmail.com', created_at: '2026-12-06T03:00:00Z' }
    ]
  });
  assert.strictEqual(summaryRows.length, 9, 'excludes owner and example.com test rows');
  assert.deepStrictEqual(summaryRows[0].slice(0, 5), ['2026-12-09 09:00', '有料購入', 'Google Play', '年間運勢', 'p@gmail.com']);
  assert.deepStrictEqual(summaryRows[1].slice(0, 8), ['2026-12-08 20:02', '無料診断', '公式', '無料鑑定（今日の運勢・月星座）', 'free@gmail.com', '', '1992-03-21', '宮城県仙台市若林区']);
  assert.deepStrictEqual(summaryRows[2].slice(0, 5), ['2026-12-08 20:00', '未払い', '公式', 'カルマとダルマ', 'free@gmail.com']);
  const paidSubRow = summaryRows.find((r) => r[4] === 'paid@gmail.com' && r[3] === 'プレミアム会員（月額）');
  assert.strictEqual(paidSubRow[0], '2026-12-02 10:00', 'paid_at is used instead of newer updated_at');
  const legacyPlayRow = summaryRows.find((r) => r[4] === 'play-legacy@gmail.com' && r[3] === 'プレミアム会員（月額）');
  assert.strictEqual(legacyPlayRow[0], '2026-12-04 09:00', 'without paid_at, created_at is used instead of newer updated_at');
  assert.deepStrictEqual(summaryRows[8].slice(0, 6), ['2026-09-19 14:00', '有料購入', 'Etsy', '生涯総合鑑定書', '', '山口哲央']);

  const { isLaterTimestamp } = require('../api/_sheets');
  assert.strictEqual(isLaterTimestamp('2027-01-19T00:00:00Z', '2026-12-19T00:00:00Z'), true);
  assert.strictEqual(isLaterTimestamp('2026-12-19T00:00:00Z', '2026-12-19T00:00:00Z'), false);
  assert.strictEqual(isLaterTimestamp('2026-11-19T00:00:00Z', '2026-12-19T00:00:00Z'), false);
  assert.strictEqual(isLaterTimestamp('2027-01-19T00:00:00Z', ''), false);
  assert.strictEqual(isLaterTimestamp('', '2026-12-19T00:00:00Z'), false);

  const gridCells = new Map();
  let gridSaves = 0;
  const sumSheet = {
    rowCount: 10,
    columnCount: SUMMARY_HEADERS.length,
    resize: async () => {},
    loadCells: async () => {},
    getCell: (r, c) => {
      const k = `${r}:${c}`;
      if (!gridCells.has(k)) gridCells.set(k, { value: '' });
      return gridCells.get(k);
    },
    saveUpdatedCells: async () => { gridSaves += 1; }
  };
  const grid = [SUMMARY_HEADERS, summaryRows[0]];
  const w1 = await writeSummaryGrid(sumSheet, grid);
  assert.ok(w1.written > 0);
  assert.strictEqual(gridSaves, 1);
  const w2 = await writeSummaryGrid(sumSheet, grid);
  assert.strictEqual(w2.written, 0, 'no write when summary is unchanged');
  assert.strictEqual(gridSaves, 1);

  console.log('check:sale-labels ok');
})().catch((err) => { console.error(err); process.exit(1); });
