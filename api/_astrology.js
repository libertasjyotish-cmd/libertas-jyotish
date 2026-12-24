// 完全鑑定書（PDF）用の Prokerala 取得・正規化レイヤー（CommonJS）
// 鑑定書に載せる数値・期間・図はすべてここで確定させ、生成AIには一切計算させない。
const {
  SIGN_LORD, SIGN_ELEMENT, PLANET_JA, PLANET_DOMAIN, DIGNITY_SCORE, DIGNITY_JA,
  LIFE_STONE, PLANET_COLOR, PLANET_DIRECTION, WORK_STYLE, RHYTHM_BY_ELEMENT,
  HOUSE_DOMAIN, DASHA_SEASON, EXALTATION, DEBILITATION, OWN_SIGNS, MOOLATRIKONA,
  NATURAL_FRIENDS, NATURAL_ENEMIES, YOGA_JA, SADE_SATI_PHASE_JA
} = require('./_dictionaries');
const { createTerms } = require('./_terms');
const { zoneForCoordinates, localDateTimeToIso } = require('./_tz');

const API_BASE = 'https://api.prokerala.com';

const SIGN_JA = {
  Aries: '牡羊座', Taurus: '牡牛座', Gemini: '双子座', Cancer: '蟹座',
  Leo: '獅子座', Virgo: '乙女座', Libra: '天秤座', Scorpio: '蠍座',
  Sagittarius: '射手座', Capricorn: '山羊座', Aquarius: '水瓶座', Pisces: '魚座'
};

const SIGN_SA_JA = {
  Mesha: '牡羊座', Vrishabha: '牡牛座', Vrushabha: '牡牛座', Mithuna: '双子座',
  Karka: '蟹座', Kataka: '蟹座', Karkata: '蟹座', Simha: '獅子座', Kanya: '乙女座',
  Tula: '天秤座', Thula: '天秤座', Vrischika: '蠍座', Vrishchika: '蠍座',
  Dhanu: '射手座', Dhanus: '射手座', Makara: '山羊座', Kumbha: '水瓶座', Meena: '魚座'
};

const NAKSHATRA_JA = {
  ashwini: 'アシュヴィニー', ashvini: 'アシュヴィニー', bharani: 'バラニー',
  krittika: 'クリッティカー', kritika: 'クリッティカー', rohini: 'ローヒニー',
  mrigashira: 'ムリガシラス', mrigashirsha: 'ムリガシラス', mrighashira: 'ムリガシラス',
  ardra: 'アールドラー', punarvasu: 'プナルヴァス', pushya: 'プシャ',
  ashlesha: 'アーシュレーシャ', aslesha: 'アーシュレーシャ', magha: 'マガー',
  purvaphalguni: 'プールヴァ・パールグニー', uttaraphalguni: 'ウッタラ・パールグニー',
  hasta: 'ハスタ', chitra: 'チトラ', swati: 'スヴァーティ', swathi: 'スヴァーティ',
  vishakha: 'ヴィシャーカー', visakha: 'ヴィシャーカー', anuradha: 'アヌラーダ',
  jyeshta: 'ジェーシュタ', jyeshtha: 'ジェーシュタ', mula: 'ムーラ', moola: 'ムーラ',
  purvaashadha: 'プールヴァ・アシャーダー', uttaraashadha: 'ウッタラ・アシャーダー',
  shravana: 'シュラヴァナ', dhanishta: 'ダニシュター', dhanishtha: 'ダニシュター',
  shatabhisha: 'シャタビシャ', satabhisha: 'シャタビシャ',
  purvabhadrapada: 'プールヴァ・バードラパダー', uttarabhadrapada: 'ウッタラ・バードラパダー',
  revati: 'レーヴァティー', abhijit: 'アビジット'
};

// 黄経から機械的に決まる27ナクシャトラ（各13°20′）
const NAKSHATRA_ORDER = [
  'アシュヴィニー', 'バラニー', 'クリッティカー', 'ローヒニー', 'ムリガシラス', 'アールドラー',
  'プナルヴァス', 'プシャ', 'アーシュレーシャ', 'マガー', 'プールヴァ・パールグニー',
  'ウッタラ・パールグニー', 'ハスタ', 'チトラ', 'スヴァーティ', 'ヴィシャーカー', 'アヌラーダ',
  'ジェーシュタ', 'ムーラ', 'プールヴァ・アシャーダー', 'ウッタラ・アシャーダー', 'シュラヴァナ',
  'ダニシュター', 'シャタビシャ', 'プールヴァ・バードラパダー', 'ウッタラ・バードラパダー', 'レーヴァティー'
];

const SIGN_ORDER = [
  '牡羊座', '牡牛座', '双子座', '蟹座', '獅子座', '乙女座',
  '天秤座', '蠍座', '射手座', '山羊座', '水瓶座', '魚座'
];

function toJapaneseSign(sign) {
  if (!sign) return '';
  return SIGN_JA[sign] || SIGN_SA_JA[sign] || sign;
}

function toJapaneseNakshatra(name) {
  if (!name) return '';
  const key = String(name).toLowerCase().replace(/[^a-z]/g, '');
  return NAKSHATRA_JA[key] || name;
}

function toJstIsoString(date) {
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return `${jst.toISOString().slice(0, 19)}+09:00`;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

let tokenCache = { token: '', expiresAt: 0 };

async function getAccessToken() {
  const clientId = process.env.PROKERALA_CLIENT_ID;
  const clientSecret = process.env.PROKERALA_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('prokerala_not_configured');
  if (tokenCache.token && Date.now() < tokenCache.expiresAt) return tokenCache.token;

  const res = await fetchWithTimeout(`${API_BASE}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret
    })
  }, 10000);
  if (!res.ok) throw new Error(`prokerala_token_${res.status}`);
  const data = await res.json();
  const ttlSec = Math.max(60, Number(data.expires_in || 3600) - 60);
  if (data.access_token) tokenCache = { token: data.access_token, expiresAt: Date.now() + ttlSec * 1000 };
  return data.access_token;
}

// 失敗したエンドポイントがあっても鑑定書全体を落とさない（該当章だけ省略する）
// レート制限（429）は Retry-After に従って待ってから再試行する。
// 待つと期限（setRateLimitDeadline）を越える場合は待たずに RateLimitError を投げ、呼び出し側が次回に持ち越す。
const RATE_LIMIT_RETRIES = Number(process.env.PROKERALA_RATE_LIMIT_RETRIES || 3);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let rateLimitDeadline = 0;
function setRateLimitDeadline(ts) { rateLimitDeadline = Number(ts) || 0; }
class RateLimitError extends Error {
  constructor(path) { super(`prokerala_rate_limited:${path}`); this.code = 'prokerala_rate_limited'; }
}

// レスポンスキャッシュ（url → 本文）。呼び出し側が useEndpointCache(obj) で渡すと、取得済みは再取得せず、
// 新たに取れたものは obj に追記される。レート制限で途中終了したとき、次回は残りだけ叩けばよい。
// キャッシュ使用中は直列で叩き（一括で分当たりを食いつぶさない）、一度 429 で持ち越しを決めたら残りは叩かずに投げる。
let endpointCache = null;
let rateLimited = null;
let queue = Promise.resolve();
const inFlight = new Set();
function useEndpointCache(cache) { endpointCache = cache || null; rateLimited = null; }
async function settleEndpointCalls() { await Promise.allSettled([...inFlight]); }

function serialized(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => null);
  return run;
}

async function callEndpoint(token, path, params, asText = false) {
  const url = `${API_BASE}/v2/${path}?${new URLSearchParams(params).toString()}`;
  const parse = (text) => (text === null ? null : asText ? text : JSON.parse(text));
  if (endpointCache && url in endpointCache) return parse(endpointCache[url]);
  const p = endpointCache
    ? serialized(async () => {
      if (rateLimited) throw new RateLimitError(rateLimited);
      try {
        return await callEndpointUncached(token, url, path);
      } catch (err) {
        if (err.code === 'prokerala_rate_limited') rateLimited = path;
        throw err;
      }
    })
    : callEndpointUncached(token, url, path);
  inFlight.add(p);
  try {
    const text = await p;
    if (endpointCache) endpointCache[url] = text; // 失敗（null）も記録し、次回に同じ失敗で枠を消費しない
    return parse(text);
  } finally {
    inFlight.delete(p);
  }
}

async function callEndpointUncached(token, url, path) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchWithTimeout(url, { headers: { Authorization: `Bearer ${token}` } }, 20000);
    if (res.ok) return await res.text();
    const body = await res.text().catch(() => '');
    if (res.status === 429 && attempt < RATE_LIMIT_RETRIES) {
      const retryAfter = Number(res.headers.get('retry-after'));
      const waitMs = (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60) * 1000 + Math.random() * 3000;
      if (rateLimitDeadline && Date.now() + waitMs > rateLimitDeadline) {
        console.error(`Prokerala ${path} rate limited, no time to wait; deferring`);
        throw new RateLimitError(path);
      }
      console.error(`Prokerala ${path} rate limited, retrying in ${Math.round(waitMs / 1000)}s`);
      await sleep(waitMs);
      continue;
    }
    console.error(`Prokerala ${path} failed ${res.status}: ${body.slice(0, 200)}`);
    return null;
  }
}

function nakshatraFromLongitude(longitude) {
  if (typeof longitude !== 'number') return '';
  const index = Math.floor((((longitude % 360) + 360) % 360) / (360 / 27));
  return NAKSHATRA_ORDER[index] || '';
}

// 計算に使うキー（signKey / nakshatraKey）は日本語表記のまま固定し、表示用の値だけを言語別に解決する
function normalizePlanets(planetPosition, terms) {
  const d = planetPosition?.data || {};
  const raw = d.planet_position || d.planets || d.planet_positions || [];
  if (!Array.isArray(raw)) return [];

  const base = raw.map((p) => {
    const signKey = toJapaneseSign(p.rasi?.name || p.sign?.name || p.sign || p.zodiac || '');
    const nakshatraKey = p.nakshatra?.name
      ? toJapaneseNakshatra(p.nakshatra.name)
      : nakshatraFromLongitude(p.longitude);
    return {
      key: p.name,
      name: terms.planet(p.name, PLANET_JA[p.name] || p.name),
      signKey,
      sign: terms.sign(signKey),
      nakshatraKey,
      nakshatra: terms.nakshatra(nakshatraKey),
      degree: typeof p.degree === 'number' ? Math.round(p.degree * 100) / 100 : null,
      retrograde: Boolean(p.is_retrograde)
    };
  });

  // Prokerala の position は「牡羊座から数えたサイン番号」なので、ラグナ基準のハウスに変換する
  const ascIndex = SIGN_ORDER.indexOf(base.find((p) => p.key === 'Ascendant')?.signKey || '');
  return base.map((p) => {
    const signIndex = SIGN_ORDER.indexOf(p.signKey);
    const house = ascIndex >= 0 && signIndex >= 0 ? ((signIndex - ascIndex + 12) % 12) + 1 : null;
    return { ...p, house };
  });
}

// 品位は古典の高揚・減衰・自室・定座・友敵の表からコード側で確定させる（生成AIには判定させない）
function dignityOf(planetKey, sign) {
  if (!sign) return '';
  if (EXALTATION[planetKey] === sign) return 'exalted';
  if (DEBILITATION[planetKey] === sign) return 'debilitated';
  if (MOOLATRIKONA[planetKey] === sign) return 'moolatrikona';
  if ((OWN_SIGNS[planetKey] || []).includes(sign)) return 'own';
  const lord = SIGN_LORD[sign];
  if (!lord || !NATURAL_FRIENDS[planetKey]) return 'neutral';
  if (NATURAL_FRIENDS[planetKey].includes(lord)) return 'friend';
  if ((NATURAL_ENEMIES[planetKey] || []).includes(lord)) return 'enemy';
  return 'neutral';
}

function normalizeDignity(planets, terms) {
  return planets
    .filter((p) => p.key !== 'Ascendant')
    .map((p) => {
      const dignity = dignityOf(p.key, p.signKey);
      const score = DIGNITY_SCORE[dignity] ?? 50;
      return {
        key: p.key,
        name: p.name,
        sign: p.sign,
        house: p.house,
        dignity: terms.dignity(dignity, DIGNITY_JA[dignity] || DIGNITY_JA.neutral),
        nakshatra: p.nakshatra,
        retrograde: p.retrograde,
        score,
        domain: PLANET_DOMAIN[p.key] ? terms.planetDomain(p.key, PLANET_DOMAIN[p.key]) : null
      };
    })
    .sort((a, b) => b.score - a.score);
}

const YOGA_GROUP_JA = {
  'major yogas': '主要なヨーガ',
  'chandra yogas': '月のヨーガ',
  'soorya yogas': '太陽のヨーガ',
  'surya yogas': '太陽のヨーガ',
  'nabhasa yogas': 'ナバサ・ヨーガ',
  'raja yogas': 'ラージャ・ヨーガ（社会的成功の配置）',
  'dhana yogas': 'ダナ・ヨーガ（財の配置）',
  'other yogas': 'その他のヨーガ',
  'inauspicious yogas': '調整が必要な配置'
};

function isAuspiciousGroup(name) {
  return !/inauspicious|dosha/i.test(String(name || ''));
}

function normalizeYogas(yoga, extra, terms) {
  const collect = (payload) => {
    const groups = payload?.data?.yoga_details || payload?.data?.yogas || [];
    const out = [];
    if (!Array.isArray(groups)) return out;
    for (const g of groups) {
      const list = g.yoga_list || g.yogas || [];
      if (Array.isArray(list) && list.length) {
        for (const y of list) {
          out.push({
            group: terms.yogaGroup(g.name, YOGA_GROUP_JA[String(g.name || '').toLowerCase()] || g.name || ''),
            name: terms.yogaName(y.name, YOGA_JA[String(y.name || '').toLowerCase()] || y.name || ''),
            nameEn: y.name || '',
            description: y.description || '',
            auspicious: isAuspiciousGroup(g.name),
            hasYoga: y.has_yoga !== false
          });
        }
      } else if (g.name) {
        out.push({
          group: '',
          name: terms.yogaName(g.name, YOGA_JA[String(g.name).toLowerCase()] || g.name),
          nameEn: g.name,
          description: g.description || '',
          auspicious: true,
          hasYoga: true
        });
      }
    }
    return out;
  };

  const merged = [...collect(yoga), ...collect(extra)].filter((y) => y.hasYoga && y.name);
  const seen = new Set();
  return merged.filter((y) => {
    const key = String(y.nameEn || y.name).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// サルヴァアシュタカヴァルガ: ハウスごとの点数（合計337点）。平均28点との差で強弱を判定する。
function normalizeAshtakavarga(sarva, ascendantSign, terms) {
  const houses = sarva?.data?.sarvashtakavarga?.prastara?.houses
    || sarva?.data?.sarvashtakavarga?.houses
    || sarva?.data?.houses
    || [];
  if (!Array.isArray(houses) || !houses.length) return null;

  const ascIndex = SIGN_ORDER.indexOf(ascendantSign);
  const rows = houses.map((h, i) => {
    const rasi = toJapaneseSign(h.rasi?.name || h.rasi || '');
    let houseNo = h.house?.number || (typeof h.house === 'number' ? h.house : null);
    if (!houseNo && ascIndex >= 0 && rasi) {
      const idx = SIGN_ORDER.indexOf(rasi);
      houseNo = idx >= 0 ? ((idx - ascIndex + 12) % 12) + 1 : i + 1;
    }
    const domainJa = HOUSE_DOMAIN.find((d) => d.house === houseNo) || HOUSE_DOMAIN[i] || null;
    const domain = domainJa ? terms.houseDomain(houseNo, domainJa) : null;
    return {
      house: houseNo || i + 1,
      sign: terms.sign(rasi),
      score: Number(h.score) || 0,
      label: domain?.label || '',
      note: domain?.note || ''
    };
  }).sort((a, b) => a.house - b.house);

  const average = 28; // 337点 ÷ 12ハウス
  return {
    average,
    houses: rows.map((r) => ({ ...r, diff: r.score - average })),
    strongest: [...rows].sort((a, b) => b.score - a.score).slice(0, 3),
    weakest: [...rows].sort((a, b) => a.score - b.score).slice(0, 2)
  };
}

// ヴィムショッタリー・ダシャー。現在地の特定と、今後15年の抽出まで行う。
function normalizeDasha(kundli, terms) {
  const periods = kundli?.data?.dasha_periods || [];
  if (!Array.isArray(periods) || !periods.length) return null;

  const now = Date.now();
  const toYear = (s) => String(s || '').slice(0, 10);
  const lordName = (key) => terms.planet(key, PLANET_JA[key] || key);
  const timeline = periods.map((p) => ({
    lord: p.name,
    lordJa: lordName(p.name),
    season: terms.dashaSeason(p.name, DASHA_SEASON[p.name] || ''),
    start: toYear(p.start),
    end: toYear(p.end),
    isCurrent: new Date(p.start).getTime() <= now && now < new Date(p.end).getTime()
  }));

  const currentRaw = periods.find((p) => new Date(p.start).getTime() <= now && now < new Date(p.end).getTime());
  let current = null;
  if (currentRaw) {
    const antar = (currentRaw.antardasha || []).find(
      (a) => new Date(a.start).getTime() <= now && now < new Date(a.end).getTime()
    );
    const praty = antar
      ? (antar.pratyantardasha || []).find(
        (p) => new Date(p.start).getTime() <= now && now < new Date(p.end).getTime()
      )
      : null;
    current = {
      maha: { lord: currentRaw.name, lordJa: lordName(currentRaw.name), start: toYear(currentRaw.start), end: toYear(currentRaw.end) },
      antar: antar ? { lord: antar.name, lordJa: lordName(antar.name), start: toYear(antar.start), end: toYear(antar.end) } : null,
      pratyantar: praty ? { lord: praty.name, lordJa: lordName(praty.name), start: toYear(praty.start), end: toYear(praty.end) } : null,
      season: terms.dashaSeason(currentRaw.name, DASHA_SEASON[currentRaw.name] || '')
    };
  }

  // 今後15年に含まれる中周期（アンタルダシャー）を切り出す
  const horizon = now + 15 * 365.25 * 86400000;
  const upcoming = [];
  for (const p of periods) {
    for (const a of p.antardasha || []) {
      const start = new Date(a.start).getTime();
      const end = new Date(a.end).getTime();
      if (end > now && start < horizon) {
        upcoming.push({
          maha: lordName(p.name),
          antar: lordName(a.name),
          mahaKey: p.name,
          antarKey: a.name,
          start: toYear(a.start),
          end: toYear(a.end)
        });
      }
    }
  }

  // 過去の大周期の切り替わり（第9章「答え合わせ」に使う）
  const pastSwitches = timeline
    .filter((t) => new Date(t.start).getTime() < now)
    .map((t) => ({ year: t.start.slice(0, 4), lordJa: t.lordJa, season: t.season }));

  return { timeline, current, upcoming: upcoming.slice(0, 12), pastSwitches };
}

function normalizeSadeSati(sadeSati, terms) {
  const d = sadeSati?.data;
  if (!d) return null;
  const phaseJa = (phase) => SADE_SATI_PHASE_JA[String(phase || '').toLowerCase()] || phase || '';
  const phaseName = (phase) => terms.sadeSatiPhase(phase, phaseJa(phase));
  const transits = (d.transits || []).map((t) => ({
    phase: phaseName(t.phase),
    sign: terms.sign(toJapaneseSign(t.saturn_sign || '')),
    start: String(t.start?.date || t.start || '').slice(0, 10),
    end: String(t.end?.date || t.end || '').slice(0, 10),
    retrograde: t.is_retrograde === true || t.is_retrograde === 'true'
  }));
  return {
    active: Boolean(d.is_in_sade_sati),
    phase: phaseName(d.transit_phase),
    transits
  };
}

// 【モノ・コト・場所】をラグナ支配星などから一意に決定する（AIには選ばせない）
function buildBoosters(planets, dasha, terms) {
  const asc = planets.find((p) => p.key === 'Ascendant');
  const ascSignKey = asc?.signKey || '';
  const lagnaLord = SIGN_LORD[ascSignKey] || null;
  const moon = planets.find((p) => p.key === 'Moon');
  const elementKey = SIGN_ELEMENT[moon?.signKey] || '地';
  const tenthSignKey = ascSignKey ? SIGN_ORDER[(SIGN_ORDER.indexOf(ascSignKey) + 9) % 12] : '';
  const tenthLord = SIGN_LORD[tenthSignKey] || null;
  const currentLord = dasha?.current?.maha?.lord || null;

  const stone = lagnaLord ? LIFE_STONE[lagnaLord] : null;
  const supportStone = currentLord ? LIFE_STONE[currentLord] : null;
  const planetName = (key) => terms.planet(key, PLANET_JA[key] || key);
  const ascSign = terms.sign(ascSignKey);
  const tenthSign = terms.sign(tenthSignKey);
  const workStyle = (key, reason) => ({
    type: terms.workStyleType(WORK_STYLE[key].type),
    detail: terms.workStyleDetail(key, WORK_STYLE[key].detail),
    reason
  });
  const place = (key, reason) => ({
    direction: terms.direction(PLANET_DIRECTION[key].direction),
    environment: terms.environment(PLANET_DIRECTION[key].environment),
    reason
  });
  const color = (key) => (key
    ? { name: terms.color(PLANET_COLOR[key].name), hex: PLANET_COLOR[key].hex }
    : null);

  return {
    lagnaSign: ascSign,
    lagnaLord: lagnaLord ? planetName(lagnaLord) : '',
    tenthSign,
    tenthLord: tenthLord ? planetName(tenthLord) : '',
    mono: {
      lifeStone: stone
        ? {
          stone: terms.stone(stone.stone),
          alternatives: terms.stones(stone.alternatives),
          metal: terms.metal(stone.metal),
          reason: terms.reason.lifeStone(ascSign, planetName(lagnaLord))
        }
        : null,
      supportStone: supportStone && currentLord !== lagnaLord
        ? {
          stone: terms.stone(supportStone.stone),
          reason: terms.reason.supportStone(
            planetName(currentLord), dasha?.current?.maha?.start, dasha?.current?.maha?.end
          )
        }
        : null,
      colors: {
        main: color(lagnaLord),
        support: color(currentLord),
        reason: lagnaLord ? terms.reason.color(planetName(lagnaLord)) : ''
      }
    },
    koto: {
      workStyle: tenthLord
        ? workStyle(tenthLord, terms.reason.workStyle(tenthSign, planetName(tenthLord)))
        : null,
      selfStyle: lagnaLord
        ? workStyle(lagnaLord, terms.reason.selfStyle(planetName(lagnaLord)))
        : null,
      rhythm: {
        ...terms.rhythm(elementKey, RHYTHM_BY_ELEMENT[elementKey]),
        reason: terms.reason.rhythm(terms.sign(moon?.signKey || ''), terms.element(elementKey))
      }
    },
    basho: {
      primary: lagnaLord
        ? place(lagnaLord, terms.reason.direction1st(planetName(lagnaLord)))
        : null,
      career: tenthLord
        ? place(tenthLord, terms.reason.direction10th(planetName(tenthLord)))
        : null,
      rest: moon?.signKey
        ? place('Moon', terms.reason.directionRest())
        : null
    }
  };
}

// 鑑定書1冊分のデータを一括取得する。個々の失敗は null として扱い、該当章のみ省略する。
async function fetchReportData({ dob, tob, lat, lon, lang }, { withRaw = false } = {}) {
  const terms = createTerms(lang);
  const token = await getAccessToken();
  const datetime = localDateTimeToIso(dob, tob, zoneForCoordinates(lat, lon));
  const coordinates = `${lat},${lon}`;
  const base = { datetime, coordinates, ayanamsa: 1 };

  const chartParams = (type) => ({
    ...base, chart_type: type, chart_style: 'north-indian', format: 'svg'
  });

  // raja-yoga（Advanced Raja Yoga）は1回20,000クレジットで鑑定書1冊の消費の95%を占めるため呼ばない。
  // ラージャヨーガを含む主要ヨーガは kundli/advanced と yoga の yoga_details から得られる。
  const [
    planetPosition, kundli, yoga,
    sarva, sadeSati, chartD1, chartD9, chartD10
  ] = await Promise.all([
    callEndpoint(token, 'astrology/planet-position', base),
    callEndpoint(token, 'astrology/kundli/advanced', base),
    callEndpoint(token, 'astrology/yoga', base),
    callEndpoint(token, 'astrology/sarvashtakavarga', base),
    callEndpoint(token, 'astrology/sade-sati/advanced', base),
    callEndpoint(token, 'astrology/chart', chartParams('rasi'), true),
    callEndpoint(token, 'astrology/chart', chartParams('navamsa'), true),
    callEndpoint(token, 'astrology/chart', chartParams('dasamsa'), true)
  ]);

  if (!planetPosition) throw new Error('prokerala_position_failed');

  const planets = normalizePlanets(planetPosition, terms);
  const asc = planets.find((p) => p.key === 'Ascendant');
  const dasha = normalizeDasha(kundli, terms);
  const birthDetails = kundli?.data?.nakshatra_details || null;
  const birthNakshatra = birthDetails?.nakshatra?.name
    ? toJapaneseNakshatra(birthDetails.nakshatra.name)
    : planets.find((p) => p.key === 'Moon')?.nakshatraKey || '';

  return {
    generated_at: toJstIsoString(new Date()),
    lang: terms.lang,
    birth: { dob, tob: tob || '12:00', lat, lon },
    planets,
    ascendant: asc ? { sign: asc.sign, degree: asc.degree } : null,
    moon: planets.find((p) => p.key === 'Moon') || null,
    sun: planets.find((p) => p.key === 'Sun') || null,
    nakshatra: terms.nakshatra(birthNakshatra),
    nakshatraPada: birthDetails?.nakshatra?.pada || null,
    strength: normalizeDignity(planets, terms),
    yogas: normalizeYogas(yoga, kundli, terms),
    ashtakavarga: normalizeAshtakavarga(sarva, asc?.signKey || '', terms),
    dasha,
    sadeSati: normalizeSadeSati(sadeSati, terms),
    mangalDosha: kundli?.data?.mangal_dosha
      ? { hasDosha: Boolean(kundli.data.mangal_dosha.has_dosha), description: kundli.data.mangal_dosha.description || '' }
      : null,
    boosters: buildBoosters(planets, dasha, terms),
    charts: { d1: chartD1 || null, d9: chartD9 || null, d10: chartD10 || null },
    ...(withRaw ? { raw: { kundli } } : {})
  };
}

// --- 年間運勢（Year Ahead） ---
// 今後 12 か月の各月初の惑星位置を取得し、出生の月・ラグナから見たハウスに変換する。
// 期間の区切り（月）と惑星名・サイン・ハウスはここで確定し、AI は意味づけだけを行う。
const TRANSIT_PLANETS = ['Sun', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn', 'Rahu', 'Ketu'];
const SLOW_PLANETS = ['Jupiter', 'Saturn', 'Rahu', 'Ketu'];

const COMPAT_YEARS = 10;
function yearStartsFrom(now, count) {
  const y = now.getUTCFullYear();
  return Array.from({ length: count }, (_, i) => String(y + i));
}

function monthStartsFrom(now, count) {
  const out = [];
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  for (let i = 1; i <= count; i += 1) {
    const d = new Date(Date.UTC(y, m + i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

function houseFrom(baseSignKey, signKey) {
  const a = SIGN_ORDER.indexOf(baseSignKey);
  const b = SIGN_ORDER.indexOf(signKey);
  return a >= 0 && b >= 0 ? ((b - a + 12) % 12) + 1 : null;
}

function houseLabel(house, terms) {
  const ja = HOUSE_DOMAIN.find((h) => h.house === house);
  if (!ja) return '';
  const resolved = terms.houseDomain(house, ja);
  return resolved && resolved.label ? resolved.label : ja.label;
}

// 期間内に切り替わる中周期・小周期を月単位で列挙する
function dashaChangesWithin(kundli, startMonth, endMonth, terms) {
  const periods = kundli?.data?.dasha_periods || [];
  const lordName = (key) => terms.planet(key, PLANET_JA[key] || key);
  const toMonth = (s) => String(s || '').slice(0, 7);
  const changes = [];
  const inWindow = (s) => { const mth = toMonth(s); return mth >= startMonth && mth <= endMonth; };
  for (const p of periods) {
    if (inWindow(p.start)) changes.push({ level: 'maha', month: toMonth(p.start), lord: lordName(p.name), lordKey: p.name });
    for (const a of p.antardasha || []) {
      if (inWindow(a.start)) changes.push({ level: 'antar', month: toMonth(a.start), maha: lordName(p.name), lord: lordName(a.name), lordKey: a.name });
    }
  }
  return changes.sort((x, y) => x.month.localeCompare(y.month));
}

// 転機の検出。すべて確定データ（ダシャー切替・遅い惑星の月からのハウス移動）から機械的に判定し、根拠を明示する。
// Jupiter: 1/2/5/7/9/11 室 = 拡大・好機、10 室 = 社会的な立場。Saturn: 1/4/7/10 室 = 基盤の作り直し、12/1/2 室 = サディサティ。
const TURNING_RULES = {
  Jupiter: { 1: 'new_cycle', 2: 'resources', 5: 'creation', 7: 'partnership', 9: 'fortune', 10: 'career', 11: 'gains' },
  Saturn: { 1: 'rebuild_self', 4: 'rebuild_home', 7: 'rebuild_partnership', 10: 'rebuild_career', 12: 'sade_sati', 2: 'sade_sati' },
  Rahu: { 1: 'ambition_self', 10: 'ambition_career', 7: 'ambition_partnership' },
  Ketu: { 1: 'release_self', 10: 'release_career', 7: 'release_partnership' }
};
const TURNING_WEIGHT = { maha: 5, antar: 2, Jupiter: 3, Saturn: 3, Rahu: 2, Ketu: 2 };

function detectTurningPoints({ monthsOut, keyShifts, dashaChanges }) {
  const events = [];
  for (const c of dashaChanges) {
    events.push({ month: c.month, kind: c.level === 'maha' ? 'maha_dasha_change' : 'antar_dasha_change', level: c.level, lord: c.lord, weight: TURNING_WEIGHT[c.level] });
  }
  for (const s of keyShifts) {
    const theme = TURNING_RULES[s.planetKey]?.[s.houseFromMoon];
    if (!theme) continue;
    events.push({ month: s.month, kind: 'transit', planet: s.planet, planetKey: s.planetKey, houseFromMoon: s.houseFromMoon, houseFromMoonLabel: s.houseFromMoonLabel, theme, weight: TURNING_WEIGHT[s.planetKey] });
  }
  // 期間の初月から既にその位置にある遅い惑星（年内に移動しないもの）も背景要因として記録する
  const background = monthsOut[0].planets
    .filter((p) => SLOW_PLANETS.includes(p.key) && TURNING_RULES[p.key]?.[p.houseFromMoon])
    .map((p) => ({ planet: p.name, planetKey: p.key, houseFromMoon: p.houseFromMoon, houseFromMoonLabel: p.houseFromMoonLabel, theme: TURNING_RULES[p.key][p.houseFromMoon] }));

  // 月ごとの「動きやすさ」: 木星が月から 1/2/5/7/9/11 室、土星が 3/6/11 室にある月は伝統的に追い風
  const monthlyMomentum = monthsOut.map((m) => {
    const j = m.planets.find((p) => p.key === 'Jupiter');
    const s = m.planets.find((p) => p.key === 'Saturn');
    const jupiterGood = j ? [1, 2, 5, 7, 9, 11].includes(j.houseFromMoon) : false;
    const saturnGood = s ? [3, 6, 11].includes(s.houseFromMoon) : false;
    const saturnHard = s ? [1, 2, 4, 7, 8, 10, 12].includes(s.houseFromMoon) : false;
    return { month: m.month, jupiterHouse: j?.houseFromMoon ?? null, saturnHouse: s?.houseFromMoon ?? null, jupiterRetro: Boolean(j?.retrograde), saturnRetro: Boolean(s?.retrograde), score: (jupiterGood ? 2 : 0) + (saturnGood ? 1 : 0) - (saturnHard ? 1 : 0) };
  });

  const total = events.reduce((n, e) => n + e.weight, 0);
  const scale = total >= 5 ? 'major' : total >= 2 ? 'moderate' : 'preparation';
  return { scale, events: events.sort((a, b) => a.month.localeCompare(b.month)), background, monthlyMomentum };
}

async function fetchYearlyData({ dob, tob, lat, lon, lang }) {
  const terms = createTerms(lang);
  const token = await getAccessToken();
  const coordinates = `${lat},${lon}`;
  const base = { datetime: localDateTimeToIso(dob, tob, zoneForCoordinates(lat, lon)), coordinates, ayanamsa: 1 };
  const months = monthStartsFrom(new Date(), 12);

  const [planetPosition, kundli, sadeSati, ...monthly] = await Promise.all([
    callEndpoint(token, 'astrology/planet-position', base),
    callEndpoint(token, 'astrology/kundli/advanced', base),
    callEndpoint(token, 'astrology/sade-sati/advanced', base),
    ...months.map((ym) => callEndpoint(token, 'astrology/planet-position', { datetime: `${ym}-01T12:00:00+09:00`, coordinates, ayanamsa: 1 }))
  ]);
  if (!planetPosition) throw new Error('prokerala_position_failed');
  if (monthly.filter(Boolean).length < 10) throw new Error('prokerala_transit_failed');

  const natal = normalizePlanets(planetPosition, terms);
  const asc = natal.find((p) => p.key === 'Ascendant');
  const moon = natal.find((p) => p.key === 'Moon');
  const dasha = normalizeDasha(kundli, terms);

  const monthsOut = months.map((ym, i) => {
    const planets = normalizePlanets(monthly[i] || { data: {} }, terms)
      .filter((p) => TRANSIT_PLANETS.includes(p.key))
      .map((p) => {
        const fromMoon = moon ? houseFrom(moon.signKey, p.signKey) : null;
        const fromLagna = asc ? houseFrom(asc.signKey, p.signKey) : null;
        return {
          key: p.key, name: p.name, sign: p.sign, signKey: p.signKey, retrograde: p.retrograde,
          houseFromMoon: fromMoon, houseFromMoonLabel: houseLabel(fromMoon, terms),
          houseFromLagna: fromLagna, houseFromLagnaLabel: houseLabel(fromLagna, terms)
        };
      });
    return { month: ym, planets };
  });

  // 遅い惑星（木星・土星・ラーフ・ケートゥ）のサイン移動＝その年の大きな節目
  const keyShifts = [];
  for (const key of SLOW_PLANETS) {
    let prev = null;
    for (const m of monthsOut) {
      const p = m.planets.find((x) => x.key === key);
      if (!p) continue;
      if (prev && prev.signKey !== p.signKey) {
        keyShifts.push({ month: m.month, planet: p.name, planetKey: key, from: prev.sign, to: p.sign, houseFromMoon: p.houseFromMoon, houseFromMoonLabel: p.houseFromMoonLabel });
      }
      prev = p;
    }
  }

  const slowNow = monthsOut[0].planets.filter((p) => SLOW_PLANETS.includes(p.key));
  const dashaChanges = dashaChangesWithin(kundli, months[0], months[months.length - 1], terms);
  return {
    generated_at: toJstIsoString(new Date()),
    lang: terms.lang,
    product: 'yearly',
    turningPoints: detectTurningPoints({ monthsOut, keyShifts, dashaChanges }),
    birth: { dob, tob: tob || '12:00', lat, lon },
    period: { start: months[0], end: months[months.length - 1] },
    ascendant: asc ? { sign: asc.sign, degree: asc.degree } : null,
    moon: moon || null,
    sun: natal.find((p) => p.key === 'Sun') || null,
    planets: natal,
    strength: normalizeDignity(natal, terms),
    dasha: dasha ? { current: dasha.current, upcoming: dasha.upcoming.slice(0, 4) } : null,
    dashaChanges,
    sadeSati: normalizeSadeSati(sadeSati, terms),
    slowPlanetsNow: slowNow,
    keyShifts,
    months: monthsOut,
    quarters: [0, 3, 6, 9].map((i) => ({ index: i / 3 + 1, months: monthsOut.slice(i, i + 3) }))
  };
}

// --- 仕事・適職・金運（Career） ---
// 出生図一式（fetchReportData と同じ取得）に、仕事・収入に関わるハウス（2・6・10・11 室）の支配星と在住惑星、
// D10（職業分割図）の情報、今後 12 か月の木星・土星の 10 室・2 室・11 室通過を加える。
const CAREER_HOUSES = { 2: 'income', 6: 'service', 10: 'career', 11: 'gains', 3: 'skills', 5: 'creativity', 7: 'business', 9: 'fortune' };

function lordOfHouse(ascSignKey, house) {
  const idx = SIGN_ORDER.indexOf(ascSignKey);
  if (idx < 0) return null;
  const signKey = SIGN_ORDER[(idx + house - 1) % 12];
  return { signKey, lordKey: SIGN_LORD[signKey] || null };
}

async function fetchCareerData({ dob, tob, lat, lon, lang }) {
  const terms = createTerms(lang);
  const { raw, ...base } = await fetchReportData({ dob, tob, lat, lon, lang }, { withRaw: true });
  const token = await getAccessToken();
  const coordinates = `${lat},${lon}`;
  const months = monthStartsFrom(new Date(), 12);
  const monthly = await Promise.all(months.map((ym) => callEndpoint(token, 'astrology/planet-position', { datetime: `${ym}-01T12:00:00+09:00`, coordinates, ayanamsa: 1 })));

  const planets = base.planets;
  const asc = planets.find((p) => p.key === 'Ascendant');
  const moon = planets.find((p) => p.key === 'Moon');
  const byKey = (k) => planets.find((p) => p.key === k) || null;
  const planetName = (k) => terms.planet(k, PLANET_JA[k] || k);
  const dignityOfKey = new Map((base.strength || []).map((s) => [s.key, s.dignity]));

  const houses = Object.entries(CAREER_HOUSES).map(([h, theme]) => {
    const house = Number(h);
    const lord = asc ? lordOfHouse(asc.signKey, house) : null;
    const lordPlanet = lord?.lordKey ? byKey(lord.lordKey) : null;
    return {
      house, theme, label: houseLabel(house, terms),
      sign: lord ? terms.sign(lord.signKey) : null,
      lord: lord?.lordKey ? planetName(lord.lordKey) : null,
      lordKey: lord?.lordKey || null,
      lordPlacedIn: lordPlanet ? { house: lordPlanet.house, label: houseLabel(lordPlanet.house, terms), sign: lordPlanet.sign, dignity: dignityOfKey.get(lordPlanet.key) || null, retrograde: lordPlanet.retrograde } : null,
      occupants: planets.filter((p) => p.key !== 'Ascendant' && p.house === house).map((p) => ({ planet: p.name, planetKey: p.key, dignity: dignityOfKey.get(p.key) || null, retrograde: p.retrograde }))
    };
  });

  const careerTransits = months.map((ym, i) => {
    const pos = normalizePlanets(monthly[i] || { data: {} }, terms).filter((p) => ['Jupiter', 'Saturn', 'Rahu', 'Ketu'].includes(p.key));
    return {
      month: ym,
      planets: pos.map((p) => {
        const fromMoon = moon ? houseFrom(moon.signKey, p.signKey) : null;
        const fromLagna = asc ? houseFrom(asc.signKey, p.signKey) : null;
        return { planet: p.name, planetKey: p.key, sign: p.sign, retrograde: p.retrograde, houseFromMoon: fromMoon, houseFromLagna: fromLagna, careerTheme: CAREER_HOUSES[fromLagna] || CAREER_HOUSES[fromMoon] || null };
      })
    };
  });

  const careerWindows = [];
  for (const key of ['Jupiter', 'Saturn']) {
    let prev = null;
    for (const m of careerTransits) {
      const p = m.planets.find((x) => x.planetKey === key);
      if (!p) continue;
      const hit = [2, 10, 11, 6].includes(p.houseFromLagna) || [2, 10, 11].includes(p.houseFromMoon);
      if (hit && (!prev || prev.houseFromLagna !== p.houseFromLagna)) {
        careerWindows.push({ month: m.month, planet: p.name, planetKey: key, houseFromLagna: p.houseFromLagna, houseFromMoon: p.houseFromMoon, theme: p.careerTheme });
      }
      prev = p;
    }
  }

  return {
    ...base,
    product: 'career',
    period: { start: months[0], end: months[months.length - 1] },
    careerHouses: houses,
    tenth: base.boosters?.tenthSign ? { sign: base.boosters.tenthSign, lord: base.boosters.tenthLord } : null,
    careerTransits,
    careerWindows,
    dashaChanges: dashaChangesWithin(raw.kundli, months[0], months[months.length - 1], terms)
  };
}

// --- 手相×出生図（Kar-Kundali / palm） ---
// 出生図一式に、手相の惑星対応で使う確定要素を足す: アートマカーラカ（7 惑星中で度数最大）、
// 出生ナクシャトラの神格（古典の対応表）、今後 12 か月の遅い惑星の月からのハウス、ダシャー切替。
// 写真から読む観察（_palm.js）は別プロパティ palm に載せ、ここで確定する天文データと混ぜない。
const NAKSHATRA_DEITY = {
  'アシュヴィニー': 'Ashwini Kumaras', 'バラニー': 'Yama', 'クリッティカー': 'Agni', 'ローヒニー': 'Brahma (Prajapati)',
  'ムリガシラス': 'Soma', 'アールドラー': 'Rudra', 'プナルヴァス': 'Aditi', 'プシャ': 'Brihaspati',
  'アーシュレーシャ': 'Nagas (Sarpa)', 'マガー': 'Pitris', 'プールヴァ・パールグニー': 'Bhaga', 'ウッタラ・パールグニー': 'Aryaman',
  'ハスタ': 'Savitar', 'チトラ': 'Vishvakarma (Tvashtar)', 'スヴァーティ': 'Vayu', 'ヴィシャーカー': 'Indra-Agni',
  'アヌラーダ': 'Mitra', 'ジェーシュタ': 'Indra', 'ムーラ': 'Nirriti', 'プールヴァ・アシャーダー': 'Apas',
  'ウッタラ・アシャーダー': 'Vishvadevas', 'シュラヴァナ': 'Vishnu', 'ダニシュター': 'Ashta Vasus', 'シャタビシャ': 'Varuna',
  'プールヴァ・バードラパダー': 'Aja Ekapada', 'ウッタラ・バードラパダー': 'Ahir Budhnya', 'レーヴァティー': 'Pushan'
};
const KARAKA_PLANETS = ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];

function atmakarakaOf(planets) {
  const candidates = planets.filter((p) => KARAKA_PLANETS.includes(p.key) && typeof p.degree === 'number');
  if (!candidates.length) return null;
  const top = candidates.reduce((a, b) => (b.degree > a.degree ? b : a));
  return { key: top.key, name: top.name, sign: top.sign, house: top.house, degree: top.degree };
}

// --- カルマとダルマ（Karma & Dharma / karma） ---
// 出生図一式に、ジャイミニ系の確定要素を足す: チャラ・カーラカ（AK/AmK）、カラカムシャ（AK の D9 サイン）、
// ラーフ／ケートゥ軸、ダルマ・トリコーナ（1・5・9）とモークシャ・トリコーナ（4・8・12）、第9・10・12室の要約、土星のアスペクト。
// トランジットは使わない（時期の詳細は yearly に譲る）。すべてコードで確定し、AI には意味づけだけを任せる。
// ナヴァムシャ: 度数（サイン内）を 3°20′ で 9 分割し、活動宮は同じサイン、固定宮は 9 番目、双体宮は 5 番目から数える。
function navamsaSignKey(signKey, degree) {
  const idx = SIGN_ORDER.indexOf(signKey);
  if (idx < 0 || typeof degree !== 'number') return null;
  const part = Math.min(8, Math.floor(degree / (30 / 9)));
  const startOffset = [0, 8, 4][idx % 3];
  return SIGN_ORDER[(idx + startOffset + part) % 12];
}

function charaKarakas(planets) {
  const ranked = planets
    .filter((p) => KARAKA_PLANETS.includes(p.key) && typeof p.degree === 'number')
    .sort((a, b) => b.degree - a.degree);
  const pick = (p) => (p ? { key: p.key, name: p.name, sign: p.sign, signKey: p.signKey, house: p.house, degree: p.degree, nakshatra: p.nakshatra, retrograde: p.retrograde } : null);
  return { atmakaraka: pick(ranked[0]), amatyakaraka: pick(ranked[1]) };
}

async function fetchKarmaData({ dob, tob, lat, lon, lang }) {
  const terms = createTerms(lang);
  const base = await fetchReportData({ dob, tob, lat, lon, lang });
  const planets = base.planets;
  const asc = planets.find((p) => p.key === 'Ascendant');
  const moon = planets.find((p) => p.key === 'Moon');
  const byKey = (k) => planets.find((p) => p.key === k) || null;
  const planetName = (k) => terms.planet(k, PLANET_JA[k] || k);
  const dignityOfKey = new Map((base.strength || []).map((s) => [s.key, s.dignity]));
  const brief = (p) => (p ? { planet: p.name, planetKey: p.key, sign: p.sign, house: p.house, label: houseLabel(p.house, terms), nakshatra: p.nakshatra, dignity: dignityOfKey.get(p.key) || null, retrograde: p.retrograde } : null);
  const occupantsOf = (house) => planets.filter((p) => p.key !== 'Ascendant' && p.house === house).map((p) => ({ planet: p.name, planetKey: p.key, dignity: dignityOfKey.get(p.key) || null, retrograde: p.retrograde }));

  const houseSummary = (house) => {
    const lord = asc ? lordOfHouse(asc.signKey, house) : null;
    const lordPlanet = lord?.lordKey ? byKey(lord.lordKey) : null;
    return {
      house, label: houseLabel(house, terms),
      sign: lord ? terms.sign(lord.signKey) : null,
      lord: lord?.lordKey ? planetName(lord.lordKey) : null, lordKey: lord?.lordKey || null,
      lordPlacedIn: lordPlanet ? { house: lordPlanet.house, label: houseLabel(lordPlanet.house, terms), sign: lordPlanet.sign, dignity: dignityOfKey.get(lordPlanet.key) || null, retrograde: lordPlanet.retrograde } : null,
      occupants: occupantsOf(house)
    };
  };

  // 節点: 在住ハウス・サイン・ナクシャトラ、サインの支配星（ディスポジター）の位置、同座惑星
  const node = (key) => {
    const p = byKey(key);
    if (!p) return null;
    const dispositorKey = SIGN_LORD[p.signKey] || null;
    const dispositor = dispositorKey ? byKey(dispositorKey) : null;
    return {
      ...brief(p),
      dispositor: dispositor ? { planet: dispositor.name, planetKey: dispositor.key, sign: dispositor.sign, house: dispositor.house, label: houseLabel(dispositor.house, terms), dignity: dignityOfKey.get(dispositor.key) || null } : null,
      conjunct: planets.filter((q) => q.key !== 'Ascendant' && q.key !== key && q.house === p.house).map((q) => q.name)
    };
  };

  const { atmakaraka, amatyakaraka } = charaKarakas(planets);
  const navamsa = planets.filter((p) => p.key !== 'Ascendant').map((p) => ({ planet: p.name, planetKey: p.key, d9SignKey: navamsaSignKey(p.signKey, p.degree) }));
  const kamshaKey = atmakaraka ? navamsaSignKey(atmakaraka.signKey, atmakaraka.degree) : null;
  const karakamsha = kamshaKey ? {
    sign: terms.sign(kamshaKey), signKey: kamshaKey,
    lord: SIGN_LORD[kamshaKey] ? planetName(SIGN_LORD[kamshaKey]) : null,
    houseInRasi: asc ? houseFrom(asc.signKey, kamshaKey) : null,
    houseInRasiLabel: asc ? houseLabel(houseFrom(asc.signKey, kamshaKey), terms) : null,
    planetsInRasiSign: planets.filter((p) => p.key !== 'Ascendant' && p.signKey === kamshaKey).map((p) => p.name),
    planetsWithAkInNavamsa: navamsa.filter((n) => n.d9SignKey === kamshaKey && n.planetKey !== atmakaraka.key).map((n) => n.planet),
    navamsaHousesFromKarakamsha: [1, 5, 9, 10].map((h) => {
      const signKey = SIGN_ORDER[(SIGN_ORDER.indexOf(kamshaKey) + h - 1) % 12];
      return { house: h, sign: terms.sign(signKey), lord: SIGN_LORD[signKey] ? planetName(SIGN_LORD[signKey]) : null, planets: navamsa.filter((n) => n.d9SignKey === signKey).map((n) => n.planet) };
    })
  } : null;

  const saturn = byKey('Saturn');
  const saturnOut = saturn ? {
    ...brief(saturn),
    rulesHouses: asc ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((h) => lordOfHouse(asc.signKey, h)?.lordKey === 'Saturn') : [],
    aspectsHouses: saturn.house ? [3, 7, 10].map((n) => ((saturn.house + n - 2) % 12) + 1) : [],
    conjunct: planets.filter((q) => q.key !== 'Ascendant' && q.key !== 'Saturn' && q.house === saturn.house).map((q) => q.name)
  } : null;

  const trikona = (houses) => ({ houses: houses.map(houseSummary), occupants: houses.flatMap((h) => occupantsOf(h).map((o) => ({ ...o, house: h }))) });
  const nakshatraKey = moon?.nakshatraKey || '';
  const karakaRelation = atmakaraka && amatyakaraka ? {
    sameHouse: atmakaraka.house === amatyakaraka.house,
    amatyaHouseFromAtma: atmakaraka.house && amatyakaraka.house ? ((amatyakaraka.house - atmakaraka.house + 12) % 12) + 1 : null,
    opposition: atmakaraka.house && amatyakaraka.house ? ((amatyakaraka.house - atmakaraka.house + 12) % 12) === 6 : false
  } : null;

  return {
    ...base,
    product: 'karma',
    atmakaraka: atmakaraka ? { ...atmakaraka, dignity: dignityOfKey.get(atmakaraka.key) || null, label: houseLabel(atmakaraka.house, terms) } : null,
    amatyakaraka: amatyakaraka ? { ...amatyakaraka, dignity: dignityOfKey.get(amatyakaraka.key) || null, label: houseLabel(amatyakaraka.house, terms) } : null,
    karakaRelation,
    karakamsha,
    navamsa: navamsa.map((n) => ({ planet: n.planet, planetKey: n.planetKey, sign: n.d9SignKey ? terms.sign(n.d9SignKey) : null })),
    nodes: { rahu: node('Rahu'), ketu: node('Ketu') },
    saturn: saturnOut,
    lagnaLord: asc ? houseSummary(1) : null,
    dharmaTrikona: trikona([1, 5, 9]),
    mokshaTrikona: trikona([4, 8, 12]),
    houses: Object.fromEntries([4, 5, 6, 8, 9, 10, 12].map((h) => [h, houseSummary(h)])),
    nakshatraDeity: NAKSHATRA_DEITY[nakshatraKey] || '',
    dashaByLord: (base.dasha?.timeline || []).filter((t) => ['Rahu', 'Ketu', 'Saturn'].includes(t.lord)).map((t) => ({ lord: t.lordJa, start: t.start, end: t.end, isCurrent: t.isCurrent }))
  };
}

async function fetchPalmData({ dob, tob, lat, lon, lang }) {
  const terms = createTerms(lang);
  const { raw, ...base } = await fetchReportData({ dob, tob, lat, lon, lang }, { withRaw: true });
  const token = await getAccessToken();
  const coordinates = `${lat},${lon}`;
  const months = monthStartsFrom(new Date(), 12);
  const monthly = await Promise.all(months.map((ym) => callEndpoint(token, 'astrology/planet-position', { datetime: `${ym}-01T12:00:00+09:00`, coordinates, ayanamsa: 1 })));
  if (monthly.filter(Boolean).length < 10) throw new Error('prokerala_transit_failed');

  const planets = base.planets;
  const asc = planets.find((p) => p.key === 'Ascendant');
  const moon = planets.find((p) => p.key === 'Moon');
  const monthsOut = months.map((ym, i) => {
    const transit = normalizePlanets(monthly[i] || { data: {} }, terms).filter((p) => SLOW_PLANETS.includes(p.key) || p.key === 'Mars');
    return {
      month: ym,
      planets: transit.map((p) => {
        const fromMoon = moon ? houseFrom(moon.signKey, p.signKey) : null;
        const fromLagna = asc ? houseFrom(asc.signKey, p.signKey) : null;
        return { key: p.key, name: p.name, sign: p.sign, signKey: p.signKey, retrograde: p.retrograde, houseFromMoon: fromMoon, houseFromLagna: fromLagna };
      })
    };
  });
  const keyShifts = [];
  for (const key of SLOW_PLANETS) {
    let prev = null;
    for (const m of monthsOut) {
      const p = m.planets.find((x) => x.key === key);
      if (!p) continue;
      if (prev && prev.signKey !== p.signKey) keyShifts.push({ month: m.month, planet: p.name, planetKey: key, from: prev.sign, to: p.sign, houseFromMoon: p.houseFromMoon });
      prev = p;
    }
  }
  const nakshatraKey = moon?.nakshatraKey || '';

  return {
    ...base,
    product: 'palm',
    period: { start: months[0], end: months[months.length - 1] },
    atmakaraka: atmakarakaOf(planets),
    nakshatraDeity: NAKSHATRA_DEITY[nakshatraKey] || '',
    months: monthsOut,
    keyShifts,
    dashaChanges: dashaChangesWithin(raw.kundli, months[0], months[months.length - 1], terms)
  };
}

// --- 相性鑑定（Compatibility） ---
// アシュタクータ（36点法）は Prokerala の kundli-matching で確定させる。向きは girl=A / boy=B。
function personSummary(planets, kundli, terms) {
  const asc = planets.find((p) => p.key === 'Ascendant');
  const moon = planets.find((p) => p.key === 'Moon');
  const details = kundli?.data?.nakshatra_details || null;
  const nakKey = details?.nakshatra?.name ? toJapaneseNakshatra(details.nakshatra.name) : (moon?.nakshatraKey || '');
  return {
    ascendant: asc ? { sign: asc.sign, degree: asc.degree } : null,
    moon: moon || null,
    sun: planets.find((p) => p.key === 'Sun') || null,
    mercury: planets.find((p) => p.key === 'Mercury') || null,
    venus: planets.find((p) => p.key === 'Venus') || null,
    mars: planets.find((p) => p.key === 'Mars') || null,
    saturn: planets.find((p) => p.key === 'Saturn') || null,
    rahu: planets.find((p) => p.key === 'Rahu') || null,
    ketu: planets.find((p) => p.key === 'Ketu') || null,
    nakshatra: terms.nakshatra(nakKey),
    strength: normalizeDignity(planets, terms).slice(0, 3),
    mangalDosha: kundli?.data?.mangal_dosha ? { hasDosha: Boolean(kundli.data.mangal_dosha.has_dosha) } : null,
    currentDasha: normalizeDasha(kundli, terms)?.current || null,
    planets
  };
}

const KOOTA = {
  varna: { ja: 'ヴァルナ（価値観の階層）', en: 'Varna (hierarchy of values)', max: 1 },
  vasya: { ja: 'ヴァシャ（引き合う力）', en: 'Vasya (mutual attraction)', max: 2 },
  tara: { ja: 'ターラー（運の相互作用）', en: 'Tara (interplay of fortune)', max: 3 },
  yoni: { ja: 'ヨーニ（本能的な相性）', en: 'Yoni (instinctive compatibility)', max: 4 },
  graha_maitri: { ja: 'グラハ・マイトリ（心の友好）', en: 'Graha Maitri (friendship of minds)', max: 5 },
  gana: { ja: 'ガナ（気質の型）', en: 'Gana (temperament type)', max: 6 },
  bhakoot: { ja: 'バクート（生活と感情の同調）', en: 'Bhakoot (harmony of life and emotion)', max: 7 },
  nadi: { ja: 'ナーディ（体質と生命力）', en: 'Nadi (constitution and vitality)', max: 8 }
};

function normalizeMatching(matching, terms) {
  const d = matching?.data || {};
  const gm = d.guna_milan || d.ashtakoota || d.koota || d;
  const rawKootas = gm.kootas || gm.koota || gm.guna || [];
  const kootas = (Array.isArray(rawKootas) ? rawKootas : Object.entries(rawKootas).map(([k, v]) => ({ id: k, ...(typeof v === 'object' ? v : { points: v }) })))
    .map((k) => {
      const id = String(k.id || k.name || k.koota || '').toLowerCase().replace(/[\s-]+/g, '_').replace('grahamaitri', 'graha_maitri').replace('bhakut', 'bhakoot');
      const dict = KOOTA[id] || { ja: k.name || id, en: k.name || id, max: k.maximum_points ?? k.max_points ?? null };
      return {
        id,
        name: terms.lang === 'ja' ? dict.ja : dict.en,
        points: Number(k.points ?? k.obtained_points ?? k.score ?? 0),
        max: Number(k.maximum_points ?? k.max_points ?? dict.max ?? 0),
        description: k.description || ''
      };
    });
  const total = Number(gm.total_points ?? gm.obtained_points ?? gm.total ?? kootas.reduce((s, k) => s + k.points, 0));
  const max = Number(gm.maximum_points ?? gm.max_points ?? 36);
  return {
    total,
    max,
    ratio: max ? Math.round((total / max) * 100) : null,
    band: total >= 28 ? 'excellent' : total >= 24 ? 'very_good' : total >= 18 ? 'good' : 'needs_care',
    kootas,
    mangalDosha: d.mangal_dosha_compatibility || d.mangal_dosha || null,
    message: d.message?.description || d.message || ''
  };
}

async function fetchCompatData({ a, b, lang, relation = 'general' }) {
  const terms = createTerms(lang);
  const token = await getAccessToken();
  const dt = (p) => localDateTimeToIso(p.dob, p.tob, zoneForCoordinates(p.lat, p.lon));
  const baseOf = (p) => ({ datetime: dt(p), coordinates: `${p.lat},${p.lon}`, ayanamsa: 1 });

  // 長期視点: 今年から 10 年分、各年初の遅い惑星（木星・土星・ラーフ・ケートゥ）の位置を取る（月別は取らない。縁は月単位では動かない）
  const years = yearStartsFrom(new Date(), COMPAT_YEARS);
  const [posA, kundliA, posB, kundliB, matching, ...yearly] = await Promise.all([
    callEndpoint(token, 'astrology/planet-position', baseOf(a)),
    callEndpoint(token, 'astrology/kundli/advanced', baseOf(a)),
    callEndpoint(token, 'astrology/planet-position', baseOf(b)),
    callEndpoint(token, 'astrology/kundli/advanced', baseOf(b)),
    callEndpoint(token, 'astrology/kundli-matching/advanced', {
      girl_dob: dt(a), girl_coordinates: `${a.lat},${a.lon}`,
      boy_dob: dt(b), boy_coordinates: `${b.lat},${b.lon}`, ayanamsa: 1
    }),
    ...years.map((y) => callEndpoint(token, 'astrology/planet-position', { datetime: `${y}-07-01T12:00:00+09:00`, coordinates: `${a.lat},${a.lon}`, ayanamsa: 1 }))
  ]);
  if (!posA || !posB) throw new Error('prokerala_position_failed');
  if (!matching) throw new Error('prokerala_matching_failed');

  const planetsA = normalizePlanets(posA, terms);
  const planetsB = normalizePlanets(posB, terms);
  const moonA = planetsA.find((p) => p.key === 'Moon');
  const moonB = planetsB.find((p) => p.key === 'Moon');
  const ascA = planetsA.find((p) => p.key === 'Ascendant');
  const ascB = planetsB.find((p) => p.key === 'Ascendant');

  // 相手の主要惑星が自分のどのハウスに入るか（月基準・ラグナ基準）
  const overlay = (mine, theirs) => ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'].map((key) => {
    const p = theirs.find((x) => x.key === key);
    if (!p) return null;
    const h = mine ? houseFrom(mine.signKey, p.signKey) : null;
    return { planet: p.name, planetKey: key, sign: p.sign, house: h, houseLabel: houseLabel(h, terms) };
  }).filter(Boolean);

  // 長期の流れ: 年ごとに、二人それぞれの大周期・中周期と、遅い惑星が二人の月から何室にあるかを並べる
  const SLOW = ['Jupiter', 'Saturn', 'Rahu', 'Ketu'];
  const dashaA = normalizeDasha(kundliA, terms);
  const dashaB = normalizeDasha(kundliB, terms);
  const dashaAt = (kundli, ymd) => {
    const t = new Date(`${ymd}T00:00:00Z`).getTime();
    const periods = kundli?.data?.dasha_periods || [];
    const maha = periods.find((p) => new Date(p.start).getTime() <= t && t < new Date(p.end).getTime());
    const antar = maha ? (maha.antardasha || []).find((x) => new Date(x.start).getTime() <= t && t < new Date(x.end).getTime()) : null;
    const name = (k) => terms.planet(k, PLANET_JA[k] || k);
    return { maha: maha ? name(maha.name) : null, mahaKey: maha?.name || null, antar: antar ? name(antar.name) : null, antarKey: antar?.name || null };
  };
  const longTerm = years.map((y, i) => {
    const transit = normalizePlanets(yearly[i] || { data: {} }, terms).filter((p) => SLOW.includes(p.key));
    return {
      year: y,
      dashaA: dashaAt(kundliA, `${y}-07-01`),
      dashaB: dashaAt(kundliB, `${y}-07-01`),
      planets: transit.map((p) => ({
        planet: p.name, planetKey: p.key, sign: p.sign,
        houseFromMoonA: moonA ? houseFrom(moonA.signKey, p.signKey) : null,
        houseFromMoonB: moonB ? houseFrom(moonB.signKey, p.signKey) : null
      }))
    };
  });
  const first = years[0];
  const last = years[years.length - 1];
  // 期間内の大周期・中周期の切り替わり（年月）
  const dashaChanges = [
    ...dashaChangesWithin(kundliA, `${first}-01`, `${last}-12`, terms).map((c) => ({ ...c, person: 'A' })),
    ...dashaChangesWithin(kundliB, `${first}-01`, `${last}-12`, terms).map((c) => ({ ...c, person: 'B' }))
  ].sort((x, y) => x.month.localeCompare(y.month));

  // 縁の要素: 相手の月・太陽・金星が自分の月から見て 1/5/7/9/11 室（縦・結び目のハウス）にあるか、ラーフ・ケートゥ軸が相手の月・太陽に重なるか
  const KARMIC_HOUSES = { 1: 'union', 5: 'affection', 7: 'partnership', 9: 'guidance', 11: 'friendship', 4: 'home', 10: 'work', 6: 'service', 8: 'transformation', 12: 'letting_go', 2: 'resources', 3: 'communication' };
  const bond = (mine, theirs, label) => theirs
    .filter((p) => ['Moon', 'Sun', 'Venus'].includes(p.key))
    .map((p) => {
      const h = mine ? houseFrom(mine.signKey, p.signKey) : null;
      return { from: label, planet: p.name, planetKey: p.key, house: h, houseLabel: houseLabel(h, terms), theme: KARMIC_HOUSES[h] || null };
    });
  const nodeAxis = (nodes, theirs, label) => nodes
    .filter(Boolean)
    .flatMap((n) => theirs.filter((p) => ['Moon', 'Sun'].includes(p.key) && p.signKey === n.signKey).map((p) => ({ node: n.name, nodeKey: n.key, of: label, touches: p.name, touchesKey: p.key, sign: p.sign })));
  const karmic = {
    bondsAonB: bond(moonB, planetsA, 'A'),
    bondsBonA: bond(moonA, planetsB, 'B'),
    nodeContacts: [
      ...nodeAxis([planetsA.find((p) => p.key === 'Rahu'), planetsA.find((p) => p.key === 'Ketu')], planetsB, 'A'),
      ...nodeAxis([planetsB.find((p) => p.key === 'Rahu'), planetsB.find((p) => p.key === 'Ketu')], planetsA, 'B')
    ],
    sameNakshatra: Boolean(moonA && moonB && moonA.nakshatraKey && moonA.nakshatraKey === moonB.nakshatraKey),
    // 7室（月から）に入る相手の惑星 — 性別に依らない「伴侶・相手」の室
    seventhOfA: moonB ? planetsA.filter((p) => p.key !== 'Ascendant' && houseFrom(moonB.signKey, p.signKey) === 7).map((p) => p.name) : [],
    seventhOfB: moonA ? planetsB.filter((p) => p.key !== 'Ascendant' && houseFrom(moonA.signKey, p.signKey) === 7).map((p) => p.name) : [],
    saturnOnMoon: [
      ...(moonB && planetsA.find((p) => p.key === 'Saturn' && p.signKey === moonB.signKey) ? ['A_saturn_on_B_moon'] : []),
      ...(moonA && planetsB.find((p) => p.key === 'Saturn' && p.signKey === moonA.signKey) ? ['B_saturn_on_A_moon'] : [])
    ]
  };

  return {
    generated_at: toJstIsoString(new Date()),
    lang: terms.lang,
    product: 'compat',
    relation,
    period: { start: first, end: last },
    longTerm,
    dashaChanges,
    karmic,
    personA: { label: a.label || 'A', birth: { dob: a.dob, tob: a.tob || '12:00' }, ...personSummary(planetsA, kundliA, terms), dasha: dashaA ? { timeline: dashaA.timeline, upcoming: dashaA.upcoming } : null },
    personB: { label: b.label || 'B', birth: { dob: b.dob, tob: b.tob || '12:00' }, ...personSummary(planetsB, kundliB, terms), dasha: dashaB ? { timeline: dashaB.timeline, upcoming: dashaB.upcoming } : null },
    matching: normalizeMatching(matching, terms),
    moonDistance: moonA && moonB ? houseFrom(moonA.signKey, moonB.signKey) : null,
    lagnaDistance: ascA && ascB ? houseFrom(ascA.signKey, ascB.signKey) : null,
    overlayAonB: overlay(moonB, planetsA),
    overlayBonA: overlay(moonA, planetsB)
  };
}

// 単機能ツール（月星座・ナクシャトラ・現在のダシャー）が表示する項目だけを取得する。
// 解説ページ（/<lang>/guide/nakshatra-<slug> と dasha-<slug>）へ繋ぐため slug も返す。
// 27宿の順番は NAKSHATRA_ORDER と同じ。
const NAKSHATRA_SLUG = [
  'ashwini', 'bharani', 'krittika', 'rohini', 'mrigashira', 'ardra',
  'punarvasu', 'pushya', 'ashlesha', 'magha', 'purva-phalguni',
  'uttara-phalguni', 'hasta', 'chitra', 'swati', 'vishakha', 'anuradha',
  'jyeshtha', 'mula', 'purva-ashadha', 'uttara-ashadha', 'shravana',
  'dhanishta', 'shatabhisha', 'purva-bhadrapada', 'uttara-bhadrapada', 'revati'
];

// ヴィムショッタリー・ダシャーの支配星（27宿に9惑星が3巡する固定の並び）
const VIMSHOTTARI_LORDS = ['Ketu', 'Venus', 'Sun', 'Moon', 'Mars', 'Rahu', 'Jupiter', 'Saturn', 'Mercury'];
const DASHA_SLUG = {
  Ketu: 'ketu', Venus: 'venus', Sun: 'sun', Moon: 'moon', Mars: 'mars',
  Rahu: 'rahu', Jupiter: 'jupiter', Saturn: 'saturn', Mercury: 'mercury'
};
const SIGN_SLUG = {
  牡羊座: 'aries', 牡牛座: 'taurus', 双子座: 'gemini', 蟹座: 'cancer',
  獅子座: 'leo', 乙女座: 'virgo', 天秤座: 'libra', 蠍座: 'scorpio',
  射手座: 'sagittarius', 山羊座: 'capricorn', 水瓶座: 'aquarius', 魚座: 'pisces'
};

async function fetchChartBasics({ dob, tob, lat, lon, lang }) {
  const terms = createTerms(lang);
  const token = await getAccessToken();
  const datetime = localDateTimeToIso(dob, tob, zoneForCoordinates(lat, lon));
  const base = { datetime, coordinates: `${lat},${lon}`, ayanamsa: 1 };

  const [planetPosition, kundli] = await Promise.all([
    callEndpoint(token, 'astrology/planet-position', base),
    callEndpoint(token, 'astrology/kundli/advanced', base)
  ]);
  if (!planetPosition) throw new Error('prokerala_position_failed');

  const planets = normalizePlanets(planetPosition, terms);
  const moon = planets.find((p) => p.key === 'Moon') || null;
  const sun = planets.find((p) => p.key === 'Sun') || null;
  const asc = planets.find((p) => p.key === 'Ascendant') || null;

  const details = kundli?.data?.nakshatra_details || null;
  const nakshatraKey = details?.nakshatra?.name
    ? toJapaneseNakshatra(details.nakshatra.name)
    : moon?.nakshatraKey || '';
  const index = NAKSHATRA_ORDER.indexOf(nakshatraKey);
  const lordKey = index >= 0 ? VIMSHOTTARI_LORDS[index % 9] : null;

  const dasha = normalizeDasha(kundli, terms);
  const maha = dasha?.current?.maha || null;
  const nextStart = maha ? maha.end : null;
  const upcoming = nextStart ? (dasha.timeline || []).find((t) => t.start === nextStart) : null;
  const periodOf = (p) => (p ? {
    lord: p.lord,
    name: p.lordJa,
    slug: DASHA_SLUG[p.lord] || null,
    start: p.start,
    end: p.end
  } : null);

  return {
    lang: terms.lang,
    birth: { dob, tob: tob || '12:00' },
    moonSign: moon?.sign || '',
    moonSignSlug: moon?.signKey ? (SIGN_SLUG[moon.signKey] || null) : null,
    sunSign: sun?.sign || '',
    lagna: asc?.sign || '',
    nakshatra: terms.nakshatra(nakshatraKey),
    nakshatraSlug: index >= 0 ? NAKSHATRA_SLUG[index] : null,
    nakshatraPada: details?.nakshatra?.pada ?? null,
    nakshatraLord: lordKey ? { lord: lordKey, name: terms.planet(lordKey, PLANET_JA[lordKey] || lordKey) } : null,
    dasha: periodOf(maha),
    nextDasha: periodOf(upcoming)
  };
}

module.exports = {
  fetchReportData,
  fetchChartBasics,
  fetchYearlyData,
  fetchCareerData,
  fetchKarmaData,
  fetchCompatData,
  fetchPalmData,
  setRateLimitDeadline,
  useEndpointCache,
  settleEndpointCalls,
  toJstIsoString,
  toJapaneseSign,
  toJapaneseNakshatra,
  nakshatraFromLongitude,
  getAccessToken,
  callEndpoint,
  SIGN_ORDER,
  NAKSHATRA_ORDER
};
