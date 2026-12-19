// Google Sheets「会員データ」シートへの共通アクセス（CommonJS）
const { GoogleSpreadsheet } = require('google-spreadsheet');
const { JWT } = require('google-auth-library');
const { normalizeLang } = require('./_terms');
const sheetBlob = require('./_sheet-blob');
const saleLabels = require('./_sale-labels');
const notifySaleLazy = (...a) => require('./_owner-mail').notifySale(...a);

const SHEET_TITLE = process.env.GOOGLE_SHEETS_MEMBER_TAB || '会員データ';

// 直近の getMemberSheet() が失敗した理由。切り分け用に API 応答へ載せる。
let lastSheetIssue = 'none';
function getLastSheetIssue() {
  return lastSheetIssue;
}

// Vercel の環境変数に貼られた鍵は、囲みクォート付き・\n エスケープ・base64 のいずれもあり得る
function normalizePrivateKey(raw) {
  let key = String(raw).trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  if (!key.includes('BEGIN')) {
    try {
      const decoded = Buffer.from(key, 'base64').toString('utf8');
      if (decoded.includes('BEGIN')) key = decoded;
    } catch (err) {
      // base64 ではない
    }
  }
  key = key.replace(/\\n/g, '\n');

  // 改行が空白に潰れて貼られていても復元できるよう、PEM を組み立て直す
  const pem = key.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  if (pem) {
    const body = pem[2].replace(/\s+/g, '');
    const wrapped = body.match(/.{1,64}/g) || [];
    key = `-----BEGIN ${pem[1]}-----\n${wrapped.join('\n')}\n-----END ${pem[1]}-----\n`;
  }
  return key;
}

async function findSheetWithMemberHeaders(sheets) {
  for (const s of sheets) {
    try {
      await s.loadHeaderRow();
      const headers = s.headerValues || [];
      if (headers.includes('email') && headers.includes('status')) return s;
    } catch (err) {
      // ヘッダー行が空のシートは対象外
    }
  }
  return null;
}

// 同じシートの複数行を 1 回の API 呼び出しで保存する（row.save() と同じ書き方）。
// 同じメールの行が重複していても、行数ぶん往復して実行時間の上限に触れないようにする。
async function saveRows(rows) {
  if (!rows.length) return;
  const sheet = rows[0]._worksheet;
  await sheet._spreadsheet.sheetsApi.request({
    method: 'post',
    url: '/values:batchUpdate',
    data: {
      valueInputOption: 'USER_ENTERED',
      data: rows.map((row) => ({ range: row.a1Range, majorDimension: 'ROWS', values: [row._rawData] }))
    }
  });
}

let cachedAuth = null;
let cachedAuthKey = '';
const SHEET_CACHE_TTL_MS = 5 * 60 * 1000;
let memberSheetCache = { at: 0, sheetId: '', sheet: null };

function getJwtAuth(clientEmail, privateKey) {
  const key = `${clientEmail}:${privateKey.length}:${privateKey.slice(0, 32)}:${privateKey.slice(-32)}`;
  if (cachedAuth && cachedAuthKey === key) return cachedAuth;
  cachedAuth = new JWT({
    email: clientEmail,
    key: normalizePrivateKey(privateKey),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  cachedAuthKey = key;
  return cachedAuth;
}

async function getSpreadsheet() {
  const sheetId = process.env.GOOGLE_SHEETS_ID;
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY;

  lastSheetIssue = 'none';

  const missing = [];
  if (!sheetId) missing.push('GOOGLE_SHEETS_ID');
  if (!clientEmail) missing.push('GOOGLE_SERVICE_ACCOUNT_EMAIL');
  if (!privateKey) missing.push('GOOGLE_PRIVATE_KEY');
  if (missing.length) {
    lastSheetIssue = `env_missing:${missing.join(',')}`;
    console.warn(`Google credentials missing: ${missing.join(', ')}`);
    return null;
  }

  const auth = getJwtAuth(clientEmail, privateKey);

  const doc = new GoogleSpreadsheet(sheetId, auth);
  try {
    await doc.loadInfo();
  } catch (err) {
    const status = err?.response?.status;
    const code = String(err?.message || 'unknown')
      .replace(/[^a-zA-Z0-9 _:.-]/g, '')
      .slice(0, 60);
    lastSheetIssue = status ? `load_info_${status}` : `load_info_error:${code}`;
    console.error(`Google Sheets loadInfo failed (${lastSheetIssue}):`, err?.message);
    return null;
  }
  return doc;
}

async function getMemberSheet() {
  const sheetId = process.env.GOOGLE_SHEETS_ID || '';
  if (memberSheetCache.sheet && memberSheetCache.sheetId === sheetId && Date.now() - memberSheetCache.at < SHEET_CACHE_TTL_MS) {
    lastSheetIssue = 'none';
    return memberSheetCache.sheet;
  }
  const doc = await getSpreadsheet();
  if (!doc) return null;

  const wanted = SHEET_TITLE.trim().toLowerCase();
  const sheets = doc.sheetsByIndex;
  const sheet =
    doc.sheetsByTitle[SHEET_TITLE] ||
    sheets.find(s => String(s.title || '').trim().toLowerCase() === wanted) ||
    // タブ名が違っていても、email/status 列を持つシートなら会員データとみなす
    (await findSheetWithMemberHeaders(sheets)) ||
    null;

  if (!sheet) {
    lastSheetIssue = 'tab_not_found';
    console.warn(
      `'${SHEET_TITLE}' sheet not found. Available tabs: ${sheets.map(s => s.title).join(', ')}`
    );
    return null;
  }
  memberSheetCache = { at: Date.now(), sheetId, sheet };
  return sheet;
}

// 決済完了時などにステータスのみを更新する。行が無ければ最小限の行を作成する。
async function setMemberStatus(email, status) {
  if (!email) return false;
  const sheet = await getMemberSheet();
  if (!sheet) return false;
  if (status === 'paid') await ensureColumns(sheet, ['paid_at']);

  const normalized = String(email).trim().toLowerCase();
  const rows = await sheet.getRows();
  const row = rows.find(r => String(r.get('email') || '').trim().toLowerCase() === normalized);
  const nowStr = new Date().toISOString();
  const isNewPaid = status === 'paid' && !(row && row.get('status') === 'paid');

  if (row) {
    row.set('status', status);
    if (status === 'paid') row.set('paid_at', nowStr);
    row.set('updated_at', nowStr);
    await row.save();
  } else {
    await sheet.addRow({
      email: email,
      status: status,
      auth_provider: 'gumroad',
      ...(status === 'paid' ? { paid_at: nowStr } : {}),
      created_at: nowStr,
      updated_at: nowStr,
      language: 'ja'
    });
  }
  if (isNewPaid) await notifySaleLazy('プレミアム会員の新規登録（Gumroad）', [`email: ${normalized}`]);
  return true;
}

// サブスク解約時に有料権限を外す。買い切り（pdf_purchased）は購入済みの権利なので残す。
async function downgradeMember({ email }) {
  const sheet = await getMemberSheet();
  if (!sheet) return { updated: false, reason: 'sheet_unavailable' };

  const normalizedEmail = normalizeEmail(email);
  const rows = await sheet.getRows();
  const row = normalizedEmail
    ? rows.find(r => normalizeEmail(r.get('email')) === normalizedEmail)
    : null;

  if (!row) return { updated: false, reason: 'member_not_found' };
  if (String(row.get('status') || '').trim().toLowerCase() !== 'paid') {
    return { updated: true, reason: 'already_free' };
  }

  row.set('status', 'free');
  row.set('updated_at', new Date().toISOString());
  await row.save();
  return { updated: true, reason: 'downgraded' };
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

async function findMemberRow(email) {
  const sheet = await getMemberSheet();
  if (!sheet) return null;
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const rows = await sheet.getRows();
  const matched = rows.filter(r => normalizeEmail(r.get('email')) === normalized);
  return matched.find(r => String(r.get('status') || '').trim().toLowerCase() === 'paid') || matched[0] || null;
}

function colToA1(index) {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function escapeSheetTitle(title) {
  return `'${String(title || '').replace(/'/g, "''")}'`;
}

// email と status の 2 列だけを取得して該当行番号を特定し、その 1 行だけを読み込む。
// 全会員分の last_reading 巨大 JSON を毎回転送する負荷を避ける。
async function findMemberRowData(email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const sheet = await getMemberSheet();
  if (!sheet) return null;

  try {
    if (!sheet.headerValues || !sheet.headerValues.length) await sheet.loadHeaderRow();
    const headers = sheet.headerValues || [];
    const emailIdx = headers.indexOf('email');
    const statusIdx = headers.indexOf('status');
    if (emailIdx >= 0 && statusIdx >= 0) {
      const tab = escapeSheetTitle(sheet.title);
      const emailColA1 = colToA1(emailIdx);
      const statusColA1 = colToA1(statusIdx);
      const qs = new URLSearchParams();
      qs.append('ranges', `${tab}!${emailColA1}2:${emailColA1}`);
      qs.append('ranges', `${tab}!${statusColA1}2:${statusColA1}`);
      qs.append('majorDimension', 'COLUMNS');
      const colRes = await sheet._spreadsheet.sheetsApi.request({
        method: 'get',
        url: `/values:batchGet?${qs.toString()}`
      });
      const vrs = (colRes && colRes.data && colRes.data.valueRanges) || [];
      const emails = (vrs[0] && vrs[0].values && vrs[0].values[0]) || [];
      const statuses = (vrs[1] && vrs[1].values && vrs[1].values[0]) || [];
      let matchedRowNum = null;
      for (let i = 0; i < emails.length; i += 1) {
        if (normalizeEmail(emails[i]) !== normalized) continue;
        const rowNum = i + 2;
        if (String(statuses[i] || '').trim().toLowerCase() === 'paid') {
          matchedRowNum = rowNum;
          break;
        }
        if (matchedRowNum === null) matchedRowNum = rowNum;
      }
      if (matchedRowNum === null) return { found: false, rowNumber: null, data: null, sheet, headers };

      const lastCol = colToA1(Math.max(headers.length - 1, 0));
      const rowRange = encodeURIComponent(`${tab}!A${matchedRowNum}:${lastCol}${matchedRowNum}`);
      const rowRes = await sheet._spreadsheet.sheetsApi.request({
        method: 'get',
        url: `/values/${rowRange}`
      });
      const vals = (rowRes && rowRes.data && rowRes.data.values && rowRes.data.values[0]) || [];
      const data = {};
      for (let c = 0; c < headers.length; c += 1) {
        data[headers[c]] = vals[c] !== undefined ? vals[c] : '';
      }
      return { found: true, rowNumber: matchedRowNum, data, sheet, headers };
    }
  } catch (err) {
    console.warn('Fast member lookup failed, falling back to getRows:', err?.message);
    memberSheetCache.at = 0;
  }

  const rows = await sheet.getRows();
  const matched = rows.filter(r => normalizeEmail(r.get('email')) === normalized);
  const row = matched.find(r => String(r.get('status') || '').trim().toLowerCase() === 'paid') || matched[0] || null;
  if (!row) return { found: false, rowNumber: null, data: null, sheet, headers: sheet.headerValues || [] };
  const headers = sheet.headerValues || [];
  const data = {};
  for (const h of headers) data[h] = row.get(h) || '';
  return { found: true, rowNumber: row.rowNumber || null, data, sheet, headers };
}

// 特定済みの行番号に対して指定列だけ直接書き込む（全行再読込を省く）
async function updateMemberRowFields(sheet, headers, rowNumber, updates) {
  if (!sheet || !rowNumber || !headers || !headers.length) return false;
  const tab = escapeSheetTitle(sheet.title);
  const data = [];
  for (const [col, value] of Object.entries(updates)) {
    const idx = headers.indexOf(col);
    if (idx < 0) continue;
    const colA1 = colToA1(idx);
    data.push({ range: `${tab}!${colA1}${rowNumber}`, majorDimension: 'ROWS', values: [[value === undefined || value === null ? '' : value]] });
  }
  if (!data.length) return false;
  await sheet._spreadsheet.sheetsApi.request({
    method: 'post',
    url: '/values:batchUpdate',
    data: { valueInputOption: 'USER_ENTERED', data }
  });
  return true;
}

// 会員行の生データ（PDF購入フラグ・購読状態・お知らせ同意の判定に使う）
async function getMemberRecord(email) {
  const result = await findMemberRowData(email);
  if (!result || !result.found || !result.data) return null;
  const d = result.data;
  return {
    email: d.email || '',
    status: String(d.status || 'free').trim().toLowerCase(),
    dob: d.dob || '',
    tob: d.tob || '',
    city: d.city || '',
    language: d.language || 'ja',
    pdfPurchased: String(d.pdf_purchased || '').trim().toLowerCase() === 'true',
    pdfPurchasedAt: d.pdf_purchased_at || '',
    billing: String(d.billing || '').trim().toLowerCase(),
    komojuCustomerId: d.komoju_customer_id || '',
    komojuSubscriptionId: d.komoju_subscription_id || '',
    playPurchaseToken: d.play_purchase_token || '',
    playRenewing: String(d.play_renewing || '').trim().toLowerCase() === 'true',
    paidUntil: d.paid_until || '',
    newsletterOptIn: String(d.newsletter_opt_in || '').trim().toLowerCase() === 'yes'
  };
}

const PLAY_COLUMNS = ['billing', 'play_purchase_token', 'play_renewing', 'paid_until', 'paid_at', 'play_test'];
const PLAY_PENDING_COLUMNS = ['play_pending_token', 'play_pending_since', 'play_pending_attempts', 'play_pending_lang', 'play_pending_product'];

function isLaterTimestamp(next, prev) {
  const nextMs = Date.parse(next || '');
  if (!Number.isFinite(nextMs)) return false;
  const prevMs = Date.parse(prev || '');
  if (!Number.isFinite(prevMs)) return false;
  return nextMs > prevMs;
}

// Google Play の定期購入を会員行に紐づけ、有料化する。purchaseToken は RTDN（状態通知）から会員を逆引きする鍵。
// 既に同じ有効購入で変更が無い場合（マイページ閲覧時の再照会など）はシートを上書きしない。
async function setPlaySubscription(email, { purchaseToken, paidUntil, renewing, test, language }) {
  if (!email) return false;
  const sheet = await getMemberSheet();
  if (!sheet) return false;
  await ensureColumns(sheet, PLAY_COLUMNS);

  const nowStr = new Date().toISOString();
  const fields = {
    status: 'paid',
    billing: 'play',
    play_purchase_token: purchaseToken || '',
    play_renewing: renewing ? 'true' : 'false',
    paid_until: paidUntil || '',
    play_test: test ? 'true' : 'false',
    play_pending_token: '',
    play_pending_since: '',
    play_pending_attempts: '',
    play_pending_lang: ''
  };
  await ensureColumns(sheet, PLAY_PENDING_COLUMNS);
  const row = await findMemberRow(email);
  if (row) {
    const wasPaid = String(row.get('status') || '').trim().toLowerCase() === 'paid';
    const prevToken = String(row.get('play_purchase_token') || '').trim();
    const prevPaidUntil = String(row.get('paid_until') || '').trim();
    const isPayment = !wasPaid || (Boolean(purchaseToken) && prevToken !== purchaseToken) || isLaterTimestamp(paidUntil, prevPaidUntil);
    const hasDiff = Object.entries(fields).some(([k, v]) => String(row.get(k) || '') !== String(v));
    if (!isPayment && !hasDiff) return true;
    Object.entries(fields).forEach(([k, v]) => row.set(k, v));
    if (isPayment) row.set('paid_at', nowStr);
    row.set('updated_at', nowStr);
    await row.save();
  } else {
    await sheet.addRow({
      email: normalizeEmail(email),
      auth_provider: 'play',
      created_at: nowStr,
      paid_at: nowStr,
      updated_at: nowStr,
      language: language || 'ja',
      ...fields
    });
  }
  return true;
}

// 本人確認済みだが Google 側の一時的な失敗で検証できなかった Play 購入を保存し、cron で再試行する。
async function setPlayPending(email, { purchaseToken, language, product }) {
  if (!email || !purchaseToken) return false;
  const sheet = await getMemberSheet();
  if (!sheet) return false;
  await ensureColumns(sheet, [...PLAY_COLUMNS, ...PLAY_PENDING_COLUMNS]);
  const nowStr = new Date().toISOString();
  const row = await findMemberRow(email);
  if (!row) {
    await sheet.addRow({
      email: normalizeEmail(email),
      status: 'free',
      auth_provider: 'play',
      created_at: nowStr,
      updated_at: nowStr,
      language: language || 'ja',
      play_pending_token: purchaseToken,
      play_pending_since: nowStr,
      play_pending_attempts: '0',
      play_pending_lang: language || 'ja',
      play_pending_product: product || 'premium'
    });
    return true;
  }
  if (String(row.get('play_pending_token') || '') === purchaseToken) return true;
  row.set('play_pending_token', purchaseToken);
  row.set('play_pending_since', nowStr);
  row.set('play_pending_attempts', '0');
  row.set('play_pending_lang', language || row.get('language') || 'ja');
  row.set('play_pending_product', product || 'premium');
  await row.save();
  return true;
}

async function listPlayPending() {
  const sheet = await getMemberSheet();
  if (!sheet) return [];
  await sheet.loadHeaderRow().catch(() => null);
  if (!(sheet.headerValues || []).includes('play_pending_token')) return [];
  const rows = await sheet.getRows();
  return rows
    .filter(r => String(r.get('play_pending_token') || '').trim())
    .map(r => ({
      email: normalizeEmail(r.get('email')),
      token: String(r.get('play_pending_token')).trim(),
      since: r.get('play_pending_since') || '',
      attempts: parseInt(r.get('play_pending_attempts') || '0', 10) || 0,
      lang: r.get('play_pending_lang') || r.get('language') || 'ja',
      product: r.get('play_pending_product') || 'premium'
    }));
}

// Play で紐づいた会員（毎日の状態照会用）。同じ購入を複数のメールで紐づけた場合も全員を返す。
async function listPlayMembers() {
  const sheet = await getMemberSheet();
  if (!sheet) return [];
  await sheet.loadHeaderRow().catch(() => null);
  if (!(sheet.headerValues || []).includes('play_purchase_token')) return [];
  const rows = await sheet.getRows();
  const out = [];
  for (const r of rows) {
    const token = String(r.get('play_purchase_token') || '').trim();
    if (!token) continue;
    if (String(r.get('billing') || '').trim().toLowerCase() !== 'play') continue;
    out.push({
      email: normalizeEmail(r.get('email')),
      token,
      status: String(r.get('status') || '').trim().toLowerCase(),
      renewing: String(r.get('play_renewing') || '').trim().toLowerCase() === 'true',
      paidUntil: r.get('paid_until') || '',
      test: String(r.get('play_test') || '').trim().toLowerCase() === 'true'
    });
  }
  return out;
}

// Play で買った生涯鑑定書のうち、払い戻された購入トークンに当たる会員の閲覧権を外す。
async function revokePdfByPlayTokens(tokens) {
  const set = new Set((tokens || []).map(t => String(t || '').trim()).filter(Boolean));
  if (!set.size) return [];
  const sheet = await getMemberSheet();
  if (!sheet) return [];
  await sheet.loadHeaderRow().catch(() => null);
  if (!(sheet.headerValues || []).includes('pdf_play_token')) return [];
  const rows = await sheet.getRows();
  const revoked = [];
  for (const r of rows) {
    if (!set.has(String(r.get('pdf_play_token') || '').trim())) continue;
    if (String(r.get('pdf_purchased') || '').trim().toLowerCase() !== 'true') continue;
    r.set('pdf_purchased', 'false');
    r.set('updated_at', new Date().toISOString());
    await r.save();
    revoked.push(normalizeEmail(r.get('email')));
  }
  return revoked;
}

async function bumpPlayPending(email, attempts) {
  const row = await findMemberRow(email);
  if (!row) return false;
  row.set('play_pending_attempts', String(attempts));
  await row.save();
  return true;
}

async function clearPlayPending(email) {
  const row = await findMemberRow(email);
  if (!row || !String(row.get('play_pending_token') || '')) return false;
  PLAY_PENDING_COLUMNS.forEach(k => row.set(k, ''));
  await row.save();
  return true;
}

// RTDN の purchaseToken から会員行を探す（同じトークンは同じ定期購入を指す）。
async function findMemberByPlayToken(purchaseToken) {
  const token = String(purchaseToken || '').trim();
  if (!token) return null;
  const sheet = await getMemberSheet();
  if (!sheet) return null;
  await ensureColumns(sheet, PLAY_COLUMNS);
  const rows = await sheet.getRows();
  const row = rows.find(r => String(r.get('play_purchase_token') || '').trim() === token);
  return row ? normalizeEmail(row.get('email')) : null;
}

// Play 定期購入の状態変化（更新・解約予約・失効）を反映する。entitled=false なら無料へ戻す。
// paid_at は新規有料化・月次更新（paid_until の延長）時のみ更新し、解約予約等では動かさない。
async function updatePlaySubscription(email, { entitled, renewing, paidUntil, purchaseToken, test }) {
  const row = await findMemberRow(email);
  if (!row) return false;
  const sheet = await getMemberSheet();
  await ensureColumns(sheet, PLAY_COLUMNS);
  const wasPaid = String(row.get('status') || '').trim().toLowerCase() === 'paid';
  const prevToken = String(row.get('play_purchase_token') || '').trim();
  const prevPaidUntil = String(row.get('paid_until') || '').trim();
  const isPayment = entitled === true && (!wasPaid || (Boolean(purchaseToken) && prevToken !== purchaseToken) || isLaterTimestamp(paidUntil, prevPaidUntil));
  const nowStr = new Date().toISOString();
  row.set('billing', 'play');
  if (purchaseToken !== undefined) row.set('play_purchase_token', purchaseToken || '');
  if (renewing !== undefined) row.set('play_renewing', renewing ? 'true' : 'false');
  if (paidUntil !== undefined) row.set('paid_until', paidUntil || '');
  if (entitled !== undefined) row.set('status', entitled ? 'paid' : 'free');
  if (test !== undefined) row.set('play_test', test ? 'true' : 'false');
  if (isPayment) row.set('paid_at', nowStr);
  row.set('updated_at', nowStr);
  await row.save();
  return true;
}

const KOMOJU_COLUMNS = ['billing', 'komoju_customer_id', 'komoju_subscription_id', 'paid_until', 'paid_at'];

// KOMOJU の定期課金を会員行に紐づけ、有料化する。paid_until は次回請求日（解約後の利用期限）。
async function setKomojuSubscription(email, { customerId, subscriptionId, paidUntil, language, renewed } = {}) {
  if (!email) return false;
  const sheet = await getMemberSheet();
  if (!sheet) return false;
  await ensureColumns(sheet, KOMOJU_COLUMNS);

  const nowStr = new Date().toISOString();
  const fields = {
    status: 'paid',
    billing: 'komoju',
    komoju_customer_id: customerId || '',
    komoju_subscription_id: subscriptionId || '',
    paid_until: paidUntil || '',
    updated_at: nowStr
  };
  const row = await findMemberRow(email);
  // 新しい定期課金（サブスク ID が変わった時）だけ通知する。毎月の更新（同じ ID）は通知しない
  const isNew = Boolean(subscriptionId) && !(row && String(row.get('komoju_subscription_id') || '') === String(subscriptionId));
  if (row) {
    const wasPaid = String(row.get('status') || '').trim().toLowerCase() === 'paid';
    const prevPaidUntil = String(row.get('paid_until') || '').trim();
    const isPayment = Boolean(renewed) || !wasPaid || isNew || isLaterTimestamp(paidUntil, prevPaidUntil);
    Object.entries(fields).forEach(([k, v]) => row.set(k, v));
    if (isPayment) row.set('paid_at', nowStr);
    await row.save();
  } else {
    await sheet.addRow({
      email: normalizeEmail(email),
      auth_provider: 'komoju',
      created_at: nowStr,
      paid_at: nowStr,
      language: language || 'ja',
      ...fields
    });
  }
  if (isNew) await notifySaleLazy('プレミアム会員の新規登録（KOMOJU）', [`email: ${normalizeEmail(email)}`, `paid_until: ${paidUntil || ''}`]);
  return true;
}

// KOMOJU 定期課金の状態変化（更新・解約予約・失敗）を反映する。
async function updateKomojuSubscription(email, { status, paidUntil, subscriptionId }) {
  const row = await findMemberRow(email);
  if (!row) return false;
  const sheet = await getMemberSheet();
  await ensureColumns(sheet, KOMOJU_COLUMNS);
  if (status) row.set('status', status);
  if (paidUntil !== undefined) row.set('paid_until', paidUntil || '');
  if (subscriptionId !== undefined) row.set('komoju_subscription_id', subscriptionId || '');
  row.set('billing', 'komoju');
  row.set('updated_at', new Date().toISOString());
  await row.save();
  return true;
}

// 解約済み（KOMOJU: subscription_id 空 / Play: play_renewing=false）で paid_until を過ぎた会員を無料へ戻す。
async function expireKomojuMembers(now = new Date()) {
  const sheet = await getMemberSheet();
  if (!sheet) return [];
  await ensureColumns(sheet, [...KOMOJU_COLUMNS, ...PLAY_COLUMNS.filter(c => !KOMOJU_COLUMNS.includes(c))]);
  const rows = await sheet.getRows();
  const expired = [];
  for (const row of rows) {
    const billing = String(row.get('billing') || '').trim().toLowerCase();
    if (billing !== 'komoju' && billing !== 'play') continue;
    if (String(row.get('status') || '').trim().toLowerCase() !== 'paid') continue;
    if (billing === 'komoju' && String(row.get('komoju_subscription_id') || '').trim()) continue;
    if (billing === 'play' && String(row.get('play_renewing') || '').trim().toLowerCase() === 'true') continue;
    const until = Date.parse(row.get('paid_until') || '');
    if (!Number.isFinite(until) || until > now.getTime()) continue;
    row.set('status', 'free');
    row.set('updated_at', now.toISOString());
    await row.save();
    expired.push(normalizeEmail(row.get('email')));
  }
  return expired;
}

// PDF購入用の列が無いシートでも動くよう、必要なヘッダーを足しておく
async function ensureColumns(sheet, columns) {
  await sheet.loadHeaderRow().catch(() => null);
  const headers = sheet.headerValues || [];
  const missing = columns.filter(c => !headers.includes(c));
  if (!missing.length) return;
  // シートの列数が足りないと setHeaderRow が失敗する（Sheet is not large enough）ので先に広げる
  const need = headers.length + missing.length;
  if (sheet.columnCount < need) await sheet.resize({ rowCount: sheet.rowCount, columnCount: need });
  await sheet.setHeaderRow([...headers, ...missing]);
}

// 買い切り（完全鑑定書）の返金・チャージバック時に閲覧権を外す。
async function revokePdfPurchase(email) {
  if (!email) return false;
  const sheet = await getMemberSheet();
  if (!sheet) return false;

  const row = await findMemberRow(email);
  if (!row) return true;

  row.set('pdf_purchased', 'false');
  row.set('updated_at', new Date().toISOString());
  await row.save();
  return true;
}

// 買い切り決済の完了を記録する。会員行が無ければ最小限の行を作る。
async function setPdfPurchased(email, { playToken, playTest, provider } = {}) {
  if (!email) return false;
  const sheet = await getMemberSheet();
  if (!sheet) return false;
  await ensureColumns(sheet, ['pdf_purchased', 'pdf_purchased_at', ...(playToken ? ['pdf_play_token', 'pdf_play_test'] : [])]);

  const nowStr = new Date().toISOString();
  const row = await findMemberRow(email);
  // 初めて購入済みになった時だけ通知する（return と Webhook の二重呼び出し、Play は _play-link が通知済み）
  const isNew = !(row && String(row.get('pdf_purchased') || '').trim().toLowerCase() === 'true');
  if (row) {
    const hasPurchasedAt = Boolean(String(row.get('pdf_purchased_at') || '').trim());
    const nextPlayTest = playTest ? 'true' : 'false';
    const tokenChanged = Boolean(playToken) && (
      String(row.get('pdf_play_token') || '') !== String(playToken) ||
      String(row.get('pdf_play_test') || '') !== nextPlayTest
    );
    if (!isNew && hasPurchasedAt && !tokenChanged) return true;
    row.set('pdf_purchased', 'true');
    if (isNew || !hasPurchasedAt) row.set('pdf_purchased_at', nowStr);
    if (playToken) {
      row.set('pdf_play_token', playToken);
      row.set('pdf_play_test', nextPlayTest);
    }
    row.set('updated_at', nowStr);
    await row.save();
  } else {
    await sheet.addRow({
      email: email,
      status: 'free',
      auth_provider: 'gumroad',
      pdf_purchased: 'true',
      pdf_purchased_at: nowStr,
      ...(playToken ? { pdf_play_token: playToken, pdf_play_test: playTest ? 'true' : 'false' } : {}),
      created_at: nowStr,
      updated_at: nowStr,
      language: 'ja'
    });
  }
  if (isNew && !playToken) await notifySaleLazy('生涯完全鑑定書の購入', [`email: ${normalizeEmail(email)}`, `via: ${provider || ''}`]);
  return true;
}

// 鑑定書は1セルに収まらないため、専用タブに章ごとの列で保存する。
const REPORT_SHEET_TITLE = process.env.GOOGLE_SHEETS_REPORT_TAB || 'PDF鑑定書';
const CHUNKS_PER_FIELD = 2;
const REPORT_FIELDS = [
  'astro', 'summary', 'ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6',
  'ch7', 'ch8', 'ch9', 'ch10', 'ch11', 'ch12'
];

// language 列が空の行は、多言語化前に保存された日本語の鑑定書
function rowLang(row) {
  return normalizeLang(row.get('language') || 'ja');
}

function reportHeaders() {
  const headers = ['email', 'language', 'updated_at'];
  for (const field of REPORT_FIELDS) {
    for (let i = 1; i <= CHUNKS_PER_FIELD; i += 1) headers.push(`${field}_${i}`);
  }
  return headers;
}

async function getReportSheet() {
  const doc = await getSpreadsheet();
  if (!doc) return null;
  const existing = doc.sheetsByTitle[REPORT_SHEET_TITLE];
  if (existing) {
    await existing.loadHeaderRow().catch(() => null);
    const headers = existing.headerValues || [];
    const missing = reportHeaders().filter(h => !headers.includes(h));
    if (missing.length) {
      const next = [...headers, ...missing];
      if ((existing.columnCount || 0) < next.length) await existing.resize({ rowCount: existing.rowCount, columnCount: next.length });
      await existing.setHeaderRow(next);
    }
    return existing;
  }
  const headerValues = reportHeaders();
  return doc.addSheet({
    title: REPORT_SHEET_TITLE,
    headerValues,
    gridProperties: { rowCount: 1000, columnCount: headerValues.length }
  });
}

// 本文は Blob に置き、シートには参照だけを残す（長文セルでファイルが重くならないように）。
// 旧形式（本文を _1/_2 に分割して直接保存）もそのまま読める。
async function writeChunks(target, field, value) {
  const text = value == null ? '' : String(value);
  target[`${field}_1`] = await sheetBlob.externalize(text, 'sheets/pdf-report');
  for (let i = 2; i <= CHUNKS_PER_FIELD; i += 1) target[`${field}_${i}`] = '';
}

function rawChunks(row, field) {
  let text = '';
  for (let i = 1; i <= CHUNKS_PER_FIELD; i += 1) text += row.get(`${field}_${i}`) || '';
  return text;
}

function readChunks(row, field) {
  return sheetBlob.resolve(rawChunks(row, field));
}

// 保存済みの鑑定書を取得する（再訪時に再生成しないため）。鑑定書はメール×言語で 1 行。
async function getPdfReport(email, language) {
  const sheet = await getReportSheet();
  if (!sheet) return null;
  const normalized = normalizeEmail(email);
  const lang = normalizeLang(language);
  const rows = await sheet.getRows();
  const row = rows.find(r => normalizeEmail(r.get('email')) === normalized && rowLang(r) === lang);
  if (!row) return null;

  const report = { language: lang, updated_at: row.get('updated_at') || '' };
  const texts = await Promise.all(REPORT_FIELDS.map(field => readChunks(row, field)));
  REPORT_FIELDS.forEach((field, i) => {
    const text = texts[i];
    if (!text) return;
    try {
      report[field] = JSON.parse(text);
    } catch (err) {
      console.warn(`Stored report field ${field} is not valid JSON, ignoring.`);
    }
  });
  return report;
}

// 章単位で追記保存する。既存の章は保持し、渡された章だけ更新する。
async function savePdfReport(email, language, partial) {
  const sheet = await getReportSheet();
  if (!sheet) return false;
  const normalized = normalizeEmail(email);
  const lang = normalizeLang(language);
  const rows = await sheet.getRows();
  const row = rows.find(r => normalizeEmail(r.get('email')) === normalized && rowLang(r) === lang);
  const nowStr = new Date().toISOString();

  if (row) {
    const chunks = {};
    await Promise.all(REPORT_FIELDS.filter(field => field in partial)
      .map(field => writeChunks(chunks, field, JSON.stringify(partial[field]))));
    const before = Object.keys(chunks).map(key => row.get(key) || '');
    row.set('language', lang);
    row.set('updated_at', nowStr);
    for (const [key, value] of Object.entries(chunks)) row.set(key, value);
    await row.save();
    await sheetBlob.deleteReplaced(before, Object.values(chunks));
    return true;
  }

  const payload = { email: email, language: lang, updated_at: nowStr };
  await Promise.all(REPORT_FIELDS.map(field => writeChunks(payload, field, field in partial ? JSON.stringify(partial[field]) : '')));
  await sheet.addRow(payload);
  return true;
}

// 既存行の長文セルを Blob に移す。冪等で、1 回あたり maxRows 行まで（Cron ごとに少しずつ進む）。
async function externalizePdfReports({ maxRows = 20 } = {}) {
  const sheet = await getReportSheet();
  if (!sheet) return 0;
  const rows = await sheet.getRows();
  let moved = 0;
  for (const row of rows) {
    if (moved >= maxRows) break;
    const long = REPORT_FIELDS.filter(field => {
      const text = rawChunks(row, field);
      return text.length > sheetBlob.MAX_INLINE_CHARS && !sheetBlob.isRef(text);
    });
    if (!long.length) continue;
    for (const field of long) {
      const chunks = {};
      await writeChunks(chunks, field, rawChunks(row, field));
      for (const [key, value] of Object.entries(chunks)) row.set(key, value);
    }
    await row.save();
    moved += 1;
  }
  return moved;
}

// 会員データと PDF鑑定書の「区分」列を埋める（購入・お試し・テストの見分け用）。
async function labelMemberAndReportSales() {
  const members = await getMemberSheet();
  if (!members) return { members: 0, reports: 0 };
  await ensureColumns(members, [saleLabels.LABEL_COLUMN]);
  const memberRows = await members.getRows();
  const purchased = new Set(memberRows
    .filter(r => String(r.get('pdf_purchased') || '').trim().toLowerCase() === 'true')
    .map(r => normalizeEmail(r.get('email'))));
  const labeledMembers = await saleLabels.writeLabels(members, memberRows, r => saleLabels.memberLabel({
    email: r.get('email'), status: r.get('status'), pdf_purchased: r.get('pdf_purchased'),
    billing: r.get('billing'), play_test: r.get('play_test'), pdf_play_test: r.get('pdf_play_test')
  }));

  const reports = await getReportSheet();
  if (!reports) return { members: labeledMembers, reports: 0 };
  await ensureColumns(reports, [saleLabels.LABEL_COLUMN]);
  const reportRows = await reports.getRows();
  const labeledReports = await saleLabels.writeLabels(reports, reportRows, r => saleLabels.reportLabel(
    { email: r.get('email'), hasChapters: Boolean(rawChunks(r, 'ch1')) },
    purchased.has(normalizeEmail(r.get('email')))
  ));
  return { members: labeledMembers, reports: labeledReports };
}

// 完全鑑定書の無料プレビュー（要約章）の受付記録。1件 1 行、追記のみ（行の書き換え・途中削除はしない）。
const PREVIEW_SHEET_TITLE = process.env.GOOGLE_SHEETS_PREVIEW_TAB || 'PDFプレビュー';
const PREVIEW_HEADERS = ['date_jst', 'email', 'created_at'];
const PREVIEW_KEEP_DAYS = 7;
const jstDate = (ms = Date.now()) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);

// 年間運勢・仕事・カルマ・相性の無料プレビュー。受付の記録と、生成した見取り図（購入時に鑑定書へ引き継ぐ）を同じ行に置く。
const REPORT_PREVIEW_SHEET_TITLE = process.env.GOOGLE_SHEETS_REPORT_PREVIEW_TAB || 'レポートプレビュー';
const REPORT_PREVIEW_HEADERS = ['date_jst', 'email', 'created_at', 'key', 'product', 'astro', 'summary'];
const REPORT_PREVIEW_KEEP_DAYS = 40;

async function getPreviewSheet(title = PREVIEW_SHEET_TITLE, headers = PREVIEW_HEADERS) {
  const doc = await getSpreadsheet();
  if (!doc) return null;
  const existing = doc.sheetsByTitle[title];
  if (existing) {
    await existing.loadHeaderRow().catch(() => null);
    return existing;
  }
  return doc.addSheet({ title, headerValues: headers, gridProperties: { rowCount: 1000, columnCount: headers.length } });
}
const getReportPreviewSheet = () => getPreviewSheet(REPORT_PREVIEW_SHEET_TITLE, REPORT_PREVIEW_HEADERS);

function countPreviews(rows, today, email) {
  const todays = rows.filter(r => r.get('date_jst') === today);
  return { total: todays.length, byEmail: todays.filter(r => normalizeEmail(r.get('email')) === email).length };
}

// 1日の総数とメールごとの数の上限内なら 1 行確保する。同時に申し込まれても上限を超えないよう、
// 追記した後に自分の行より前の件数で数え直し、超えていたら受け付けない（確保した行も 1 件として残る）。
async function reservePdfPreview(email, { dailyLimit, perEmailLimit, sheet: target = null, fields = {} }) {
  const sheet = target || await getPreviewSheet();
  if (!sheet) return { ok: false, reason: 'sheet_unavailable' };
  const today = jstDate();
  const normalized = normalizeEmail(email);
  const over = ({ total, byEmail }) => (total > dailyLimit ? 'daily_limit' : byEmail > perEmailLimit ? 'email_limit' : null);
  const before = countPreviews(await sheet.getRows(), today, normalized);
  const early = over({ total: before.total + 1, byEmail: before.byEmail + 1 });
  if (early) return { ok: false, reason: early };
  const added = await sheet.addRow({ date_jst: today, email: normalized, created_at: new Date().toISOString(), ...fields });
  const upTo = (await sheet.getRows()).filter(r => r.rowNumber <= added.rowNumber);
  const late = over(countPreviews(upTo, today, normalized));
  return late ? { ok: false, reason: late } : { ok: true, row: added };
}

async function reserveReportPreview(email, key, product, limits) {
  const sheet = await getReportPreviewSheet();
  if (!sheet) return { ok: false, reason: 'sheet_unavailable' };
  return reservePdfPreview(email, { ...limits, sheet, fields: { key, product } });
}

async function saveReportPreview(row, { astro, summary }) {
  const path = `sheets/report-preview/${row.get('key')}`;
  row.set('astro', await sheetBlob.externalize(JSON.stringify(astro), path));
  row.set('summary', await sheetBlob.externalize(JSON.stringify(summary), path));
  await row.save();
}

// key が同じで見取り図まで保存された最新の行。{ astro, summary, createdAt } か null。
async function getReportPreview(key) {
  const sheet = await getReportPreviewSheet();
  if (!sheet) return null;
  const row = (await sheet.getRows()).filter((r) => r.get('key') === key && r.get('summary')).pop();
  if (!row) return null;
  const parse = async (field) => JSON.parse(await sheetBlob.resolve(row.get(field)));
  return { astro: await parse('astro'), summary: await parse('summary'), createdAt: row.get('created_at') || '' };
}

// 古い受付記録を先頭からまとめて消す（Cron から 1 日 1 回）。行は日付順に追記されている。
async function prunePdfPreviews() {
  const pdf = await prunePreviewSheet(await getPreviewSheet(), PREVIEW_KEEP_DAYS);
  const report = await prunePreviewSheet(await getReportPreviewSheet(), REPORT_PREVIEW_KEEP_DAYS);
  return pdf + report;
}

async function prunePreviewSheet(sheet, keepDays) {
  if (!sheet) return 0;
  const cutoff = jstDate(Date.now() - keepDays * 86400 * 1000);
  const rows = await sheet.getRows();
  let count = 0;
  while (count < rows.length && String(rows[count].get('date_jst') || '') < cutoff) count += 1;
  if (!count) return 0;
  await sheet._makeSingleUpdateRequest('deleteDimension', {
    range: { sheetId: sheet.sheetId, dimension: 'ROWS', startIndex: 1, endIndex: 1 + count }
  });
  return count;
}

module.exports = {
  saveRows,
  reservePdfPreview,
  reserveReportPreview,
  saveReportPreview,
  getReportPreview,
  prunePdfPreviews,
  externalizePdfReports,
  labelMemberAndReportSales,
  getMemberSheet,
  findMemberRowData,
  updateMemberRowFields,
  setMemberStatus,
  downgradeMember,
  revokePdfPurchase,
  getLastSheetIssue,
  getMemberRecord,
  setKomojuSubscription,
  updateKomojuSubscription,
  expireKomojuMembers,
  setPlaySubscription,
  setPlayPending,
  listPlayPending,
  listPlayMembers,
  revokePdfByPlayTokens,
  bumpPlayPending,
  clearPlayPending,
  updatePlaySubscription,
  findMemberByPlayToken,
  isLaterTimestamp,
  setPdfPurchased,
  getPdfReport,
  savePdfReport,
  REPORT_FIELDS
};
