// シートを見ただけで「購入」「お試し」「テスト」が分かるよう、各タブの「区分」列を行の状態から埋める。
// 値は行の他の列から決まるので、Cron で何度書き直しても同じ結果になる（変わった行だけ書く）。
const LABEL_COLUMN = '区分';

const OWNER_EMAILS = (process.env.OWNER_TEST_EMAILS || 'sanokoichi@gmail.com,libertasjyotish@gmail.com')
  .split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
const OWNER_DOMAIN = '@libertas-jyotish.com';
const OWNER_NAMES = (process.env.OWNER_TEST_NAMES || 'koichi sano,sano koichi,佐野光一')
  .split(',').map((n) => n.trim().toLowerCase()).filter(Boolean);

function isOwner(email, name) {
  const e = String(email || '').trim().toLowerCase();
  if (e && (OWNER_EMAILS.includes(e) || e.endsWith(OWNER_DOMAIN))) return true;
  return OWNER_NAMES.includes(String(name || '').trim().toLowerCase());
}

// 購入ボタンの動作確認で未払い行だけを大量に作ったアドレス。本人の支払い済み注文は購入のまま数える。
const UNPAID_TEST_EMAILS = (process.env.UNPAID_TEST_EMAILS || 'lordnorioyamaguchi@gmail.com')
  .split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

const truthy = (v) => String(v || '').trim().toLowerCase() === 'true';

// Etsy注文: サイト直販は決済確定で awaiting_payment を抜ける。Etsy の注文は取り込んだ時点で支払い済み。
function orderLabel(order) {
  const id = String(order.receipt_id || '');
  if (id.startsWith('web-test-') || String(order.transaction_id || '').startsWith('play-test:')) return 'テスト';
  if (isOwner(order.buyer_email, order.buyer_name)) return 'テスト';
  if (order.status === 'refunded') return '返金';
  if (order.status === 'awaiting_payment') {
    return UNPAID_TEST_EMAILS.includes(String(order.buyer_email || '').trim().toLowerCase()) ? 'テスト' : '未払い';
  }
  return '購入';
}

// 会員データ: 生涯鑑定書（pdf_purchased）とプレミアム（status=paid）の購入状態。
// Play のライセンステスターの購入（pdf_play_test / play_test）は購入に数えない。
function memberLabel(member) {
  if (isOwner(member.email)) return 'テスト';
  const bought = [];
  let tested = false;
  if (truthy(member.pdf_purchased)) {
    if (truthy(member.pdf_play_test)) tested = true;
    else bought.push('生涯鑑定書');
  }
  if (String(member.status || '').trim().toLowerCase() === 'paid') {
    const playTest = String(member.billing || '').trim().toLowerCase() === 'play' && truthy(member.play_test);
    if (playTest) tested = true;
    else bought.push('プレミアム');
  }
  if (bought.length) return `購入（${bought.join('・')}）`;
  return tested ? 'テスト' : '無料';
}

// PDF鑑定書: 無料プレビューは要約章まで、購入後は全章が保存される。購入済みかどうかは会員データで判定する。
function reportLabel(report, purchased) {
  if (isOwner(report.email)) return 'テスト';
  if (purchased) return '購入';
  return report.hasChapters ? '購入取消' : 'お試し（無料プレビュー）';
}

// 区分列だけを一括更新する（行ごとの save だと 1 行 1 リクエストになり Sheets の書き込み上限に当たる）。
// 呼び出し側は区分列をヘッダーに足してから rows を読むこと。
async function writeLabels(sheet, rows, labelOf) {
  await sheet.loadHeaderRow();
  const col = sheet.headerValues.indexOf(LABEL_COLUMN);
  if (col < 0) throw new Error(`${LABEL_COLUMN} column missing on ${sheet.title}`);
  const changed = rows
    .map((row) => ({ row, label: labelOf(row) }))
    .filter(({ row, label }) => (row.get(LABEL_COLUMN) || '') !== label);
  if (!changed.length) return 0;
  const indexes = changed.map(({ row }) => row.rowNumber - 1);
  await sheet.loadCells({
    startRowIndex: Math.min(...indexes),
    endRowIndex: Math.max(...indexes) + 1,
    startColumnIndex: col,
    endColumnIndex: col + 1
  });
  for (const { row, label } of changed) sheet.getCell(row.rowNumber - 1, col).value = label;
  await sheet.saveUpdatedCells();
  return changed.length;
}

module.exports = { LABEL_COLUMN, isOwner, orderLabel, memberLabel, reportLabel, writeLabels };
