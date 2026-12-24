// アーユル・クンダリ 匿名フィードバックAPI: POST /api/ayur-feedback
// 仮説4件の3択（match / partial / unknown）＋任意腹落ち度（1〜5）を PII 分離で受け取る。
const VALID_VOTES = new Set(['match', 'partial', 'unknown']);
const VALID_TYPES = new Set(['timeline', 'domain_jump', 'dormant_third', 'dual_gap']);

module.exports = (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  res.setHeader('Cache-Control', 'no-store');

  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const list = Array.isArray(body.hypothesis_feedback) ? body.hypothesis_feedback : [];
  const cleaned = list
    .filter((item) => item && VALID_TYPES.has(String(item.type)) && VALID_VOTES.has(String(item.vote)))
    .map((item) => ({ type: String(item.type), vote: String(item.vote) }));

  const scoreRaw = Number(body.satisfaction_score);
  const satisfactionScore = Number.isInteger(scoreRaw) && scoreRaw >= 1 && scoreRaw <= 5 ? scoreRaw : null;

  if (!cleaned.length && satisfactionScore === null) {
    return res.status(400).json({ error: 'empty_feedback' });
  }

  return res.status(200).json({
    ok: true,
    persisted: false,
    mode: 'test_mode',
    message: 'テストモードで受付確認しました（本番DB未接続のためサーバーへは永続保存されません）。',
    hypothesis_feedback: cleaned,
    satisfaction_score: satisfactionScore
  });
};
