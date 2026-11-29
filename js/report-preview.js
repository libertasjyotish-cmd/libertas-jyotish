// 鑑定書（年間運勢・仕事・カルマ・相性）の購入前無料プレビュー。全 8 言語のページで読み込む。
// 申し込みフォームの入力で /api/report-preview を呼び、PDF と同じ紙面（表紙・見取り図・目次）で見せる。
(function () {
  var cta = document.getElementById('preview-cta');
  if (!cta) return;
  var product = cta.getAttribute('data-product');
  var lang = cta.getAttribute('data-lang') || 'ja';
  var form = document.getElementById('order-form');
  var box = document.getElementById('preview-box');
  var btn = document.getElementById('btn-preview');
  var FORM_KEY = 'lj_report_preview_form';
  var I18N = {
   "ja": {
    "sub": {
     "yearly": "年間運勢鑑定書（今後 12 か月）",
     "career": "仕事運・金運・天職 鑑定書",
     "karma": "カルマとダルマ ― 今世の天命",
     "compat": "相性鑑定書"
    },
    "career": {
     "essence": "この出生図が語る働き方",
     "selfMatch": "あなたにとっての自己一致",
     "callingType": "天職の型",
     "gifts": "仕事で武器になる資質",
     "moneyLine": "金運の見取り図",
     "stance": "仕事とお金への基本姿勢"
    },
    "err": {
     "fields": "生年月日・出生時刻（不明の場合はチェック）・出生地を入力してください。",
     "email": "メールアドレスを正しく入力してください。",
     "daily_limit": "本日の無料プレビューの受付は終了しました。明日またお試しください。",
     "email_limit": "このメールアドレスでの本日の無料プレビューは上限に達しました。明日またお試しください。",
     "unknown_birthplace": "出生地が見つかりませんでした。市区町村名まで入力してください。",
     "other": "ただいま混み合っています。少し時間をおいてお試しください。",
     "network": "読み解きの途中で接続が切れました。もう一度ボタンを押してください。"
    },
    "ghost": "この配置が示すものと、その理由を、出生図の根拠とともにお伝えします。",
    "maskNote": "この先は完全版でお読みいただけます",
    "lagna": "ラグナ",
    "moon": "月",
    "open": "← 無料公開中",
    "toc": "目次",
    "buy": "続きを読む（完全版を申し込む）",
    "loading": "あなたの出生図を読み解いています（1分ほどかかります）…",
    "label": "あなたの鑑定書（PDF）より、一部を無料公開"
   },
   "en": {
    "sub": {
     "yearly": "Year-Ahead Forecast (next 12 months)",
     "career": "Career, Wealth & Calling Report",
     "karma": "Karma & Dharma — The Calling of This Lifetime",
     "compat": "Compatibility Report"
    },
    "career": {
     "essence": "How your birth chart works",
     "selfMatch": "What alignment means for you",
     "callingType": "Your type of calling",
     "gifts": "Strengths you bring to work",
     "moneyLine": "Your money at a glance",
     "stance": "Your stance on work and money"
    },
    "err": {
     "fields": "Please enter your date of birth, time of birth (or tick “unknown”) and birthplace.",
     "email": "Please enter a valid email address.",
     "daily_limit": "Today’s free previews are all taken. Please try again tomorrow.",
     "email_limit": "This email address has reached today’s free preview limit. Please try again tomorrow.",
     "unknown_birthplace": "We couldn’t find that birthplace. Please include the city or town.",
     "other": "We’re busy right now. Please try again in a little while.",
     "network": "The connection dropped while reading your chart. Please press the button again."
    },
    "ghost": "What this placement shows, and why, explained with the evidence from your birth chart.",
    "maskNote": "Continue reading in the complete report",
    "lagna": "Lagna",
    "moon": "Moon",
    "open": "← free preview",
    "toc": "Contents",
    "buy": "Read the rest (order the complete report)",
    "loading": "Reading your birth chart (about 1 minute)…",
    "label": "A free excerpt from your complete report (PDF)"
   },
   "es": {
    "sub": {
     "yearly": "Pronóstico del año (próximos 12 meses)",
     "career": "Informe de carrera, dinero y vocación",
     "karma": "Karma y Dharma — La llamada de esta vida",
     "compat": "Informe de compatibilidad"
    },
    "career": {
     "essence": "Cómo trabajas según tu carta natal",
     "selfMatch": "Qué significa para ti estar alineado",
     "callingType": "Tu tipo de vocación",
     "gifts": "Fortalezas que llevas al trabajo",
     "moneyLine": "Tu dinero de un vistazo",
     "stance": "Tu actitud ante el trabajo y el dinero"
    },
    "err": {
     "fields": "Introduce tu fecha de nacimiento, la hora de nacimiento (o marca «desconocida») y el lugar de nacimiento.",
     "email": "Introduce un correo electrónico válido.",
     "daily_limit": "Las vistas previas gratuitas de hoy se han agotado. Vuelve a intentarlo mañana.",
     "email_limit": "Este correo ha alcanzado el límite de vistas previas gratuitas de hoy. Vuelve a intentarlo mañana.",
     "unknown_birthplace": "No encontramos ese lugar de nacimiento. Indica también la ciudad o el municipio.",
     "other": "Ahora mismo hay mucha demanda. Inténtalo de nuevo en un rato.",
     "network": "La conexión se cortó mientras leíamos tu carta. Pulsa el botón otra vez."
    },
    "ghost": "Lo que muestra esta posición y por qué, con las pruebas de tu carta natal.",
    "maskNote": "Sigue leyendo en el informe completo",
    "lagna": "Lagna",
    "moon": "Luna",
    "open": "← vista previa gratis",
    "toc": "Índice",
    "buy": "Seguir leyendo (pedir el informe completo)",
    "loading": "Leyendo tu carta natal (alrededor de 1 minuto)…",
    "label": "Un fragmento gratuito de tu informe completo (PDF)"
   },
   "pt": {
    "sub": {
     "yearly": "Previsão do ano (próximos 12 meses)",
     "career": "Relatório de carreira, dinheiro e vocação",
     "karma": "Karma e Dharma — O chamado desta vida",
     "compat": "Relatório de compatibilidade"
    },
    "career": {
     "essence": "Como você trabalha segundo o seu mapa",
     "selfMatch": "O que é estar alinhado para você",
     "callingType": "O seu tipo de vocação",
     "gifts": "Pontos fortes que você leva ao trabalho",
     "moneyLine": "O seu dinheiro num relance",
     "stance": "A sua postura diante do trabalho e do dinheiro"
    },
    "err": {
     "fields": "Informe a data de nascimento, a hora de nascimento (ou marque «desconhecida») e o local de nascimento.",
     "email": "Informe um e-mail válido.",
     "daily_limit": "As prévias gratuitas de hoje já se esgotaram. Tente novamente amanhã.",
     "email_limit": "Este e-mail atingiu o limite de prévias gratuitas de hoje. Tente novamente amanhã.",
     "unknown_birthplace": "Não encontramos esse local de nascimento. Informe também a cidade.",
     "other": "Estamos com muita procura agora. Tente novamente daqui a pouco.",
     "network": "A conexão caiu durante a leitura do mapa. Pressione o botão novamente."
    },
    "ghost": "O que esta posição mostra e por quê, com as evidências do seu mapa natal.",
    "maskNote": "Continue lendo no relatório completo",
    "lagna": "Lagna",
    "moon": "Lua",
    "open": "← prévia grátis",
    "toc": "Sumário",
    "buy": "Continuar lendo (pedir o relatório completo)",
    "loading": "Lendo o seu mapa natal (cerca de 1 minuto)…",
    "label": "Um trecho gratuito do seu relatório completo (PDF)"
   },
   "id": {
    "sub": {
     "yearly": "Ramalan Tahun Depan (12 bulan ke depan)",
     "career": "Laporan Karier, Keuangan & Panggilan Hidup",
     "karma": "Karma dan Dharma — Panggilan Hidup Ini",
     "compat": "Laporan Kecocokan"
    },
    "career": {
     "essence": "Cara Anda bekerja menurut peta kelahiran",
     "selfMatch": "Arti selaras bagi Anda",
     "callingType": "Tipe panggilan hidup Anda",
     "gifts": "Kekuatan yang Anda bawa ke pekerjaan",
     "moneyLine": "Keuangan Anda sekilas",
     "stance": "Sikap Anda terhadap pekerjaan dan uang"
    },
    "err": {
     "fields": "Masukkan tanggal lahir, jam lahir (atau centang “tidak tahu”), dan tempat lahir.",
     "email": "Masukkan alamat email yang valid.",
     "daily_limit": "Kuota pratinjau gratis hari ini sudah habis. Silakan coba lagi besok.",
     "email_limit": "Email ini sudah mencapai batas pratinjau gratis hari ini. Silakan coba lagi besok.",
     "unknown_birthplace": "Tempat lahir tidak ditemukan. Silakan masukkan juga nama kota atau kabupaten.",
     "other": "Sedang ramai saat ini. Silakan coba lagi sebentar lagi.",
     "network": "Koneksi terputus saat membaca peta Anda. Silakan tekan tombolnya lagi."
    },
    "ghost": "Apa yang ditunjukkan posisi ini dan mengapa, lengkap dengan bukti dari peta kelahiran Anda.",
    "maskNote": "Lanjutkan membaca di laporan lengkap",
    "lagna": "Lagna",
    "moon": "Bulan",
    "open": "← pratinjau gratis",
    "toc": "Daftar isi",
    "buy": "Baca selanjutnya (pesan laporan lengkap)",
    "loading": "Membaca peta kelahiran Anda (sekitar 1 menit)…",
    "label": "Cuplikan gratis dari laporan lengkap Anda (PDF)"
   },
   "fr": {
    "sub": {
     "yearly": "Prévisions annuelles (les 12 prochains mois)",
     "career": "Rapport carrière, argent et vocation",
     "karma": "Karma et Dharma — L'appel de cette vie",
     "compat": "Rapport de compatibilité"
    },
    "career": {
     "essence": "Votre façon de travailler selon votre thème",
     "selfMatch": "Ce qu’être aligné signifie pour vous",
     "callingType": "Votre type de vocation",
     "gifts": "Les atouts que vous apportez au travail",
     "moneyLine": "Votre argent en un coup d’œil",
     "stance": "Votre posture face au travail et à l’argent"
    },
    "err": {
     "fields": "Veuillez saisir votre date de naissance, votre heure de naissance (ou cocher « inconnue ») et votre lieu de naissance.",
     "email": "Veuillez saisir une adresse e-mail valide.",
     "daily_limit": "Les aperçus gratuits du jour sont épuisés. Veuillez réessayer demain.",
     "email_limit": "Cette adresse e-mail a atteint la limite d’aperçus gratuits du jour. Veuillez réessayer demain.",
     "unknown_birthplace": "Lieu de naissance introuvable. Veuillez indiquer aussi la ville ou la commune.",
     "other": "Le service est très sollicité. Veuillez réessayer dans un instant.",
     "network": "La connexion a été interrompue pendant la lecture. Veuillez appuyer de nouveau sur le bouton."
    },
    "ghost": "Ce que montre cette position, et pourquoi, avec les preuves tirées de votre thème natal.",
    "maskNote": "La suite dans le rapport complet",
    "lagna": "Lagna",
    "moon": "Lune",
    "open": "← aperçu gratuit",
    "toc": "Sommaire",
    "buy": "Lire la suite (commander le rapport complet)",
    "loading": "Lecture de votre thème natal (environ 1 minute)…",
    "label": "Un extrait gratuit de votre rapport complet (PDF)"
   },
   "de": {
    "sub": {
     "yearly": "Jahresprognose (die nächsten 12 Monate)",
     "career": "Bericht zu Beruf, Geld & Berufung",
     "karma": "Karma und Dharma — Die Berufung dieses Lebens",
     "compat": "Kompatibilitätsbericht"
    },
    "career": {
     "essence": "Wie Ihr Geburtshoroskop arbeitet",
     "selfMatch": "Was Stimmigkeit für Sie bedeutet",
     "callingType": "Ihr Berufungstyp",
     "gifts": "Stärken, die Sie in die Arbeit einbringen",
     "moneyLine": "Ihr Geld auf einen Blick",
     "stance": "Ihre Haltung zu Arbeit und Geld"
    },
    "err": {
     "fields": "Bitte geben Sie Geburtsdatum, Geburtszeit (oder „unbekannt“ ankreuzen) und Geburtsort ein.",
     "email": "Bitte geben Sie eine gültige E-Mail-Adresse ein.",
     "daily_limit": "Die kostenlosen Vorschauen für heute sind vergeben. Bitte versuchen Sie es morgen erneut.",
     "email_limit": "Diese E-Mail-Adresse hat das heutige Limit für kostenlose Vorschauen erreicht. Bitte versuchen Sie es morgen erneut.",
     "unknown_birthplace": "Der Geburtsort wurde nicht gefunden. Bitte geben Sie auch die Stadt oder Gemeinde an.",
     "other": "Derzeit ist viel los. Bitte versuchen Sie es in Kürze erneut.",
     "network": "Die Verbindung wurde während der Deutung unterbrochen. Bitte drücken Sie die Schaltfläche erneut."
    },
    "ghost": "Was diese Stellung zeigt und warum – mit den Belegen aus Ihrem Geburtshoroskop.",
    "maskNote": "Weiterlesen im vollständigen Bericht",
    "lagna": "Lagna",
    "moon": "Mond",
    "open": "← kostenlose Vorschau",
    "toc": "Inhaltsverzeichnis",
    "buy": "Weiterlesen (vollständigen Bericht bestellen)",
    "loading": "Ihr Geburtshoroskop wird gelesen (etwa 1 Minute)…",
    "label": "Ein kostenloser Auszug aus Ihrem vollständigen Bericht (PDF)"
   },
   "ar": {
    "sub": {
     "yearly": "توقعات العام (الأشهر الاثنا عشر القادمة)",
     "career": "تقرير العمل والمال والرسالة",
     "karma": "الكارما والدارما — نداء هذه الحياة",
     "compat": "تقرير التوافق"
    },
    "career": {
     "essence": "كيف تعمل وفق خريطة ميلادك",
     "selfMatch": "معنى الانسجام مع ذاتك",
     "callingType": "نوع رسالتك",
     "gifts": "نقاط القوة التي تحملها إلى العمل",
     "moneyLine": "مالك في لمحة",
     "stance": "موقفك من العمل والمال"
    },
    "err": {
     "fields": "يُرجى إدخال تاريخ الميلاد ووقت الميلاد (أو تحديد «غير معروف») ومكان الميلاد.",
     "email": "يُرجى إدخال بريد إلكتروني صحيح.",
     "daily_limit": "نفدت المعاينات المجانية لهذا اليوم. يُرجى المحاولة مجددًا غدًا.",
     "email_limit": "بلغ هذا البريد الإلكتروني حدّ المعاينات المجانية لهذا اليوم. يُرجى المحاولة مجددًا غدًا.",
     "unknown_birthplace": "لم نعثر على مكان الميلاد. يُرجى كتابة اسم المدينة أيضًا.",
     "other": "الطلب مرتفع حاليًا. يُرجى المحاولة بعد قليل.",
     "network": "انقطع الاتصال أثناء قراءة خريطتك. يُرجى الضغط على الزر مرة أخرى."
    },
    "ghost": "ما يكشفه هذا الموضع ولماذا، مع الأدلة من خريطة ميلادك.",
    "maskNote": "تابع القراءة في التقرير الكامل",
    "lagna": "اللاغنا",
    "moon": "القمر",
    "open": "→ معاينة مجانية",
    "toc": "المحتويات",
    "buy": "تابع القراءة (اطلب التقرير الكامل)",
    "loading": "نقرأ خريطة ميلادك (نحو دقيقة واحدة)…",
    "label": "مقتطف مجاني من تقريرك الكامل (PDF)"
   }
  };
  var S = I18N[lang] || I18N.en;
  var SUB = S.sub;
  var SP = lang === 'ja' ? '　' : ' ';
  var SEP = lang === 'ja' ? '　／　' : ' / ';
  var CAREER_LABELS = S.career;
  var ERR = S.err;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function para(t) { return t ? String(t).split(/\n+/).map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') : ''; }
  function list(arr) { return '<ul>' + arr.filter(Boolean).map(function (v) { return '<li>' + esc(v) + '</li>'; }).join('') + '</ul>'; }

  // pdf-report.html の genericValue と同じ描き方
  function value(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'string') return para(v);
    if (Array.isArray(v)) {
      if (!v.length) return '';
      if (typeof v[0] === 'string') return list(v);
      return v.map(function (item) {
        var head = item.month || item.name || item.planet || item.label || item.mark || item.feature || item.step || '';
        var sub = item.phase || item.theme || item.title || item.kind || item.where || '';
        var used = ['month', 'name', 'planet', 'label', 'mark', 'feature', 'step', 'phase', 'theme', 'title', 'kind', 'where', 'todo'];
        var body = Object.keys(item).filter(function (k) { return used.indexOf(k) < 0 && typeof item[k] === 'string' && item[k]; })
          .map(function (k) { return para(item[k]); }).join('');
        return '<div class="fact"><strong>' + esc(head) + '</strong>' + (sub ? '　' + esc(sub) : '') + '</div>' + body;
      }).join('');
    }
    if (typeof v === 'object') {
      var out = v.heading ? '<h3>' + esc(v.heading) + '</h3>' : '';
      if (v.lead) out += '<p class="lead-note">' + esc(v.lead) + '</p>';
      Object.keys(v).forEach(function (k) { if (k !== 'heading' && k !== 'lead') out += value(v[k]); });
      return out;
    }
    return para(String(v));
  }

  var GHOST = S.ghost;
  function maskHtml(locked) {
    return '<div class="pv-mask">' + locked.map(function (label) {
      return '<h3>' + esc(label) + '</h3><p class="pv-ghost" aria-hidden="true">' + GHOST + '</p>';
    }).join('') + '<p class="pv-mask-note">' + esc(S.maskNote) + '</p></div>';
  }

  function summaryPage(s, locked) {
    var html = '<h2 class="chapter-title">' + esc(s.title || '') + '</h2>';
    if (s.catchphrase) html += '<div class="lead">' + esc(s.catchphrase) + '</div>';
    Object.keys(s).forEach(function (k) {
      if (k === 'title' || k === 'catchphrase') return;
      if (product === 'career' && CAREER_LABELS[k]) html += '<h3>' + esc(CAREER_LABELS[k]) + '</h3>';
      html += value(s[k]);
    });
    return '<section class="pv-page">' + html + (locked && locked.length ? maskHtml(locked) : '') + '</section>';
  }

  function personLine(p) {
    return esc(p.dob) + ' ' + esc(p.tob) + (p.city ? ' · ' + esc(p.city) : '') + '<br>' + esc(S.lagna) + SP + esc(p.lagna) + SEP + esc(S.moon) + SP + esc(p.moon) + SEP + esc(p.nakshatra);
  }

  function coverPage(c) {
    var persons = c.persons || [];
    var owner = product === 'compat' && persons.length > 1
      ? '<strong>A</strong> ' + personLine(persons[0]) + '<br><br><strong>B</strong> ' + personLine(persons[1])
      : (c.period ? esc(c.period.start) + ' — ' + esc(c.period.end) + '<br>' : '') + (persons[0] ? personLine(persons[0]) : '');
    return '<section class="pv-page pv-cover"><div><img src="/img/libertas-logo.png" alt="Libertas Jyotish"></div>' +
      '<div><h2>Libertas Jyotish</h2><div class="sub">' + esc(SUB[product]) + '</div></div><div class="owner">' + owner + '</div></section>';
  }

  function tocPage(toc) {
    var items = toc.map(function (t, i) { return i === 0 ? '<li class="open">' + esc(t) + '<span>' + esc(S.open) + '</span></li>' : '<li>' + esc(t) + '</li>'; }).join('');
    return '<section class="pv-page"><h2 class="chapter-title">' + esc(S.toc) + '</h2><ul class="toc">' + items + '</ul>' +
      '<div class="preview-rest-lock"><button type="button" class="pc-btn" id="btn-preview-buy">' + esc(S.buy) + '</button></div></section>';
  }

  function show(html) {
    box.innerHTML = html;
    box.style.display = 'block';
    var buy = document.getElementById('btn-preview-buy');
    if (buy) buy.addEventListener('click', function () { document.getElementById('btn-order').click(); });
  }

  function read() {
    var data = { product: product, lang: lang };
    new FormData(form).forEach(function (v, k) { data[k] = v; });
    data.tob_unknown = document.getElementById('f-tob-unknown').checked;
    var news = document.getElementById('pv-news-opt');
    if (news) data.newsletter = news.checked;
    var cbB = document.getElementById('f-tob-unknown-b');
    if (cbB) data.tob_unknown_b = cbB.checked;
    return data;
  }

  function restore() {
    var saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(FORM_KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || saved.product !== product) return;
    Object.keys(saved).forEach(function (k) {
      var el = form.elements[k];
      if (!el) return;
      if (el.length && el[0] && el[0].type === 'radio') { for (var i = 0; i < el.length; i++) el[i].checked = el[i].value === saved[k]; } else if (el.type !== 'checkbox') el.value = saved[k];
    });
    var newsOpt = document.getElementById('pv-news-opt');
    if (newsOpt && saved.newsletter) newsOpt.checked = true;
    [['f-tob-unknown', 'tob_unknown', 'f-tob'], ['f-tob-unknown-b', 'tob_unknown_b', 'f-tob-b']].forEach(function (x) {
      var cb = document.getElementById(x[0]);
      if (cb && saved[x[1]]) { cb.checked = true; document.getElementById(x[2]).disabled = true; }
    });
  }

  function hasSession() {
    var expiry = parseInt(String(localStorage.getItem('lj_session') || '').split(':')[0], 10);
    return Number.isFinite(expiry) && expiry > Date.now();
  }

  function toAuth(data) {
    sessionStorage.setItem(FORM_KEY, JSON.stringify(data));
    location.href = '/' + lang + '/mypage?next=report-preview&product=' + product + '&hint=' + encodeURIComponent(data.email);
  }

  function run() {
    var data = read();
    var err = document.getElementById('form-error');
    err.textContent = '';
    if (!data.email || data.email.indexOf('@') < 0) { err.textContent = ERR.email; return; }
    var missingB = product === 'compat' && (!data.dob_b || !data.place_b || (!data.tob_unknown_b && !data.tob_b));
    if (!data.dob || !data.place || (!data.tob_unknown && !data.tob) || missingB) { err.textContent = ERR.fields; return; }
    localStorage.setItem('lj_user_email', data.email);
    // セッションが別のアドレスのものなら API が 401 を返し、本人確認へ回す
    if (!hasSession()) { toAuth(data); return; }
    data.email = String(data.email).trim().toLowerCase();
    data.session = localStorage.getItem('lj_session') || '';
    btn.disabled = true;
    show('<p class="preview-status">' + esc(S.loading) + '</p>');
    fetch('/api/report-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (res.status === 401) { localStorage.removeItem('lj_session'); delete data.session; toAuth(data); return; }
        if (res.ok && res.j.summary) {
          sessionStorage.removeItem(FORM_KEY);
          show('<p class="pv-label">' + esc(S.label) + '</p><div class="pv-book">' +
            coverPage(res.j.cover || {}) + summaryPage(res.j.summary, res.j.locked) + tocPage(res.j.toc || []) + '</div>');
          cta.style.display = 'none';
          box.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        show('<p class="preview-status">' + esc(ERR[res.j.error] || (res.j.error ? ERR.other : ERR.network)) + '</p>');
      })
      .catch(function () { show('<p class="preview-status">' + esc(ERR.network) + '</p>'); })
      .then(function () { btn.disabled = false; });
  }

  if (new URLSearchParams(location.search).get('ordered')) return;
  cta.style.display = 'block';
  btn.addEventListener('click', run);
  if (new URLSearchParams(location.search).get('preview') === '1') {
    restore();
    if (hasSession()) run();
  }
})();
