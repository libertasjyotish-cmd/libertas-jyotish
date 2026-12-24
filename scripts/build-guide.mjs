#!/usr/bin/env node
// 解説記事ページを data/guide/<lang>.json から生成する（data/guide にある言語すべて）。
//
//   node scripts/build-guide.mjs          … 生成
//   node scripts/build-guide.mjs --check  … 生成物とコミット済みHTMLの差分を検査（CI用）
//
// 公開の段階は各言語の data/guide/<lang>.json の 2 つのフラグで切り替える。
//   linked: true     … トップの記事一覧と共通メニューに載せる（サイト内から辿れる。build-i18n.mjs 側で参照）
//   published: true  … noindex を外し、sitemap.xml に載せる（検索エンジンに出す）
// 切り替え後は build-guide.mjs と build-i18n.mjs の両方を実行してコミットする。
// 記事本文以外の共通文言（パンくず・CTA・フッター・注意書き）は各 JSON の ui に持つ。

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toolsMenu } from './tools-menu.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://www.libertas-jyotish.com';
const SECTION = 'guide';
const SITE_NAME = 'Libertas Jyotish';
const OG_IMAGE = `${SITE}/img/og-image.jpg`;
const GUIDE_DIR = join(ROOT, 'data', 'guide');
// 連作ページ（ナクシャトラ27宿など）。data/guide/<name>/<lang>.json に記事が入る。
// URL は /<lang>/guide/<slugPrefix>-<slug> で、親記事（parent）から一覧でリンクする。
const COLLECTION_DIRS = ['nakshatra', 'dasha', 'rashi'];

const LANGS = readdirSync(GUIDE_DIR).filter((n) => n.endsWith('.json')).map((n) => n.replace(/\.json$/, '')).sort();
// 鑑定書（有料）への導線。ラベルは共通メニュー（locales/<lang>.json の menu.* 文言）と揃える。
// 販売中の商品だけ載せる（karma は ja のみ公開。compat は全言語公開）。
const PRODUCTS = [
  { key: 'calendar', path: 'yearly' },
  { key: 'career', path: 'career' },
  { key: 'report', path: 'pdf-purchase' },
  { key: 'palm', path: 'palm-chart' },
  { key: 'compat', path: 'compat' },
  { key: 'karma', path: 'karma' }
];
// 記事テーマに最も近い鑑定書（先頭に「この記事に関連」付きで出す）。
const RECOMMENDED = { career: 'career', marriage: 'compat', dasha: 'calendar', nakshatra: 'report', horoscope: 'report', 'indian-astrology': 'report', 'free-reading': 'report', palmistry: 'palm' };
// 記事テーマごとのおすすめ関連鑑定書CTA（主ボタン＝最も関連する有料鑑定書、副ボタン＝補助鑑定書／対応無料ツール）。
const INLINE_CTA_BY_TOPIC = {
  palmistry: {
    labelKey: 'palmistry',
    buttons: [
      { path: 'palm-chart', key: 'menu.palm' },
      { path: 'pdf-purchase', key: 'menu.report', secondary: true }
    ]
  },
  career: {
    labelKey: 'career',
    buttons: [
      { path: 'career', key: 'menu.career' },
      { path: 'yearly', key: 'menu.calendar', secondary: true }
    ]
  },
  marriage: {
    labelKey: 'marriage',
    buttons: [
      { path: 'compat', key: 'menu.compat' },
      { path: 'yearly', key: 'menu.calendar', secondary: true }
    ]
  },
  dasha: {
    labelKey: 'dasha',
    buttons: [
      { path: 'yearly', key: 'menu.calendar' },
      { path: 'tools/dasha', key: 'tools.dasha.h1', secondary: true }
    ]
  },
  'dasha-rahu': {
    labelKey: 'dashaKarma',
    buttons: [
      { path: 'yearly', key: 'menu.calendar' },
      { path: 'karma', key: 'menu.karma', secondary: true },
      { path: 'tools/dasha', key: 'tools.dasha.h1', secondary: true }
    ]
  },
  'dasha-ketu': {
    labelKey: 'dashaKarma',
    buttons: [
      { path: 'yearly', key: 'menu.calendar' },
      { path: 'karma', key: 'menu.karma', secondary: true },
      { path: 'tools/dasha', key: 'tools.dasha.h1', secondary: true }
    ]
  },
  nakshatra: {
    labelKey: 'nakshatra',
    buttons: [
      { path: 'pdf-purchase', key: 'menu.report' },
      { path: 'karma', key: 'menu.karma', secondary: true },
      { path: 'tools/nakshatra', key: 'tools.nakshatra.h1', secondary: true }
    ]
  },
  horoscope: {
    labelKey: 'horoscope',
    buttons: [
      { path: 'pdf-purchase', key: 'menu.report' },
      { path: 'tools/moon-sign', key: 'tools.moonSign.h1', secondary: true }
    ]
  },
  'indian-astrology': {
    labelKey: 'indianAstrology',
    buttons: [
      { path: 'pdf-purchase', key: 'menu.report' },
      { path: 'tools/moon-sign', key: 'tools.moonSign.h1', secondary: true }
    ]
  },
  'free-reading': {
    labelKey: 'freeReading',
    buttons: [
      { path: 'pdf-purchase', key: 'menu.report' },
      { path: 'yearly', key: 'menu.calendar', secondary: true }
    ]
  }
};

// 全8言語共通の導線ラベル・計算前提・標準FAQテンプレート（記事に個別 faq がある場合はそちらを優先）。
const SEO_I18N = {
  ja: {
    inlineCtaLabels: {
      palmistry: 'この記事のおすすめ鑑定書 — 手相と出生図を重ねて詳しく鑑定',
      career: 'この記事のおすすめ鑑定書 — あなたの適職・転職時期・金運を鑑定',
      marriage: 'この記事のおすすめ鑑定書 — ふたりの相性と結婚の好機を鑑定',
      dasha: 'この記事のおすすめ鑑定書 — あなたのダシャー期と今後1年の転機',
      dashaKarma: 'この記事のおすすめ鑑定書 — 今世のカルマと今後1年の転機を読む',
      nakshatra: 'この記事のおすすめ鑑定書 — あなたの宿と今世の資質を詳しく鑑定',
      horoscope: 'この記事のおすすめ鑑定書 — 出生図全体から人生の設計図を読み解く',
      indianAstrology: 'この記事のおすすめ鑑定書 — あなたの出生図を本格インド占星術で鑑定',
      freeReading: '無料鑑定の先へ — 9惑星とダシャーを掛け合わせた本格鑑定書'
    },
    premiseLabel: '計算前提',
    premiseBody: 'Libertas Jyotish の計算は、インド占星術の伝統的なサイデリアル方式（ラヒリ・アヤナムシャ）に基づき、生年月日・出生時刻・出生地の緯度経度から算出しています。出生時刻が不明な場合は12:00で計算します。',
    faqHeading: 'よくある質問',
    dashaFaq: (it) => [
      { q: `${it.name}とは何ですか？（何年間続きますか？）`, a: `${it.lead} ヴィムショッタリ・ダシャー（合計120年）では${it.years}年間続く惑星期です。` },
      { q: `${it.name}は良い時期ですか、悪い時期ですか？`, a: '惑星期そのものに決まった吉凶はありません。出生図でその惑星がどのハウス・星座にあり、どの惑星と関係しているか、また内側のアンタルダシャー（副期）の組み合わせによって現れ方が変わります。' },
      { q: `自分がいつ${it.name}に入るかはどう調べますか？`, a: 'ヴィムショッタリ・ダシャーは、生まれた瞬間の月のナクシャトラ（サイデリアル方式／ラヒリ・アヤナムシャ）から算出します。生年月日・出生時刻（不明なら空欄）・出生地を無料のダシャー計算ツールに入力すると確認できます。' }
    ],
    nakshatraFaq: (it) => [
      { q: `${it.name}とはどんなナクシャトラですか？`, a: it.lead },
      { q: '西洋占星術の星座とはどう違いますか？', a: '西洋占星術は春分点基準（トロピカル方式）の太陽星座を用いますが、インド占星術は実際の恒星位置に基づくサイデリアル方式（ラヒリ・アヤナムシャ）で月のナクシャトラ（黄道27分割）を読みます。' },
      { q: `自分の月が${it.name}かどうかはどう調べますか？`, a: '月は1つのナクシャトラを約1日で進むため、生年月日・出生時刻（不明な場合は12:00で計算）・出生地を無料のナクシャトラ計算ツールに入力すると、宿とパダ・支配星まで確認できます。' }
    ],
    rashiFaq: (it) => [
      { q: `月星座が${it.name}の人はどんな特徴がありますか？`, a: it.lead },
      { q: '西洋占星術の星座と月星座（ラシ）が違うのはなぜですか？', a: '西洋占星術は春分点基準（トロピカル方式）の太陽星座を用いますが、インド占星術は実際の恒星位置に基づくサイデリアル方式（ラヒリ・アヤナムシャ）で月の位置を読むため、約24度（約1星座分）ずれることが多くあります。' },
      { q: `自分の月星座が${it.name}かどうかはどう調べますか？`, a: '月は1つの星座を約2日半で進むため、生年月日・出生時刻（不明な場合は12:00で計算）・出生地を無料の月星座計算ツールに入力すると、サイデリアル方式の月星座・太陽星座・ラグナを確認できます。' }
    ],
    articleFaq: (a) => [
      { q: `${a.h1}の要点は？`, a: a.lead },
      { q: 'どの計算方式で鑑定・算出していますか？', a: 'インド占星術で標準的なサイデリアル方式（ラヒリ・アヤナムシャ）を用い、出生地の緯度経度から月の位置・ラグナ・ダシャーを算出しています。出生時刻が不明な場合は12:00で計算します。' },
      { q: '自分の出生図で無料で確認できますか？', a: 'はい。生年月日・出生時刻（不明なら空欄）・出生地を入力するだけで、月星座・ナクシャトラ・現在のダシャー期を無料で計算できます。' }
    ]
  },
  en: {
    inlineCtaLabels: {
      palmistry: 'Recommended report — combine your palm lines with your Vedic birth chart',
      career: 'Recommended report — discover your calling, career timing & wealth potential',
      marriage: 'Recommended report — read your compatibility and marriage timing in depth',
      dasha: 'Recommended report — see your active Dasha cycle and year-ahead turning points',
      dashaKarma: 'Recommended report — uncover your karmic axis and upcoming turning points',
      nakshatra: 'Recommended report — explore your Nakshatra, birth chart & life purpose',
      horoscope: 'Recommended report — read your complete Vedic birth chart and Lagna',
      indianAstrology: 'Recommended report — experience an authentic personalized Vedic reading',
      freeReading: 'Go beyond free basics — full 9-planet & Dasha personalized report'
    },
    premiseLabel: 'Calculation basis',
    premiseBody: 'Libertas Jyotish calculates charts using the traditional Vedic Sidereal zodiac (Lahiri Ayanamsha) from your birth date, time, and birthplace coordinates. If your birth time is unknown, 12:00 noon is used.',
    faqHeading: 'Frequently Asked Questions',
    dashaFaq: (it) => [
      { q: `What is ${it.name} and how long does it last?`, a: `${it.lead} Within the 120-year Vimshottari Dasha cycle, this planetary period lasts ${it.years} years.` },
      { q: `Is ${it.name} a good or difficult period?`, a: 'No planetary period is inherently good or bad. Its expression depends on the planet’s sign, house, and aspects in your birth chart, as well as the active Antardasha (sub-period).' },
      { q: `How can I check when ${it.name} begins for me?`, a: 'Vimshottari Dasha is calculated from your natal Moon’s Nakshatra on the Sidereal zodiac (Lahiri Ayanamsha). Enter your birth date, time (or leave blank), and birthplace in the free Dasha calculator.' }
    ],
    nakshatraFaq: (it) => [
      { q: `What kind of Nakshatra is ${it.name}?`, a: it.lead },
      { q: 'How does a Nakshatra differ from a Western zodiac sign?', a: 'Western astrology uses the Tropical Sun sign, while Vedic astrology reads the Moon’s Nakshatra (27 lunar mansions) on the Sidereal zodiac (Lahiri Ayanamsha), which differs by roughly 24 degrees.' },
      { q: `How do I find out if my Moon is in ${it.name}?`, a: 'Because the Moon moves through one Nakshatra in about a day, enter your birth date, time (12:00 noon if unknown), and birthplace in the free Nakshatra calculator to see your Nakshatra, Pada, and ruling planet.' }
    ],
    rashiFaq: (it) => [
      { q: `What are the core traits of a ${it.name} Moon sign?`, a: it.lead },
      { q: 'Why is my Vedic Moon sign different from my Western sign?', a: 'Western astrology uses the Tropical Sun sign, while Vedic astrology calculates the Moon’s sign (Chandra Rashi) on the Sidereal zodiac (Lahiri Ayanamsha), which shifts by roughly 24 degrees.' },
      { q: `How can I check if my Moon sign is ${it.name}?`, a: 'Because the Moon changes signs roughly every 2.5 days, enter your birth date, time (12:00 noon if unknown), and birthplace in the free Moon Sign calculator.' }
    ],
    articleFaq: (a) => [
      { q: `What is the core takeaway of "${a.h1}"?`, a: a.lead },
      { q: 'Which calculation system is used?', a: 'We use the standard Vedic Sidereal zodiac (Lahiri Ayanamsha) with your birthplace latitude and longitude. If your birth time is unknown, the calculation uses 12:00 noon.' },
      { q: 'Can I check this on my own birth chart for free?', a: 'Yes. Enter your birth date, time (optional), and birthplace to calculate your Moon sign, Nakshatra, and current Dasha period for free.' }
    ]
  },
  es: {
    inlineCtaLabels: {
      palmistry: 'Informe recomendado — une tu palma y tu carta natal védica',
      career: 'Informe recomendado — descubre tu vocación, dinero y momento laboral',
      marriage: 'Informe recomendado — analiza tu compatibilidad y momento de matrimonio',
      dasha: 'Informe recomendado — conoce tu ciclo Dasha y los giros del próximo año',
      dashaKarma: 'Informe recomendado — lee tu eje kármico y los cambios de este año',
      nakshatra: 'Informe recomendado — profundiza en tu Nakshatra y propósito de vida',
      horoscope: 'Informe recomendado — lectura completa de tu carta natal y Lagna',
      indianAstrology: 'Informe recomendado — recibe una lectura védica personalizada completa',
      freeReading: 'Más allá de lo gratuito — informe completo de los 9 planetas y Dasha'
    },
    premiseLabel: 'Base de cálculo',
    premiseBody: 'Libertas Jyotish calcula las cartas con el zodíaco sideral védico (Ayanamsha Lahiri) a partir de la fecha, hora y coordenadas del lugar de nacimiento. Si no conoces la hora, se calcula con las 12:00.',
    faqHeading: 'Preguntas frecuentes',
    dashaFaq: (it) => [
      { q: `¿Qué es ${it.name} y cuántos años dura?`, a: `${it.lead} Dentro del ciclo de 120 años del Vimshottari Dasha, este periodo planetario dura ${it.years} años.` },
      { q: `¿Es ${it.name} un periodo bueno o difícil?`, a: 'Ningún periodo planetario es bueno o malo por sí solo. Su manifestación depende de la casa, el signo y los aspectos del planeta en tu carta natal, junto con el Antardasha (subperiodo) activo.' },
      { q: `¿Cómo saber cuándo comienza ${it.name} en mi carta?`, a: 'El Vimshottari Dasha se calcula desde el Nakshatra lunar natal en el zodíaco sideral (Ayanamsha Lahiri). Introduce tu fecha, hora (opcional) y lugar de nacimiento en la calculadora gratuita de Dasha.' }
    ],
    nakshatraFaq: (it) => [
      { q: `¿Qué representa el Nakshatra ${it.name}?`, a: it.lead },
      { q: '¿En qué se diferencia de un signo occidental?', a: 'La astrología occidental usa el signo solar tropical, mientras que la astrología védica lee el Nakshatra lunar (27 mansiones) en el zodíaco sideral (Ayanamsha Lahiri), con una diferencia cercana a 24 grados.' },
      { q: `¿Cómo sé si mi Luna está en ${it.name}?`, a: 'La Luna recorre un Nakshatra en aproximadamente un día. Introduce tu fecha, hora (12:00 si es desconocida) y lugar de nacimiento en la calculadora gratuita de Nakshatra.' }
    ],
    rashiFaq: (it) => [
      { q: `¿Cuáles son los rasgos principales del signo lunar en ${it.name}?`, a: it.lead },
      { q: '¿Por qué mi signo lunar védico difiere de mi signo occidental?', a: 'La astrología occidental usa el signo solar tropical, mientras que la astrología védica calcula la posición de la Luna (Rashi) en el zodíaco sideral (Ayanamsha Lahiri), con una diferencia cercana a 24 grados.' },
      { q: `¿Cómo comprobar si mi signo lunar es ${it.name}?`, a: 'La Luna cambia de signo cada 2,5 días aproximadamente. Introduce tu fecha, hora (12:00 si es desconocida) y lugar de nacimiento en la calculadora gratuita de signo lunar.' }
    ],
    articleFaq: (a) => [
      { q: `¿Cuál es la idea principal de «${a.h1}»?`, a: a.lead },
      { q: '¿Qué sistema de cálculo se utiliza?', a: 'Utilizamos el zodíaco sideral védico (Ayanamsha Lahiri) con las coordenadas de tu lugar de nacimiento. Si no conoces tu hora de nacimiento, se calcula con las 12:00.' },
      { q: '¿Puedo comprobarlo gratis en mi carta natal?', a: 'Sí. Solo introduce tu fecha, hora (opcional) y lugar de nacimiento para calcular gratis tu signo lunar, Nakshatra y periodo Dasha actual.' }
    ]
  },
  pt: {
    inlineCtaLabels: {
      palmistry: 'Relatório recomendado — una sua palma ao seu mapa natal védico',
      career: 'Relatório recomendado — descubra sua vocação, finanças e timing profissional',
      marriage: 'Relatório recomendado — veja sua compatibilidade e o momento do casamento',
      dasha: 'Relatório recomendado — acompanhe seu ciclo Dasha e os marcos do ano',
      dashaKarma: 'Relatório recomendado — entenda seu eixo kármico e as viradas do ano',
      nakshatra: 'Relatório recomendado — aprofunde seu Nakshatra e propósito de vida',
      horoscope: 'Relatório recomendado — leitura completa do seu mapa natal e Lagna',
      indianAstrology: 'Relatório recomendado — faça sua leitura védica personalizada completa',
      freeReading: 'Além da leitura gratuita — relatório completo dos 9 planetas e Dasha'
    },
    premiseLabel: 'Base de cálculo',
    premiseBody: 'O Libertas Jyotish calcula o mapa pelo zodíaco sideral védico (Ayanamsha Lahiri) com base na data, hora e coordenadas do local de nascimento. Se a hora for desconhecida, o cálculo usa 12:00.',
    faqHeading: 'Perguntas frequentes',
    dashaFaq: (it) => [
      { q: `O que é ${it.name} e quanto tempo dura?`, a: `${it.lead} No ciclo de 120 anos do Vimshottari Dasha, esse período planetário dura ${it.years} anos.` },
      { q: `${it.name} é um período bom ou difícil?`, a: 'Nenhum período planetário é bom ou ruim por si só. O efeito depende da casa, do signo e dos aspectos desse planeta no seu mapa natal, além do Antardasha (subperíodo) vigente.' },
      { q: `Como saber quando ${it.name} começa para mim?`, a: 'O Vimshottari Dasha parte do Nakshatra lunar de nascimento no zodíaco sideral (Ayanamsha Lahiri). Informe sua data, hora (opcional) e local de nascimento na calculadora gratuita de Dasha.' }
    ],
    nakshatraFaq: (it) => [
      { q: `Que tipo de Nakshatra é ${it.name}?`, a: it.lead },
      { q: 'Qual é a diferença para o signo da astrologia ocidental?', a: 'A astrologia ocidental usa o signo solar tropical, enquanto a astrologia védica analisa o Nakshatra lunar (27 mansões) no zodíaco sideral (Ayanamsha Lahiri), com diferença de cerca de 24 graus.' },
      { q: `Como descobrir se minha Lua está em ${it.name}?`, a: 'Como a Lua atravessa um Nakshatra em cerca de um dia, insira sua data, hora (12:00 se desconhecida) e local de nascimento na calculadora gratuita de Nakshatra.' }
    ],
    rashiFaq: (it) => [
      { q: `Quais são as principais características do signo lunar em ${it.name}?`, a: it.lead },
      { q: 'Por que o signo lunar védico difere do signo ocidental?', a: 'A astrologia ocidental usa o signo solar tropical, enquanto a astrologia védica calcula a Lua (Rashi) pelo zodíaco sideral (Ayanamsha Lahiri), com diferença de cerca de 24 graus.' },
      { q: `Como saber se meu signo lunar é ${it.name}?`, a: 'A Lua muda de signo a cada cerca de 2,5 dias. Informe sua data, hora (12:00 se desconhecida) e local de nascimento na calculadora gratuita de signo lunar.' }
    ],
    articleFaq: (a) => [
      { q: `Qual é o ponto central de "${a.h1}"?`, a: a.lead },
      { q: 'Qual sistema de cálculo é utilizado?', a: 'Usamos o zodíaco sideral védico (Ayanamsha Lahiri) com a latitude e longitude do local de nascimento. Quando a hora é desconhecida, calculamos com 12:00.' },
      { q: 'Posso conferir gratuitamente no meu próprio mapa?', a: 'Sim. Basta informar data, hora (opcional) e local de nascimento para calcular grátis seu signo lunar, Nakshatra e período Dasha atual.' }
    ]
  },
  ar: {
    inlineCtaLabels: {
      palmistry: 'التقرير المقترح — اجمع بين قراءة الكف وخريطة الميلاد الفيدية',
      career: 'التقرير المقترح — اكتشف مهنتك المناسبة ومالك وتوقيت الانتقال الوظيفي',
      marriage: 'التقرير المقترح — تعرّف على التوافق وتوقيت الزواج بدقة',
      dasha: 'التقرير المقترح — تابع فترة الداشا ونقاط التحول خلال العام القادم',
      dashaKarma: 'التقرير المقترح — اقرأ محور الكارما ونقاط التحول في العام القادم',
      nakshatra: 'التقرير المقترح — اكتشف ناكشاترا الميلاد ورسالتك في الحياة',
      horoscope: 'التقرير المقترح — قراءة كاملة لخريطة الميلاد واللاغنا',
      indianAstrology: 'التقرير المقترح — احصل على قراءة فيدية مخصصة لخريطة ميلادك',
      freeReading: 'ما بعد القراءة المجانية — تقرير كامل يجمع الكواكب التسعة والداشا'
    },
    premiseLabel: 'أساس الحساب',
    premiseBody: 'يحسب Libertas Jyotish الخرائط الفلكية وفق النظام الفيدي الفلكي الثابت (Sidereal / Lahiri Ayanamsha) بالاعتماد على تاريخ ووقت وإحداثيات مكان الميلاد. وإذا كان وقت الميلاد غير معروف يُحسب على الساعة 12:00 ظهراً.',
    faqHeading: 'الأسئلة الشائعة',
    dashaFaq: (it) => [
      { q: `ما هي فترة ${it.name} وكم مدتها؟`, a: `${it.lead} وتمتد هذه الفترة الكوكبية ${it.years} سنوات ضمن دورة الفيمشوتاري داشا البالغة 120 عاماً.` },
      { q: `هل فترة ${it.name} جيدة أم صعبة؟`, a: 'لا توجد فترة كوكبية جيدة أو سيئة بشكل مطلق؛ إذ يتوقف تأثيرها على موقع الكوكب في البيوت والأبراج واتصالاته في خريطة الميلاد، إضافة إلى الفترة الفرعية (أنتارداشا).' },
      { q: `كيف أعرف متى تبدأ فترة ${it.name} لدي؟`, a: 'تُحسب الفيمشوتاري داشا من منزلة القمر (الناكشاترا) وقت الميلاد وفق النظام الفلكي الثابت (لاهيري أيانامشا). أدخل تاريخ ووقت (اختياري) ومكان الميلاد في حاسبة الداشا المجانية.' }
    ],
    nakshatraFaq: (it) => [
      { q: `ما هي خصائص ناكشاترا ${it.name}؟`, a: it.lead },
      { q: 'ما الفرق بين الناكشاترا وبرج التنجيم الغربي؟', a: 'يعتمد التنجيم الغربي على برج الشمس المداري، بينما يقرأ التنجيم الفيدي منزلة القمر ضمن 27 ناكشاترا وفق النظام الفلكي الثابت (لاهيري أيانامشا) بفارق يقارب 24 درجة.' },
      { q: `كيف أعرف إن كان قمري في ${it.name}؟`, a: 'يمر القمر بكل ناكشاترا خلال نحو يوم واحد. أدخل تاريخ ووقت (12:00 إذا كان غير معروف) ومكان الميلاد في حاسبة الناكشاترا المجانية لمعرفة المنزلة والبادا والكوكب الحاكم.' }
    ],
    rashiFaq: (it) => [
      { q: `ما أبرز سمات برج القمر ${it.name}؟`, a: it.lead },
      { q: 'لماذا يختلف برج القمر الفيدي عن البرج الغربي؟', a: 'يعتمد التنجيم الغربي على برج الشمس المداري، بينما يحسب التنجيم الفيدي موقع القمر (راشي) وفق النظام الفلكي الثابت (لاهيري أيانامشا) بفارق يقارب 24 درجة.' },
      { q: `كيف أعرف إن كان برج القمر لدي هو ${it.name}؟`, a: 'ينتقل القمر إلى برج جديد كل يومين ونصف تقريباً. أدخل تاريخ ووقت (12:00 إذا كان غير معروف) ومكان الميلاد في حاسبة برج القمر المجانية.' }
    ],
    articleFaq: (a) => [
      { q: `ما خلاصة «${a.h1}»؟`, a: a.lead },
      { q: 'ما نظام الحساب المستخدم؟', a: 'نستخدم النظام الفيدي الفلكي الثابت (لاهيري أيانامشا) مع إحداثيات مكان الميلاد، وعند عدم معرفة وقت الميلاد يُحسب على الساعة 12:00 ظهراً.' },
      { q: 'هل يمكنني التحقق من خريطتي مجاناً؟', a: 'نعم، أدخل تاريخ الميلاد والوقت (اختياري) ومكان الميلاد لحساب برج القمر والناكشاترا وفترة الداشا الحالية مجاناً.' }
    ]
  },
  id: {
    inlineCtaLabels: {
      palmistry: 'Laporan rekomendasi — padukan garis telapak tangan dan peta kelahiran Veda',
      career: 'Laporan rekomendasi — lihat panggilan karier, keuangan & waktu pindah kerja',
      marriage: 'Laporan rekomendasi — cek kecocokan pasangan dan waktu terbaik menikah',
      dasha: 'Laporan rekomendasi — lihat periode Dasha dan titik balik setahun ke depan',
      dashaKarma: 'Laporan rekomendasi — pahami karma hidup dan titik balik setahun ke depan',
      nakshatra: 'Laporan rekomendasi — dalami Nakshatra dan tujuan hidup Anda',
      horoscope: 'Laporan rekomendasi — baca peta kelahiran Veda dan Lagna Anda secara utuh',
      indianAstrology: 'Laporan rekomendasi — dapatkan pembacaan astrologi Veda lengkap',
      freeReading: 'Lebih dari cek gratis — laporan lengkap 9 planet & siklus Dasha'
    },
    premiseLabel: 'Dasar perhitungan',
    premiseBody: 'Libertas Jyotish menghitung bagan dengan sistem Sidereal Veda (Lahiri Ayanamsha) dari tanggal, jam, dan koordinat tempat lahir Anda. Jika jam lahir tidak diketahui, perhitungan memakai pukul 12:00.',
    faqHeading: 'Pertanyaan yang Sering Diajukan',
    dashaFaq: (it) => [
      { q: `Apa itu ${it.name} dan berapa lama berlangsung?`, a: `${it.lead} Dalam siklus 120 tahun Vimshottari Dasha, periode planet ini berlangsung selama ${it.years} tahun.` },
      { q: `Apakah ${it.name} merupakan masa yang baik atau sulit?`, a: 'Tidak ada periode planet yang mutlak baik atau buruk. Pengaruhnya bergantung pada rumah, zodiak, dan aspek planet tersebut di bagan kelahiran Anda serta Antardasha (sub-periode) yang aktif.' },
      { q: `Bagaimana cara mengetahui kapan ${it.name} dimulai untuk saya?`, a: 'Vimshottari Dasha dihitung dari Nakshatra Bulan saat lahir dengan sistem Sidereal (Lahiri Ayanamsha). Masukkan tanggal, jam (opsional), dan tempat lahir di kalkulator Dasha gratis.' }
    ],
    nakshatraFaq: (it) => [
      { q: `Seperti apa Nakshatra ${it.name}?`, a: it.lead },
      { q: 'Apa bedanya dengan zodiak astrologi Barat?', a: 'Astrologi Barat memakai zodiak Matahari Tropis, sedangkan astrologi Veda membaca Nakshatra Bulan (27 rumah bulan) pada sistem Sidereal (Lahiri Ayanamsha) yang berbeda sekitar 24 derajat.' },
      { q: `Bagaimana cara mengecek apakah Bulan saya di ${it.name}?`, a: 'Bulan melintasi satu Nakshatra dalam sekitar satu hari. Masukkan tanggal, jam (12:00 jika tidak diketahui), dan tempat lahir di kalkulator Nakshatra gratis.' }
    ],
    rashiFaq: (it) => [
      { q: `Apa karakter utama Zodiak Bulan ${it.name}?`, a: it.lead },
      { q: 'Mengapa Zodiak Bulan Veda berbeda dari zodiak Barat?', a: 'Astrologi Barat memakai zodiak Matahari Tropis, sedangkan astrologi Veda menghitung posisi Bulan (Rashi) dengan sistem Sidereal (Lahiri Ayanamsha) yang berbeda sekitar 24 derajat.' },
      { q: `Bagaimana cara mengecek apakah Zodiak Bulan saya ${it.name}?`, a: 'Bulan berpindah zodiak setiap sekitar 2,5 hari. Masukkan tanggal, jam (12:00 jika tidak diketahui), dan tempat lahir di kalkulator Zodiak Bulan gratis.' }
    ],
    articleFaq: (a) => [
      { q: `Apa inti dari "${a.h1}"?`, a: a.lead },
      { q: 'Sistem perhitungan apa yang digunakan?', a: 'Kami menggunakan sistem Sidereal Veda (Lahiri Ayanamsha) berdasarkan lintang dan bujur tempat lahir. Jika jam lahir tidak diketahui, perhitungan memakai pukul 12:00.' },
      { q: 'Bisakah saya mengecek bagan kelahiran saya secara gratis?', a: 'Ya. Cukup masukkan tanggal, jam (opsional), dan tempat lahir untuk menghitung Zodiak Bulan, Nakshatra, dan periode Dasha Anda saat ini secara gratis.' }
    ]
  },
  fr: {
    inlineCtaLabels: {
      palmistry: 'Rapport recommandé — croisez votre paume et votre thème natal védique',
      career: 'Rapport recommandé — découvrez votre vocation, vos finances et le bon timing',
      marriage: 'Rapport recommandé — explorez votre compatibilité et les périodes de mariage',
      dasha: 'Rapport recommandé — suivez votre cycle Dasha et les tournants de l’année',
      dashaKarma: 'Rapport recommandé — déchiffrez votre axe karmique et les tournants de l’année',
      nakshatra: 'Rapport recommandé — approfondissez votre Nakshatra et votre mission de vie',
      horoscope: 'Rapport recommandé — lecture complète de votre thème natal et Lagna',
      indianAstrology: 'Rapport recommandé — obtenez votre lecture védique personnalisée complète',
      freeReading: 'Au-delà du gratuit — rapport complet des 9 planètes et cycles Dasha'
    },
    premiseLabel: 'Base de calcul',
    premiseBody: 'Libertas Jyotish calcule les thèmes selon le zodiaque sidéral védique (Ayanamsha Lahiri) à partir de votre date, heure et coordonnées de naissance. Si l’heure est inconnue, le calcul utilise 12h00.',
    faqHeading: 'Questions fréquentes',
    dashaFaq: (it) => [
      { q: `Qu’est-ce que ${it.name} et combien de temps dure cette période ?`, a: `${it.lead} Dans le cycle de 120 ans du Vimshottari Dasha, cette période planétaire dure ${it.years} ans.` },
      { q: `${it.name} est-elle une bonne ou une mauvaise période ?`, a: 'Aucune période planétaire n’est bonne ou mauvaise en soi. Ses effets dépendent de la maison, du signe et des aspects de la planète dans votre thème natal, ainsi que de l’Antardasha (sous-période) en cours.' },
      { q: `Comment savoir quand ${it.name} commence pour moi ?`, a: 'Le Vimshottari Dasha est calculé à partir du Nakshatra lunaire de naissance en zodiaque sidéral (Ayanamsha Lahiri). Saisissez votre date, heure (facultative) et lieu de naissance dans le calculateur de Dasha gratuit.' }
    ],
    nakshatraFaq: (it) => [
      { q: `Quel type de Nakshatra est ${it.name} ?`, a: it.lead },
      { q: 'Quelle est la différence avec un signe occidental ?', a: 'L’astrologie occidentale utilise le signe solaire tropical, alors que l’astrologie védique lit le Nakshatra lunaire (27 demeures) dans le zodiaque sidéral (Ayanamsha Lahiri), avec un écart d’environ 24 degrés.' },
      { q: `Comment savoir si ma Lune est en ${it.name} ?`, a: 'La Lune traverse un Nakshatra en environ une journée. Indiquez votre date, heure (12h00 si inconnue) et lieu de naissance dans le calculateur de Nakshatra gratuit.' }
    ],
    rashiFaq: (it) => [
      { q: `Quels sont les traits principaux du signe lunaire en ${it.name} ?`, a: it.lead },
      { q: 'Pourquoi le signe lunaire védique diffère-t-il du signe occidental ?', a: 'L’astrologie occidentale utilise le signe solaire tropical, alors que l’astrologie védique calcule la position de la Lune (Rashi) en zodiaque sidéral (Ayanamsha Lahiri), avec un décalage d’environ 24 degrés.' },
      { q: `Comment savoir si mon signe lunaire est ${it.name} ?`, a: 'La Lune change de signe tous les 2,5 jours environ. Saisissez votre date, heure (12h00 si inconnue) et lieu de naissance dans le calculateur gratuit de signe lunaire.' }
    ],
    articleFaq: (a) => [
      { q: `Quel est l’essentiel de « ${a.h1} » ?`, a: a.lead },
      { q: 'Quel système de calcul est utilisé ?', a: 'Nous utilisons le zodiaque sidéral védique (Ayanamsha Lahiri) avec les coordonnées de votre lieu de naissance. Si l’heure de naissance est inconnue, 12h00 est utilisé.' },
      { q: 'Puis-je vérifier cela gratuitement sur mon thème natal ?', a: 'Oui. Saisissez votre date, heure (facultative) et lieu de naissance pour calculer gratuitement votre signe lunaire, votre Nakshatra et votre période de Dasha actuelle.' }
    ]
  },
  de: {
    inlineCtaLabels: {
      palmistry: 'Empfohlener Bericht — verbinden Sie Handlesen und vedisches Geburtshoroskop',
      career: 'Empfohlener Bericht — erkennen Sie Berufung, Finanzen & ideales Karrieretiming',
      marriage: 'Empfohlener Bericht — prüfen Sie Partnerschafts-Kompatibilität & Ehe-Timing',
      dasha: 'Empfohlener Bericht — sehen Sie Ihre Dasha-Phase und die Wendepunkte des Jahres',
      dashaKarma: 'Empfohlener Bericht — entschlüsseln Sie Ihre Karma-Achse und Jahreswenden',
      nakshatra: 'Empfohlener Bericht — vertiefen Sie Ihr Nakshatra und Ihre Lebensaufgabe',
      horoscope: 'Empfohlener Bericht — vollständige Deutung Ihres Geburtshoroskops & Lagna',
      indianAstrology: 'Empfohlener Bericht — erleben Sie eine fundierte vedische Einzelanalyse',
      freeReading: 'Mehr als der Gratis-Check — vollständiger 9-Planeten- & Dasha-Bericht'
    },
    premiseLabel: 'Berechnungsgrundlage',
    premiseBody: 'Libertas Jyotish berechnet Horoskope nach dem traditionellen vedischen siderischen Tierkreis (Lahiri-Ayanamsha) aus Geburtsdatum, -zeit und den Koordinaten des Geburtsorts. Bei unbekannter Geburtszeit wird 12:00 Uhr verwendet.',
    faqHeading: 'Häufig gestellte Fragen',
    dashaFaq: (it) => [
      { q: `Was ist ${it.name} und wie lange dauert diese Phase?`, a: `${it.lead} Im 120-jährigen Vimshottari-Dasha-Zyklus dauert diese Planetenphase ${it.years} Jahre.` },
      { q: `Ist ${it.name} eine gute oder schwierige Phase?`, a: 'Keine Planetenphase ist an sich gut oder schlecht. Entscheidend sind Haus, Zeichen und Aspekte des Planeten im Geburtshoroskop sowie die jeweilige Antardasha (Unterphase).' },
      { q: `Wie finde ich heraus, wann ${it.name} bei mir beginnt?`, a: 'Das Vimshottari-Dasha wird aus dem Mond-Nakshatra bei der Geburt im siderischen Tierkreis (Lahiri-Ayanamsha) berechnet. Geben Sie Geburtsdatum, -zeit (optional) und -ort im kostenlosen Dasha-Rechner ein.' }
    ],
    nakshatraFaq: (it) => [
      { q: `Was zeichnet das Nakshatra ${it.name} aus?`, a: it.lead },
      { q: 'Worin liegt der Unterschied zum westlichen Sternzeichen?', a: 'Die westliche Astrologie nutzt das tropische Sonnenzeichen, während die vedische Astrologie das Mond-Nakshatra (27 Mondhäuser) im siderischen Tierkreis (Lahiri-Ayanamsha, ca. 24 Grad Versatz) deutet.' },
      { q: `Wie erfahre ich, ob mein Mond in ${it.name} steht?`, a: 'Da der Mond ein Nakshatra in etwa einem Tag durchläuft, geben Sie Geburtsdatum, -zeit (12:00 Uhr falls unbekannt) und Geburtsort im kostenlosen Nakshatra-Rechner ein.' }
    ],
    rashiFaq: (it) => [
      { q: `Was kennzeichnet das Mondzeichen ${it.name}?`, a: it.lead },
      { q: 'Warum weicht das vedische Mondzeichen vom westlichen Sternzeichen ab?', a: 'Die westliche Astrologie nutzt das tropische Sonnenzeichen, während die vedische Astrologie den Mondstand (Rashi) im siderischen Tierkreis (Lahiri-Ayanamsha) mit etwa 24 Grad Versatz berechnet.' },
      { q: `Wie finde ich heraus, ob mein Mondzeichen ${it.name} ist?`, a: 'Da der Mond etwa alle 2,5 Tage das Zeichen wechselt, geben Sie Geburtsdatum, -zeit (12:00 Uhr falls unbekannt) und Geburtsort im kostenlosen Mondzeichen-Rechner ein.' }
    ],
    articleFaq: (a) => [
      { q: `Was ist der Kern von „${a.h1}“?`, a: a.lead },
      { q: 'Welches Berechnungssystem wird verwendet?', a: 'Wir verwenden den vedischen siderischen Tierkreis (Lahiri-Ayanamsha) mit den Koordinaten Ihres Geburtsorts. Ist die Geburtszeit unbekannt, wird mit 12:00 Uhr gerechnet.' },
      { q: 'Kann ich das kostenlos für mein eigenes Horoskop prüfen?', a: 'Ja. Geben Sie Geburtsdatum, -zeit (optional) und Geburtsort ein, um Mondzeichen, Nakshatra und Ihre aktuelle Dasha-Phase kostenlos zu berechnen.' }
    ]
  }
};
const GUIDES = Object.fromEntries(LANGS.map((lang) => [lang, JSON.parse(readFileSync(join(GUIDE_DIR, `${lang}.json`), 'utf8'))]));
const COLLECTIONS = Object.fromEntries(LANGS.map((lang) => [lang, COLLECTION_DIRS
  .map((name) => join(GUIDE_DIR, name, `${lang}.json`))
  .filter((path) => existsSync(path))
  .map((path) => JSON.parse(readFileSync(path, 'utf8')))
  .filter((col) => col.items.length)]));

function pageSlug(col, item) {
  return `${col.slugPrefix}-${item.slug}`;
}

function esc(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function jsonLd(obj) {
  return `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
}

// 同じ記事（slug）が存在する言語だけ hreflang を張る。x-default は英語があれば英語、なければ日本語。
function alternates(slug) {
  const has = (l) => GUIDES[l].articles.some((a) => a.slug === slug)
    || COLLECTIONS[l].some((col) => col.items.some((it) => pageSlug(col, it) === slug));
  const langs = LANGS.filter((l) => (slug ? has(l) : true));
  const path = (l) => `${SITE}/${l}/${SECTION}${slug ? `/${slug}` : ''}`;
  const links = langs.map((l) => `<link rel="alternate" hreflang="${l}" href="${path(l)}">`);
  const def = langs.includes('en') ? 'en' : langs[0];
  links.push(`<link rel="alternate" hreflang="x-default" href="${path(def)}">`);
  return links.join('\n');
}

function makeBuilder(LANG) {
  const data = GUIDES[LANG];
  const locale = JSON.parse(readFileSync(join(ROOT, `locales/${LANG}.json`), 'utf8'));
  const ui = data.ui;
  const HUB_URL = `${SITE}/${LANG}/${SECTION}`;
  const HOME_URL = `${SITE}/${LANG}`;
  const dir = locale.meta.dir || 'ltr';

  function articleUrl(article) {
    return `${HUB_URL}/${article.slug}`;
  }

  function head({ title, description, canonical, ogType, slug, extra, image = OG_IMAGE }) {
    return `<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${data.published ? '' : '<meta name="robots" content="noindex">\n'}<link rel="canonical" href="${canonical}">
${alternates(slug)}
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:locale" content="${locale.meta.ogLocale}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${image}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${image}">
<link rel="icon" type="image/png" href="/img/libertas-logo.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${locale.meta.fontHref}" rel="stylesheet">
<link rel="stylesheet" href="/css/site-menu.css">
<link rel="stylesheet" href="/css/guide.css?v=20261224b">
<style>body{font-family:${locale.meta.fontFamily};}</style>
<script defer src="/js/site-menu.js"></script>
${extra}`;
  }

  // 共通ヘッダー（js/site-menu.js）に渡す文言。トップ等の templates/partials/i18n-globals.html と同じ形。
  function i18nGlobals() {
    const menu = {};
    for (const [key, value] of Object.entries(locale.strings)) {
      if (key.startsWith('menu.')) menu[key.slice(5)] = value;
    }
    const intro = data.articles.find((a) => a.slug === data.index.introSlug) || data.articles[0];
    const globals = {
      lang: LANG,
      menu,
      guide: {
        hub: `/${LANG}/${SECTION}`,
        hubLabel: data.index.menuLabel || data.index.h1,
        intro: `/${LANG}/${SECTION}/${intro.slug}`,
        introLabel: intro.menuLabel || intro.h1,
        groupLabel: data.index.menuGroup || ''
      }
    };
    const tools = toolsMenu(LANG, (key) => locale.strings[key]);
    if (tools) globals.tools = tools;
    return `<script>window.LJ_I18N = ${JSON.stringify(globals).replace(/</g, '\\u003c')};</script>`;
  }

  function breadcrumbLd(items) {
    return jsonLd({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.url }))
    });
  }

  function breadcrumbNav(items) {
    const links = items.map((it, i) => (i === items.length - 1
      ? `<li aria-current="page">${esc(it.name)}</li>`
      : `<li><a href="${it.url.replace(SITE, '')}">${esc(it.name)}</a></li>`));
    return `<nav class="breadcrumb" aria-label="${esc(ui.breadcrumbLabel)}"><ol>${links.join('')}</ol></nav>`;
  }

  function header() {
    return `${i18nGlobals()}
<header class="site-header" data-site-header></header>`;
  }

  function footer() {
    return `<footer class="guide-footer">
<a href="/${LANG}/legal">${esc(ui.footerLegal)}</a>
<a href="/${LANG}/legal#terms">${esc(ui.footerTerms)}</a>
<a href="/${LANG}/legal#privacy">${esc(ui.footerPrivacy)}</a>
<a href="/${LANG}/legal#refund">${esc(ui.footerRefund)}</a>
<a href="/${LANG}/contact">${esc(ui.footerContact)}</a>
<p class="copyright">&copy; ${SITE_NAME} All Rights Reserved.</p>
</footer>`;
  }

  const seo = SEO_I18N[LANG] || SEO_I18N.en;

  function cta() {
    const toolLinks = [
      { path: 'tools/moon-sign', key: 'tools.moonSign.h1' },
      { path: 'tools/nakshatra', key: 'tools.nakshatra.h1' },
      { path: 'tools/dasha', key: 'tools.dasha.h1' }
    ].map((t) => `<a href="/${LANG}/${t.path}">${esc(locale.strings[t.key])}</a>`).join('\n');
    return `<aside class="guide-cta">
<p class="guide-cta-title">${esc(ui.ctaTitle)}</p>
<p>${esc(ui.ctaBody)}</p>
<a class="guide-cta-btn" href="/${LANG}#form-area">${esc(ui.ctaButton)}</a>
<div class="guide-cta-tools">
${toolLinks}
</div>
</aside>`;
  }

  function inlineCta(topicSlug, itemSlug = null) {
    const cfg = (itemSlug && INLINE_CTA_BY_TOPIC[itemSlug])
      || INLINE_CTA_BY_TOPIC[topicSlug]
      || INLINE_CTA_BY_TOPIC.horoscope;
    const label = seo.inlineCtaLabels[cfg.labelKey] || seo.inlineCtaLabels.horoscope;
    const links = cfg.buttons
      .map((btn) => `<a class="guide-inline-cta-btn${btn.secondary ? ' is-secondary' : ''}" href="/${LANG}/${btn.path}">${esc(locale.strings[btn.key])}</a>`)
      .join('\n');
    return `<aside class="guide-inline-cta">
<p class="guide-inline-cta-label">${esc(label)}</p>
<div class="guide-inline-cta-links">
${links}
</div>
</aside>`;
  }

  function premiseHtml() {
    return `<p class="guide-premise"><strong>${esc(seo.premiseLabel)}:</strong> ${esc(seo.premiseBody)}</p>`;
  }

  function sectionsWithMidCta(sections, topicSlug, itemSlug = null) {
    const mid = sections.length >= 3 ? Math.floor(sections.length / 2) : -1;
    return sections.map((s, i) => (i + 1 === mid ? `${sectionHtml(s)}\n${inlineCta(topicSlug, itemSlug)}` : sectionHtml(s))).join('\n');
  }

  function resolveFaq(page, fallbackFaq) {
    if (page.faq && page.faq.length) return { faqHeading: page.faqHeading || seo.faqHeading, faq: page.faq };
    return { faqHeading: seo.faqHeading, faq: fallbackFaq };
  }

  function products(slug) {
    const list = PRODUCTS.filter((p) => !p.langs || p.langs.includes(LANG));
    const rec = slug ? RECOMMENDED[slug] : null;
    list.sort((a, b) => (a.key === rec ? -1 : 0) - (b.key === rec ? -1 : 0));
    const items = list.map((p) => {
      const tag = p.key === rec ? ` <span class="guide-products-tag">${esc(ui.productsRecommended)}</span>` : '';
      return `<li><a href="/${LANG}/${p.path}">${esc(locale.strings[`menu.${p.key}`])}</a>${tag}</li>`;
    }).join('\n');
    return `<aside class="guide-products">
<p class="guide-cta-title">${esc(ui.productsTitle)}</p>
<p>${esc(ui.productsBody)}</p>
<ul>
${items}
</ul>
</aside>`;
  }

  // 親記事の末尾に置く27宿・9ダシャー・12月星座（連作）への一覧リンク。
  function collectionList(col) {
    const items = col.items
      .map((it) => `<li><a href="/${LANG}/${SECTION}/${pageSlug(col, it)}">${esc(it.name)}</a></li>`)
      .join('\n');
    return `<section class="guide-collection" id="collection-${col.slugPrefix}">\n<h2>${esc(col.ui.listHeading)}</h2>\n<p>${esc(col.ui.listLead)}</p>\n<ul class="guide-collection-list">\n${items}\n</ul>\n</section>`;
  }

  function relatedList(current) {
    const others = data.articles.filter((a) => a.slug !== current.slug);
    const items = others.map((a) => `<li><a href="/${LANG}/${SECTION}/${a.slug}">${esc(a.h1)}</a></li>`).join('\n');
    return `<section class="related">\n<h2>${esc(ui.relatedHeading)}</h2>\n<ul>\n${items}\n</ul>\n</section>`;
  }

  // 検索の多い項目を記事冒頭で目立たせる囲み（例: ダシャー記事のラーフ期）。
  function spotlightHtml(sp) {
    return `<aside class="guide-spotlight">\n<p class="guide-spotlight-tag">${esc(sp.tag)}</p>\n<h2>${esc(sp.heading)}</h2>\n<p>${esc(sp.body)}</p>\n<a class="guide-spotlight-link" href="/${LANG}/${SECTION}/${sp.link}">${esc(sp.linkLabel)}</a>\n</aside>`;
  }

  function faqHtml(page) {
    const items = page.faq.map((f) => `<dt>${esc(f.q)}</dt>\n<dd>${esc(f.a)}</dd>`).join('\n');
    return `<section class="guide-faq">\n<h2>${esc(page.faqHeading)}</h2>\n<dl>\n${items}\n</dl>\n</section>`;
  }

  function faqLd(page) {
    if (!page.faq) return '';
    return `\n${jsonLd({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      inLanguage: LANG,
      mainEntity: page.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } }))
    })}`;
  }

  function sectionHtml(s) {
    const items = s.items ? `\n<ol class="guide-list">\n${s.items.map((it) => `<li>${esc(it)}</li>`).join('\n')}\n</ol>` : '';
    return `<section>\n<h2>${esc(s.heading)}</h2>\n<p>${esc(s.body)}</p>${items}\n</section>`;
  }

  // テーマごとの背景透かしと金線SVGエンブレム（鑑定書LPと統一した意匠）
  const EMBLEM_SVG = {
    moon: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M40 12a20 20 0 1 0 12 36A16 16 0 1 1 40 12Z" fill="rgba(212,175,55,0.18)"/><path d="M44 16l2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5Z" fill="currentColor" stroke="none"/><circle cx="32" cy="32" r="26" stroke-dasharray="2 4" opacity="0.55"/></svg>',
    planets: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="32" cy="32" r="10" fill="rgba(212,175,55,0.22)"/><ellipse cx="32" cy="32" rx="26" ry="11" transform="rotate(-24 32 32)"/><circle cx="51" cy="23" r="3" fill="currentColor" stroke="none"/><circle cx="14" cy="40" r="2.5" fill="currentColor" stroke="none"/><circle cx="32" cy="32" r="26" stroke-dasharray="2 5" opacity="0.45"/></svg>',
    nakshatra: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="32" cy="32" r="24" stroke-dasharray="2 4" opacity="0.6"/><path d="M32 10l4.5 17.5L54 32l-17.5 4.5L32 54l-4.5-17.5L10 32l17.5-4.5L32 10Z" fill="rgba(212,175,55,0.22)"/><circle cx="32" cy="32" r="4" fill="currentColor" stroke="none"/></svg>',
    palm: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 36V19a2.5 2.5 0 0 1 5 0v13m0-15a2.5 2.5 0 0 1 5 0v15m0-14a2.5 2.5 0 0 1 5 0v14m0-10a2.5 2.5 0 0 1 5 0v17c0 9-6 15-14 15s-14-6-14-14v-7a2.5 2.5 0 0 1 5 0v4" fill="rgba(212,175,55,0.14)"/><path d="M23 41c4-2 9-2 13 0M24 46c4-1 8-1 11 1"/></svg>',
    lotus: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M32 14c5 8 7 15 0 26-7-11-5-18 0-26Z" fill="rgba(212,175,55,0.22)"/><path d="M32 40c-9-2-16-8-18-17 8 1 14 6 18 17Zm0 0c9-2 16-8 18-17-8 1-14 6-18 17Z" fill="rgba(212,175,55,0.14)"/><path d="M12 44c6 4 13 6 20 6s14-2 20-6"/><circle cx="32" cy="10" r="2" fill="currentColor" stroke="none"/></svg>'
  };

  function heroBlock({ theme = 'zodiac', kicker, emblemHtml, isPhoto = false, h1, lead }) {
    const themeClass = theme === 'zodiac' ? '' : ` is-${theme}`;
    const photoClass = isPhoto ? ' is-photo' : '';
    return `<div class="guide-hero${themeClass}">
<p class="guide-kicker">${esc(kicker)}</p>
<div class="guide-hero-emblem${photoClass}">${emblemHtml}</div>
<h1>${esc(h1)}</h1>
<p class="lead">${esc(lead)}</p>
</div>`;
  }

  function articleHeroMeta(slug) {
    if (slug === 'horoscope') return { theme: 'moon', kicker: 'VEDIC HOROSCOPE & MOON SIGN', emblemHtml: EMBLEM_SVG.moon };
    if (slug === 'dasha') return { theme: 'planets', kicker: 'VIMSHOTTARI DASHA', emblemHtml: EMBLEM_SVG.planets };
    if (slug === 'nakshatra') return { theme: 'zodiac', kicker: '27 NAKSHATRAS', emblemHtml: EMBLEM_SVG.nakshatra };
    if (slug === 'palmistry') return { theme: 'wheel', kicker: 'VEDIC PALMISTRY', emblemHtml: EMBLEM_SVG.palm };
    return { theme: 'lotus', kicker: 'VEDIC ASTROLOGY GUIDE', emblemHtml: EMBLEM_SVG.lotus };
  }

  function articlePage(article) {
    const canonical = articleUrl(article);
    const crumbs = [
      { name: ui.crumbHome, url: HOME_URL },
      { name: ui.crumbHub, url: HUB_URL },
      { name: article.h1, url: canonical }
    ];
    const faqData = resolveFaq(article, seo.articleFaq(article));
    const ld = jsonLd({
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: article.title,
      description: article.description,
      inLanguage: LANG,
      mainEntityOfPage: canonical,
      image: OG_IMAGE,
      author: { '@type': 'Organization', name: SITE_NAME, url: SITE },
      publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE, logo: { '@type': 'ImageObject', url: `${SITE}/img/libertas-logo.png` } }
    });
    const collections = COLLECTIONS[LANG].filter((col) => col.parent === article.slug).map((col) => `${collectionList(col)}\n`).join('');
    const hero = heroBlock({ ...articleHeroMeta(article.slug), h1: article.h1, lead: article.lead });

    return `<!DOCTYPE html>
<html lang="${LANG}" dir="${dir}">
<head>
${head({ title: article.title, description: article.description, canonical, ogType: 'article', slug: article.slug, extra: `${ld}\n${breadcrumbLd(crumbs)}${faqLd(faqData)}` })}
</head>
<body>
${header()}
<main class="guide">
${breadcrumbNav(crumbs)}
<article class="guide-rich">
${hero}
<div class="guide-body">
${article.spotlight ? `${spotlightHtml(article.spotlight)}\n` : ''}${inlineCta(article.slug)}
${sectionsWithMidCta(article.sections, article.slug)}
${premiseHtml()}
${faqHtml(faqData)}
<p class="note">${esc(ui.disclaimer)}</p>
</div>
</article>
${collections}${cta()}
${products(article.slug)}
${relatedList(article)}
</main>
${footer()}
</body>
</html>
`;
  }

  // 連作の1ページ（例: /ja/guide/nakshatra-ashwini）。
  function collectionItemPage(col, item, index) {
    const slug = pageSlug(col, item);
    const canonical = `${HUB_URL}/${slug}`;
    const parent = data.articles.find((a) => a.slug === col.parent);
    const fallbackFaq = col.slugPrefix === 'dasha'
      ? seo.dashaFaq(item)
      : col.slugPrefix === 'rashi'
        ? seo.rashiFaq(item)
        : seo.nakshatraFaq(item);
    const faqData = resolveFaq(item, fallbackFaq);
    // 宿ごとのリンクプレビュー画像（scripts/build-og-cards.mjs）があればそれを使う
    const ogPath = `img/og/${col.slugPrefix}/${LANG}/${item.slug}.jpg`;
    const image = existsSync(join(ROOT, ogPath)) ? `${SITE}/${ogPath}` : OG_IMAGE;
    const crumbs = [
      { name: ui.crumbHome, url: HOME_URL },
      { name: ui.crumbHub, url: HUB_URL },
      { name: parent.h1, url: `${HUB_URL}/${parent.slug}` },
      { name: item.h1, url: canonical }
    ];
    const ld = jsonLd({
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: item.title,
      description: item.description,
      inLanguage: LANG,
      mainEntityOfPage: canonical,
      image,
      isPartOf: { '@type': 'CollectionPage', name: parent.title, url: `${HUB_URL}/${parent.slug}` },
      author: { '@type': 'Organization', name: SITE_NAME, url: SITE },
      publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE, logo: { '@type': 'ImageObject', url: `${SITE}/img/libertas-logo.png` } }
    });
    const neighbours = [col.items[index - 1], col.items[index + 1]]
      .filter(Boolean)
      .map((it) => `<li><a href="/${LANG}/${SECTION}/${pageSlug(col, it)}">${esc(it.name)}</a></li>`);
    const related = `<section class="related">\n<h2>${esc(ui.relatedHeading)}</h2>\n<ul>\n${[
      `<li><a href="/${LANG}/${SECTION}/${parent.slug}">${esc(parent.h1)}</a></li>`,
      ...neighbours
    ].join('\n')}\n</ul>\n</section>`;

    const nakImgRel = `img/nakshatra/${item.slug}.webp`;
    const hasNakImg = col.slugPrefix === 'nakshatra' && existsSync(join(ROOT, nakImgRel));
    const colHero = col.slugPrefix === 'rashi'
      ? { theme: 'moon', kicker: `12 MOON SIGNS · ${item.latin || item.slug}`, emblemHtml: EMBLEM_SVG.moon, isPhoto: false }
      : col.slugPrefix === 'dasha'
        ? { theme: 'planets', kicker: `VIMSHOTTARI DASHA · ${item.latin || item.slug}`, emblemHtml: EMBLEM_SVG.planets, isPhoto: false }
        : {
            theme: 'zodiac',
            kicker: `27 NAKSHATRAS · ${item.latin || item.slug}`,
            emblemHtml: hasNakImg ? `<img src="/${nakImgRel}" alt="${esc(item.name)}" width="118" height="118" loading="eager">` : EMBLEM_SVG.nakshatra,
            isPhoto: hasNakImg
          };
    const hero = heroBlock({ ...colHero, h1: item.h1, lead: item.lead });

    return `<!DOCTYPE html>
<html lang="${LANG}" dir="${dir}">
<head>
${head({ title: item.title, description: item.description, canonical, ogType: 'article', slug, image, extra: `${ld}\n${breadcrumbLd(crumbs)}${faqLd(faqData)}` })}
</head>
<body>
${header()}
<main class="guide">
${breadcrumbNav(crumbs)}
<article class="guide-rich">
${hero}
<div class="guide-body">
${item.spotlight ? `${spotlightHtml(item.spotlight)}\n` : ''}${inlineCta(col.parent, slug)}
${sectionsWithMidCta(item.sections, col.parent, slug)}
${premiseHtml()}
${faqHtml(faqData)}
<p class="note">${esc(ui.disclaimer)}</p>
</div>
</article>
${cta()}
${products(col.parent)}
${related}
</main>
${footer()}
</body>
</html>
`;
  }

  function hubPage() {
    const idx = data.index;
    const crumbs = [
      { name: ui.crumbHome, url: HOME_URL },
      { name: ui.crumbHub, url: HUB_URL }
    ];
    const ld = jsonLd({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: idx.title,
      description: idx.description,
      inLanguage: LANG,
      url: HUB_URL,
      hasPart: data.articles.map((a) => ({ '@type': 'Article', headline: a.title, url: articleUrl(a) }))
    });
    const hubTools = {
      horoscope: { path: 'tools/moon-sign', key: 'tools.moonSign.h1' },
      dasha: { path: 'tools/dasha', key: 'tools.dasha.h1' },
      nakshatra: { path: 'tools/nakshatra', key: 'tools.nakshatra.h1' }
    };
    const items = data.articles
      .map((a) => {
        const meta = articleHeroMeta(a.slug);
        const subLinks = COLLECTIONS[LANG]
          .filter((col) => col.parent === a.slug)
          .map((col) => `<a class="guide-index-sublink" href="/${LANG}/${SECTION}/${a.slug}#collection-${col.slugPrefix}">${esc(col.ui.listHeading)}</a>`);
        const tool = hubTools[a.slug];
        if (tool && locale.strings[tool.key]) {
          subLinks.push(`<a class="guide-index-sublink is-tool" href="/${LANG}/${tool.path}">${esc(locale.strings[tool.key])}</a>`);
        }
        const subHtml = subLinks.length ? `\n<div class="guide-index-sub">${subLinks.join('')}</div>` : '';
        return `<li class="guide-index-card"><a class="guide-index-main" href="/${LANG}/${SECTION}/${a.slug}"><span class="guide-index-icon" aria-hidden="true">${meta.emblemHtml}</span><span class="guide-index-content"><span class="guide-index-title">${esc(a.h1)}</span><span class="guide-index-desc">${esc(a.description)}</span></span><span class="guide-index-arrow" aria-hidden="true">›</span></a>${subHtml}</li>`;
      })
      .join('\n');
    const hero = heroBlock({ theme: 'lotus', kicker: 'LIBERTAS JYOTISH · GUIDE', emblemHtml: EMBLEM_SVG.lotus, h1: idx.h1, lead: idx.lead });

    return `<!DOCTYPE html>
<html lang="${LANG}" dir="${dir}">
<head>
${head({ title: idx.title, description: idx.description, canonical: HUB_URL, ogType: 'website', slug: null, extra: `${ld}\n${breadcrumbLd(crumbs)}` })}
</head>
<body>
${header()}
<main class="guide">
${breadcrumbNav(crumbs)}
<article class="guide-rich">
${hero}
<div class="guide-body">
<ul class="guide-index">
${items}
</ul>
</div>
</article>
${cta()}
${products(null)}
</main>
${footer()}
</body>
</html>
`;
  }

  return [
    [join(ROOT, LANG, SECTION, 'index.html'), hubPage()],
    ...data.articles.map((article) => [join(ROOT, LANG, SECTION, `${article.slug}.html`), articlePage(article)]),
    ...COLLECTIONS[LANG].flatMap((col) => col.items.map((item, i) => [
      join(ROOT, LANG, SECTION, `${pageSlug(col, item)}.html`),
      collectionItemPage(col, item, i)
    ]))
  ];
}

// 無料診断・マイページに出す27宿の説明（解説ページの「内面的な傾向」の節＋ data/nakshatra-myth/<lang>.json の神話）。js/nakshatra-intro.js が読む。
const MYTH_DIR = join(ROOT, 'data', 'nakshatra-myth');
const NAKSHATRA_MYTH = Object.fromEntries(LANGS.filter((lang) => existsSync(join(MYTH_DIR, `${lang}.json`)))
  .map((lang) => [lang, JSON.parse(readFileSync(join(MYTH_DIR, `${lang}.json`), 'utf8'))]));
const nakshatraIntroOutputs = LANGS.flatMap((lang) => COLLECTIONS[lang]
  .filter((col) => col.slugPrefix === 'nakshatra')
  .map((col) => [
    join(ROOT, 'data', 'nakshatra-intro', `${lang}.json`),
    JSON.stringify(Object.fromEntries(col.items.map((item) => [item.slug, { heading: item.sections[1].heading, body: item.sections[1].body, myth: NAKSHATRA_MYTH[lang]?.[item.slug] || '' }])), null, 1) + '\n'
  ]));

const outputs = [...LANGS.flatMap(makeBuilder), ...nakshatraIntroOutputs];

const check = process.argv.includes('--check');
let stale = 0;
for (const [file, html] of outputs) {
  if (check) {
    const current = existsSync(file) ? readFileSync(file, 'utf8') : null;
    if (current !== html) {
      console.error(`差分があります: ${file}`);
      stale += 1;
    }
    continue;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

if (check) {
  if (stale) process.exit(1);
  console.log(`生成物は最新です（${LANGS.length}言語 × ${outputs.length / LANGS.length}ページ）`);
} else {
  console.log(`生成しました: ${LANGS.length}言語 × ${outputs.length / LANGS.length}ページ`);
}
