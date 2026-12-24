// アーユル・クンダリ Gemini レポート生成プロンプト＆lint検査（CommonJS）
// 第4部仕様準拠：4章構成・非指図トーン・はみ出し仮説4件・禁止語lint・末尾フッター固定。
const rules = require('../config/ayur_kundali_rules.json');
const { listGeminiModels, generateWithGemini } = require('./_gemini');

const OIL_SAFETY_NOTE = '※外用オイルを使う場合は、耳の中へは注入せず、赤みやかゆみなど刺激を感じた時は使用を控えてください。';
const TOB_UNKNOWN_NOTE = '※出生時刻が未入力のため、ラグナ（上昇宮）や第1室・第6室は使わず、月・月宿（ナクシャトラ）・惑星配置・ダシャーを中心に算出しています。';

const SAFE_REPLACEMENTS = {
  危険: '負担が大きい状態',
  手遅れ: '時間がかかる状態',
  今すぐ: '無理のないタイミングで',
  必ず: '多くの場合',
  確実に: '高い傾向として',
  絶対に: '強く',
  '100%': '極めて高い割合で',
  間違いなく: 'かなりの傾向として',
  うつ: '気力の落ち込み',
  鬱: '気力の落ち込み',
  自律神経失調症: 'リズムの揺らぎ',
  発達障害: '特性の偏り',
  治る: '落ち着く',
  完治: '安定',
  改善します: '整いやすくなります',
  医学的診断: '自己理解の目安',
  治療: 'セルフケア',
  気が狂う: '頭がパンクしそうになる'
};

const STATE_MODE_LABEL_JA = {
  MASKED_V_DEFENSE: '静かに見える裏で、警戒と神経の張りつめが先に動いている状態',
  MASKED_P_REBOUND: '集中や負荷で燃え続けたあと、反動で電池が切れて止まっている状態',
  OVERDRIVE: '本来の器以上に、今の動きが一方向へ強く振り切れている状態',
  ALIGN: '生まれ持った器と、いまの動きの方向が近い状態'
};

const GUARD_NG_DESC_JA = {
  DARK_ROOM_PLUS_BGM: '部屋を暗くしてヒーリング音楽やBGMを流し続けるリラックス法',
  EARLY_WAKE_COLD_STIM: '気合での早起き・冷水シャワー・朝から強い刺激でスイッチを入れる習慣',
  PUSH_THROUGH_SELF_CRIT: '止まった時に「甘えだ」と自分を叱って根性で押し切るやり方',
  EXTRA_DIET_RESTRICTION: 'すでにセーブしている上からの、さらなる食事制限やストイックな管理',
  FORCED_SMILE_SUPPRESSION: '限界が近いのに人前で笑顔を作り続けて感情を押し込める対応',
  SCENT_OVERLAYER: '苦手なにおいを別の強いアロマや芳香剤で上書きする対処',
  WHOLE_ROOM_OVERHEAT: '足先の冷えを取るために部屋全体の暖房を強く上げ続けること'
};

const LAGNA_WORDS = /ラグナ|アセンダント|上昇宮|第1室|1室|第6室|6室/;

function typeDisplayName(analysis) {
  const master = rules.types_master;
  if (analysis.boundary) {
    const [left, right] = analysis.boundary.split(' / ').map((s) => s.trim());
    const lName = (master[left] && master[left].ja) || left;
    const rName = (master[right] && master[right].ja) || right;
    return `${lName} × ${rName}`;
  }
  const meta = master[analysis.prakriti_blended] || master[analysis.prakriti_astro];
  return meta ? `${meta.ja}（${meta.summary}）` : 'バランス型';
}

function buildAyurPrompt(analysis, astro, { lang = 'ja', selectedTexts = [] } = {}) {
  const tobKnown = Boolean(analysis.birth_time_known);
  const ascInfo = tobKnown && astro?.ascendant?.sign
    ? `ラグナ（上昇宮）: ${astro.ascendant.sign}`
    : '出生時刻不明（ラグナ・第1室・第6室は一切使わないこと）';
  const moonInfo = astro?.moon?.sign ? `月星座: ${astro.moon.sign} / 月宿: ${astro.nakshatra || astro.moon.nakshatra || ''}` : '月情報なし';
  const sunInfo = astro?.sun?.sign ? `太陽星座: ${astro.sun.sign}` : '';
  const maha = astro?.dasha?.current?.maha;
  const antar = astro?.dasha?.current?.antar;
  const mahaLabel = maha ? (maha.planet || maha.lordJa || maha.name || maha.lord || '') : '';
  const antarLabel = antar ? (antar.planet || antar.lordJa || antar.name || antar.lord || '') : '';
  const dashaInfo = mahaLabel
    ? `現在ダシャー: マハー${mahaLabel}（${maha.start || ''}〜${maha.end || ''}）${antarLabel ? ` / アンタル${antarLabel}` : ''}`
    : 'ダシャー情報なし';

  const guardList = (analysis.guard_ng_codes || [])
    .map((c) => GUARD_NG_DESC_JA[c])
    .filter(Boolean);

  return [
    'あなたは伝統的なアーユルヴェーダとインド占星術（ジョーティシュ）の読み手です。',
    `出力言語: ${lang}（必ず有効な JSON のみを返し、コードフェンスは付けないこと）`,
    '',
    '【厳守ルール】',
    '1. 回避すべき3地雷: ①「あなたはこういう人です」のオウム返し、②「嫌なものを避けましょう」の平易回避、③「〜してください／毎日管理しましょう」の指図・宿題化。',
    '2. 必須5仕掛け: ①圧縮（1本の法則＋1コマの現場）、②基準点補正（当たり前・誤認反転＋維持コスト）、③因果予測（消耗連鎖先読み）、④逆効果ガード（やらなくていい定番ケアの免罪符）、⑤占星術の異次元軸（出生図×ダシャー）。',
    '3. 非指図トーン: 「〜してください」「〜しましょう」「〜は禁止です」は使わず、「〜という構造になっています」「合わなくてもスルーして問題ありません」「気が向いた時だけ〜という手札もあります」で書く。',
    '4. 内部記号・定数名（V/P/K単体記号、MASKED_V_DEFENSE、OVERDRIVE、チップ番号 1-1a 等）を本文に出さない。自然な日本語（風・火・水地、軽さ・熱・重さ、警戒、反動など）で表現する。',
    '5. 禁止語を一切使わない: ' + rules.lint.banned_words.join('、'),
    tobKnown
      ? '6. 出生時刻あり: 出生図のラグナ・月・月宿・惑星配置・ダシャーを根拠に書く。'
      : '6. 出生時刻不明: ラグナ・アセンダント・上昇宮・第1室・第6室に関する記述を一切書かないこと（特に仮説4件では厳禁）。月・月宿・惑星・ダシャーのみで書く。',
    '7. 外用オイルに言及する場合は必ず「耳の中へは注入しない・刺激時は控える」旨を添える。',
    '',
    '【解析結果（サーバー確定値・変更禁止）】',
    `- 生まれの器の表示名: ${typeDisplayName(analysis)}`,
    `- 状態モードの意味: ${STATE_MODE_LABEL_JA[analysis.state_mode] || STATE_MODE_LABEL_JA.ALIGN}`,
    `- 時間軸ロール: ${analysis.dasha_role}（${analysis.time_axis}）`,
    `- 環境感度: ${analysis.env_sensitivity} / 維持コスト: ${analysis.control_cost_level} / 慢性警戒: ${analysis.chronic_vigilance ? 'あり' : 'なし'}`,
    `- 時期の風: ${analysis.dasha_wind?.maha?.planet || '不明'}（主要質: ${analysis.dasha_wind?.primary_dosha || 'なし'}）`,
    `- 基準点バイアス: ${(analysis.baseline_bias || []).join(', ') || 'なし'} / 消耗連鎖発火: ${analysis.consumption_chain?.triggered ? 'あり' : 'なし'}`,
    `- 外的要因: ${(analysis.external_factors || []).join(', ') || 'なし'} / 回答数: ${analysis.selected_count || 0}件${analysis.has_trigger_data ? '' : '（日常チェック未選択：現在の傾向は断定せず出生図中心で書くこと）'}`,
    `- ギャップ4分類の確定軸: 抑えられている=${(analysis.gap_four?.suppressed || []).join(',') || 'なし'} / 濃く出ている=${(analysis.gap_four?.amplified || []).join(',') || 'なし'} / 眠っている=${(analysis.gap_four?.dormant || []).join(',') || 'なし'} / 重なっている=${(analysis.gap_four?.aligned || []).join(',') || 'なし'}`,
    `- 相反ペア検出番号: ${(analysis.contradiction_pairs || []).join(', ') || 'なし'}`,
    `- 体重パターン: ${(analysis.weight_patterns || []).join(', ') || '特記なし'}`,
    `- やらなくていい定番ケア（必須反映）: ${guardList.join(' / ') || '無理な生活改善'}`,
    `- 出生図根拠: ${ascInfo} / ${moonInfo} / ${sunInfo} / ${dashaInfo}`,
    `- 回答された実体験（抜粋）: ${selectedTexts.slice(0, 12).join(' / ') || 'なし'}`,
    '',
    '【出力 JSON スキーマ】',
    JSON.stringify({
      conclusion_card: {
        vessel_title: '生まれの器の名前',
        current_motion: 'いまの動きを一言で',
        state_summary: '状態モードのやさしい説明',
        flags: ['維持コストや環境感度などの要点ラベル（3〜4個）'],
        season_wind: '時期の風（ダシャーの要約）',
        tob_unknown_note: tobKnown ? '' : TOB_UNKNOWN_NOTE
      },
      chapter1_blueprint: {
        title: '第1章｜宿命（生まれ持った器）',
        lead: '冒頭の結論（2文）',
        paragraphs: ['本文段落1', '本文段落2', '本文段落3']
      },
      chapter2_current: {
        title: '第2章｜現在地（いま起きている1本の法則）',
        one_rule: '1本の法則（1文）',
        scene: '1コマの日常現場の描写',
        baseline_correction: '基準点補正と維持コストの読み解き',
        paragraphs: ['本文段落1', '本文段落2']
      },
      chapter3_gap: {
        title: '第3章｜ギャップと先読み仮説',
        gap_four: {
          suppressed: '抑えられている力',
          amplified: '濃く出ている動き',
          dormant: 'まだ眠っている側面',
          aligned: 'ずっと重なっている軸'
        },
        exhaustion_chain: ['消耗連鎖ステップ1', 'ステップ2', 'ステップ3'],
        hypotheses: [
          { type: 'timeline', title: '時期の先読み仮説', body: '回答にない星からの先読み（2〜3文）' },
          { type: 'domain_jump', title: '別領域への波及仮説', body: '回答にない星からの先読み（2〜3文）' },
          { type: 'dormant_third', title: '眠っている第3の質', body: '回答にない星からの先読み（2〜3文）' },
          { type: 'dual_gap', title: '二層ギャップの仮説', body: '回答にない星からの先読み（2〜3文）' }
        ]
      },
      chapter4_next: {
        title: '第4章｜今後（手札と現実的な変化）',
        dasha_forecast: 'ダシャー切替予報',
        no_need_cares: ['やらなくていい定番ケア1（免罪符）', 'やらなくていい定番ケア2'],
        tool_catalog: {
          constitution: '体質工学の手札（気が向いた時だけ使える選択肢）',
          sensory_space: '空間五感工学の手札',
          boundaries: '対人境界線工学の手札',
          astro_reposition: '占星術×配置換えの手札'
        },
        before_after: [
          { domain: '朝', before: 'これまで', after: '現実的な変化' },
          { domain: '環境', before: 'これまで', after: '現実的な変化' },
          { domain: '対人', before: 'これまで', after: '現実的な変化' },
          { domain: '体型', before: 'これまで', after: '現実的な変化' },
          { domain: '自己認識', before: 'これまで', after: '現実的な変化' }
        ]
      }
    }, null, 2)
  ].join('\n');
}

function collectStrings(obj, out = []) {
  if (typeof obj === 'string') {
    out.push(obj);
  } else if (Array.isArray(obj)) {
    for (const item of obj) collectStrings(item, out);
  } else if (obj && typeof obj === 'object') {
    for (const val of Object.values(obj)) collectStrings(val, out);
  }
  return out;
}

function replaceInObject(obj, replacer) {
  if (typeof obj === 'string') return replacer(obj);
  if (Array.isArray(obj)) return obj.map((item) => replaceInObject(item, replacer));
  if (obj && typeof obj === 'object') {
    const next = {};
    for (const [k, v] of Object.entries(obj)) next[k] = replaceInObject(v, replacer);
    return next;
  }
  return obj;
}

// 禁止語 lint 検査（＋時刻不明時のラグナ依存検査）。固定免責フッターは除外する。
function findViolations(report, { birthTimeKnown = true } = {}) {
  const { footer, ...bodyOnly } = (report && typeof report === 'object') ? report : {};
  const allText = collectStrings(bodyOnly).join('\n');
  const bannedFound = rules.lint.banned_words.filter((w) => allText.includes(w));
  const lagnaFound = [];
  if (!birthTimeKnown) {
    const hyps = report?.chapter3_gap?.hypotheses || [];
    for (const h of hyps) {
      const text = `${h.title || ''} ${h.body || ''}`;
      if (LAGNA_WORDS.test(text)) lagnaFound.push(h.type || 'hypothesis');
    }
  }
  return {
    ok: bannedFound.length === 0 && lagnaFound.length === 0,
    banned: bannedFound,
    lagnaInHypotheses: lagnaFound
  };
}

function toStringArray(val) {
  if (Array.isArray(val)) return val.map((x) => String(x || '')).filter(Boolean);
  if (typeof val === 'string' && val.trim()) return [val.trim()];
  return [];
}

// 安全置換＋型正規化＋オイル注記＋時刻不明注記＋必須フッターを保証する
function sanitizeAyurReport(report, { birthTimeKnown = true } = {}) {
  let clean = replaceInObject(report || {}, (str) => {
    let s = str;
    for (const [bad, safe] of Object.entries(SAFE_REPLACEMENTS)) {
      if (s.includes(bad)) s = s.split(bad).join(safe);
    }
    return s;
  });

  // UI 描画で .forEach クラッシュしないよう配列・オブジェクト構造を正規化
  clean.conclusion_card = (clean.conclusion_card && typeof clean.conclusion_card === 'object') ? clean.conclusion_card : {};
  clean.conclusion_card.flags = toStringArray(clean.conclusion_card.flags);

  clean.chapter1_blueprint = (clean.chapter1_blueprint && typeof clean.chapter1_blueprint === 'object') ? clean.chapter1_blueprint : {};
  clean.chapter1_blueprint.paragraphs = toStringArray(clean.chapter1_blueprint.paragraphs);

  clean.chapter2_current = (clean.chapter2_current && typeof clean.chapter2_current === 'object') ? clean.chapter2_current : {};
  clean.chapter2_current.paragraphs = toStringArray(clean.chapter2_current.paragraphs);

  clean.chapter3_gap = (clean.chapter3_gap && typeof clean.chapter3_gap === 'object') ? clean.chapter3_gap : {};
  clean.chapter3_gap.gap_four = (clean.chapter3_gap.gap_four && typeof clean.chapter3_gap.gap_four === 'object') ? clean.chapter3_gap.gap_four : {};
  clean.chapter3_gap.exhaustion_chain = toStringArray(clean.chapter3_gap.exhaustion_chain);
  const rawHyps = Array.isArray(clean.chapter3_gap.hypotheses) ? clean.chapter3_gap.hypotheses : [];
  clean.chapter3_gap.hypotheses = rawHyps
    .filter((h) => h && typeof h === 'object')
    .map((h, i) => ({
      type: String(h.type || ['timeline', 'domain_jump', 'dormant_third', 'dual_gap'][i] || 'timeline'),
      title: String(h.title || ''),
      body: String(h.body || '')
    }));

  clean.chapter4_next = (clean.chapter4_next && typeof clean.chapter4_next === 'object') ? clean.chapter4_next : {};
  clean.chapter4_next.no_need_cares = toStringArray(clean.chapter4_next.no_need_cares);
  clean.chapter4_next.tool_catalog = (clean.chapter4_next.tool_catalog && typeof clean.chapter4_next.tool_catalog === 'object') ? clean.chapter4_next.tool_catalog : {};
  const rawBa = Array.isArray(clean.chapter4_next.before_after) ? clean.chapter4_next.before_after : [];
  clean.chapter4_next.before_after = rawBa
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      domain: String(row.domain || ''),
      before: String(row.before || ''),
      after: String(row.after || '')
    }));

  if (!birthTimeKnown) {
    clean.conclusion_card.tob_unknown_note = TOB_UNKNOWN_NOTE;
    clean.chapter3_gap.hypotheses = clean.chapter3_gap.hypotheses.map((h) => ({
      ...h,
      title: h.title.replace(LAGNA_WORDS, '月と惑星の配置'),
      body: h.body.replace(LAGNA_WORDS, '月と惑星の配置')
    }));
  }

  const allText = collectStrings(clean).join('\n');
  if (/オイル|油/.test(allText) && !allText.includes('耳の中へは注入')) {
    clean.oil_safety_note = OIL_SAFETY_NOTE;
  }
  clean.footer = rules.lint.required_footer;
  return clean;
}

function parseJsonResponse(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  const cleaned = String(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function isValidAyurReportShape(obj) {
  return Boolean(
    obj
    && typeof obj === 'object'
    && obj.conclusion_card && typeof obj.conclusion_card === 'object'
    && obj.chapter1_blueprint && typeof obj.chapter1_blueprint === 'object'
    && obj.chapter2_current && typeof obj.chapter2_current === 'object'
    && obj.chapter3_gap && typeof obj.chapter3_gap === 'object'
    && obj.chapter4_next && typeof obj.chapter4_next === 'object'
    && Array.isArray(obj.chapter3_gap.hypotheses)
    && obj.chapter3_gap.hypotheses.length >= 4
  );
}

// エンドユーザー向け本番生成（最大2回リトライ＋lint安全置換フォールバック）
async function generateAyurReport(analysis, astro, { apiKey, models, lang = 'ja', selectedTexts = [], deadline } = {}) {
  if (!apiKey) return null;
  const resolvedModels = Array.isArray(models) && models.length
    ? models
    : await listGeminiModels(apiKey);
  const basePrompt = buildAyurPrompt(analysis, astro, { lang, selectedTexts });
  let lastReport = null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (deadline && Date.now() >= deadline - 6000) break;
    const prompt = attempt === 0
      ? basePrompt
      : `${basePrompt}\n\n【再生成指示】前回出力に禁止語または制約違反が含まれていました。禁止語と時刻不明時のラグナ言及を完全に排除し、指定スキーマの有効なJSONのみで出力してください。`;
    const res = await generateWithGemini(apiKey, resolvedModels, prompt, 25000, deadline);
    const parsed = parseJsonResponse(res?.json || res?.data || res?.text || null);
    if (!isValidAyurReportShape(parsed)) continue;
    lastReport = parsed;
    const check = findViolations(parsed, { birthTimeKnown: analysis.birth_time_known });
    if (check.ok) {
      return sanitizeAyurReport(parsed, { birthTimeKnown: analysis.birth_time_known });
    }
  }

  if (!lastReport) return null;
  return sanitizeAyurReport(lastReport, { birthTimeKnown: analysis.birth_time_known });
}

module.exports = {
  OIL_SAFETY_NOTE,
  TOB_UNKNOWN_NOTE,
  typeDisplayName,
  buildAyurPrompt,
  findViolations,
  sanitizeAyurReport,
  generateAyurReport
};
