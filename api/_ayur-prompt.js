// アーユル・クンダリ Gemini 鑑定書生成プロンプト＆5章並列生成＆lint検査（CommonJS）
// 既存有料鑑定書（生涯完全鑑定書・カル・クンダリ）と同格の10,000文字級ボリューム・深みを実現する。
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
  MASKED_V_DEFENSE: '静かに見える裏で、警戒と神経の張りつめが先に動いている状態（仮面防御モード）',
  MASKED_P_REBOUND: '集中や負荷で燃え続けたあと、反動で電池が切れて止まっている状態（燃え尽き反動モード）',
  OVERDRIVE: '本来の器以上に、今の動きが一方向へ強く振り切れている状態（過負荷モード）',
  ALIGN: '生まれ持った器と、いまの動きの方向が近い状態（同調モード）'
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

const PAIR_DESC_JA = {
  1: '外の自然な暑さは平気なのに、空調の人工風だけはつらい',
  2: '足先は冷えているのに、顔や頭だけはカッとほてりやすい',
  3: '皮脂や髪の量はしっかりしているのに、頬や毛先は乾燥しやすい',
  4: '刺激や空腹で熱が上がりやすいのに、食後は重さや張りも出やすい',
  5: '朝や着手で体が重く止まるのに、夜や頭の中は逆に回り続けている',
  6: '人前では穏やかに合わせられるのに、1人になった瞬間にどっと消耗する',
  7: '頭の中の段取りは速いのに、体や切り替えの立ち上がりに時間がかかる',
  8: '予定のない休日はぐっすり眠れるのに、予定や人付き合いがある日は警戒が解けない',
  9: '普通に食べると増えやすい引力を持ちながら、いつも手前でセーブして体重帯を保っている',
  10: '明るさや見通しの良さには安心するのに、音や気配の刺激には大きく削られる',
  11: '自然な香りは心地よいのに、残る人工の香りや煙だけは強く負担になる',
  12: '窓からの自然なそよ風や換気は欲しいのに、機械から当たる風はつらい',
  13: '外に向けて怒りを出すのではなく、限界を超えると静かに内向きへ遮断する',
  14: '予定のない休日であっても、物音や頭のタスクが完全にはオフになりきらない'
};

const WEIGHT_PATTERN_JA = {
  PURE_K: '体格・体重の土台に「蓄えて保ちやすい安定した引力」が素直に働いている',
  PSEUDO_K_FROM_V: '一見すると増えやすく見えても、睡眠不足や神経の張りつめによるリズム乱れが重なっている構造',
  PSEUDO_K_FROM_P: '強い集中や緊張の反動で食欲のスイッチが入りやすくなっている構造',
  P_METABOLIC_FLEX: '動きや食事の変化に反応して上下しやすい、切り替えの速い代謝リズムを持っている',
  WATER_RETENTION: '脂肪の増減よりも、水分や巡りの滞りによる日内・日別の揺れが出やすい構造',
  ACQUIRED_SHIFT: '昔と今で体重の動き方が変わっており、環境・生活リズムや時期の変化が強く影響している'
};

const DOSHA_NATURAL_JA = {
  V: '風の質（軽さ・変化・神経の速さ・冷えや乾き）',
  P: '火の質（熱・集中・推進力・鋭さ・燃え尽き）',
  K: '水地の質（安定・保持・重み・蓄え・粘り強さ）'
};

const PLANET_JA_MAP = {
  Sun: '太陽', Moon: '月', Mars: '火星', Mercury: '水星',
  Jupiter: '木星', Venus: '金星', Saturn: '土星', Rahu: 'ラーフ', Ketu: 'ケートゥ'
};

const LAGNA_WORDS = /ラグナ|アセンダント|上昇宮|第1室|1室|第6室|6室/g;
const LAGNA_TEST = /ラグナ|アセンダント|上昇宮|第1室|1室|第6室|6室/;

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

const PLANET_DOSHA_MAP = {
  Sun: '火（ピッタ／生命力・熱・意志・視覚）',
  Moon: '水地＋風（カファ・ヴァータ／心・体液・神経の安心感・睡眠リズム）',
  Mars: '火（ピッタ／推進力・熱量・筋緊張・瞬発力）',
  Mercury: '風寄り三質（神経伝達・言語・情報処理・皮膚感覚）',
  Jupiter: '水地（カファ／回復力・余白・代謝の安定・拡張）',
  Venus: '水地＋風（カファ・ヴァータ／潤い・五感・調和・回復の心地よさ）',
  Saturn: '風（ヴァータ／冷え・乾燥・慢性緊張・忍耐と疲労の蓄積）',
  Rahu: '風（ヴァータ／過剰思考・神経の揺らぎ・不規則な増幅）',
  Ketu: '火＋風（ピッタ・ヴァータ／鋭敏さ・遮断・突発的な切り替え）'
};

function formatPlanetsContext(astro, tobKnown) {
  const list = Array.isArray(astro?.planets) ? astro.planets : [];
  const items = list
    .filter((p) => {
      const k = p.key || p.name || '';
      return k && k !== 'Ascendant' && k !== 'Lagna';
    })
    .map((p) => {
      const key = p.key || p.name || '';
      const ja = PLANET_JA_MAP[key] || p.ja || key;
      const sign = p.sign || p.signKey || '';
      const house = tobKnown && p.house ? `・第${p.house}室` : '';
      const retro = p.isRetro || p.retrograde ? '（逆行）' : '';
      const dosha = PLANET_DOSHA_MAP[key] ? `[${PLANET_DOSHA_MAP[key]}]` : '';
      return `${ja}:${sign}${house}${retro}${dosha}`;
    });
  return items.length ? items.join(' / ') : '惑星詳細なし';
}

function formatUpcomingDashaContext(astro) {
  const up = Array.isArray(astro?.dasha?.upcoming) ? astro.dasha.upcoming : [];
  if (!up.length) return '今後の小周期詳細なし';
  return up.slice(0, 6).map((u) => {
    const mJa = u.maha || PLANET_JA_MAP[u.mahaKey] || u.mahaKey || '';
    const aJa = u.antar || PLANET_JA_MAP[u.antarKey] || u.antarKey || '';
    const mDosha = PLANET_DOSHA_MAP[u.mahaKey] ? PLANET_DOSHA_MAP[u.mahaKey].split('／')[0] : '';
    const aDosha = PLANET_DOSHA_MAP[u.antarKey] ? PLANET_DOSHA_MAP[u.antarKey].split('／')[0] : '';
    const wind = [mDosha, aDosha].filter(Boolean).join('×');
    return `${u.start || ''}〜${u.end || ''}: ${mJa}×${aJa}${wind ? `（風:${wind}）` : ''}`;
  }).join(' ／ ');
}

function formatDashaContext(astro) {
  const maha = astro?.dasha?.current?.maha;
  const antar = astro?.dasha?.current?.antar;
  const timeline = Array.isArray(astro?.dasha?.timeline)
    ? astro.dasha.timeline
    : (Array.isArray(astro?.dasha?.mahadashas) ? astro.dasha.mahadashas : []);
  let nextMaha = astro?.dasha?.nextMaha || null;
  if (!nextMaha && timeline.length) {
    const curIdx = timeline.findIndex((d) => d && d.isCurrent);
    if (curIdx >= 0 && timeline[curIdx + 1]) {
      nextMaha = timeline[curIdx + 1];
    } else if (maha?.end) {
      nextMaha = timeline.find((d) => d && d.start && d.start >= maha.end) || null;
    }
  }
  const label = (obj) => (obj ? (obj.planet || obj.lordJa || obj.name || obj.lord || '') : '');
  const mLabel = label(maha);
  const aLabel = label(antar);
  const nLabel = label(nextMaha);
  const parts = [];
  if (mLabel) parts.push(`現在の大周期（マハー・ダシャー）: ${mLabel}（${maha.start || ''}〜${maha.end || ''}）`);
  if (aLabel) parts.push(`現在の小周期（アンタル・ダシャー）: ${aLabel}（${antar.start || ''}〜${antar.end || ''}）`);
  if (nLabel) parts.push(`次の大周期切替目安: ${nLabel}（${nextMaha.start || ''}〜${nextMaha.end || ''}）`);
  return parts.length ? parts.join(' / ') : 'ダシャー情報なし';
}

function buildRichContext(analysis, astro, { selectedTexts = [], selectedByBlock = null, spikeTexts = [] } = {}) {
  const tobKnown = Boolean(analysis.birth_time_known);
  const ascInfo = tobKnown && astro?.ascendant?.sign
    ? `ラグナ（上昇宮）: ${astro.ascendant.sign}`
    : '出生時刻不明（ラグナ・第1室・第6室およびハウス番号は一切言及禁止）';
  const moonInfo = astro?.moon?.sign
    ? `月星座: ${astro.moon.sign} / 月宿（ナクシャトラ）: ${astro.nakshatra || astro.moon.nakshatra || ''}`
    : '月情報なし';
  const sunInfo = astro?.sun?.sign ? `太陽星座: ${astro.sun.sign}` : '';
  const planetsInfo = formatPlanetsContext(astro, tobKnown);
  const dashaInfo = formatDashaContext(astro);
  const upcomingDashaInfo = formatUpcomingDashaContext(astro);

  const guardList = (analysis.guard_ng_codes || [])
    .map((c) => GUARD_NG_DESC_JA[c])
    .filter(Boolean);
  const pairList = (analysis.contradiction_pairs || [])
    .map((n) => PAIR_DESC_JA[n])
    .filter(Boolean);
  const weightList = (analysis.weight_patterns || [])
    .map((w) => WEIGHT_PATTERN_JA[w])
    .filter(Boolean);

  const doshaJa = (arr) => (Array.isArray(arr) && arr.length
    ? arr.map((k) => DOSHA_NATURAL_JA[k] || k).join('、')
    : '特記なし');

  const blockLines = [];
  if (selectedByBlock && typeof selectedByBlock === 'object') {
    for (const [bTitle, texts] of Object.entries(selectedByBlock)) {
      if (Array.isArray(texts) && texts.length) {
        blockLines.push(`  ・${bTitle}: ${texts.join('／')}`);
      }
    }
  } else if (selectedTexts.length) {
    blockLines.push(`  ・選択された日常場面: ${selectedTexts.slice(0, 24).join('／')}`);
  }

  return [
    '【サーバー確定データ（事実として厳守・改変禁止）】',
    `- 生まれの器（アーユルヴェーダ体質）: ${typeDisplayName(analysis)}`,
    `- 現在の状態モード: ${STATE_MODE_LABEL_JA[analysis.state_mode] || STATE_MODE_LABEL_JA.ALIGN}`,
    `- 現在の主要エネルギー偏り: ${analysis.has_trigger_data ? (DOSHA_NATURAL_JA[analysis.vikriti_trigger_primary] || '複合バランス') : '日常チェック未選択（現在地は断定せず出生図中心で解説）'}`,
    `- 時間軸ロール: ${analysis.dasha_role}（回答の時期感: ${analysis.time_axis}）`,
    `- 環境・五感感度: ${analysis.env_sensitivity} / 無意識の維持コスト: ${analysis.control_cost_level} / 慢性警戒: ${analysis.chronic_vigilance ? 'あり' : 'なし'}`,
    `- 時期の風の質: ${analysis.dasha_wind?.maha?.planet || '不明'}（作用する質: ${DOSHA_NATURAL_JA[analysis.dasha_wind?.primary_dosha] || 'バランス調整'}）`,
    `- 基準点バイアス（普通と過小評価しやすい点）: ${(analysis.baseline_bias || []).join(', ') || 'なし'}`,
    `- 消耗連鎖の発火: ${analysis.consumption_chain?.triggered ? 'あり（連鎖リスク高）' : '穏やか'}`,
    `- 外的要因: ${(analysis.external_factors || []).join(', ') || 'なし'} / 日常回答数: ${analysis.selected_count || 0}件`,
    `- ギャップ4分類の確定軸:`,
    `  ・抑えられている力: ${doshaJa(analysis.gap_four?.suppressed)}`,
    `  ・濃く出ている動き: ${doshaJa(analysis.gap_four?.amplified)}`,
    `  ・まだ眠っている側面: ${doshaJa(analysis.gap_four?.dormant)}`,
    `  ・ずっと重なっている軸: ${doshaJa(analysis.gap_four?.aligned)}`,
    `- 検出された体内の相反構造: ${pairList.length ? pairList.join(' ／ ') : '顕著な矛盾なし'}`,
    `- 体重・代謝の引力構造: ${weightList.length ? weightList.join(' ／ ') : '特記なし'}`,
    `- やらなくていい定番ケア（逆効果ガード・必須反映）: ${guardList.length ? guardList.join(' ／ ') : '無理な生活改造・ストイックな我慢'}`,
    `- 出生図データ: ${ascInfo} / ${moonInfo}${sunInfo ? ` / ${sunInfo}` : ''}`,
    `- 全惑星配置（古典ドーシャ対応付き）: ${planetsInfo}`,
    `- ダシャー年表: ${dashaInfo}`,
    `- 今後3〜5年の小周期（アンタル・ダシャー）年表: ${upcomingDashaInfo}`,
    spikeTexts.length ? `- とくに最近・嫌な時期に強まった反応: ${spikeTexts.join('／')}` : '- とくに最近の急変: 指定なし',
    blockLines.length ? `- ユーザーが選んだ日常場面（手がかり・オウム返し厳禁）:\n${blockLines.join('\n')}` : '- 日常場面の選択なし（出生図とダシャーから深く読み解くこと）'
  ].join('\n');
}

function commonSystemRules(tobKnown, lang = 'ja') {
  return [
    'あなたは一流のインド占星術（ジョーティシュ）と伝統的アーユルヴェーダの鑑定師です。',
    `出力言語: ${lang}（必ず有効な JSON のみを返し、コードフェンスや前置きは一切付けないこと）`,
    '',
    '【鑑定書としての品質基準（厳守）】',
    '1. これは本格的な有料個人鑑定書（¥8,900相当）の本文です。表面的な要約や薄い一般論は厳禁とし、各フィールドに指定された文字数目安を十分に満たす密度で、プロが対面鑑定で1時間かけて解き明かすレベルの深みで書き下ろすこと。',
    '2. 【オウム返し完全禁止】ユーザーが選んだ日常場面の文言をそのまま言い換えて「あなたは〜なタイプですね」「〜と感じていますね」と確認するだけの記述を絶対に書かないこと。選択された場面は「氷山の一角（手がかり）」として扱い、必ずその奥にある【本人がまだ気づいていなかった根っこの原因・神経や代謝の構造・出生図の惑星との因果・具体的な対策・今後の生き方】へ踏み込むこと。',
    '3. 【非指図・伴走トーン】知性的で温かみのある「です・ます」調で統一し、「〜してください」「〜しましょう」「毎日管理してください」「〜は禁止です」などの説教・宿題・命令口調を避けること。「〜という構造になっています」「気が向いた時だけ〜という手札があります」「合わなければスルーして問題ありません」のように、読者が肩の力を抜いて腑に落ちる表現にすること。',
    '4. 【内部記号の露出禁止】V/P/K単体記号、MASKED_V_DEFENSE、OVERDRIVE、W1〜W6、T1〜T4、チップ番号（1-1a等）を本文に出さない。自然な日本語（風の質・火の質・水地の質、軽さ・熱・重み、無意識の警戒、反動など）で表現すること。',
    '5. 【禁止語厳守】以下の語句を一切使わないこと: ' + rules.lint.banned_words.join('、'),
    tobKnown
      ? '6. 【出生時刻あり】確定データのラグナ・月・月宿・太陽・主要惑星配置・ダシャーを具体的な根拠として結びつけて書くこと（確定データに無い配置や日付は絶対に創作しないこと）。'
      : '6. 【出生時刻不明】ラグナ・アセンダント・上昇宮・第1室・第6室・ハウス番号に関する記述を一切書かないこと（仮説を含む全本文で厳禁）。月・月宿・太陽・惑星星座・ダシャーのみで根拠を書くこと。',
    '7. 外用オイルに言及する場合は、耳の中へ注入しないこと・刺激を感じたら控えることを添えること。'
  ].join('\n');
}

// 5章並列生成用のパート別プロンプトを構築（合計 10,000〜13,000文字級）
function buildAyurPartPrompts(analysis, astro, opts = {}) {
  const { lang = 'ja' } = opts;
  const tobKnown = Boolean(analysis.birth_time_known);
  const header = `${commonSystemRules(tobKnown, lang)}\n\n${buildRichContext(analysis, astro, opts)}`;

  return {
    part1: `${header}

【担当パート】結論カード ＆ 第1章｜宿命と設計図（生まれ持った器と、星の根っこ）
※このパートだけで合計 2,200〜2,600文字程度の重厚な鑑定文を書いてください。回答のなぞりは禁止し、「なぜこの器に生まれたのか」「本人が気づきにくい根っこの構造は何か」を出生図とアーユルヴェーダの交点から深く解き明かしてください。

【出力 JSON スキーマ】
${JSON.stringify({
  conclusion_card: {
    vessel_title: '生まれの器の正式な呼び名（簡潔に）',
    core_insight: '本人がまだ言語化できていなかった「根っこの本質」を一撃で表す1文（60〜90文字）',
    current_motion: 'いま起きているエネルギーの動きの核心（50〜80文字）',
    state_summary: '状態モードの奥にある仕組みの解説（120〜180文字）',
    flags: ['要点ラベル1（20文字以内）', '要点ラベル2', '要点ラベル3', '要点ラベル4'],
    season_wind: '現在の時期の風（マハー／アンタル・ダシャーが体質に与える作用、100〜150文字）',
    tob_unknown_note: tobKnown ? '' : TOB_UNKNOWN_NOTE
  },
  chapter1_blueprint: {
    title: '第1章｜宿命と設計図（生まれ持った器と、星の根っこ）',
    lead: 'この方の宿命の器と星の設計図を貫く核心の導入（250〜320文字）',
    astro_roots: '出生図（月・月宿・太陽・主要惑星配置、時刻ありならラグナ）が示す、生まれつきの神経設計・エネルギーの燃料と消費の癖（550〜700文字）',
    hidden_architecture: '本人が気づきにくい「根っこの構造」——なぜ本来の器と今の実感にズレが生まれるのか、無意識の防御や維持コストの土台（550〜700文字）',
    strengths_and_traps: 'この器だからこそ発揮される才能・武器と、逆にエネルギーが静かに漏れやすい構造的な落とし穴（450〜600文字）',
    planet_dosha_map: [
      {
        planet: '惑星名と配置（確定データのみ。例：月・牡牛座／土星・山羊座など。出生時刻不明時はハウス番号禁止）',
        dosha_nature: '古典ヴェーダ×アーユルヴェーダでこの惑星が司るドーシャの質（例：水地と風の複合／風の冷えと緊張など、30〜50文字）',
        load_tendency: 'この惑星の配置から見て、心身・神経・思考のどこに負荷が集まりやすいか（非医療・構造表現、100〜140文字）',
        recovery_anchor: '逆にこの惑星を強み・回復の拠点として活かすための視点（90〜130文字）'
      }
    ]
  }
}, null, 2)}
※ planet_dosha_map は、確定データの出生図から特に影響が大きい主要5惑星（月・太陽・土星・火星・木星・水星・金星・ラーフ・ケートゥから5件）を選んで配列で返してください。`,

    part2: `${header}

【担当パート】第2章｜現在地と根っこの原因（なぜ今それが起きているのか）
※このパートだけで合計 2,200〜2,600文字程度の重厚な鑑定文を書いてください。設問の回答を列挙・復唱するのではなく、「複数の違和感の奥で動いている1本の根本原因」「本人が『これが普通』と思い込んでいる基準点のズレ」「時期の風との重なり」を鮮やかに解体してください。

【出力 JSON スキーマ】
${JSON.stringify({
  chapter2_current: {
    title: '第2章｜現在地と根っこの原因（なぜ今それが起きているのか）',
    one_rule: 'いま心身で起きている現象を1本に貫く法則（80〜120文字）',
    scene: '日常の現場の裏側で起きている連動の描写（回答のなぞりではなく、神経・代謝・感情がどう連鎖しているかの1コマ、350〜450文字）',
    root_cause: '本人が見落としやすい「根っこの原因」——体内の相反構造・体重引力・五感感度・慢性警戒がどの因果で結びついているかを原因層まで解体（650〜800文字）',
    baseline_correction: '基準点補正と維持コストの正体——「頑張りが足りない」「これが普通」という誤認を反転させ、無意識に払い続けているエネルギー代の仕組みを明かす（550〜700文字）',
    dasha_and_external: '現在の時期の風（マハー／アンタル・ダシャー）と最近の急変・外的要因が、いまの現在地をどう増幅または揺らしているか（400〜550文字）'
  }
}, null, 2)}`,

    part3: `${header}

【担当パート】第3章｜ギャップと星からの先読み仮説（まだ言語化されていない盲点）
※このパートだけで合計 2,400〜2,800文字程度の重厚な鑑定文を書いてください。特に「星からの先読み仮説4件」は、ユーザーが設問で答えていない領域へ星と器の法則から踏み込み、「なぜそこまで分かるのか」とハッとさせる具体性で書いてください。

【出力 JSON スキーマ】
${JSON.stringify({
  chapter3_gap: {
    title: '第3章｜ギャップと星からの先読み仮説（まだ言語化されていない盲点）',
    gap_four: {
      suppressed: '抑えられている力——本来持っているのに今ブレーキがかかっている資質と、その理由（220〜300文字）',
      amplified: '濃く出ている動き——今の環境や時期の風で過剰に表へ出ている反応と、その代償（220〜300文字）',
      dormant: 'まだ眠っている側面——本人が自覚しにくい第3の潜在力と、それが目を覚ます条件（220〜300文字）',
      aligned: 'ずっと重なっている軸——年齢や環境が変わっても揺らがない、一生モノの核となる軸（220〜300文字）'
    },
    exhaustion_chain: [
      '消耗連鎖1（引き金）: 何が最初のスイッチになるか（120〜160文字）',
      '消耗連鎖2（無意識の防御）: 神経と身体がどう身構えるか（120〜160文字）',
      '消耗連鎖3（表面化するサイン）: 日常のどこに違和感が出るか（120〜160文字）',
      '消耗連鎖4（逆効果の悪循環）: 良かれと思った対処がなぜ裏目に出やすいか（120〜160文字）',
      '消耗連鎖5（限界点とブレーキ）: どこで強制停止が起きるか、その手前の合図（120〜160文字）'
    ],
    hypotheses: [
      { type: 'timeline', title: '時期の先読み仮説（簡潔な見出し）', body: '回答には書かれていない「過去の転換期やここ数年の変化」をダシャーと器から先読み（300〜380文字）' },
      { type: 'domain_jump', title: '別領域への波及仮説（簡潔な見出し）', body: '体調だけでなく仕事・お金・人間関係・選択の癖に同じ構造がどう波及しているかを先読み（300〜380文字）' },
      { type: 'dormant_third', title: '眠っている第3の質の仮説（簡潔な見出し）', body: '本人の自己イメージとは裏腹に、特定の条件下で顔を出しやすいもう一つの側面を先読み（300〜380文字）' },
      { type: 'dual_gap', title: '二層ギャップの仮説（簡潔な見出し）', body: '周囲からの見え方と本人の内側の実感との間に生まれやすい誤解や孤独感の構造を先読み（300〜380文字）' }
    ]
  }
}, null, 2)}`,

    part4: `${header}

【担当パート】第4章｜あなたの取扱説明書（古典アーユルヴェーダの性質相性・判断基準・自己解釈の転換）
※このパートは合計 2,400〜3,000文字程度で書いてください。
※【厳禁】「暖房は〇℃にする」「〇分間座る」「〇〇を先に食べる」「2〜4週間で改善する」といった、医学的・個人別の効果保証ができない現代ライフハック・処方箋・改善の約束を一切禁止します。
※【グローバル普遍ルール】将来の多言語・世界展開を前提とし、特定の国・文化・宗教・食材に依存する表現（ギー、特定インド産ハーブ、オイル塗布儀礼、沐浴、味噌汁や特定国の料理名など）は一切禁止します。世界中どの地域・文化・食習慣の読者でもそのまま応用できる「普遍的な性質の相性（温冷・乾潤・軽重・動静・刺激の強弱・六味の性質）」と判断基準だけで書いてください。
※確定データの「逆効果になりやすい定番ケアの傾向」は別枠で列挙せず、該当する領域の landmine（乱れやすい地雷・悪化条件）へ自然に統合してください。
※「〇〇してください」という押し付けではなく、①5000年の古典アーユルヴェーダ体系上の『性質の相性（同質は増やし、異質は鎮める：温冷・乾潤・軽重・動静・六味・アグニ等）』、②この方の出生図・相反構造・維持コストから見た『避けるべき地雷と、迷った時の判断基準』、③『これまでの誤解 → 構造から見た本来の解釈』で、読者が一生使える「自分の取扱説明書」として書いてください。

【出力 JSON スキーマ】
${JSON.stringify({
  chapter4_next: {
    title: '第4章｜あなたの取扱説明書（地雷・古典アーユルヴェーダの性質相性・判断基準）',
    handbook: {
      constitution: {
        landmine: '体質・自律神経が崩れやすい典型的な地雷・悪化条件（80〜120文字）',
        classical_principle: '古典アーユルヴェーダ（グナ＝性質の法則）から見た相性——この方の器で増やすと乱れやすい性質（例：乾・冷・動・鋭など）と、体系上バランスを取りやすい反対の性質（150〜210文字）',
        decision_rule: '日々の選択で迷った時の判断基準（「〇〇しろ」ではなく、どういう物差しで選べば自分を削りにくいか、100〜150文字）'
      },
      food_digestion: {
        landmine: '食・消化・体重バランスが乱れやすい条件や思い込み（80〜120文字）',
        classical_principle: '古典アーユルヴェーダの消化力（アグニ）と六味（甘・酸・塩・辛・苦・渋）・温冷乾潤の性質から見た相性。ダイエット法や個別レシピの押し付けは禁止（150〜210文字）',
        decision_rule: '食事や外食・間食を選ぶ時の判断基準（100〜150文字）'
      },
      sensory_space: {
        landmine: '神経の維持コストを無自覚に跳ね上げる空間・五感の環境地雷（80〜120文字）',
        classical_principle: '五感と五大元素（空・風・火・水・地）の性質から見た、この方の器が消耗しやすい刺激の質と落ち着きやすい環境条件（150〜210文字）',
        decision_rule: '住まい・作業場所・滞在先を選ぶ／見直す時の判断基準（100〜150文字）'
      },
      boundaries: {
        landmine: '対人関係・仕事で限界を超えて消耗しやすい関わり方の地雷（80〜120文字）',
        classical_principle: 'この方の器・防御モード・消耗連鎖の構造から見て、エネルギーが漏れやすい関係性と、自然に保てる距離感の性質（150〜210文字）',
        decision_rule: '依頼・予定・人付き合いを引き受けるか断るか迷った時の判断基準（100〜150文字）'
      },
      astro_reposition: {
        landmine: '現在のダシャー期や星回りと噛み合わなくなりやすい頑張り方・立ち位置の地雷（80〜120文字）',
        classical_principle: '出生図の月・月宿・惑星配置と現在のダシャー（確定データのみ）から見て、この方が本来の力を発揮しやすい環境・役割の性質（150〜210文字）',
        decision_rule: '仕事・役割・活動の場を選び直す時の判断基準（100〜150文字）'
      }
    },
    perspective_shifts: [
      {
        domain: '朝の重さ・動き出しにくさ',
        old_view: 'これまで抱きやすかった誤解や自己否定（例：気合が足りない、怠けている等、70〜100文字）',
        structural_view: '器・性質・星回りの構造から見た本来の解釈（効果保証ではなく、自分の見方がどう変わるか、100〜140文字）'
      },
      {
        domain: '空間・五感への敏感さ',
        old_view: 'これまでの誤解（70〜100文字）',
        structural_view: '構造から見た本来の解釈（100〜140文字）'
      },
      {
        domain: '食・体重・代謝の揺れ',
        old_view: 'これまでの誤解（70〜100文字）',
        structural_view: '構造から見た本来の解釈（100〜140文字）'
      },
      {
        domain: '対人疲れ・帰宅後の電池切れ',
        old_view: 'これまでの誤解（70〜100文字）',
        structural_view: '構造から見た本来の解釈（100〜140文字）'
      },
      {
        domain: '自分の中の矛盾感',
        old_view: 'これまでの誤解（70〜100文字）',
        structural_view: '構造から見た本来の解釈（100〜140文字）'
      }
    ]
  }
}, null, 2)}`,

    part5: `${header}

【担当パート】第5章｜今後の生き方と中長期ロードマップ（ダシャー切替・今後3〜5年の時期別エネルギー予報・人生設計）
※このパートだけで合計 2,600〜3,200文字程度の重厚な鑑定文を書いてください。単なる体調ケアで終わらせず、この方の出生図・器・ダシャーの流れを踏まえた「今後3〜5年の時期別エネルギー予報年表」「これからの生き方の軸」「力の注ぎ先と手放してよい役割」まで書き切ってください。

【出力 JSON スキーマ】
${JSON.stringify({
  chapter5_life: {
    title: '第5章｜今後の生き方と中長期ロードマップ（ダシャー切替と人生設計）',
    dasha_forecast: '現在の大周期・小周期から次のダシャー切替（確定データの期間・支配星のみ使用）にかけて、心身の風向きがどう移り変わるか。追い風の活かし方と調整期の構え方（500〜650文字）',
    energy_timeline: [
      {
        period: '確定データの開始〜終了年月（例：2026-10〜2028-04。確定データに無い年月は創作禁止）',
        dasha_label: 'マハー×アンタル支配星（例：土星 × 金星）',
        dosha_wind: 'この時期に吹くドーシャの風と性質（30〜50文字）',
        stance: 'この時期の基本スタンス（例：土台固め・調整期／拡大・攻め時／切り替え準備期など、15〜25文字）',
        guidance: 'この期間に心身のどこへ負荷が寄りやすく、どんなエネルギー配分と立ち位置を選ぶと実りやすいか（150〜200文字）'
      }
    ],
    life_direction: '今後の生き方の軸——この器と星回りを持つ人が、自分を削らずに本来の実力と納得感を育てていくための働き方・暮らし方・人間関係の設計図（550〜700文字）',
    energy_allocation: 'これからの人生で「力を注ぐと大きく実る領域」と「もう手放してよい役割・思い込み」（450〜600文字）',
    closing_message: '迷った時や疲れた時に読み返すための、静かで力強い結びの言葉（250〜350文字）'
  }
}, null, 2)}
※ energy_timeline は、確定データの「今後3〜5年の小周期（アンタル・ダシャー）年表」にある期間を時系列に4〜5件返してください（確定データの年月・支配星を厳守すること）。`
  };
}

// 単体テスト・後方互換用の統合プロンプト生成関数
function buildAyurPrompt(analysis, astro, opts = {}) {
  const parts = buildAyurPartPrompts(analysis, astro, opts);
  return `${parts.part1}\n\n---\n\n${parts.part2}\n\n---\n\n${parts.part3}\n\n---\n\n${parts.part4}\n\n---\n\n${parts.part5}`;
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
      if (LAGNA_TEST.test(text)) lagnaFound.push(h.type || 'hypothesis');
    }
    const nonNoteBody = { ...bodyOnly };
    if (nonNoteBody.conclusion_card && typeof nonNoteBody.conclusion_card === 'object') {
      const { tob_unknown_note, ...restCc } = nonNoteBody.conclusion_card;
      nonNoteBody.conclusion_card = restCc;
    }
    if (LAGNA_TEST.test(collectStrings(nonNoteBody).join('\n')) && !lagnaFound.length) {
      lagnaFound.push('body');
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

function toText(val) {
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val)) return val.map((x) => String(x || '').trim()).filter(Boolean).join('\n\n');
  return '';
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
  clean.chapter1_blueprint.astro_roots = toText(clean.chapter1_blueprint.astro_roots);
  clean.chapter1_blueprint.hidden_architecture = toText(clean.chapter1_blueprint.hidden_architecture);
  clean.chapter1_blueprint.strengths_and_traps = toText(clean.chapter1_blueprint.strengths_and_traps);
  const rawPdm = Array.isArray(clean.chapter1_blueprint.planet_dosha_map) ? clean.chapter1_blueprint.planet_dosha_map : [];
  clean.chapter1_blueprint.planet_dosha_map = rawPdm
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      planet: String(row.planet || ''),
      dosha_nature: String(row.dosha_nature || ''),
      load_tendency: String(row.load_tendency || ''),
      recovery_anchor: String(row.recovery_anchor || '')
    }))
    .filter((row) => row.planet || row.load_tendency);

  clean.chapter2_current = (clean.chapter2_current && typeof clean.chapter2_current === 'object') ? clean.chapter2_current : {};
  clean.chapter2_current.paragraphs = toStringArray(clean.chapter2_current.paragraphs);
  clean.chapter2_current.root_cause = toText(clean.chapter2_current.root_cause);
  clean.chapter2_current.dasha_and_external = toText(clean.chapter2_current.dasha_and_external);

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
  const rawHb = (clean.chapter4_next.handbook && typeof clean.chapter4_next.handbook === 'object')
    ? clean.chapter4_next.handbook
    : ((clean.chapter4_next.tool_catalog && typeof clean.chapter4_next.tool_catalog === 'object') ? clean.chapter4_next.tool_catalog : {});
  const normHandbookItem = (v) => {
    if (!v) return null;
    if (typeof v === 'string') return { landmine: '', classical_principle: v.trim(), decision_rule: '' };
    if (typeof v === 'object') {
      return {
        landmine: toText(v.landmine || v.avoid || v.trigger),
        classical_principle: toText(v.classical_principle || v.why || v.action),
        decision_rule: toText(v.decision_rule || (v.classical_principle ? '' : v.action))
      };
    }
    return null;
  };
  clean.chapter4_next.handbook = {
    constitution: normHandbookItem(rawHb.constitution),
    food_digestion: normHandbookItem(rawHb.food_digestion),
    sensory_space: normHandbookItem(rawHb.sensory_space),
    boundaries: normHandbookItem(rawHb.boundaries),
    astro_reposition: normHandbookItem(rawHb.astro_reposition)
  };
  const rawPs = Array.isArray(clean.chapter4_next.perspective_shifts)
    ? clean.chapter4_next.perspective_shifts
    : (Array.isArray(clean.chapter4_next.before_after) ? clean.chapter4_next.before_after : []);
  clean.chapter4_next.perspective_shifts = rawPs
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      domain: String(row.domain || ''),
      old_view: String(row.old_view || row.before || ''),
      structural_view: String(row.structural_view || row.after || '')
    }));

  clean.chapter5_life = (clean.chapter5_life && typeof clean.chapter5_life === 'object') ? clean.chapter5_life : {};
  clean.chapter5_life.dasha_forecast = toText(clean.chapter5_life.dasha_forecast || clean.chapter4_next.dasha_forecast);
  const rawEt = Array.isArray(clean.chapter5_life.energy_timeline) ? clean.chapter5_life.energy_timeline : [];
  clean.chapter5_life.energy_timeline = rawEt
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      period: String(row.period || ''),
      dasha_label: String(row.dasha_label || ''),
      dosha_wind: String(row.dosha_wind || ''),
      stance: String(row.stance || ''),
      guidance: String(row.guidance || '')
    }))
    .filter((row) => row.period || row.guidance);
  clean.chapter5_life.life_direction = toText(clean.chapter5_life.life_direction);
  clean.chapter5_life.energy_allocation = toText(clean.chapter5_life.energy_allocation);
  clean.chapter5_life.closing_message = toText(clean.chapter5_life.closing_message);

  if (!birthTimeKnown) {
    clean = replaceInObject(clean, (s) => s.replace(LAGNA_WORDS, '月と惑星の配置'));
    clean.conclusion_card.tob_unknown_note = TOB_UNKNOWN_NOTE;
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

function hasText(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

function hasHandbookText(val) {
  if (hasText(val)) return true;
  if (val && typeof val === 'object') {
    return hasText(val.classical_principle) || hasText(val.decision_rule) || hasText(val.action);
  }
  return false;
}

const PART_VALIDATORS = {
  part1: (obj) => Boolean(
    obj?.conclusion_card && hasText(obj.conclusion_card.vessel_title) && hasText(obj.conclusion_card.state_summary)
    && obj?.chapter1_blueprint && hasText(obj.chapter1_blueprint.lead) && hasText(obj.chapter1_blueprint.astro_roots)
  ),
  part2: (obj) => Boolean(
    obj?.chapter2_current && hasText(obj.chapter2_current.one_rule) && hasText(obj.chapter2_current.root_cause)
  ),
  part3: (obj) => Boolean(
    obj?.chapter3_gap
    && obj.chapter3_gap.gap_four && hasText(obj.chapter3_gap.gap_four.suppressed)
    && Array.isArray(obj.chapter3_gap.hypotheses)
    && obj.chapter3_gap.hypotheses.length >= 4
    && obj.chapter3_gap.hypotheses.slice(0, 4).every((h) => h && hasText(h.body))
  ),
  part4: (obj) => {
    const ch4 = obj?.chapter4_next;
    const hb = ch4?.handbook || ch4?.tool_catalog;
    const ps = Array.isArray(ch4?.perspective_shifts) ? ch4.perspective_shifts : ch4?.before_after;
    return Boolean(
      ch4 && hb
      && hasHandbookText(hb.constitution)
      && hasHandbookText(hb.food_digestion)
      && hasHandbookText(hb.sensory_space)
      && hasHandbookText(hb.boundaries)
      && hasHandbookText(hb.astro_reposition)
      && Array.isArray(ps)
      && ps.length >= 3
      && ps.every((r) => r && hasText(r.old_view || r.before) && hasText(r.structural_view || r.after))
    );
  },
  part5: (obj) => Boolean(
    obj?.chapter5_life && hasText(obj.chapter5_life.dasha_forecast) && hasText(obj.chapter5_life.life_direction)
  )
};

async function generateOnePart(partKey, prompt, { apiKey, models, birthTimeKnown, deadline }) {
  let lastValid = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (deadline && Date.now() >= deadline - 6000) break;
    const p = attempt === 0
      ? prompt
      : `${prompt}\n\n【再生成指示】前回出力に禁止語または制約違反がありました。禁止語と時刻不明時のラグナ言及を完全に排除し、指定スキーマの有効なJSONのみで十分な文字量で出力してください。`;
    const timeoutMs = deadline ? Math.min(38000, Math.max(12000, deadline - Date.now() - 2000)) : 35000;
    const res = await generateWithGemini(apiKey, models, p, timeoutMs, deadline, { firstCapMs: 24000 });
    const parsed = parseJsonResponse(res?.json || res?.data || res?.text || null);
    if (!PART_VALIDATORS[partKey](parsed)) continue;
    lastValid = parsed;
    const check = findViolations(parsed, { birthTimeKnown });
    if (check.ok) return { ok: true, data: parsed };
  }
  if (lastValid) return { ok: true, data: lastValid };
  return { ok: false, data: null };
}

// 5章並列生成（10,000文字級）。一部パート失敗時は fallbackReport で欠損パートだけ補完。
async function generateAyurReport(analysis, astro, {
  apiKey,
  models,
  lang = 'ja',
  selectedTexts = [],
  selectedByBlock = null,
  spikeTexts = [],
  fallbackReport = null,
  deadline
} = {}) {
  if (!apiKey) return null;
  const resolvedModels = Array.isArray(models) && models.length
    ? models
    : await listGeminiModels(apiKey);
  const prompts = buildAyurPartPrompts(analysis, astro, {
    lang,
    selectedTexts,
    selectedByBlock,
    spikeTexts
  });
  const partKeys = ['part1', 'part2', 'part3', 'part4', 'part5'];
  const results = await Promise.all(
    partKeys.map((k) => generateOnePart(k, prompts[k], {
      apiKey,
      models: resolvedModels,
      birthTimeKnown: Boolean(analysis.birth_time_known),
      deadline
    }))
  );

  const okCount = results.filter((r) => r.ok).length;
  if (okCount === 0) return null;

  const base = fallbackReport ? JSON.parse(JSON.stringify(fallbackReport)) : {};
  for (let i = 0; i < partKeys.length; i += 1) {
    if (results[i].ok && results[i].data) {
      Object.assign(base, results[i].data);
    }
  }
  const clean = sanitizeAyurReport(base, { birthTimeKnown: Boolean(analysis.birth_time_known) });
  clean._ai_parts_ok = okCount;
  clean._ai_parts_total = partKeys.length;
  return clean;
}

function countReportChars(report) {
  if (!report || typeof report !== 'object') return 0;
  const { footer, oil_safety_note, _ai_parts_ok, _ai_parts_total, ...body } = report;
  return collectStrings(body).join('').length;
}

module.exports = {
  OIL_SAFETY_NOTE,
  TOB_UNKNOWN_NOTE,
  typeDisplayName,
  buildAyurPrompt,
  buildAyurPartPrompts,
  findViolations,
  sanitizeAyurReport,
  generateAyurReport,
  countReportChars,
  PART_VALIDATORS
};
