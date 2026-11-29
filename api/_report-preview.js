// 年間運勢・仕事・カルマ・相性の無料プレビュー（見取り図のみ）の共通定義。
// プレビューで作った星回りと見取り図は、同じ入力・同じ月の申し込みなら台帳に引き継いで再生成しない。
const crypto = require('crypto');
const { YEARLY_CHAPTERS, YEARLY_VOICE, COMPAT_CHAPTERS, COMPAT_VOICE, CAREER_CHAPTERS, CAREER_VOICE, compatChapterIdsFor } = require('./_report-products');
const { SUPPORTED_LANGS } = require('./_terms');
const { KARMA_CHAPTERS, KARMA_CHAPTER_IDS, KARMA_VOICE, findKarmaViolations } = require('./_report-karma');

const PREVIEW_PRODUCTS = new Set(['yearly', 'career', 'karma', 'compat']);
const PREVIEW_LANGS = new Set(SUPPORTED_LANGS);
// EU（GDPR）の言語は週刊メールを無料お試しの条件にできないため、入り口のチェックで同意した人だけ配信対象にする
const NEWS_CONSENT_LANGS = new Set(['de', 'fr']);
const previewNewsletterOptIn = (lang, newsletter) => !NEWS_CONSENT_LANGS.has(lang) || newsletter === true || newsletter === 'true';

function previewDefs(product, relation) {
  if (product === 'yearly') return { defs: YEARLY_CHAPTERS, ids: YEARLY_CHAPTERS.map((c) => c.id), voice: YEARLY_VOICE };
  if (product === 'career') return { defs: CAREER_CHAPTERS, ids: CAREER_CHAPTERS.map((c) => c.id), voice: CAREER_VOICE };
  if (product === 'karma') return { defs: KARMA_CHAPTERS, ids: KARMA_CHAPTER_IDS, voice: KARMA_VOICE, extraViolations: findKarmaViolations };
  return { defs: COMPAT_CHAPTERS, ids: compatChapterIdsFor(relation || 'general'), voice: COMPAT_VOICE };
}

// a / b は report-order の person() と同じ正規化（時刻不明は空文字）
function previewKey({ email, product, lang, relation, a, b }) {
  const parts = [String(email).trim().toLowerCase(), product, lang, a.dob, a.tob, a.place.trim()];
  if (product === 'compat') parts.push(b.dob, b.tob, b.place.trim(), relation || 'general');
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
}

const jstMonth = (ms) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 7);
// 年間運勢・仕事は申し込み月から 12 か月を読むため、作った月と同じ月の間だけ使い回す
const isFresh = (createdAt, now = Date.now()) => Boolean(createdAt) && jstMonth(Date.parse(createdAt)) === jstMonth(now);

// 見取り図のうち画面に出す小見出し（商品ごと）。残りは見出し名だけ送り、本文は送らない（画面側でぼかす）。
// true は全文、数字は先頭からその件数だけ（残りは「（続き）」として伏せる）
const VISIBLE_FIELDS = {
  yearly: { essence: true, themes: true, decisions: 2 },
  career: { essence: true, selfMatch: true, callingType: true, gifts: 2 },
  karma: { rarity: true, essence: true, karmaTheme: true, dharmaTheme: true },
  compat: { destiny: true, evidence: true, bondType: true }
};
// 本文に heading が無い小見出しの見出し名（言語ごと）。cont は件数で切った一覧の「（続き）」
const LOCKED_LABELS = {
  'ja': {
    'yearly': {
      'stance': 'この 1 年を過ごす基本姿勢'
    },
    'career': {
      'gifts': '仕事で武器になる資質',
      'moneyLine': '金運の見取り図',
      'stance': '仕事とお金への基本姿勢'
    },
    'karma': {
      'callingLine': '今世の使命',
      'gifts': '生まれ持った資質',
      'howToRead': 'この書の読み方'
    },
    'compat': {
      'whyNow': 'なぜ今、この相手なのか',
      'strengths': 'この縁の強み',
      'tests': 'この縁が試される点',
      'stance': 'この縁を活かす姿勢'
    },
    'cont': '（続き）'
  },
  'en': {
    'yearly': {
      'stance': 'How to carry yourself this year'
    },
    'career': {
      'gifts': 'Strengths you bring to work',
      'moneyLine': 'Your money at a glance',
      'stance': 'Your stance on work and money'
    },
    'karma': {
      'callingLine': 'Your calling in this life',
      'gifts': 'Gifts you were born with',
      'howToRead': 'How to read this book'
    },
    'compat': {
      'whyNow': 'Why this person, why now',
      'strengths': 'Strengths of this bond',
      'tests': 'Where this bond is tested',
      'stance': 'How to make the most of this bond'
    },
    'cont': ' (continued)'
  },
  'es': {
    'yearly': {
      'stance': 'Cómo vivir este año'
    },
    'career': {
      'gifts': 'Fortalezas que llevas al trabajo',
      'moneyLine': 'Tu dinero de un vistazo',
      'stance': 'Tu actitud ante el trabajo y el dinero'
    },
    'karma': {
      'callingLine': 'Tu misión en esta vida',
      'gifts': 'Los dones con los que naciste',
      'howToRead': 'Cómo leer este libro'
    },
    'compat': {
      'whyNow': 'Por qué esta persona, por qué ahora',
      'strengths': 'Las fortalezas de este vínculo',
      'tests': 'Dónde se pone a prueba este vínculo',
      'stance': 'Cómo aprovechar este vínculo'
    },
    'cont': ' (continuación)'
  },
  'pt': {
    'yearly': {
      'stance': 'Como atravessar este ano'
    },
    'career': {
      'gifts': 'Pontos fortes que você leva ao trabalho',
      'moneyLine': 'O seu dinheiro num relance',
      'stance': 'A sua postura diante do trabalho e do dinheiro'
    },
    'karma': {
      'callingLine': 'A sua missão nesta vida',
      'gifts': 'Os dons com que você nasceu',
      'howToRead': 'Como ler este livro'
    },
    'compat': {
      'whyNow': 'Por que esta pessoa, por que agora',
      'strengths': 'As forças deste vínculo',
      'tests': 'Onde este vínculo é posto à prova',
      'stance': 'Como aproveitar este vínculo'
    },
    'cont': ' (continuação)'
  },
  'id': {
    'yearly': {
      'stance': 'Sikap dasar menjalani tahun ini'
    },
    'career': {
      'gifts': 'Kekuatan yang Anda bawa ke pekerjaan',
      'moneyLine': 'Keuangan Anda sekilas',
      'stance': 'Sikap Anda terhadap pekerjaan dan uang'
    },
    'karma': {
      'callingLine': 'Misi Anda di kehidupan ini',
      'gifts': 'Bakat bawaan Anda',
      'howToRead': 'Cara membaca buku ini'
    },
    'compat': {
      'whyNow': 'Mengapa orang ini, mengapa sekarang',
      'strengths': 'Kekuatan ikatan ini',
      'tests': 'Di mana ikatan ini diuji',
      'stance': 'Cara memaksimalkan ikatan ini'
    },
    'cont': ' (lanjutan)'
  },
  'fr': {
    'yearly': {
      'stance': 'Comment traverser cette année'
    },
    'career': {
      'gifts': 'Les atouts que vous apportez au travail',
      'moneyLine': 'Votre argent en un coup d’œil',
      'stance': 'Votre posture face au travail et à l’argent'
    },
    'karma': {
      'callingLine': 'Votre mission dans cette vie',
      'gifts': 'Les dons reçus à la naissance',
      'howToRead': 'Comment lire ce livre'
    },
    'compat': {
      'whyNow': 'Pourquoi cette personne, pourquoi maintenant',
      'strengths': 'Les forces de ce lien',
      'tests': 'Là où ce lien est mis à l’épreuve',
      'stance': 'Comment faire fructifier ce lien'
    },
    'cont': ' (suite)'
  },
  'de': {
    'yearly': {
      'stance': 'Ihre Grundhaltung für dieses Jahr'
    },
    'career': {
      'gifts': 'Stärken, die Sie in die Arbeit einbringen',
      'moneyLine': 'Ihr Geld auf einen Blick',
      'stance': 'Ihre Haltung zu Arbeit und Geld'
    },
    'karma': {
      'callingLine': 'Ihre Aufgabe in diesem Leben',
      'gifts': 'Ihre angeborenen Gaben',
      'howToRead': 'Wie Sie dieses Buch lesen'
    },
    'compat': {
      'whyNow': 'Warum dieser Mensch, warum jetzt',
      'strengths': 'Die Stärken dieser Verbindung',
      'tests': 'Wo diese Verbindung geprüft wird',
      'stance': 'Wie Sie diese Verbindung nutzen'
    },
    'cont': ' (Fortsetzung)'
  },
  'ar': {
    'yearly': {
      'stance': 'موقفك الأساسي في هذا العام'
    },
    'career': {
      'gifts': 'نقاط القوة التي تحملها إلى العمل',
      'moneyLine': 'مالك في لمحة',
      'stance': 'موقفك من العمل والمال'
    },
    'karma': {
      'callingLine': 'رسالتك في هذه الحياة',
      'gifts': 'المواهب التي وُلدت بها',
      'howToRead': 'كيف تقرأ هذا الكتاب'
    },
    'compat': {
      'whyNow': 'لماذا هذا الشخص، ولماذا الآن',
      'strengths': 'نقاط قوة هذه الرابطة',
      'tests': 'أين تُختبر هذه الرابطة',
      'stance': 'كيف تستثمر هذه الرابطة'
    },
    'cont': ' (تتمة)'
  }
};
function maskSummary(product, summary, lang = 'ja') {
  const visible = VISIBLE_FIELDS[product] || {};
  const pack = LOCKED_LABELS[lang] || LOCKED_LABELS.en;
  const labels = pack[product] || {};
  const out = { title: summary?.title, catchphrase: summary?.catchphrase };
  const locked = [];
  const labelOf = (key, value) => (value && typeof value === 'object' && !Array.isArray(value) && value.heading) || labels[key] || '';
  for (const [key, value] of Object.entries(summary || {})) {
    if (key === 'title' || key === 'catchphrase') continue;
    const rule = visible[key];
    if (rule === true) { out[key] = value; continue; }
    if (typeof rule === 'number') {
      const list = Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : null;
      if (list) {
        out[key] = Array.isArray(value) ? list.slice(0, rule) : { ...value, items: list.slice(0, rule) };
        if (list.length > rule && labelOf(key, value)) locked.push(`${labelOf(key, value)}${pack.cont}`);
        continue;
      }
      out[key] = value;
      continue;
    }
    locked.push(labelOf(key, value));
  }
  return { summary: out, locked: locked.filter(Boolean) };
}

module.exports = { PREVIEW_PRODUCTS, PREVIEW_LANGS, previewNewsletterOptIn, previewDefs, previewKey, isFresh, maskSummary };
