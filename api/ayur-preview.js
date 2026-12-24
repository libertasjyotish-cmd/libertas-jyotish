// アーユル・クンダリ テストプレビューAPI: POST /api/ayur-preview
// 出生地ジオコード（_geocode.js）＋タイムゾーン（_tz.js）＋出生図＆ヴィムショッタリーダシャー
// （Prokerala 優先、未接続・障害時はジオコード済み座標＋月黄経ベースダシャー算出にフォールバック）で
// 非公開解析エンジンを実行し、内部ラベルを一切漏らさずに4章構成レポートJSONを返す。
const { Body, Ecliptic, GeoVector, SiderealTime } = require('astronomy-engine');
const { geocodeBirthPlace } = require('./_geocode');
const { zoneForCoordinates, localDateTimeToIso } = require('./_tz');
const { fetchReportData } = require('./_astrology');
const { PLANET_JA } = require('./_dictionaries');
const { rules, analyzeAyur } = require('./_ayur-engine');
const { typeDisplayName, sanitizeAyurReport, generateAyurReport, countReportChars, TOB_UNKNOWN_NOTE } = require('./_ayur-prompt');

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

// ヴィムショッタリーダシャー（120年周期）の支配星順序と年数
const VIMSHOTTARI_SEQ = [
  { key: 'Ketu', years: 7 },
  { key: 'Venus', years: 20 },
  { key: 'Sun', years: 6 },
  { key: 'Moon', years: 10 },
  { key: 'Mars', years: 7 },
  { key: 'Rahu', years: 18 },
  { key: 'Jupiter', years: 16 },
  { key: 'Saturn', years: 19 },
  { key: 'Mercury', years: 17 }
];
const MS_PER_YEAR = 365.2425 * 86400000;

const CHIP_TEXT_MAP = new Map(rules.chips.map((c) => [c.id, c.text]));

const DOSHA_NATURAL_JA = {
  V: '風と空間の軽やかな動き（高感度な神経・スピード・変化）',
  P: '火と熱の鋭い集中力（焦点・推進・判断のキレ）',
  K: '水と大地の落ち着いた器（持久力・蓄積・安定感）'
};

const DOSHA_SHORT_JA = {
  V: '風と空間の感受性',
  P: '火と熱の集中力',
  K: '水と大地の持久力'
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

const WEIGHT_PATTERN_JA = {
  PURE_K: '体格・体重の土台に「蓄えて保ちやすい安定した引力」が素直に働いています。',
  PSEUDO_K_FROM_V: '一見すると増えやすく見えても、睡眠不足や神経の張りつめによるリズム乱れが重なっている構造です。',
  PSEUDO_K_FROM_P: '強い集中や緊張の反動で食欲のスイッチが入りやすくなっている構造です。',
  P_METABOLIC_FLEX: '動きや食事の変化に反応して上下しやすい、切り替えの速い代謝リズムを持っています。',
  WATER_RETENTION: '脂肪の増減よりも、水分や巡りの滞りによる日内・日別の揺れが出やすい構造です。',
  ACQUIRED_SHIFT: '昔と今で体重の動き方が変わっており、環境・生活リズムや時期の変化が強く影響しています。'
};

const EXTERNAL_FACTOR_NOTE_JA = {
  N_MED: '服薬や通院の影響がある場合は、体質の話だけで無理に抱え込まず、かかりつけの方針を最優先にしてください。',
  N_STRESS: '強い環境変化や仕事負荷が重なっている時期は、一時的な負荷反応が体質以上に濃く表れやすい構造になっています。',
  N_HORMONE: 'ホルモンバランスやライフステージの揺らぎが重なる時期は、普段より感覚や体温の波が出やすくなります。',
  N_SLEEP: '物理的な睡眠不足や勤務時間帯の変動が続いている場合は、まず休息時間の確保が最優先の土台になります。'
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

function fmtYm(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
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

// 月のサイデリアル黄経から120年周期ヴィムショッタリーダシャー（マハー＆アンタル）を算出
function computeVimshottariDasha(moonSidLon, birthDate, nowDate = new Date()) {
  const nakSpan = 360 / 27;
  const nakIdx = Math.floor(moonSidLon / nakSpan);
  const progress = (moonSidLon % nakSpan) / nakSpan;
  const startSeqIdx = nakIdx % 9;
  const nowMs = nowDate.getTime();
  let cursor = birthDate.getTime();

  let currentMaha = null;
  let currentAntar = null;
  let nextMaha = null;

  // 最大2周（240年）まで探索
  for (let i = 0; i < 18; i += 1) {
    const seq = VIMSHOTTARI_SEQ[(startSeqIdx + i) % 9];
    const fullYears = seq.years;
    const durYears = i === 0 ? fullYears * (1 - progress) : fullYears;
    const startMs = cursor;
    const endMs = startMs + durYears * MS_PER_YEAR;

    if (!currentMaha && nowMs >= startMs && nowMs < endMs) {
      currentMaha = {
        planet: PLANET_JA[seq.key] || seq.key,
        planetKey: seq.key,
        start: fmtYm(startMs),
        end: fmtYm(endMs)
      };
      // アンタルダシャー算出（マハーのフル期間を基準に、出生時初回マハーは逆算開始）
      const mahaFullStartMs = endMs - fullYears * MS_PER_YEAR;
      let aCursor = mahaFullStartMs;
      const mahaIdx = (startSeqIdx + i) % 9;
      for (let j = 0; j < 9; j += 1) {
        const aSeq = VIMSHOTTARI_SEQ[(mahaIdx + j) % 9];
        const aDurYears = (fullYears * aSeq.years) / 120;
        const aStart = aCursor;
        const aEnd = aStart + aDurYears * MS_PER_YEAR;
        if (nowMs >= aStart && nowMs < aEnd) {
          currentAntar = {
            planet: PLANET_JA[aSeq.key] || aSeq.key,
            planetKey: aSeq.key,
            start: fmtYm(aStart),
            end: fmtYm(aEnd)
          };
          break;
        }
        aCursor = aEnd;
      }
      const nextSeq = VIMSHOTTARI_SEQ[(startSeqIdx + i + 1) % 9];
      nextMaha = {
        planet: PLANET_JA[nextSeq.key] || nextSeq.key,
        planetKey: nextSeq.key,
        start: fmtYm(endMs)
      };
      break;
    }
    cursor = endMs;
  }

  return {
    current: {
      maha: currentMaha,
      antar: currentAntar
    },
    nextMaha
  };
}

// ローカル天体計算（ジオコード済み緯度経度＆ローカルタイムゾーン ISO を使用）
function computeLocalAstro({ dob, tob, tobUnknown, lat, lon, isoDatetime }) {
  const timeStr = tobUnknown || !tob ? '12:00' : tob;
  const date = new Date(isoDatetime);
  if (Number.isNaN(date.getTime())) return null;

  const ayan = lahiriAyanamsa(date);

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
    return { key, signKey, sign: signKey, nakshatraKey, nakshatra: nakshatraKey, house, sidLon };
  };

  const planets = [makeEntry('Ascendant', sidAsc)];
  let moonSidLon = 0;
  for (const b of ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn']) {
    const ecl = Ecliptic(GeoVector(Body[b], date, true));
    const sidLon = normDeg(ecl.elon - ayan);
    if (b === 'Moon') moonSidLon = sidLon;
    planets.push(makeEntry(b, sidLon));
  }
  const rahuSid = normDeg(meanRahuTropical(date) - ayan);
  planets.push(makeEntry('Rahu', rahuSid));
  planets.push(makeEntry('Ketu', normDeg(rahuSid + 180)));

  const moon = planets.find((p) => p.key === 'Moon');
  const sun = planets.find((p) => p.key === 'Sun');
  const dasha = computeVimshottariDasha(moonSidLon, date);

  return {
    birth: { dob, tob: timeStr, lat, lon },
    planets,
    ascendant: tobUnknown ? null : { sign: ascSignKey },
    moon,
    sun,
    nakshatra: moon ? moon.nakshatraKey : '',
    dasha
  };
}

function formatDashaPeriodText(dashaWind, astro) {
  const maha = dashaWind?.maha;
  const antar = dashaWind?.antar;
  if (!maha || !maha.planet) return '現在の時期の風';
  const mahaSpan = (maha.start && maha.end) ? `（${maha.start}〜${maha.end}）` : '';
  const antarPart = antar && antar.planet
    ? `／小周期：${antar.planet}${antar.end ? `（〜${antar.end}）` : ''}`
    : '';
  const nextPart = astro?.dasha?.nextMaha?.start
    ? `。次の大きな切り替わり目安は ${astro.dasha.nextMaha.start} 頃（${astro.dasha.nextMaha.planet}期）です`
    : '';
  return `大周期：${maha.planet}${mahaSpan}${antarPart}${nextPart}`;
}

function describeDoshaList(keys, fallback) {
  if (!Array.isArray(keys) || !keys.length) return fallback;
  return keys.map((k) => DOSHA_SHORT_JA[k]).filter(Boolean).join('・') || fallback;
}

function buildStructuredPreviewReport(analysis, astro, selectedChips, { approxNotice = null } = {}) {
  const tobKnown = Boolean(analysis.birth_time_known);
  const hasTrigger = Boolean(analysis.has_trigger_data);
  const lowLoad = Boolean(analysis.low_load_mode);
  const vesselTitle = typeDisplayName(analysis);
  const trigDesc = hasTrigger
    ? (DOSHA_NATURAL_JA[analysis.vikriti_trigger_primary] || DOSHA_NATURAL_JA.V)
    : null;
  const stateDesc = hasTrigger
    ? (STATE_DESC_JA[analysis.state_mode] || STATE_DESC_JA.ALIGN)
    : '日常の場面チェックが未選択のため、出生図から見た生まれ持った器の設計を中心に表示しています。';

  const flags = [];
  if (!hasTrigger) {
    flags.push('日常チェック未選択（出生図ベース表示）');
  } else {
    if (lowLoad) flags.push('軽めの傾向サイン（選択数が少ないため穏やかに算出）');
    if (analysis.env_sensitivity === 'HIGH') flags.push('環境・五感の高感度センサー');
    if (analysis.control_cost_level === 'HIGH') flags.push('無意識の維持コストが高い状態');
    else if (analysis.control_cost_level === 'MEDIUM') flags.push('一定の自己調整でバランスを保持');
    if (analysis.chronic_vigilance) flags.push('休日も警戒が完全に切れにくい傾向');
    if (analysis.boundary) flags.push('生まれの器と実感の二層境界');
    if ((analysis.baseline_bias || []).length) flags.push('「普通」と過小評価しやすい基準点バイアス');
    if (!flags.length) flags.push('器と現在の動きが素直に重なる傾向');
  }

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

  const dashaPeriodText = formatDashaPeriodText(analysis.dasha_wind, astro);
  const dashaWindDesc = analysis.dasha_wind?.primary_dosha
    ? DOSHA_SHORT_JA[analysis.dasha_wind.primary_dosha]
    : '時期の変化';

  const weightNote = (analysis.weight_patterns || [])
    .map((w) => WEIGHT_PATTERN_JA[w])
    .filter(Boolean)
    .slice(0, 2)
    .join(' ');

  const externalNotes = (analysis.external_factors || [])
    .map((code) => EXTERNAL_FACTOR_NOTE_JA[code])
    .filter(Boolean);

  const biasNote = (analysis.baseline_bias || []).length
    ? 'また、日常の負荷を「これくらい普通」と無意識に見過ごしやすい基準点バイアスも重なっています。'
    : '';

  const baselineCorrection = !hasTrigger
    ? '日常の場面チェックを入力すると、無意識に払っている維持コストや過去の診断が外れた理由まで具体的に補正されます。'
    : [
        analysis.control_cost_level === 'HIGH'
          ? '見た目や結果が保てているのは「楽に維持できている」からではなく、無意識に手前でセーブする維持コストを払い続けている構造になっています。'
          : '今の状態を「これが当たり前」と見過ごしやすい点に基準点のズレが起きやすい構造になっています。',
        weightNote,
        biasNote
      ].filter(Boolean).join(' ');

  const gf = analysis.gap_four || {};
  const gapFourText = {
    suppressed: gf.suppressed?.length
      ? `本来の器にある「${describeDoshaList(gf.suppressed, '落ち着きと持久力')}」が、日々の細かな警戒や調整コストの下に隠れやすい構造になっています。`
      : '本来の器の落ち着きや持久力が、日々の調整や遠慮の下に控えめに収まっている状態です。',
    amplified: hasTrigger
      ? `「${describeDoshaList(gf.amplified, trigDesc || '今の反応')}」が、現在の環境と${dashaWindDesc}の風を受けて実際以上に濃く前に出ています。`
      : `現在は${dashaPeriodText}にあり、時期の風として「${dashaWindDesc}」が意識されやすい流れです。`,
    dormant: `まだ使い切っていない「${describeDoshaList(gf.dormant, '静かな集中力と切り替えの柔らかさ')}」が、負荷が下がった時に顔を出す余白として奥に控えています。`,
    aligned: gf.aligned?.length
      ? `「${describeDoshaList(gf.aligned, '本来の軸')}」は、自分のペースと空間の境界線が守られている時にずっと変わらず重なり続ける固有仕様です。`
      : '自分のペースと空間の境界線が守られている時には、生まれの器と今の動きが無理なく重なります。'
  };

  const chain = analysis.consumption_chain || {};
  const exhaustionChain = chain.triggered
    ? [
        ...chain.matched_steps.map((s) => `【現在起きている連鎖】${s.label}`),
        ...chain.next_risk_steps.map((s) => `【次に起きやすい先回り注意点】${s.label}`)
      ]
    : (hasTrigger
      ? [
          '空間の刺激（風・音・におい・気配）や対人の調整で、気づかないうちに神経の余白が削られる',
          '頭や感覚が張りつめたまま夜を迎え、回復しきらない状態で次の朝を立ち上げる',
          '体は重く止まりたがるのに頭だけは回り続け、さらに自己調整のコストが増えていく'
        ]
      : [
          '日常チェックを入力すると、夕方〜夜〜翌朝にかけてエネルギーが漏れやすい固有の連鎖ルートを特定して表示します。'
        ]);

  const tobNoteParts = [
    tobKnown ? '' : TOB_UNKNOWN_NOTE,
    approxNotice || ''
  ].filter(Boolean).join(' ');

  const rawReport = {
    conclusion_card: {
      vessel_title: vesselTitle,
      core_insight: hasTrigger
        ? `生まれ持った「${vesselTitle}」の器と、いま前面に出ている「${trigDesc}」の間に生じたズレこそが、日常の消耗を生む根っこの構造です。`
        : `あなたの土台には「${vesselTitle}」の固有設計が流れており、星回りの風向きに合わせて力の出し方を整えることで本来の実力が静かに立ち上がります。`,
      current_motion: hasTrigger
        ? (lowLoad ? `${trigDesc}が軽めのサインとして表れています` : `${trigDesc}が前面に出ています`)
        : '日常チェック未選択のため、生まれ持った器を中心に表示しています',
      state_summary: stateDesc,
      flags,
      season_wind: `${dashaPeriodText}（${dashaRoleJa}）`,
      tob_unknown_note: tobNoteParts
    },
    chapter1_blueprint: {
      title: '第1章｜宿命と設計図（生まれ持った器と、星の根っこ）',
      lead: `あなたの土台には「${vesselTitle}」という固有の設計が流れています。表面の印象だけで一つの型に押し込めるとズレが出やすい器です。`,
      astro_roots: `${ascSentence} 現在の時期は${dashaPeriodText}にあたり、時期の風としては「${dashaWindDesc}」が器に働きかけやすいタイミングです。`,
      hidden_architecture: '一般的な体質チェックでは「太っていない＝軽くて乾いた体質」「動けない＝重くてのんびりした体質」と単純に分類されがちですが、星の配置と実生活の引力は別の層で動いています。表面の反応の裏で、無意識の防御や維持コストが静かに働いている構造を見抜くことが出発点になります。',
      strengths_and_traps: '自分のペースと安心できる空間が確保されている時には、この器ならではの集中力と持続力が自然に発揮されます。一方で、周囲の空気や刺激に合わせ続けると、本人が気づかないうちにエネルギーの土台から漏れやすい点に注意が必要です。',
      paragraphs: []
    },
    chapter2_current: {
      title: '第2章｜現在地と根っこの原因（なぜ今それが起きているのか）',
      one_rule: hasTrigger
        ? `いま起きている反応は「${stateDesc.replace(/。$/, '')}」という1本の法則で説明がつきます。`
        : '日常の場面チェックを入力すると、いま起きている反応を「1本の法則」に圧縮して読み解きます。',
      scene: topPairs.length
        ? `たとえば「${topPairs.join('」「')}」といった一見すると矛盾する場面が同時に起きているのは、器とセンサーが別々の速度で働いているためです。`
        : (pickedExamples.length
          ? `日々のいくつかの場面が重なっているのは、性格の問題ではなく、今の環境負荷に対する体の省エネ反応として自然に起きている連動です。`
          : '日々の小さな反応は、性格の弱さではなく今の環境負荷に対する自然な調整として起きています。'),
      root_cause: '同じ「動けない」「増えやすい」「眠れない」という結果であっても、背景にある引き金が違えば合う整え方はまったく変わります。表面の現象を力で抑え込むのではなく、神経の張りつめや温度配分のズレといった原因層をほどくことが鍵になります。',
      baseline_correction: baselineCorrection,
      dasha_and_external: [
        `${dashaPeriodText}（${dashaRoleJa}）という時期の風が、今の反応の背景に重なっています。`,
        ...(externalNotes.length ? externalNotes : [])
      ].join(' '),
      paragraphs: []
    },
    chapter3_gap: {
      title: '第3章｜ギャップと星からの先読み仮説（まだ言語化されていない盲点）',
      gap_four: gapFourText,
      exhaustion_chain: exhaustionChain,
      hypotheses: [
        {
          type: 'timeline',
          title: '時期の切り替わりに関する先読み',
          body: `現在の${dashaPeriodText}と月星座（${astro.moon?.sign || '生まれの月'}）の流れから見ると、ここ数年の中で「それまで平気だった環境刺激や人付き合いの負荷」が急に重く感じ始めた節目があった可能性があります。`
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
      title: '第4章｜実践処方箋（やらなくていいこと・5つの具体手札・現実的な変化）',
      no_need_cares: guards,
      tool_catalog: {
        constitution: {
          trigger: '夕方16〜18時頃に足先が冷えているのに顔・頭だけ熱っぽく、集中力が急に落ちた瞬間',
          action: '部屋全体の暖房設定は20〜21℃に抑えたまま、足首〜ふくらはぎだけをレッグウォーマーや湯たんぽ・足湯で5〜10分温めます。同時に首の後ろと手首の力を抜いて肩を3回落とし、上に昇った熱を下へ逃がします。',
          why: '上半身に熱がこもり下半身が冷える上下分離タイプは、部屋ごと温めると頭のほてりと神経の張りつめが悪化しやすいため、局所加温の方が自律神経が速く落ち着きます。',
          avoid: '足先の冷えを取ろうとしてエアコン暖房を24℃以上に上げ続けたり、冷たい飲み物で頭だけ冷やすこと。'
        },
        food_digestion: {
          trigger: '日中は緊張であまり空腹を感じず、夕方〜夜に緊張がほどけた瞬間に甘い物や濃い味へ手が伸びる時',
          action: '夕食前にまず温かい汁物（味噌汁・スープ・白湯など）を1杯ゆっくり飲み、胃腸の温度を上げてから主菜→主食の順で食べます。15〜16時に小さな補食（温かい飲み物＋少量のナッツや消化の良い軽食）を挟むと夜の反動が抑えやすくなります。',
          why: '日中の無意識の警戒で消化スイッチが閉じているため、夜に一気に冷たい物や糖質を入れると血糖と神経の振れ幅が大きくなり、翌朝の重だるさに直結します。',
          avoid: 'すでにセーブしている上から「夜ごはん抜き」「極端な糖質ゼロ」などさらなる我慢を重ねること。'
        },
        sensory_space: {
          trigger: '作業机やリビングで、エアコンの風・蛍光灯の白さ・生活音・人工の香りにじわじわ神経が削られ始めた時',
          action: 'エアコンの風向きを水平〜天井向きに固定して直風を外し、夕方以降は天井の白い照明を落として暖色系の間接照明に切り替えます。においが気になる時は芳香剤で上書きせず、窓を3分開けて空気ごと入れ替えます。',
          why: '五感の解像度が高い器は「気合で慣れる」ことができず、微弱な刺激でも裏側で維持コストを払い続けるため、物理的に刺激源を1つ切るだけで回復速度が大きく変わります。',
          avoid: '部屋を真っ暗にしてヒーリングBGMを流し続けたり、苦手なにおいを強いアロマで覆い隠そうとすること。'
        },
        boundaries: {
          trigger: '人前で空気を読んで合わせ続けた外出や会議のあと、帰宅直後にどっと電池が切れて動けなくなる時',
          action: '帰宅後すぐスマホの通知や家事に入らず、「10分間だけ無音・無予定で座る緩衝タイム」を先に確保します。急な依頼や誘いはその場で即答せず「予定を確認して今夜（明日）返事します」と一度持ち帰る定型句を使います。',
          why: '外向きの笑顔で張りつめた神経を、無音の緩衝なしで次のタスクへ繋ぐと、限界点を超えて突然シャットダウン（内向き遮断）へ振り切れやすくなるためです。',
          avoid: '疲れているのに「今すぐ返信しないと」「すぐ片付けないと」と交感神経をもう一段追い込むこと。'
        },
        astro_reposition: {
          trigger: `${dashaPeriodText}の流れの中で、同じ努力量なのに空回りや消耗が強く感じられる時`,
          action: `月星座（${astro.moon?.sign || '生まれの月'}）が安心しやすい「静かで先が見通せる作業環境」を1日の最重要タスクの2時間だけ確保し、人との調整や雑務はその後の時間帯へ固めて配置換えします。`,
          why: '現在の時期の風は「量を増やす」よりも「エネルギーが漏れる配置を1箇所だけ直す」ことで最も効率よく追い風を受け取れるタイミングにあるためです。',
          avoid: '調子が揺れた日に生活習慣を丸ごと作り変えようとして、3日坊主と自己否定のループに入ること。'
        }
      },
      before_after: [
        {
          domain: '朝の立ち上がり（起床〜午前）',
          before: 'アラームを何度も止め、体が重くて動けない自分を「気合が足りない」と責めながら無理やり強い刺激で押し出している。',
          switch_point: '気合や冷水刺激をやめ、前夜の照明ダウンと足元加温で神経の緊張を落としてから眠る。',
          after: '飛び起きるほどの変化ではなくても、朝の最初の15分の重さとイライラが軽くなり、午前中の着手摩擦が明らかに減る。'
        },
        {
          domain: '空間・空調・五感の消耗',
          before: '空調の直風・白い照明・残るにおいを「自分が気にしすぎ」と我慢し続け、夕方には原因不明のぐったり感が出る。',
          switch_point: '風向きの天井固定・夕方以降の暖色照明・3分換気の3点だけを物理的に固定化する。',
          after: '「夕方17時時点の残り体力」が底をつきにくくなり、仕事終わりや帰宅後の気力に余白が残る。'
        },
        {
          domain: '食・夕方の反動と体型管理',
          before: '日中はセーブしているのに夜に緊張がほどけてドカ食いし、翌朝のむくみと自己嫌悪からさらに食事を削る悪循環。',
          switch_point: 'さらなる制限をやめ、夕方前の温かい補食と「夕食最初の温かい汁物1杯」を先に置く。',
          after: '夜の衝動的な甘い物・濃い味への引き寄せが穏やかになり、我慢せずに体重と体調の振れ幅が安定してくる。'
        },
        {
          domain: '対人・仕事と帰宅後の回復',
          before: '人前ではそつなく笑顔で合わせ続け、帰宅した瞬間に電池が切れて誰とも話したくなくなり、返信も溜まっていく。',
          switch_point: '帰宅直後の「10分無音タイム」と、依頼への「確認して返事します」の一呼吸ルールを導入。',
          after: '限界まで溜めて突然遮断する波が減り、大事な人や仕事に穏やかなエネルギーを残したまま向き合える。'
        },
        {
          domain: '夜の切り替えと自己認識',
          before: '体は疲れているのに布団の中で頭だけが冴えて眠れず、「自分は矛盾だらけの扱いにくい体質」と感じている。',
          switch_point: '不調を性格ではなく「器・センサー・時期の風」のサインとして扱い、逆効果ケアを手放す。',
          after: '揺れた日でも「今は神経が張りつめているだけ」と冷静に手札を選べるようになり、自己否定による二次消耗が止まる。'
        }
      ]
    },
    chapter5_life: {
      title: '第5章｜今後の生き方と中長期ロードマップ（ダシャー切替と人生設計）',
      dasha_forecast: `${dashaPeriodText}。${dashaRoleJa}の中にあります。今の時期は「頑張って自分を作り変える」よりも、無意識に払い続けている維持コストを一つ手放す方が、次の周期へ向けた追い風を受け取りやすくなります。`,
      life_direction: `「${vesselTitle}」の器を活かす生き方の軸は、誰かの標準ペースに自分を無理やり当てはめることではなく、自分の集中と回復の波を前提に仕事・暮らし・人間関係の配置を設計することにあります。`,
      energy_allocation: '力を注ぐほど実りやすいのは、自分の納得感と静かな観察眼を活かせる領域です。逆に「空気を読んで先回りし続ける役割」や「合わない定番ケアを我慢して続ける努力」は、少しずつ手放しても人生の土台は揺らぎません。',
      closing_message: '調子が揺れる日があっても、それはあなたの意志が弱いからではなく、器と環境と星の風向きが教えてくれている合図です。迷った時にこの鑑定書を読み返し、まずは一番負担の大きい1箇所だけ力を抜く目安として手元に置いてみてください。'
    }
  };

  return sanitizeAyurReport(rawReport, { birthTimeKnown: tobKnown });
}

// Nominatim 一時障害時の日本47都道府県フォールバック（概算扱いとして注意書きを明示）
const JP_PREF_COORDS = {
  北海道: [43.064, 141.347], 青森県: [40.824, 140.740], 岩手県: [39.704, 141.153], 宮城県: [38.269, 140.872],
  秋田県: [39.719, 140.102], 山形県: [38.240, 140.363], 福島県: [37.750, 140.468], 茨城県: [36.342, 140.447],
  栃木県: [36.566, 139.884], 群馬県: [36.391, 139.060], 埼玉県: [35.857, 139.649], 千葉県: [35.605, 140.123],
  東京都: [35.689, 139.692], 神奈川県: [35.448, 139.642], 新潟県: [37.902, 139.023], 富山県: [36.695, 137.211],
  石川県: [36.594, 136.626], 福井県: [36.065, 136.222], 山梨県: [35.664, 138.568], 長野県: [36.651, 138.181],
  岐阜県: [35.391, 136.722], 静岡県: [34.977, 138.383], 愛知県: [35.180, 136.907], 三重県: [34.730, 136.509],
  滋賀県: [35.004, 135.869], 京都府: [35.021, 135.756], 大阪府: [34.686, 135.520], 兵庫県: [34.691, 135.183],
  奈良県: [34.685, 135.833], 和歌山県: [34.226, 135.168], 鳥取県: [35.504, 134.238], 島根県: [35.472, 133.051],
  岡山県: [34.662, 133.935], 広島県: [34.397, 132.460], 山口県: [34.186, 131.471], 徳島県: [34.066, 134.559],
  香川県: [34.340, 134.043], 愛媛県: [33.842, 132.766], 高知県: [33.560, 133.531], 福岡県: [33.606, 130.418],
  佐賀県: [33.249, 130.299], 長崎県: [32.745, 129.874], 熊本県: [32.790, 130.742], 大分県: [33.238, 131.613],
  宮崎県: [31.911, 131.424], 鹿児島県: [31.560, 130.558], 沖縄県: [26.212, 127.681]
};

function fallbackJapanPrefecture(city) {
  const s = String(city || '').trim();
  for (const [pref, [lat, lon]] of Object.entries(JP_PREF_COORDS)) {
    const shortName = pref.replace(/[都道府県]$/, '');
    if (s.includes(pref) || (shortName.length >= 2 && s.includes(shortName))) {
      return {
        lat,
        lon,
        precision: 'approximate',
        notice: `出生地の座標検索が一時的に利用できなかったため、${pref}の代表地点で計算しています。ラグナ（上昇宮）とハウスは概算です。`
      };
    }
  }
  return null;
}

async function resolveAstroData({ dob, tob, tobUnknown, city, isSample, forceLocal }) {
  const timeStr = tobUnknown || !tob ? '12:00' : tob;
  let geo = isSample
    ? { lat: 35.694, lon: 139.754, precision: 'exact', notice: null }
    : await geocodeBirthPlace(city, 'ja');

  if (!geo) {
    geo = fallbackJapanPrefecture(city);
  }
  if (!geo) {
    return { error: 'city_not_found' };
  }

  const tz = zoneForCoordinates(geo.lat, geo.lon);
  const isoDatetime = localDateTimeToIso(dob, timeStr, tz);

  // Prokerala 資格情報がある場合は既存の正確なサイデリアル計算＆ダシャーを優先使用
  const hasProkerala = Boolean(process.env.PROKERALA_CLIENT_ID && process.env.PROKERALA_CLIENT_SECRET);
  if (hasProkerala && !forceLocal) {
    try {
      const prok = await fetchReportData({ dob, tob: timeStr, lat: geo.lat, lon: geo.lon, lang: 'ja' });
      if (prok && Array.isArray(prok.planets) && prok.planets.length) {
        return {
          astro: prok,
          geo,
          astroSource: 'prokerala'
        };
      }
    } catch (err) {
      console.error('Ayur Prokerala fallback to local:', err && err.message);
    }
  }

  const localAstro = computeLocalAstro({
    dob,
    tob: timeStr,
    tobUnknown,
    lat: geo.lat,
    lon: geo.lon,
    isoDatetime
  });
  if (!localAstro) return { error: 'invalid_birth_datetime' };
  return {
    astro: localAstro,
    geo,
    astroSource: 'local_fallback'
  };
}

// 公開テストAPIからの連打による Gemini 残高消費を抑える軽量IPレート制限（10分間8回まで）
const AI_RATE_WINDOW_MS = 10 * 60 * 1000;
const AI_RATE_MAX_PER_IP = 8;
const aiRateBuckets = new Map();

function allowGeminiForReq(req) {
  const ip = String(req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || 'unknown')
    .split(',')[0]
    .trim();
  const now = Date.now();
  const prev = (aiRateBuckets.get(ip) || []).filter((ts) => now - ts < AI_RATE_WINDOW_MS);
  if (prev.length >= AI_RATE_MAX_PER_IP) {
    aiRateBuckets.set(ip, prev);
    return false;
  }
  prev.push(now);
  aiRateBuckets.set(ip, prev);
  if (aiRateBuckets.size > 500) {
    for (const [k, list] of aiRateBuckets.entries()) {
      if (!list.some((ts) => now - ts < AI_RATE_WINDOW_MS)) aiRateBuckets.delete(k);
    }
  }
  return true;
}

module.exports = async (req, res) => {
  const reqStartedAt = Date.now();
  // Vercel maxDuration=60s の範囲内で必ずフォールバック応答まで返し切る締切
  const hardDeadline = reqStartedAt + 52000;

  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  res.setHeader('Cache-Control', 'no-store');

  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const isSample = Boolean(body.sample);
  const input = isSample ? CASE_A_SAMPLE_INPUT : body;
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

  const resolved = await resolveAstroData({
    dob,
    tob,
    tobUnknown,
    city,
    isSample,
    forceLocal: Boolean(body.force_local)
  });

  if (resolved.error === 'city_not_found') {
    return res.status(400).json({
      error: 'city_not_found',
      message: '出生地を特定できませんでした。都道府県・市区町村（例: 大阪府大阪市）まで入力してください。'
    });
  }
  if (resolved.error) {
    return res.status(400).json({ error: resolved.error });
  }

  const { astro, geo, astroSource } = resolved;
  const analysis = analyzeAyur({
    astro,
    tobUnknown,
    selectedChips,
    timeAxis,
    recentSpikes,
    metaCheck,
    externalFactors
  });

  const selectedTexts = selectedChips
    .map((id) => CHIP_TEXT_MAP.get(id))
    .filter(Boolean);
  const selectedSet = new Set(selectedChips);
  const selectedByBlock = {};
  for (const blk of (rules.blocks_meta || [])) {
    const texts = rules.chips
      .filter((c) => c.block === blk.block && selectedSet.has(c.id))
      .map((c) => c.text);
    if (texts.length) selectedByBlock[blk.ja] = texts;
  }
  const spikeTexts = recentSpikes
    .filter((id) => selectedSet.has(id))
    .map((id) => CHIP_TEXT_MAP.get(id))
    .filter(Boolean);

  const fallbackReport = buildStructuredPreviewReport(analysis, astro, selectedChips, {
    approxNotice: geo.notice || null
  });

  // エンドユーザー向け本番生成：サンプル以外で GEMINI_API_KEY があり、残り時間とレート枠に余裕がある場合のみ
  // 解析エンジン確定値 × 設問回答 × 出生図＆ダシャーから Gemini で5章（10,000文字級）鑑定書を並列生成する
  const apiKey = process.env.GEMINI_API_KEY;
  let report = null;
  let reportSource = 'structured_fallback';
  let aiPartsOk = 0;
  let aiPartsTotal = 5;
  if (!isSample && !body.skip_ai && apiKey && (hardDeadline - Date.now()) > 8000 && allowGeminiForReq(req)) {
    try {
      const aiReport = await generateAyurReport(analysis, astro, {
        apiKey,
        lang: 'ja',
        selectedTexts,
        selectedByBlock,
        spikeTexts,
        fallbackReport,
        deadline: hardDeadline
      });
      if (aiReport) {
        aiPartsOk = aiReport._ai_parts_ok || 0;
        aiPartsTotal = aiReport._ai_parts_total || 5;
        delete aiReport._ai_parts_ok;
        delete aiReport._ai_parts_total;
        if (geo.notice) {
          aiReport.conclusion_card = aiReport.conclusion_card || {};
          const prev = aiReport.conclusion_card.tob_unknown_note || '';
          aiReport.conclusion_card.tob_unknown_note = [prev, geo.notice].filter(Boolean).join(' ');
        }
        report = aiReport;
        reportSource = 'gemini';
      }
    } catch (err) {
      console.error('Ayur Gemini generation fallback:', err && err.message);
    }
  }

  if (!report) {
    report = fallbackReport;
    reportSource = isSample ? 'sample' : 'structured_fallback';
  }

  // 内部ラベル（V/P/K・状態モード定数・採点スコア等）はクライアントへ一切返さない
  return res.status(200).json({
    ok: true,
    schema_version: rules.schema_version,
    meta: {
      dob,
      tob: tobUnknown ? '不明' : (tob || '12:00'),
      city,
      selected_count: analysis.selected_count,
      astro_source: astroSource,
      report_source: reportSource,
      ai_parts_ok: aiPartsOk,
      ai_parts_total: aiPartsTotal,
      char_count: countReportChars(report),
      approx_notice: geo.notice || null
    },
    report
  });
};

module.exports.computeVimshottariDasha = computeVimshottariDasha;
module.exports.computeLocalAstro = computeLocalAstro;
