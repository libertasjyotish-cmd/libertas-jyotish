// Vercel Cron から呼ばれる Etsy 注文処理のエントリポイント（vercel.json の crons）。
// Vercel は CRON_SECRET を Authorization: Bearer で付けて呼ぶ。手動実行は ?key=<CRON_SECRET> でも可。
// ?retry=<receipt_id> を付けると、その注文を new に戻して（章・PDF は保持）再処理する。
// ?regen=<receipt_id> は章を消して（天体データ・写真は保持）文面から作り直し、再納品する。&vision=1 を足すと手相の解析もやり直す。&astro=1 は天体データも作り直す（Prokerala 応答は Blob キャッシュから）。
// ?reparse=<receipt_id> は保存済みのパーソナライズ文を現行パーサで読み直し、揃えば new に戻す（needs_info の復旧用）。
const { runCycle } = require('./_etsy-fulfill');
const { parsePersonalization } = require('./_etsy-parse');
const ledger = require('./_etsy-ledger');
const { retryPending } = require('./_play-link');
const { externalizePdfReports, labelMemberAndReportSales } = require('./_sheets');
const { syncActivitySummary } = require('./_activity-summary');

const MAX_DURATION_S = 300;
const SAFETY_MS = 8000;

module.exports = async function handler(req, res) {
  const secret = process.env.CRON_SECRET || '';
  const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '') || (req.query && req.query.key) || '';
  if (!secret || supplied !== secret) {
    res.status(401).json({ error: 'unauthorized' });
    return;
  }

  const deadline = Date.now() + MAX_DURATION_S * 1000 - SAFETY_MS;
  try {
    const retry = req.query && req.query.retry;
    if (retry && await ledger.findOrder(retry)) await ledger.upsertOrder(retry, { status: ledger.STATUS.NEW, attempts: 0, last_error: '' });
    const reparse = req.query && req.query.reparse;
    if (reparse) {
      const order = await ledger.findOrder(reparse);
      if (order && order.personalization) {
        const parsed = parsePersonalization(order.personalization);
        if (!parsed.missing.length) {
          await ledger.upsertOrder(reparse, {
            dob: parsed.dob, tob: parsed.tob, tob_unknown: parsed.tobUnknown ? 'true' : 'false', place: parsed.place, language: parsed.language,
            status: ledger.STATUS.NEW, attempts: 0, last_error: ''
          });
        }
      }
    }
    const regen = req.query && req.query.regen;
    if (regen && await ledger.findOrder(regen)) {
      const cleared = Object.fromEntries(ledger.REPORT_FIELDS.filter((f) => f !== 'astro').map((f) => [f, '']));
      if (req.query.vision) cleared.palm = '';
      if (req.query.astro) cleared.astro = '';
      await ledger.upsertOrder(regen, { ...cleared, status: ledger.STATUS.NEW, attempts: 0, last_error: '', pdf_url: '', download_url: '' });
    }
    // Play 購入の紐づけ再試行（Etsy 処理とは独立。失敗しても Etsy 側は止めない）
    const play = await retryPending({ deadline: Date.now() + 30000 }).catch((e) => ({ error: e.message }));
    if (play.linked || play.dropped || play.error) console.log('play pending retry', play);
    // 既存の長文セルを少しずつ Blob に移す（移し終われば読み取りだけ）。失敗しても注文処理は止めない
    const slimmed = {
      orders: await ledger.externalizeLongCells().catch((e) => `error: ${e.message}`),
      reports: await externalizePdfReports().catch((e) => `error: ${e.message}`)
    };
    if (slimmed.orders || slimmed.reports) console.log('sheet cells moved to blob', slimmed);
    // 各タブの「区分」列（購入・お試し・テスト）を行の状態に合わせる。失敗しても注文処理は止めない
    const labeled = {
      orders: await ledger.labelOrderSales().catch((e) => `error: ${e.message}`),
      ...(await labelMemberAndReportSales().catch((e) => ({ error: e.message })))
    };
    if (labeled.orders || labeled.members || labeled.reports || labeled.error) console.log('sale labels updated', labeled);
    // 先頭の閲覧専用タブ「利用・売上一覧」を自動同期する。失敗しても注文処理は止めない
    const activity = await ledger.getDoc()
      .then((doc) => syncActivitySummary(doc))
      .catch((e) => ({ error: e.message }));
    if (activity.written || activity.error) console.log('activity summary synced', activity);
    const summary = await runCycle({ deadline });
    res.status(200).json({ ok: true, ...summary, play, slimmed, labeled, activity });
  } catch (err) {
    console.error('etsy-cron failed:', err.message);
    res.status(500).json({ ok: false, error: String(err.message || err).slice(0, 300) });
  }
};
