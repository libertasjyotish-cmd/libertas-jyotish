// 既存の業務タブ（会員データ・Etsy注文・レポートプレビュー・PDFプレビュー）を触らず、
// スプレッドシート先頭に閲覧専用のまとめタブ「利用・売上一覧」を自動生成・更新する。
const saleLabels = require('./_sale-labels');

const SUMMARY_TAB = process.env.GOOGLE_SHEETS_SUMMARY_TAB || '利用・売上一覧';
const MEMBER_TAB = process.env.GOOGLE_SHEETS_MEMBER_TAB || '会員データ';
const ORDER_TAB = process.env.GOOGLE_SHEETS_ETSY_ORDER_TAB || 'Etsy注文';
const REPORT_PREVIEW_TAB = process.env.GOOGLE_SHEETS_REPORT_PREVIEW_TAB || 'レポートプレビュー';
const PDF_PREVIEW_TAB = process.env.GOOGLE_SHEETS_PREVIEW_TAB || 'PDFプレビュー';

const SUMMARY_HEADERS = [
  '日時(JST)', '区分', '経路', 'メニュー', 'メール', '氏名', '生年月日', '出生地', '言語', '詳細'
];

const PRODUCT_NAMES = {
  karma: 'カルマとダルマ',
  yearly: '年間運勢',
  career: '仕事運・金運・天職',
  compat: '相性鑑定',
  palm: '手相×出生図',
  natal: '生涯総合鑑定書',
  pdf: '生涯総合鑑定書',
  lifetime: '生涯総合鑑定書',
  premium: 'プレミアム会員（月額）'
};

const TEST_DOMAINS = ['@example.com', '@test.com'];
const truthy = (v) => String(v || '').trim().toLowerCase() === 'true';

function isTestAccount(email, name) {
  const e = String(email || '').trim().toLowerCase();
  const n = String(name || '').trim();
  if (!e && !n) return true;
  if (saleLabels.isOwner(e, n)) return true;
  if (e && TEST_DOMAINS.some((d) => e.endsWith(d))) return true;
  return false;
}

function formatJst(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s} 00:00`;
  const ms = Date.parse(s);
  if (Number.isNaN(ms)) return s;
  const jst = new Date(ms + 9 * 3600 * 1000).toISOString();
  return `${jst.slice(0, 10)} ${jst.slice(11, 16)}`;
}

function productLabel(raw, fallback = '生涯総合鑑定書') {
  const key = String(raw || '').trim().toLowerCase();
  if (!key) return fallback;
  return PRODUCT_NAMES[key] || raw;
}

function orderProduct(order) {
  if (order.product) return productLabel(order.product);
  const p = String(order.personalization || '').trim();
  const m = p.match(/^web:([a-z0-9_-]+)/i);
  if (m) return productLabel(m[1]);
  return '生涯総合鑑定書';
}

function orderChannel(order) {
  const id = String(order.receipt_id || '');
  if (!id.startsWith('web-')) return 'Etsy';
  const tx = String(order.transaction_id || '').toLowerCase();
  const p = String(order.personalization || '').toLowerCase();
  if (tx.startsWith('play:') || p.endsWith(':play')) return 'Google Play';
  return '公式';
}

function memberChannel(member) {
  return String(member.billing || '').trim().toLowerCase() === 'play' ? 'Google Play' : '公式';
}

function buildSummaryRows({ members = [], orders = [], reportPreviews = [], pdfPreviews = [] }) {
  const out = [];
  const memberByEmail = new Map();

  for (const m of members) {
    const email = String(m.email || '').trim().toLowerCase();
    if (email) memberByEmail.set(email, m);
    if (isTestAccount(email)) continue;
    const label = saleLabels.memberLabel(m);
    if (label === 'テスト') continue;

    const dob = String(m.dob || '').trim();
    const place = String(m.city || '').trim();
    const lang = String(m.language || '').trim();
    const billing = String(m.billing || '').trim();
    const channel = memberChannel(m);
    let hasPaid = false;

    if (String(m.status || '').trim().toLowerCase() === 'paid') {
      const playTest = billing.toLowerCase() === 'play' && truthy(m.play_test);
      if (!playTest) {
        hasPaid = true;
        out.push([
          formatJst(m.paid_at || m.created_at || m.updated_at), '有料購入', channel, 'プレミアム会員（月額）',
          email, '', dob, place, lang, billing || 'paid'
        ]);
      }
    }
    if (truthy(m.pdf_purchased) && !truthy(m.pdf_play_test)) {
      hasPaid = true;
      out.push([
        formatJst(m.pdf_purchased_at || m.updated_at || m.created_at), '有料購入', channel, '生涯総合鑑定書',
        email, '', dob, place, lang, billing || 'pdf_purchased'
      ]);
    }
    if (!hasPaid) {
      out.push([
        formatJst(m.created_at || m.updated_at), '無料診断', '公式', '無料鑑定（今日の運勢・月星座）',
        email, '', dob, place, lang, ''
      ]);
    }
  }

  for (const o of orders) {
    const label = saleLabels.orderLabel(o);
    if (label === 'テスト') continue;
    const email = String(o.buyer_email || '').trim().toLowerCase();
    const name = String(o.buyer_name || '').trim();
    if (isTestAccount(email, name)) continue;

    const kind = label === '購入' ? '有料購入' : label;
    const detail = [o.receipt_id, o.status].filter(Boolean).join(' / ');
    out.push([
      formatJst(o.created_at || o.updated_at), kind, orderChannel(o), orderProduct(o),
      email, name, String(o.dob || '').trim(), String(o.place || '').trim(),
      String(o.language || '').trim(), detail
    ]);
  }

  for (const p of reportPreviews) {
    const email = String(p.email || '').trim().toLowerCase();
    if (isTestAccount(email)) continue;
    const m = memberByEmail.get(email) || {};
    out.push([
      formatJst(p.created_at || p.date_jst), '無料お試し', '公式', productLabel(p.product, '個別鑑定書'),
      email, '', String(m.dob || '').trim(), String(m.city || '').trim(),
      String(m.language || '').trim(), '無料プレビュー（1ページ目）'
    ]);
  }

  for (const p of pdfPreviews) {
    const email = String(p.email || '').trim().toLowerCase();
    if (isTestAccount(email)) continue;
    const m = memberByEmail.get(email) || {};
    out.push([
      formatJst(p.created_at || p.date_jst), '無料お試し', '公式', '生涯総合鑑定書',
      email, '', String(m.dob || '').trim(), String(m.city || '').trim(),
      String(m.language || '').trim(), '無料プレビュー（要約章）'
    ]);
  }

  out.sort((a, b) => String(b[0]).localeCompare(String(a[0])));
  return out;
}

function rowToObj(row, headers) {
  const obj = {};
  for (const h of headers) obj[h] = row.get(h) || '';
  return obj;
}

async function readTabObjects(doc, title, fields) {
  const sheet = doc.sheetsByTitle[title];
  if (!sheet) return [];
  await sheet.loadHeaderRow().catch(() => null);
  const rows = await sheet.getRows();
  return rows.map((r) => rowToObj(r, fields));
}

async function writeSummaryGrid(sheet, grid) {
  const targetRows = grid.length;
  const cols = SUMMARY_HEADERS.length;
  const currentRowCount = sheet.rowCount || 0;
  const currentColCount = sheet.columnCount || 0;
  if (currentRowCount < targetRows || currentColCount < cols) {
    await sheet.resize({
      rowCount: Math.max(currentRowCount, targetRows + 100),
      columnCount: Math.max(currentColCount, cols)
    });
  }
  const existingRows = Math.min(sheet.rowCount || targetRows, Math.max(targetRows, 1000));
  await sheet.loadCells({ startRowIndex: 0, endRowIndex: existingRows, startColumnIndex: 0, endColumnIndex: cols });

  let dirty = 0;
  for (let r = 0; r < existingRows; r += 1) {
    const wantedRow = r < targetRows ? grid[r] : null;
    for (let c = 0; c < cols; c += 1) {
      const cell = sheet.getCell(r, c);
      const nextVal = wantedRow ? String(wantedRow[c] ?? '') : '';
      const curVal = cell.value == null ? '' : String(cell.value);
      if (curVal !== nextVal) {
        cell.value = nextVal;
        dirty += 1;
      }
    }
  }
  if (!dirty) return { rows: targetRows - 1, written: 0 };
  await sheet.saveUpdatedCells();
  return { rows: targetRows - 1, written: dirty };
}

async function syncActivitySummary(doc) {
  const [members, orders, reportPreviews, pdfPreviews] = await Promise.all([
    readTabObjects(doc, MEMBER_TAB, ['email', 'status', 'dob', 'city', 'language', 'billing', 'created_at', 'updated_at', 'paid_at', 'pdf_purchased', 'pdf_purchased_at', 'play_test', 'pdf_play_test']),
    readTabObjects(doc, ORDER_TAB, ['receipt_id', 'transaction_id', 'buyer_email', 'buyer_name', 'personalization', 'product', 'dob', 'place', 'language', 'status', 'created_at', 'updated_at']),
    readTabObjects(doc, REPORT_PREVIEW_TAB, ['date_jst', 'email', 'created_at', 'product']),
    readTabObjects(doc, PDF_PREVIEW_TAB, ['date_jst', 'email', 'created_at'])
  ]);

  const rows = buildSummaryRows({ members, orders, reportPreviews, pdfPreviews });
  const grid = [SUMMARY_HEADERS, ...rows];

  let sheet = doc.sheetsByTitle[SUMMARY_TAB];
  if (!sheet) {
    sheet = await doc.addSheet({
      title: SUMMARY_TAB,
      index: 0,
      headerValues: SUMMARY_HEADERS,
      gridProperties: { rowCount: Math.max(1000, grid.length + 100), columnCount: SUMMARY_HEADERS.length, frozenRowCount: 1 }
    });
  }
  return writeSummaryGrid(sheet, grid);
}

module.exports = {
  SUMMARY_TAB,
  SUMMARY_HEADERS,
  isTestAccount,
  formatJst,
  buildSummaryRows,
  writeSummaryGrid,
  syncActivitySummary
};
