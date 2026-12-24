// アーユル・クンダリ サーバー側非公開解析エンジン（CommonJS）
// ドーシャ換算係数・しきい値・相反ペア判定・状態モード判定をサーバー内に閉じ込め、
// クライアントへ内部ラベル（V/P/K・防衛・矛盾・コントロール等）を直接返さない。
const rules = require('../config/ayur_kundali_rules.json');
const { SIGN_LORD } = require('./_dictionaries');

const CHIP_MAP = new Map(rules.chips.map((c) => [c.id, c]));
const VALID_META_CHECKS = new Set((rules.block7?.meta_check || []).map((x) => x.id));
const VALID_EXTERNAL_FACTORS = new Set((rules.block7?.external_factors || []).map((x) => x.id));

// 12星座 → ドーシャ換算（火=P, 風=V, 水/地=K, 按分3星座: 乙女・山羊=K0.5/V0.5, 蠍=P0.5/K0.5）
const SIGN_DOSHA = {
  牡羊座: { v: 0, p: 1, k: 0 },
  獅子座: { v: 0, p: 1, k: 0 },
  射手座: { v: 0, p: 1, k: 0 },
  双子座: { v: 1, p: 0, k: 0 },
  天秤座: { v: 1, p: 0, k: 0 },
  水瓶座: { v: 1, p: 0, k: 0 },
  牡牛座: { v: 0, p: 0, k: 1 },
  蟹座: { v: 0, p: 0, k: 1 },
  魚座: { v: 0, p: 0, k: 1 },
  乙女座: { v: 0.5, p: 0, k: 0.5 },
  山羊座: { v: 0.5, p: 0, k: 0.5 },
  蠍座: { v: 0, p: 0.5, k: 0.5 }
};

// 9惑星 → ドーシャ換算（水星は同居星追従／単独時は微V）
const BASE_PLANET_DOSHA = {
  Saturn: { v: 1, p: 0, k: 0 },
  Rahu: { v: 1, p: 0, k: 0 },
  Sun: { v: 0, p: 1, k: 0 },
  Mars: { v: 0, p: 1, k: 0 },
  Ketu: { v: 0, p: 1, k: 0 },
  Moon: { v: 0, p: 0, k: 1 },
  Jupiter: { v: 0, p: 0, k: 1 },
  Venus: { v: 0, p: 0, k: 1 }
};

// 27宿ナーディー区分（アーディ=V, マディヤ=P, アンティヤ=K）
const NAKSHATRA_ORDER = [
  'アシュヴィニー', 'バラニー', 'クリッティカー', 'ローヒニー', 'ムリガシラス', 'アールドラー',
  'プナルヴァス', 'プシャ', 'アーシュレーシャ', 'マガー', 'プールヴァ・パールグニー',
  'ウッタラ・パールグニー', 'ハスタ', 'チトラ', 'スヴァーティ', 'ヴィシャーカー', 'アヌラーダ',
  'ジェーシュタ', 'ムーラ', 'プールヴァ・アシャーダー', 'ウッタラ・アシャーダー', 'シュラヴァナ',
  'ダニシュター', 'シャタビシャ', 'プールヴァ・バードラパダー', 'ウッタラ・バードラパダー', 'レーヴァティー'
];
const NADI_CYCLE = ['V', 'P', 'K', 'K', 'P', 'V'];
const NAKSHATRA_NADI = Object.fromEntries(
  NAKSHATRA_ORDER.map((name, idx) => [name, NADI_CYCLE[idx % 6]])
);

const SIGN_ORDER = [
  '牡羊座', '牡牛座', '双子座', '蟹座', '獅子座', '乙女座',
  '天秤座', '蠍座', '射手座', '山羊座', '水瓶座', '魚座'
];

function zero() {
  return { v: 0, p: 0, k: 0 };
}

function addWeighted(acc, vec, weight = 1) {
  if (!vec || !weight) return acc;
  acc.v += (vec.v || 0) * weight;
  acc.p += (vec.p || 0) * weight;
  acc.k += (vec.k || 0) * weight;
  return acc;
}

function normalizeUnit(vec) {
  const sum = (vec.v || 0) + (vec.p || 0) + (vec.k || 0);
  if (sum <= 0) return { v: 1 / 3, p: 1 / 3, k: 1 / 3 };
  return { v: vec.v / sum, p: vec.p / sum, k: vec.k / sum };
}

function normalize100(vec) {
  const sum = (vec.v || 0) + (vec.p || 0) + (vec.k || 0);
  if (sum <= 0) return { v: 33.3, p: 33.3, k: 33.4 };
  const v = Math.round((vec.v / sum) * 1000) / 10;
  const p = Math.round((vec.p / sum) * 1000) / 10;
  const k = Math.round((100 - v - p) * 10) / 10;
  return { v, p, k };
}

function nadiVec(nakshatraKey) {
  const n = NAKSHATRA_NADI[nakshatraKey];
  if (n === 'V') return { v: 1, p: 0, k: 0 };
  if (n === 'P') return { v: 0, p: 1, k: 0 };
  if (n === 'K') return { v: 0, p: 0, k: 1 };
  return null;
}

function planetDosha(planetKey, allPlanets) {
  if (BASE_PLANET_DOSHA[planetKey]) return BASE_PLANET_DOSHA[planetKey];
  if (planetKey === 'Mercury') {
    const me = allPlanets.find((p) => p.key === 'Mercury');
    const companions = me && me.signKey
      ? allPlanets.filter((p) => p.key !== 'Mercury' && p.key !== 'Ascendant' && p.signKey === me.signKey)
      : [];
    if (companions.length) {
      const acc = zero();
      for (const c of companions) addWeighted(acc, BASE_PLANET_DOSHA[c.key], 1);
      return normalizeUnit(acc);
    }
    return { v: 0.6, p: 0.2, k: 0.2 };
  }
  return null;
}

function houseSign(ascSignKey, houseNum) {
  const idx = SIGN_ORDER.indexOf(ascSignKey);
  if (idx < 0) return '';
  return SIGN_ORDER[(idx + houseNum - 1) % 12];
}

// 3.1 出生図4層換算（prakriti_astro）
function computeAstroPrakriti(astro, { tobUnknown = false } = {}) {
  const planets = Array.isArray(astro?.planets) ? astro.planets : [];
  const ninePlanets = planets.filter((p) => p.key && p.key !== 'Ascendant');
  const asc = planets.find((p) => p.key === 'Ascendant');
  const ascSign = asc?.signKey || '';
  const moon = ninePlanets.find((p) => p.key === 'Moon');
  const sun = ninePlanets.find((p) => p.key === 'Sun');

  // Layer 1: ラグナ星座＋1室支配星＋1室在住星（時刻不明時は除外）
  const l1 = zero();
  if (!tobUnknown && ascSign) {
    addWeighted(l1, SIGN_DOSHA[ascSign], 1.5);
    const lord1Key = SIGN_LORD[ascSign];
    const lord1 = ninePlanets.find((p) => p.key === lord1Key);
    if (lord1Key) addWeighted(l1, planetDosha(lord1Key, ninePlanets), 1.0);
    if (lord1?.signKey) addWeighted(l1, SIGN_DOSHA[lord1.signKey], 0.8);
    for (const p of ninePlanets.filter((x) => x.house === 1)) {
      addWeighted(l1, planetDosha(p.key, ninePlanets), 0.7);
    }
  }

  // Layer 2: 月星座＋月支配星＋月宿ナーディー＋太陽星座
  const l2 = zero();
  if (moon?.signKey) {
    addWeighted(l2, SIGN_DOSHA[moon.signKey], 1.5);
    const moonLordKey = SIGN_LORD[moon.signKey];
    if (moonLordKey) addWeighted(l2, planetDosha(moonLordKey, ninePlanets), 0.8);
  }
  if (moon?.nakshatraKey) addWeighted(l2, nadiVec(moon.nakshatraKey), 0.5);
  if (sun?.signKey) addWeighted(l2, SIGN_DOSHA[sun.signKey], 0.5);

  // Layer 3: 1室・6室関連（時刻判明時のみ）＋全9惑星の星座分布
  const l3 = zero();
  if (!tobUnknown && ascSign) {
    const sign6 = houseSign(ascSign, 6);
    const lord6Key = SIGN_LORD[sign6];
    const lord6 = ninePlanets.find((p) => p.key === lord6Key);
    if (lord6Key) addWeighted(l3, planetDosha(lord6Key, ninePlanets), 0.7);
    if (lord6?.signKey) addWeighted(l3, SIGN_DOSHA[lord6.signKey], 0.5);
    for (const p of ninePlanets.filter((x) => x.house === 1 || x.house === 6)) {
      addWeighted(l3, planetDosha(p.key, ninePlanets), 0.8);
    }
    for (const p of ninePlanets) {
      addWeighted(l3, SIGN_DOSHA[p.signKey], 0.4);
    }
  } else {
    for (const p of ninePlanets) {
      addWeighted(l3, SIGN_DOSHA[p.signKey], 1.0);
      addWeighted(l3, planetDosha(p.key, ninePlanets), 0.5);
    }
  }

  // Layer 4: 27宿ナーディー全体＋現行マハーダシャー支配星
  const l4 = zero();
  for (const p of ninePlanets) {
    addWeighted(l4, nadiVec(p.nakshatraKey), 0.5);
  }
  const mahaObj = astro?.dasha?.current?.maha;
  const mahaPlanet = mahaObj?.planetKey || mahaObj?.lord || mahaObj?.key || mahaObj?.planet || '';
  if (mahaPlanet) addWeighted(l4, planetDosha(mahaPlanet, ninePlanets), 0.6);

  const w = rules.weights.astro_layers_known_tob;
  const active = tobUnknown
    ? [
        { vec: l2, weight: w.layer2 },
        { vec: l3, weight: w.layer3 },
        { vec: l4, weight: w.layer4 }
      ]
    : [
        { vec: l1, weight: w.layer1 },
        { vec: l2, weight: w.layer2 },
        { vec: l3, weight: w.layer3 },
        { vec: l4, weight: w.layer4 }
      ];

  const merged = zero();
  for (const { vec, weight } of active) {
    const sum = vec.v + vec.p + vec.k;
    if (sum > 0) addWeighted(merged, normalizeUnit(vec), weight);
  }

  const scores = normalize100(merged);
  const type = classifyTenType(scores);
  return {
    scores,
    type,
    layer1Excluded: Boolean(tobUnknown),
    house1And6Excluded: Boolean(tobUnknown)
  };
}

// 3.4 10区分確定
function sortedDoshas(scores) {
  return [
    { key: 'V', val: scores.v || 0 },
    { key: 'P', val: scores.p || 0 },
    { key: 'K', val: scores.k || 0 }
  ].sort((a, b) => b.val - a.val);
}

function classifyTenType(scores, { timeAxis = 'T1', metaCheck = '', tieBreakScores = null, astroScores = null } = {}) {
  const th = rules.thresholds;
  let [d1, d2, d3] = sortedDoshas(scores);
  const triMax = timeAxis === 'T4' && metaCheck === 'M3'
    ? th.tri_dosha_t4_m3_diff_max
    : th.tri_dosha_diff_max;
  if (d1.val - d3.val <= triMax) return 'V-P-K';
  if (d1.val >= th.single_primary_min && (d1.val - d2.val) >= th.single_gap_min) return d1.key;

  // 僅差タイブレーク（|s1 - s2| < 4）：①先天自己回答の多い側 → ②出生図の多い側
  if ((d1.val - d2.val) < (th.tie_break_gap_max || 4)) {
    const k1 = d1.key.toLowerCase();
    const k2 = d2.key.toLowerCase();
    const selfDiff = tieBreakScores ? ((tieBreakScores[k1] || 0) - (tieBreakScores[k2] || 0)) : 0;
    const astroDiff = astroScores ? ((astroScores[k1] || 0) - (astroScores[k2] || 0)) : 0;
    if (selfDiff < -0.5 || (Math.abs(selfDiff) <= 0.5 && astroDiff < -0.5)) {
      [d1, d2] = [d2, d1];
    }
  }
  return `${d1.key}-${d2.key}`;
}

function topPairLabel(scores) {
  const [d1, d2] = sortedDoshas(scores);
  return `${d1.key}-${d2.key}`;
}

function computeTvd(a, b) {
  return Math.round(
    0.5 * (Math.abs(a.v - b.v) + Math.abs(a.p - b.p) + Math.abs(a.k - b.k)) * 10
  ) / 10;
}

// 3.3 相反ペア辞書（全14パターン機械判定）
function detectContradictionPairs(selected) {
  const set = selected instanceof Set ? selected : new Set(selected || []);
  const has = (id) => set.has(id);
  const any = (...ids) => ids.some((id) => set.has(id));
  const fired = [];
  if ((has('1-1a') || !has('1-9b')) && any('1-2', '1-3', '1-4a')) fired.push(1);
  if (has('2-4') && has('2-5')) fired.push(2);
  if (any('2-2', '2-7', '2-9') && any('2-1', '2-6')) fired.push(3);
  if (any('4-2', '4-9') && any('4-4', '4-5')) fired.push(4);
  if (any('5-3', '5-8', '5-9', '6-1', '6-2', '6-8', '6-9') && any('5-1a', '5-1b', '5-2', '5-3', '5-5', '6-3', '6-5')) fired.push(5);
  if (has('6-4') && any('6-1', '6-3', '6-5', '6-7', '5-2')) fired.push(6);
  if (has('6-13') && any('6-12', '6-9')) fired.push(7);
  if (has('5-6') && any('5-2', '5-3', '6-1')) fired.push(8);
  if (has('3-2') && has('3-1')) fired.push(9);
  if ((has('1-10a') || has('1-10b') || !has('1-9a')) && any('1-11a', '1-11b', '1-11c')) fired.push(10);
  if (has('1-12') && any('1-13', '1-14')) fired.push(11);
  if (any('1-4b', '1-5') && any('1-2', '1-3', '1-4a')) fired.push(12);
  if (has('6-4') && has('6-7') && !has('6-6')) fired.push(13);
  if (!has('5-6') && (has('5-10') || has('5-11'))) fired.push(14);
  return fired;
}

function detectWeightPatterns(selected) {
  const has = (id) => selected.has(id);
  const out = [];
  if (has('3-2') && has('3-10')) out.push('PURE_K');
  if (has('3-2') && (has('3-7') || has('3-8'))) out.push('PSEUDO_K_FROM_V');
  if (has('3-2') && has('3-9')) out.push('PSEUDO_K_FROM_P');
  if (has('3-3b')) out.push('P_METABOLIC_FLEX');
  if (has('3-4')) out.push('WATER_RETENTION');
  if (has('3-5') || has('3-11')) out.push('ACQUIRED_SHIFT');
  return out;
}

function detectGuardNgCodes(selected, stateMode) {
  const has = (id) => selected.has(id);
  const codes = [];
  if (has('1-10a') && (has('1-11a') || has('1-11b'))) codes.push('DARK_ROOM_PLUS_BGM');
  if (stateMode === 'MASKED_V_DEFENSE' || has('5-3') || has('6-1')) codes.push('EARLY_WAKE_COLD_STIM');
  if (stateMode === 'MASKED_P_REBOUND') codes.push('PUSH_THROUGH_SELF_CRIT');
  if (has('3-1')) codes.push('EXTRA_DIET_RESTRICTION');
  if (has('6-7')) codes.push('FORCED_SMILE_SUPPRESSION');
  if (has('1-13') || has('1-14')) codes.push('SCENT_OVERLAYER');
  if (has('2-4') && has('2-5')) codes.push('WHOLE_ROOM_OVERHEAT');
  return codes;
}

function detectBaselineBias(selected) {
  const has = (id) => selected.has(id);
  const any = (...ids) => ids.some((id) => selected.has(id));
  const biases = [];
  if (!has('1-16') && any('1-2', '1-3', '1-4a', '1-11a', '1-13')) biases.push('ENV_SENSORY_UNDERREPORT');
  if (!has('1-17a') && !has('1-17b') && any('1-10a', '1-11a', '1-11b')) biases.push('SPACE_OVERLOAD_UNDERREPORT');
  if (!has('2-12') && any('2-4', '2-5', '2-1', '2-6')) biases.push('BODY_SIGNAL_UNDERREPORT');
  if (!has('4-12') && any('4-1', '4-4', '4-5', '4-9')) biases.push('DIGESTION_UNDERREPORT');
  return biases;
}

const CONSUMPTION_CHAIN_STEPS = [
  { key: '4-1', ids: ['4-1'], label: '夕方〜夜のエネルギー切れや甘い物・刺激への引き寄せ' },
  { key: '5-5', ids: ['5-5'], label: '夜になるほど頭や感覚が冴えてオフにしづらくなる' },
  { key: '5-7', ids: ['5-7a', '5-7b'], label: 'そのまま就寝が後ろへずれ込み、回復の窓が短くなる' },
  { key: '5-4', ids: ['5-4'], label: '眠りの質や朝の切り替わりが浅くなり、疲れを持ち越す' },
  { key: '5-3', ids: ['5-3'], label: '朝の立ち上がりが重く、警戒や摩擦を抱えたまま1日が始まる' }
];

function detectConsumptionChain(selected) {
  const matched = [];
  const nextRisks = [];
  for (const step of CONSUMPTION_CHAIN_STEPS) {
    if (step.ids.some((id) => selected.has(id))) matched.push(step);
    else nextRisks.push(step);
  }
  return {
    triggered: matched.length >= 3,
    matched_count: matched.length,
    matched_steps: matched.map((s) => ({ key: s.key, label: s.label })),
    next_risk_steps: matched.length >= 3 ? nextRisks.map((s) => ({ key: s.key, label: s.label })) : []
  };
}

function computeDashaWind(astro) {
  const ninePlanets = Array.isArray(astro?.planets)
    ? astro.planets.filter((p) => p.key && p.key !== 'Ascendant')
    : [];
  const maha = astro?.dasha?.current?.maha || null;
  const antar = astro?.dasha?.current?.antar || null;
  const mahaKey = maha?.planetKey || maha?.lord || maha?.key || '';
  const antarKey = antar?.planetKey || antar?.lord || antar?.key || '';
  const mahaVec = mahaKey ? planetDosha(mahaKey, ninePlanets) : null;
  const antarVec = antarKey ? planetDosha(antarKey, ninePlanets) : null;
  const acc = zero();
  if (mahaVec) addWeighted(acc, mahaVec, 0.7);
  if (antarVec) addWeighted(acc, antarVec, 0.3);
  const hasWind = (acc.v + acc.p + acc.k) > 0;
  const scores = hasWind ? normalize100(acc) : null;
  const primary = scores ? sortedDoshas(scores)[0].key : null;
  return {
    available: hasWind,
    primary_dosha: primary,
    scores,
    maha: maha ? {
      planet: maha.planet || maha.lordJa || maha.name || mahaKey,
      planetKey: mahaKey,
      start: maha.start || '',
      end: maha.end || ''
    } : null,
    antar: antar ? {
      planet: antar.planet || antar.lordJa || antar.name || antarKey,
      planetKey: antarKey,
      start: antar.start || '',
      end: antar.end || ''
    } : null
  };
}

function computeGapFour({ astroScores, selfScores, rawScores, trigScores, hasTriggerData, controlCostLevel, selected, dashaWind, timeAxis }) {
  const keys = ['V', 'P', 'K'];
  const getVal = (obj, k) => (obj ? (obj[k.toLowerCase()] || 0) : 0);
  const astroTop = sortedDoshas(astroScores);
  const trigTop = hasTriggerData ? sortedDoshas(trigScores) : [];
  const trigTop2 = new Set(trigTop.slice(0, 2).map((d) => d.key));

  // ①抑えられている（隠れコスト型）
  const suppressed = keys.filter((k) => {
    const a = getVal(astroScores, k);
    const t = hasTriggerData ? getVal(trigScores, k) : a;
    const r = hasTriggerData ? getVal(rawScores, k) : a;
    const hidden = (t < a - 8) || (r < a - 8);
    const costHit = controlCostLevel !== 'LOW' || selected.has('3-1') || selected.has('6-4');
    return a >= 35 && hidden && costHit;
  });

  // ②濃く出ている（増幅・適応型）
  const amplified = hasTriggerData
    ? keys.filter((k) => {
        const a = getVal(astroScores, k);
        const t = getVal(trigScores, k);
        return (a >= 20 && (t - a) >= 15) || (dashaWind?.primary_dosha === k && t >= 35);
      })
    : (dashaWind?.primary_dosha ? [dashaWind.primary_dosha] : []);

  // ③まだ眠っている（未使用エンジン型）
  const dormant = hasTriggerData
    ? keys.filter((k) => getVal(astroScores, k) >= 20 && !trigTop2.has(k))
    : [astroTop[2].key];

  // ④ずっと重なっている（一致・固有仕様型）
  const selfTop1 = sortedDoshas(selfScores)[0].key;
  const aligned = (timeAxis === 'T1' && astroTop[0].key === selfTop1)
    ? [astroTop[0].key]
    : (hasTriggerData && astroTop[0].key === trigTop[0]?.key ? [astroTop[0].key] : []);

  return { suppressed, amplified, dormant, aligned };
}

function analyzeAyur({
  astro,
  tobUnknown = false,
  selectedChips = [],
  timeAxis = 'T1',
  recentSpikes = [],
  metaCheck = '',
  externalFactors = []
}) {
  const validTimeAxis = ['T1', 'T2', 'T3', 'T4'].includes(timeAxis) ? timeAxis : 'T1';
  const selected = new Set((selectedChips || []).filter((id) => CHIP_MAP.has(id)));
  const spikes = new Set((recentSpikes || []).filter((id) => selected.has(id)));

  const blendTable = tobUnknown
    ? rules.weights.time_axis_blend_unknown_tob
    : rules.weights.time_axis_blend_known_tob;
  const blend = blendTable[validTimeAxis];
  const spikeMult = rules.weights.recent_spike_multiplier;
  const th = rules.thresholds;

  // 1. 出生図4層換算 & 時期の風
  const astroPrakriti = computeAstroPrakriti(astro, { tobUnknown });
  const dashaWind = computeDashaWind(astro);

  // 2. 5-7a 条件付き上書き判定
  const hasHyperArousal = ['5-1a', '5-1b', '5-2', '5-3', '5-5'].some((id) => selected.has(id));
  const chip57aMode = selected.has('5-7a')
    ? (hasHyperArousal ? 'PSEUDO_K' : 'K_CORE')
    : null;

  // 3. チップ採点
  const rawAcc = zero();
  const trigAcc = zero();
  const selfAcc = zero();
  let surfaceAnswered = 0;
  let defenseSum = 0;
  let reboundSum = 0;
  let maskAreaWeight = 0;
  let controlCostScore = 0;
  let sensoryCount = 0;
  let block4to6Count = 0;
  const localMasks = [];

  for (const id of selected) {
    const chip = CHIP_MAP.get(id);
    const isSpike = spikes.has(id);
    const mult = isSpike ? spikeMult : 1.0;

    if (chip.block === 1 && chip.group === 'SENSORY') sensoryCount += 1;
    if (chip.block >= 4 && chip.block <= 6 && chip.group !== 'CONTROL') block4to6Count += 1;
    controlCostScore += (chip.control_cost || 0);

    if (chip.surface === 'V' || chip.surface === 'P' || chip.surface === 'K') {
      surfaceAnswered += 1;
      rawAcc[chip.surface.toLowerCase()] += 1.0 * mult;
    }

    let v = chip.v || 0;
    let p = chip.p || 0;
    let k = chip.k || 0;
    let def = chip.defense || 0;
    let reb = chip.rebound || 0;

    if (id === '5-7a' && hasHyperArousal) {
      v = 0.5;
      p = 0.5;
      k = 0;
      def = 0.5;
    }

    const wv = v * mult;
    const wp = p * mult;
    const wk = k * mult;
    trigAcc.v += wv;
    trigAcc.p += wp;
    trigAcc.k += wk;
    defenseSum += def * mult;
    reboundSum += reb * mult;

    if (chip.block === 5 || chip.block === 6) {
      maskAreaWeight += wv + wp + wk;
    }

    // 表面と正体が食い違う局所マスク候補を記録
    if (chip.surface && (v + p + k) > 0) {
      const dom = sortedDoshas({ v, p, k })[0].key;
      if (dom !== chip.surface) localMasks.push(id);
    }

    // recent_spikes（最近だけ強まった項目）は先天（prakriti_self）から除外し、現在地側で強調する
    const includeInSelf = !isSpike && (
      Boolean(chip.self) || (blend.include_block1_in_self && chip.block === 1 && chip.group === 'SENSORY')
    );
    if (includeInSelf) {
      selfAcc.v += v;
      selfAcc.p += p;
      selfAcc.k += k;
    }
  }

  const hasRawData = (rawAcc.v + rawAcc.p + rawAcc.k) > 0;
  const totalTrigWeight = trigAcc.v + trigAcc.p + trigAcc.k;
  const hasTriggerData = totalTrigWeight > 0;
  const vikritiRaw = hasRawData ? normalize100(rawAcc) : { v: 33.3, p: 33.3, k: 33.4 };
  const vikritiTrigger = hasTriggerData ? normalize100(trigAcc) : { v: 33.3, p: 33.3, k: 33.4 };
  const hasSelfData = (selfAcc.v + selfAcc.p + selfAcc.k) > 0;
  const prakritiSelfScores = hasSelfData ? normalize100(selfAcc) : { ...astroPrakriti.scores };

  // 合成プラクリティ（出生図 × 自己回答）
  const blendedPrakriti = normalize100({
    v: astroPrakriti.scores.v * blend.astro + prakritiSelfScores.v * blend.self,
    p: astroPrakriti.scores.p * blend.astro + prakritiSelfScores.p * blend.self,
    k: astroPrakriti.scores.k * blend.astro + prakritiSelfScores.k * blend.self
  });

  const astroType = astroPrakriti.type;
  const selfType = classifyTenType(prakritiSelfScores, { timeAxis: validTimeAxis, metaCheck, astroScores: astroPrakriti.scores });
  const finalBaseType = classifyTenType(blendedPrakriti, {
    timeAxis: validTimeAxis,
    metaCheck,
    tieBreakScores: hasSelfData ? prakritiSelfScores : null,
    astroScores: astroPrakriti.scores
  });

  // 二層境界ラベル（T1時に astro と self の主ドーシャが食い違う場合）
  const astroPrimary = sortedDoshas(astroPrakriti.scores)[0].key;
  const selfPrimary = sortedDoshas(prakritiSelfScores)[0].key;
  const boundary = (validTimeAxis === 'T1' && hasSelfData && astroPrimary !== selfPrimary)
    ? `${topPairLabel(astroPrakriti.scores)} / ${topPairLabel(prakritiSelfScores)}`
    : null;
  const finalType = boundary || finalBaseType;

  // TVD・防衛比・反動比・負荷指数（ブロック④〜⑥の有効選択数 ÷ 6、上限1.0）
  const ratioDenom = maskAreaWeight > 0 ? maskAreaWeight : Math.max(totalTrigWeight, 1);
  const defenseMaskRatio = hasTriggerData ? Math.min(100, Math.round((defenseSum / ratioDenom) * 1000) / 10) : 0;
  const reboundRatio = hasTriggerData ? Math.min(100, Math.round((reboundSum / ratioDenom) * 1000) / 10) : 0;
  const tvdRawVsTrig = (hasRawData && hasTriggerData) ? computeTvd(vikritiRaw, vikritiTrigger) : 0;
  const tvdPrakritiVsTrig = hasTriggerData ? computeTvd(blendedPrakriti, vikritiTrigger) : 0;
  const s1Trig = hasTriggerData ? sortedDoshas(vikritiTrigger)[0].val : 0;
  const loadIndex = Math.min(1, Math.round((block4to6Count / 6) * 1000) / 1000);
  const lowLoadMode = !hasTriggerData || (selected.size < 3 && loadIndex < th.overdrive_load_min);

  // 状態モード判定（surfaceAnswered < 2 の場合は全体 Masked を抑止）
  let stateMode = 'ALIGN';
  const isMaskedP = hasTriggerData
    && surfaceAnswered >= 2
    && tvdRawVsTrig >= th.tvd_mask_min
    && reboundRatio >= th.rebound_ratio_min
    && reboundRatio > defenseMaskRatio;
  const isMaskedV = hasTriggerData && !isMaskedP && surfaceAnswered >= 2 && (
    (tvdRawVsTrig >= th.tvd_mask_min || defenseMaskRatio >= th.defense_mask_ratio_min)
    && defenseMaskRatio >= reboundRatio
    && defenseSum > 0
  );
  if (isMaskedP) {
    stateMode = 'MASKED_P_REBOUND';
  } else if (isMaskedV) {
    stateMode = 'MASKED_V_DEFENSE';
  } else if (hasTriggerData && (tvdPrakritiVsTrig >= th.overdrive_tvd_min || s1Trig >= th.overdrive_s1_min) && loadIndex >= th.overdrive_load_min) {
    stateMode = 'OVERDRIVE';
  }

  // 独立指標
  const sensoryMain3 = Number(selected.has('1-11a'))
    + Number(selected.has('1-13'))
    + Number(selected.has('1-2') || selected.has('1-3') || selected.has('1-4a'));
  const envSensitivity = (sensoryCount >= th.env_sensitivity_sensory_count_high || sensoryMain3 >= 3)
    ? 'HIGH'
    : (sensoryCount >= 3 ? 'MODERATE' : 'LOW');

  const controlCostLevel = controlCostScore >= th.control_cost_high
    ? 'HIGH'
    : (controlCostScore >= th.control_cost_medium ? 'MEDIUM' : 'LOW');

  const chronicVigilance = !selected.has('5-6') && (selected.has('5-10') || selected.has('5-11'));
  const weightPatterns = detectWeightPatterns(selected);
  const contradictionPairs = detectContradictionPairs(selected);
  const guardNgCodes = detectGuardNgCodes(selected, stateMode);
  const baselineBias = detectBaselineBias(selected);
  const consumptionChain = detectConsumptionChain(selected);
  const triggerPrimary = hasTriggerData ? sortedDoshas(vikritiTrigger)[0].key : null;
  const gapFour = computeGapFour({
    astroScores: astroPrakriti.scores,
    selfScores: prakritiSelfScores,
    rawScores: vikritiRaw,
    trigScores: vikritiTrigger,
    hasTriggerData,
    controlCostLevel,
    selected,
    dashaWind,
    timeAxis: validTimeAxis
  });

  const cleanMetaCheck = VALID_META_CHECKS.has(String(metaCheck || '')) ? String(metaCheck) : '';
  const cleanExternal = Array.isArray(externalFactors)
    ? externalFactors.map(String).filter((id) => VALID_EXTERNAL_FACTORS.has(id))
    : [];

  return {
    schema_version: rules.schema_version,
    birth_time_known: !tobUnknown,
    layer1_excluded: astroPrakriti.layer1Excluded,
    prakriti_astro: astroType,
    prakriti_astro_scores: astroPrakriti.scores,
    prakriti_self: selfType,
    prakriti_self_scores: prakritiSelfScores,
    prakriti_blended: finalBaseType,
    prakriti_blended_scores: blendedPrakriti,
    boundary,
    final_type: finalType,
    type_meta: rules.types_master[finalBaseType] || rules.types_master[astroType] || null,
    has_trigger_data: hasTriggerData,
    low_load_mode: lowLoadMode,
    vikriti_raw: vikritiRaw,
    vikriti_trigger: vikritiTrigger,
    vikriti_trigger_primary: triggerPrimary,
    tvd_raw_vs_trig: tvdRawVsTrig,
    tvd_prakriti_vs_trig: tvdPrakritiVsTrig,
    defense_mask_ratio: defenseMaskRatio,
    rebound_ratio: reboundRatio,
    load_index: loadIndex,
    state_mode: stateMode,
    local_masks: surfaceAnswered < 2 ? localMasks : [],
    time_axis: validTimeAxis,
    dasha_role: blend.dasha_role,
    dasha_wind: dashaWind,
    env_sensitivity: envSensitivity,
    sensory_count: sensoryCount,
    control_cost_score: controlCostScore,
    control_cost_level: controlCostLevel,
    chronic_vigilance: chronicVigilance,
    baseline_bias: baselineBias,
    consumption_chain: consumptionChain,
    gap_four: gapFour,
    chip_5_7a_mode: chip57aMode,
    chip_5_7b_revenge_night: selected.has('5-7b'),
    weight_patterns: weightPatterns,
    contradiction_pairs: contradictionPairs,
    guard_ng_codes: guardNgCodes,
    meta_check: cleanMetaCheck,
    external_factors: cleanExternal,
    recent_spikes_count: spikes.size,
    selected_count: selected.size
  };
}

// クライアント公開用マスタ（内部ラベル・係数を一切含めない）
function publicQuestions() {
  return {
    schema_version: rules.schema_version,
    blocks: rules.blocks_meta.map((b) => ({
      block: b.block,
      title: b.ja,
      chips: rules.chips
        .filter((c) => c.block === b.block)
        .map((c) => ({ id: c.id, block: c.block, text: c.text }))
    })),
    block7: {
      time_axis: rules.block7.time_axis.map(({ id, text }) => ({ id, text })),
      meta_check: rules.block7.meta_check.map(({ id, text }) => ({ id, text })),
      external_factors: rules.block7.external_factors.map(({ id, text }) => ({ id, text }))
    }
  };
}

module.exports = {
  rules,
  computeAstroPrakriti,
  classifyTenType,
  detectContradictionPairs,
  detectWeightPatterns,
  detectGuardNgCodes,
  analyzeAyur,
  publicQuestions
};
