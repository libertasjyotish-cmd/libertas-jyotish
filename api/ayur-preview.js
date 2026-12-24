// アーユル・クンダリ テストプレビューAPI: POST /api/ayur-preview
// 決済・Gemini連携前のテストページ向け。ローカル天体計算（astronomy-engine）＋非公開解析エンジンで
// 内部ラベルを一切漏らさずに4章構成レポートJSONを返す。
const { Body, Ecliptic, GeoVector, SiderealTime } = require('astronomy-engine');
const { rules, analyzeAyur } = require('./_ayur-engine');
const { typeDisplayName, sanitizeAyurReport, TOB_UNKNOWN_NOTE } = require('./_ayur-prompt');

const SIGN_ORDER = [
  '牡羊座', '牡牛座', '双子座', '蟹座', '獅子座', '乙女座',
  '天秤座', '蠍座', '射手座', '山羊座', '水瓶座', '魚座'
];
const NAKSHATRA_ORDER = [
  'アシュヴィニー', 'バラニー', 'クリッティカー', 'ローヒニー', 'ムリガシラス', 'アールドラー',
  'プナルヴァス', 'プシャ', 'アーシュレーシャ', 'マガー', 'プールヴァ・パールグニー',
  'ウッタラ・パールグニー', 'ハスタ', 'チトラ', 'スヴァーティ', 'ヴィシャーカー', 'アヌラーダ',
  'ジェーシュタ', 'ムーラ', 'プールヴァ・アシャーダー', 'ウッタラ・アシャーダー', 'シュラヴァナ',
  'ダニシュター', 'シャタビシャ', 'プールヴァ・バードラパダー', 'ウッタラ・バードラパダー', 'レーヴァティー'
];

const CHIP_TEXT_MAP = new Map(rules.chips.map((c) => [c.id, c.text]));

const DOSHA_NATURAL_JA = {
  V: '風と空間の軽やかな動き（高感度な神経・スピード・変化）',
  P: '火と熱の鋭い集中力（焦点・推進・判断のキレ）',
  K: '水と大地の落ち着いた器（持久力・蓄積・安定感）'
};

const STATE_DESC_JA = {
  MASKED_V_DEFENSE: '外側からは静かに見えても、内側では警戒と神経の張りつめが先に動いている状態です。',
  MASKED_P_REBOUND: '集中と推進で燃え続けたあとの反動として、電池が切れたように動きが止まっている状態です。',
  OVERDRIVE: '生まれ持った器のバランス以上に、いまの動きが一方向へ強く振り切れている状態です。',
  ALIGN: '生まれ持った器の質と、いま日常で出ている動きの方向が近く重なっている状態です。'
};

const GUARD_TEXT_JA = {
  DARK_ROOM_PLUS_BGM: '部屋を暗くしてBGMやヒーリング音楽を流し続けるリラックス法（光が減り音が入るほど神経が休まりにくい構造になっています）',
  EARLY_WAKE_COLD_STIM: '気合での早起きや冷水などの強い朝刺激（警戒が乗った朝に強い刺激を足すと、かえって消耗が早まりやすい構造です）',
  PUSH_THROUGH_SELF_CRIT: '止まった時に「甘えだ」と自分を叱って押し切るやり方（すでに燃え尽き反動が出ているため、追い打ちで回復が遅れやすい構造です）',
  EXTRA_DIET_RESTRICTION: 'すでにセーブしている上からのさらなる食事制限（維持コストをさらに上げるだけで、安心感が削られやすい構造です）',
  FORCED_SMILE_SUPPRESSION: '限界が近いのに人前で笑顔を作り続けて押し込める対応（内向きの遮断が深まりやすい構造です）',
  SCENT_OVERLAYER: '苦手なにおいを別の強いアロマや芳香剤で上書きする対処（香りの刺激が重なり、空間の疲れが増えやすい構造です）',
  WHOLE_ROOM_OVERHEAT: '足先の冷えを取るために部屋全体の暖房を強く上げ続けること（頭や顔のほてりだけが増し、息苦しさにつながりやすい構造です）'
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

const CASE_A_SAMPLE_INPUT = {
  birth: { dob: '1970-01-09', tob: '13:31', tob_unknown: false, city: '東京都千代田区' },
  selected_chips: [
    '1-1a', '1-2', '1-3', '1-4a', '1-5', '1-6', '1-7', '1-8a', '1-10a', '1-11a', '1-12', '1-13', '1-14',
    '2-4', '2-5', '3-1', '3-2', '4-1',
    '5-3', '5-4', '5-5', '5-7a', '5-10', '5-11',
    '6-1', '6-4', '6-5', '6-7'
  ],
  time_axis: 'T1',
  meta_check: 'M4',
  external_factors: []
};

function normDeg(d) {
  return ((d % 360) + 360) % 360;
}

// ラヒリ歳差の近似式（J2000 基準 23.853° + 年50.29"）
function lahiriAyanamsa(date) {
  const year = date.getUTCFullYear() + (date.getUTCMonth() + date.getUTCDate() / 30) / 12;
  return 23.853 + (year - 2000) * (50.29 / 3600);
}

// 平均月の昇交点（ラーフ）の黄経近似
function meanRahuTropical(date) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525.0;
  return normDeg(125.04452 - 1934.136261 * T);
}

// ローカル天体計算（日本標準時 JST 前提、東京基準緯度経度）
function computeLocalAstro({ dob, tob, tobUnknown }) {
  const timeStr = tobUnknown || !tob ? '12:00' : tob;
  const date = new Date(`${dob}T${timeStr}:00+09:00`);
  if (Number.isNaN(date.getTime())) return null;

  const ayan = lahiriAyanamsa(date);
  const lat = 35.694;
  const lon = 139.754;

  // Ascendant（黄道上昇点）
  const gmst = SiderealTime(date);
  const lstDeg = normDeg(gmst * 15 + lon);
  const ramc = (lstDeg * Math.PI) / 180;
  const eps = (23.4393 * Math.PI) / 180;
  const latR = (lat * Math.PI) / 180;
  const ascRad = Math.atan2(Math.cos(ramc), -(Math.sin(ramc) * Math.cos(eps) + Math.tan(latR) * Math.sin(eps)));
  const sidAsc = normDeg((ascRad * 180) / Math.PI - ayan);
  const ascSignIdx = Math.floor(sidAsc / 30);
  const ascSignKey = SIGN_ORDER[ascSignIdx];

  const makeEntry = (key, sidLon) => {
    const signIdx = Math.floor(sidLon / 30);
    const signKey = SIGN_ORDER[signIdx];
    const nakIdx = Math.floor(sidLon / (360 / 27));
    const nakshatraKey = NAKSHATRA_ORDER[nakIdx] || '';
    const house = ((signIdx - ascSignIdx + 12) % 12) + 1;
    return { key, signKey, sign: signKey, nakshatraKey, nakshatra: nakshatraKey, house };
  };

  const planets = [makeEntry('Ascendant', sidAsc)];
  for (const b of ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn']) {
    const ecl = Ecliptic(GeoVector(Body[b], date, true));
    planets.push(makeEntry(b, normDeg(ecl.elon - ayan)));
  }
  const rahuSid = normDeg(meanRahuTropical(date) - ayan);
  planets.push(makeEntry('Rahu', rahuSid));
  planets.push(makeEntry('Ketu', normDeg(rahuSid + 180)));

  const moon = planets.find((p) => p.key === 'Moon');
  const sun = planets.find((p) => p.key === 'Sun');
  return {
    birth: { dob, tob: timeStr },
    planets,
    ascendant: tobUnknown ? null : { sign: ascSignKey },
    moon,
    sun,
    nakshatra: moon ? moon.nakshatraKey : '',
    dasha: { current: { maha: { planet: '現在の時期の星回り', planetKey: '', start: '', end: '' } } }
  };
}

function buildStructuredPreviewReport(analysis, astro, selectedChips) {
  const tobKnown = Boolean(analysis.birth_time_known);
  const vesselTitle = typeDisplayName(analysis);
  const trigDesc = DOSHA_NATURAL_JA[analysis.vikriti_trigger_primary] || DOSHA_NATURAL_JA.V;
  const stateDesc = STATE_DESC_JA[analysis.state_mode] || STATE_DESC_JA.ALIGN;

  const flags = [];
  if (analysis.env_sensitivity === 'HIGH') flags.push('環境・五感の高感度センサー');
  if (analysis.control_cost_level === 'HIGH') flags.push('無意識の維持コストが高い状態');
  else if (analysis.control_cost_level === 'MEDIUM') flags.push('一定の自己調整でバランスを保持');
  if (analysis.chronic_vigilance) flags.push('休日も警戒が完全に切れにくい傾向');
  if (analysis.boundary) flags.push('生まれの器と実感の二層境界');
  if (!flags.length) flags.push('器と現在の動きが素直に重なる傾向');

  const topPairs = (analysis.contradiction_pairs || [])
    .slice(0, 3)
    .map((n) => PAIR_DESC_JA[n])
    .filter(Boolean);

  const guards = (analysis.guard_ng_codes || [])
    .map((c) => GUARD_TEXT_JA[c])
    .filter(Boolean);
  if (!guards.length) {
    guards.push('体質診断のラベルに合わせて、今の生活リズムを無理に作り替えること（合っていないと感じた定番ケアはスルーして問題ありません）');
  }

  const ascSentence = tobKnown && astro?.ascendant?.sign
    ? `出生図では、上昇宮（${astro.ascendant.sign}）が示す土台の器に、月星座（${astro.moon?.sign || ''}）と月宿（${astro.nakshatra || ''}）の感受性が重なる構造になっています。`
    : `出生時刻が未入力のため、月星座（${astro.moon?.sign || ''}）と月宿（${astro.nakshatra || ''}）、および惑星全体の配置を中心に読み解いています。`;

  const pickedExamples = (selectedChips || [])
    .slice(0, 3)
    .map((id) => CHIP_TEXT_MAP.get(id))
    .filter(Boolean);

  const dashaRoleJa = {
    AMPLIFIER: '元から持つ質を、今の時期の風がさらに大きく照らし出している流れ',
    ORIGIN: 'ここ数ヶ月〜数年の時期の切り替わりが、今の反応を引き出している流れ',
    MIXED_ORIGIN_AMPLIFIER: '昔からのクセに、最近の時期の風が重なって表面化している流れ',
    CYCLE_SWITCH: '季節や時期の波に合わせて、表に出る質が入れ替わりやすい流れ'
  }[analysis.dasha_role] || '時期の風と器が響き合っている流れ';

  const rawReport = {
    mode: 'test_preview',
    conclusion_card: {
      vessel_title: vesselTitle,
      current_motion: `${trigDesc}が前面に出ています`,
      state_summary: stateDesc,
      flags,
      season_wind: dashaRoleJa,
      tob_unknown_note: tobKnown ? '' : TOB_UNKNOWN_NOTE
    },
    chapter1_blueprint: {
      title: '第1章｜宿命（生まれ持った器）',
      lead: `あなたの土台には「${vesselTitle}」という固有の設計が流れています。表面の印象だけで一つの型に押し込めるとズレが出やすい器です。`,
      paragraphs: [
        ascSentence,
        '一般的な体質チェックでは「太っていない＝軽くて乾いた体質」「動けない＝重くてのんびりした体質」と単純に分類されがちですが、星の配置と実生活の引力は別の層で動いています。',
        'この章の本番版では、出生図の惑星・星座・月宿・時期の掛け合わせから、回答には入力されていない生まれ持った資質の輪郭を詳しく書き下ろします。'
      ]
    },
    chapter2_current: {
      title: '第2章｜現在地（いま起きている1本の法則）',
      one_rule: `いま起きている反応は「${stateDesc.replace(/。$/, '')}」という1本の法則で説明がつきます。`,
      scene: topPairs.length
        ? `たとえば「${topPairs.join('」「')}」といった一見すると矛盾する場面が同時に起きているのは、器とセンサーが別々の速度で働いているためです。`
        : (pickedExamples.length
          ? `選んでいただいた「${pickedExamples[0]}」などの場面は、今の体の省エネ反応として自然に起きている動きです。`
          : '日々の小さな反応は、性格の弱さではなく今の環境負荷に対する自然な調整として起きています。'),
      baseline_correction: analysis.control_cost_level === 'HIGH'
        ? '見た目や結果が保てているのは「楽に維持できている」からではなく、無意識に手前でセーブする維持コストを払い続けている構造になっています。'
        : '今の状態を「これが当たり前」と見過ごしやすい点に基準点のズレが起きやすい構造になっています。',
      paragraphs: [
        '同じ「動けない」「増えやすい」「眠れない」という結果であっても、背景にある引き金が違えば、合う整え方はまったく変わります。',
        '本番生成版では、あなたが選んだ全ブロックの場面を束ねて、一番エネルギーが漏れている接点を言語化します。'
      ]
    },
    chapter3_gap: {
      title: '第3章｜ギャップと星からの先読み仮説',
      gap_four: {
        suppressed: '本来の器の落ち着きや持久力が、日々の細かな警戒や調整コストの下に隠れやすい構造になっています。',
        amplified: `${trigDesc}が、今の環境や時期の風を受けて実際以上に濃く前に出ています。`,
        dormant: '負荷が下がった時にだけ顔を出す、静かな集中力と切り替えの柔らかさがまだ奥に控えています。',
        aligned: '自分のペースと空間の境界線が守られている時には、生まれの器と今の動きが無理なく重なります。'
      },
      exhaustion_chain: [
        '空間の刺激（風・音・におい・気配）や対人の調整で、気づかないうちに神経の余白が削られる',
        '頭や感覚が張りつめたまま夜を迎え、回復しきらない状態で次の朝を立ち上げる',
        '体は重く止まりたがるのに頭だけは回り続け、さらに自己調整のコストが増えていく'
      ],
      hypotheses: [
        {
          type: 'timeline',
          title: '時期の切り替わりに関する先読み',
          body: `月星座（${astro.moon?.sign || '生まれの月'}）と時期の流れから見ると、ここ数年の中で「それまで平気だった環境刺激や人付き合いの負荷」が急に重く感じ始めた節目があった可能性があります。`
        },
        {
          type: 'domain_jump',
          title: '別領域への波及に関する先読み',
          body: '体の反応だけでなく、仕事や作業の場面でも「納得できる見通しや安心できる空間が確保できた途端に、別人のように一気に進む」という波が出やすい構造になっています。'
        },
        {
          type: 'dormant_third',
          title: 'まだ眠っている第3の質に関する先読み',
          body: `月宿（${astro.nakshatra || '生まれの月宿'}）の質から見ると、無理に外へ合わせず自分のリズムに戻れた時には、周囲が驚くほど粘り強く本質を掘り下げる力が表に出やすい傾向があります。`
        },
        {
          type: 'dual_gap',
          title: '周囲からの印象と内側のギャップに関する先読み',
          body: '周りからは「落ち着いている」「そつなくこなしている」と見られやすい一方で、内側では常に数手先まで気を配って帳尻を合わせている感覚があるかもしれません。'
        }
      ]
    },
    chapter4_next: {
      title: '第4章｜今後（やらなくていいことと手札）',
      dasha_forecast: `${dashaRoleJa}の中にあります。今の時期は「頑張って整える」よりも、無意識に払い続けている維持コストを一つ減らす方が変化が出やすいタイミングです。`,
      no_need_cares: guards,
      tool_catalog: {
        constitution: '気が向いた時だけ、冷えやすい末端だけ局所的に温め、頭や部屋全体は熱をこもらせないという手札もあります。合わなくてもスルーして問題ありません。',
        sensory_space: '自然光や換気など安心できる条件を先に残し、直接当たる機械風や残る人工の香りだけを物理的に避ける配置換えという手札もあります。',
        boundaries: '人前で合わせたあとに「1人の無音・無予定の緩衝時間」を数分だけ挟むと、内向きの遮断まで進みにくくなる構造になっています。',
        astro_reposition: `月星座（${astro.moon?.sign || ''}）の安心条件に合わせ、生活のすべてを変えるのではなく「一番消耗が大きい1箇所の環境だけ」を先に調整する手札もあります。`
      },
      before_after: [
        { domain: '朝', before: '動けない自分を気合や刺激で無理に押し出そうとする', after: '警戒が乗っているサインとして扱い、立ち上げの摩擦を減らせる' },
        { domain: '環境', before: '「気にしすぎ」と我慢して空間の刺激を受け続ける', after: '自分のセンサーが反応する条件だけを静かに外せる' },
        { domain: '対人', before: '合わせたあとに突然ぐったり・遮断まで振り切る', after: '消耗する前に小さな余白を挟める' },
        { domain: '体型', before: '見た目と引力のズレにモヤモヤし、過度な制限を足す', after: '維持コストの正体を理解し、無理のない幅で扱える' },
        { domain: '自己認識', before: '「矛盾していてよく分からない体質」と感じる', after: '器・センサー・時期の3層でスッキリ説明がつく' }
      ]
    }
  };

  return sanitizeAyurReport(rawReport, { birthTimeKnown: tobKnown });
}

module.exports = (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  res.setHeader('Cache-Control', 'no-store');

  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const input = body.sample ? CASE_A_SAMPLE_INPUT : body;
  const birth = (input.birth && typeof input.birth === 'object') ? input.birth : {};

  const dob = String(birth.dob || '').trim();
  const tobUnknown = Boolean(birth.tob_unknown);
  const tob = tobUnknown ? '' : String(birth.tob || '').trim();
  const city = String(birth.city || '').trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    return res.status(400).json({ error: 'invalid_dob' });
  }
  if (!tobUnknown && tob && !/^([01]\d|2[0-3]):[0-5]\d$/.test(tob)) {
    return res.status(400).json({ error: 'invalid_tob' });
  }
  if (!city) {
    return res.status(400).json({ error: 'invalid_city' });
  }

  const selectedChips = Array.isArray(input.selected_chips) ? input.selected_chips.map(String) : [];
  const timeAxis = String(input.time_axis || 'T1');
  const metaCheck = String(input.meta_check || '');
  const externalFactors = Array.isArray(input.external_factors) ? input.external_factors.map(String) : [];
  const recentSpikes = Array.isArray(input.recent_spikes) ? input.recent_spikes.map(String) : [];

  const astro = computeLocalAstro({ dob, tob, tobUnknown });
  if (!astro) return res.status(400).json({ error: 'invalid_birth_datetime' });

  const analysis = analyzeAyur({
    astro,
    tobUnknown,
    selectedChips,
    timeAxis,
    recentSpikes,
    metaCheck,
    externalFactors
  });

  const report = buildStructuredPreviewReport(analysis, astro, selectedChips);

  // 内部ラベル（V/P/K・状態モード定数・採点スコア等）はクライアントへ一切返さない
  return res.status(200).json({
    ok: true,
    schema_version: rules.schema_version,
    meta: {
      dob,
      tob: tobUnknown ? '不明' : (tob || '12:00'),
      city,
      selected_count: analysis.selected_count
    },
    report
  });
};
