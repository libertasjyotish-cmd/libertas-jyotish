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
  const upcoming = [];
  const horizonMs = nowMs + 5.5 * MS_PER_YEAR;

  // 最大2周（240年）まで探索
  for (let i = 0; i < 18; i += 1) {
    const seq = VIMSHOTTARI_SEQ[(startSeqIdx + i) % 9];
    const fullYears = seq.years;
    const durYears = i === 0 ? fullYears * (1 - progress) : fullYears;
    const startMs = cursor;
    const endMs = startMs + durYears * MS_PER_YEAR;

    if (endMs > nowMs && startMs < horizonMs) {
      const mahaFullStartMs = endMs - fullYears * MS_PER_YEAR;
      let aCursor = mahaFullStartMs;
      const mahaIdx = (startSeqIdx + i) % 9;
      for (let j = 0; j < 9; j += 1) {
        const aSeq = VIMSHOTTARI_SEQ[(mahaIdx + j) % 9];
        const aDurYears = (fullYears * aSeq.years) / 120;
        const aStart = aCursor;
        const aEnd = aStart + aDurYears * MS_PER_YEAR;
        if (aEnd > nowMs && aStart < horizonMs) {
          upcoming.push({
            maha: PLANET_JA[seq.key] || seq.key,
            antar: PLANET_JA[aSeq.key] || aSeq.key,
            mahaKey: seq.key,
            antarKey: aSeq.key,
            start: fmtYm(Math.max(aStart, startMs)),
            end: fmtYm(Math.min(aEnd, endMs))
          });
        }
        if (!currentAntar && nowMs >= startMs && nowMs < endMs && nowMs >= aStart && nowMs < aEnd) {
          currentAntar = {
            planet: PLANET_JA[aSeq.key] || aSeq.key,
            planetKey: aSeq.key,
            start: fmtYm(aStart),
            end: fmtYm(aEnd)
          };
        }
        aCursor = aEnd;
      }
    }

    if (!currentMaha && nowMs >= startMs && nowMs < endMs) {
      currentMaha = {
        planet: PLANET_JA[seq.key] || seq.key,
        planetKey: seq.key,
        start: fmtYm(startMs),
        end: fmtYm(endMs)
      };
      const nextSeq = VIMSHOTTARI_SEQ[(startSeqIdx + i + 1) % 9];
      nextMaha = {
        planet: PLANET_JA[nextSeq.key] || nextSeq.key,
        planetKey: nextSeq.key,
        start: fmtYm(endMs)
      };
    }
    cursor = endMs;
    if (startMs >= horizonMs && currentMaha) break;
  }

  return {
    current: {
      maha: currentMaha,
      antar: currentAntar
    },
    nextMaha,
    upcoming: upcoming.slice(0, 8)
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

  // 惑星×ドーシャ負荷マップ（サンプル・フォールバック用も実出生図から生成）
  const PLANET_MAP_META = {
    Moon: { ja: '月', dosha: '水地＋風（心・神経の安心感・睡眠リズム）', load: '環境や対人の空気を細かく受け止めすぎると、夜の切り替えや深い休息が浅くなりやすい配置です。', anchor: '安心できる静かな空間と予測可能なリズムを確保すると、感受性がそのまま高い洞察力へ転じます。' },
    Sun: { ja: '太陽', dosha: '火（生命力・意志・内側の熱量）', load: '責任や期待を背負い続けると、頭や上半身に熱と緊張がこもりやすく、燃え尽き型の疲労へ繋がります。', anchor: '自分が納得できるテーマへ集中するほど、無理なく持続的な推進力と芯の強さが立ち上がります。' },
    Saturn: { ja: '土星', dosha: '風（冷え・乾燥・慢性緊張・忍耐）', load: '無意識の「きちんとしなければ」という警戒が長く続くと、冷え・こわばり・維持コストの蓄積として表れやすい星です。', anchor: '短期の無理を手放して中長期の仕組みに落とすほど、揺るがない持久力と信頼の土台になります。' },
    Mars: { ja: '火星', dosha: '火（推進力・瞬発力・筋緊張）', load: '焦りや苛立ちを抱えたまま突き進むと、エネルギーの急上昇と急落が激しくなりやすい配置です。', anchor: '力を注ぐ対象を1点に絞ることで、迷いを断ち切る明快な行動力として機能します。' },
    Jupiter: { ja: '木星', dosha: '水地（回復力・余白・代謝の安定）', load: '抱え込みや過剰な引き受けが増えると、重だるさや動き出しの鈍さとして停滞感が出やすくなります。', anchor: '知識の整理や俯瞰的な視点を持つことで、心身の回復拠点と穏やかな広がりを生み出します。' },
    Mercury: { ja: '水星', dosha: '風寄り三質（神経伝達・言語・情報処理）', load: '情報量や同時並行タスクが増えすぎると、神経の過回転から夕方の急な電池切れを起こしやすい配置です。', anchor: '思考を言葉や構造に整理することで、複雑な状況を軽やかにさばく武器になります。' }
  };
  const planetList = Array.isArray(astro?.planets) ? astro.planets : [];
  const planetDoshaMap = ['Moon', 'Sun', 'Saturn', 'Mars', 'Jupiter'].map((k) => {
    const p = planetList.find((x) => (x.key || x.name) === k);
    const meta = PLANET_MAP_META[k];
    const sign = p?.sign || '';
    const house = tobKnown && p?.house ? `・第${p.house}室` : '';
    return {
      planet: `${meta.ja}${sign ? `（${sign}${house}）` : ''}`,
      dosha_nature: meta.dosha,
      load_tendency: meta.load,
      recovery_anchor: meta.anchor
    };
  });

  // 今後3〜5年の時期別エネルギー予報（サンプル・フォールバック用も実ダシャー年表から生成）
  const DASHA_WIND_META = {
    Sun: { wind: '火の風（意志・熱量・表に出る力）', stance: '自己確立・集中期', guide: '役割や方向性を明確にするほど推進力が活きます。熱の抱え込みと過緊張には意識的に間を置くと安定します。' },
    Moon: { wind: '水地と風の風（感受性・生活基盤）', stance: '土台整備・回復期', guide: '暮らしの安心感や心の余白を整えることが最優先になる時期です。環境条件の見直しがそのまま実力に直結します。' },
    Mars: { wind: '火の風（突破力・決断・変化）', stance: '突破・再編期', guide: '停滞していた課題に区切りをつけやすい時期です。一気に押し切るより、優先順位を絞った方が消耗を抑えられます。' },
    Mercury: { wind: '風の風（知性・情報・言語化）', stance: '整理・拡大期', guide: '学び・発信・仕組み化が噛み合いやすい時期です。情報過多による神経の過回転にだけブレーキの基準を持っておくと快適です。' },
    Jupiter: { wind: '水地の風（広がり・保護・収穫）', stance: '育成・追い風期', guide: 'これまでの積み上げが実りやすく、器全体が安定しやすい時期です。広げすぎず本命領域へ資源を寄せると成果が残ります。' },
    Venus: { wind: '水地と風の風（調和・五感・美意識）', stance: '調和・洗練期', guide: '空間・人間関係・働き方の心地よさを整えるほど運気が乗る時期です。無理な我慢を手放す判断が吉と出ます。' },
    Saturn: { wind: '風の風（選別・持久力・構造化）', stance: '土台固め・選別期', guide: '不要な役割や維持コストを削ぎ落とし、長く続く形へ組み替える時期です。焦らず着実にペースを守るほど後半に強い地盤が残ります。' },
    Rahu: { wind: '風の風（刷新・未知の拡張・揺らぎ）', stance: '変化・実験期', guide: '従来の枠を外して新しい領域へ触れる風が吹きます。刺激が強くなりやすいため、生活リズムの軸だけは一定に保つと判断がブレません。' },
    Ketu: { wind: '火と風の風（手放し・内省・本質化）', stance: '手放し・本質化期', guide: '表面的な付き合いや惰性の習慣が自然と剥がれ、本当に必要な核だけが残る時期です。静かな内省と再配置に最も向いています。' }
  };
  const upcomingList = Array.isArray(astro?.dasha?.upcoming) ? astro.dasha.upcoming.slice(0, 5) : [];
  const energyTimeline = upcomingList.map((u) => {
    const aMeta = DASHA_WIND_META[u.antarKey] || DASHA_WIND_META[u.mahaKey] || DASHA_WIND_META.Saturn;
    return {
      period: `${u.start || ''}〜${u.end || ''}`,
      dasha_label: `${u.maha || PLANET_JA[u.mahaKey] || ''} × ${u.antar || PLANET_JA[u.antarKey] || ''}`,
      dosha_wind: aMeta.wind,
      stance: aMeta.stance,
      guidance: aMeta.guide
    };
  });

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
      planet_dosha_map: planetDoshaMap,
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
      title: '第4章｜あなたの取扱説明書（地雷・古典アーユルヴェーダの性質相性・判断基準）',
      handbook: {
        constitution: {
          landmine: '「全身をまとめて温める」「気合でリズムを押し切る」など、相反する上下・内外のズレを一律に扱おうとすること。',
          classical_principle: '古典アーユルヴェーダの根本原則は「同質は増やし、異質は鎮める（サマーニャ・ヴィシェーシャ）」です。風（乾燥・冷え・変動）と火（熱・鋭さ）が同時に揺れる器では、強い刺激や極端な温度差そのものが乱れを増幅しやすく、穏やかな温かさ・潤い・一定の秩序といった反対性質の方が体系上なじみやすい構造です。',
          decision_rule: '新しい習慣や健康法を検討する時は、「頑張りや強い刺激を足す方向か」「変動と摩擦を減らす方向か」を物差しにし、後者に当てはまるものだけを残す判断基準が合います。'
        },
        food_digestion: {
          landmine: '日中の緊張で消化力が落ちている状態のまま、さらに食事制限や我慢を上乗せして夜の反動を強めてしまうこと。',
          classical_principle: '古典体系では消化力（アグニ）の状態と六味（甘・酸・塩・辛・苦・渋）の性質相性を重視します。冷たい・乾いた・生もの・極端に軽い性質が続くと神経の揺れ（風）が増えやすく、逆に重すぎ・油っこすぎ・冷えすぎは滞り（水・地）を招きやすいため、「温かく、消化に負担が少ない穏やかな性質」が基本の相性になります。',
          decision_rule: '「カロリーや制限」で選ぶのではなく、「今の胃腸と神経にとって温度・重さ・刺激が強すぎないか」という性質の物差しで選ぶ方が、この方の器には無理が出にくくなります。'
        },
        sensory_space: {
          landmine: '空調の直風・強い人工光・人工香料・絶え間ない生活音を「自分が気にしすぎ」と我慢し続け、裏側の維持コストを削り続けること。',
          classical_principle: '五大元素（空・風・火・水・地）の視点では、人工の風や不規則な騒音・乾いた空気は「風と空」を過剰に揺さぶり、まぶしい白い光やこもった熱気は「火」を刺激します。自然光・静けさ・風通しの良さといった「過不足の少ない中庸の環境」が、神経の警戒をほどく相性条件です。',
          decision_rule: '作業場所・住まい・滞在先を選ぶ時は、広さや見た目よりも「風・光・音・においの刺激を自分で調整できるか」を最優先の判断基準に置くと消耗を防ぎやすくなります。'
        },
        boundaries: {
          landmine: '外向きの笑顔や気配りで張りつめた状態を続けたまま、無音の緩衝なしで次の予定や返信を詰め込み、限界で突然シャットダウンすること。',
          classical_principle: 'この方の消耗は「人嫌い」ではなく、外向きに繊細なセンサーを全開にした結果として維持コストが尽きる構造です。常に誰かと繋がり続ける「動」の性質が続くと神経が乾き切るため、意識的に「静・単調・無評価」の時間を対として配置するバランスが体系上合います。',
          decision_rule: '予定や依頼を引き受けるか迷った時は、「当日の楽しさ」だけでなく「終わった後に1人で無音に戻れる余白が前後にあるか」を判断基準にすると、無理な背負い込みを避けやすくなります。'
        },
        astro_reposition: {
          landmine: `${dashaPeriodText}の風向きに合わない「量と根性で押し切る役割」を背負い続け、空回りから自己否定に入ること。`,
          classical_principle: `出生図の月（${astro.moon?.sign || '生まれの月'}）が示す安心条件と現在のダシャー期から見ると、今は「作業量を増やす」よりも「エネルギーが漏れている配置や役割を見直す」ことで本来の持ち味が活きやすい性質の時期です。`,
          decision_rule: '仕事や役割を選び直す時は、「自分がもっと頑張れば回るか」ではなく「自分の器と星回りが無理なく力を出せる立ち位置か」を基準に判断するのが合理的です。'
        }
      },
      perspective_shifts: [
        {
          domain: '朝の重さ・動き出しにくさ',
          old_view: '「気合や自己管理が足りない」「怠けているから朝からシャキッと動けない」と性格の問題として責めていた。',
          structural_view: '怠慢ではなく、前日までの無意識の警戒と維持コストが抜けていない状態サインとして捉え直せる。'
        },
        {
          domain: '空間・五感への敏感さ',
          old_view: '「自分が神経質で気にしすぎ」「みんな平気なのだから我慢すべき」と感覚を押し殺していた。',
          structural_view: '弱さではなく解像度の高いセンサーの仕様であり、物理条件が合えば静かに力を発揮できる器だと理解できる。'
        },
        {
          domain: '食・体重・代謝の揺れ',
          old_view: '「意思が弱くて食べてしまう」「もっと制限しないと管理できない」と我慢を重ねていた。',
          structural_view: '日中の緊張と消化力（アグニ）の揺れに対する自然な反動であり、性質の相性で見直すべき構造だと分かる。'
        },
        {
          domain: '対人疲れ・帰宅後の電池切れ',
          old_view: '「人付き合いが向いていない」「帰宅後に動けないのはダメな自分だ」と極端に捉えていた。',
          structural_view: '外向きで高精度に合わせているからこそ起きる正常なエネルギー配分の結果であり、距離感の設計で扱える。'
        },
        {
          domain: '自分の中の矛盾感',
          old_view: '「冷えるのにほてる、頑張れるのに動けない——自分は扱いにくい矛盾だらけの体質だ」と感じていた。',
          structural_view: '生まれの器・現在の状態・時期の風という3つの層が重なっているだけで、すべて筋の通った1つの構造として説明がつく。'
        }
      ]
    },
    chapter5_life: {
      title: '第5章｜今後の生き方と中長期ロードマップ（ダシャー切替と人生設計）',
      dasha_forecast: `${dashaPeriodText}。${dashaRoleJa}の中にあります。今の時期は「頑張って自分を作り変える」よりも、無意識に払い続けている維持コストを一つ手放す方が、次の周期へ向けた追い風を受け取りやすくなります。`,
      energy_timeline: energyTimeline,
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
