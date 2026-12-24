// アーユル・クンダリ 設問マスタ取得API: GET /api/ayur-questions
// 内部ラベル・ドーシャ換算係数を一切含めない公開用チップ一覧のみを返す。
const { publicQuestions } = require('./_ayur-engine');

module.exports = (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.status(200).json(publicQuestions());
};
