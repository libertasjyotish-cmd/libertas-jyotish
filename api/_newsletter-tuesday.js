// 毎週火曜20時（各言語の地域の現地時間）に送る「インド占星術コラム」メール（8言語）。
// 優先順位: (1) 季節・カレンダー特集（年末の翌年カレンダー・新年・マカラサンクラーンティ・春分/夏至/秋分）
//          (2) 今後14日以内の大きな星回りイベント解説（日食・月食／土星・木星・ラーフの節目／逆行）
//          (3) 該当しない週は12テーマの読み物を週替わり配信
// 金曜「今週の空」とは別の鑑定書を1本紹介する（Gemini は使わない）。
const { DAY, calendarEvents } = require('./_sky-events');
const { localFridayAt, trimForThreads, trimProseForX, trimForXWithUrl, REPORT_PATHS, PREVIEW_LIMITS, SEND_LOCAL, TEXT: WEEKLY_TEXT } = require('./_newsletter-weekly');
const DATA = require('../data/newsletter/tuesday-themes.json');
const TIMELY = require('../data/newsletter/tuesday-timely.json');

const BASE_URL = (process.env.SITE_BASE_URL || 'https://www.libertas-jyotish.com').replace(/\/$/, '');
const SEND_HOUR_UTC = 11; // 火曜 11:00 UTC = 火曜 20:00 JST

function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// now 以前で最も新しい火曜 11:00 UTC
function sendTimeForTuesday(now) {
  const d = new Date(now);
  let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), SEND_HOUR_UTC);
  t -= ((d.getUTCDay() - 2 + 7) % 7) * DAY;
  if (t > now) t -= 7 * DAY;
  return t;
}

function fridayReportIndexFor(sendAt) {
  const fridayStart = sendAt + 3 * DAY + 4 * 3600000;
  return Math.floor(fridayStart / (7 * DAY)) % REPORT_PATHS.length;
}

// 同じ週の金曜「今週の空」のおすすめ鑑定書と被らないよう、週番号に +3 した位置のテーマを選ぶ
function themeIndexFor(sendAt) {
  const fridayStart = sendAt + 3 * DAY + 4 * 3600000;
  const weekIndex = Math.floor(fridayStart / (7 * DAY));
  const n = DATA.themes.length;
  return (((weekIndex + 3) % n) + n) % n;
}

function isMajorShift(e) {
  const heavy = /Saturn|Jupiter|Rahu/.test(e.planet);
  return heavy && ['ingress', 'exalted', 'debilitated', 'conjunction'].includes(e.type);
}

function pickHighlightEvents(events, limit = 3) {
  const major = events.filter((e) => /eclipse/.test(e.type) || isMajorShift(e));
  const pool = major.length >= limit ? major : [...major, ...events.filter((e) => !major.includes(e))];
  return pool.slice(0, limit).sort((a, b) => a.date.getTime() - b.date.getTime());
}

function formatEventBullets(lang, events) {
  const WT = WEEKLY_TEXT[lang];
  const bullet = WT.bullet || '・';
  const colon = WT.colon || '：';
  return events.map((e) => `${bullet}${WT.date(e.date).day}${colon}${WT.describe(e).title}`).join('\n');
}

function interpolate(str, vars) {
  return String(str || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? vars[k] : ''));
}

function resolveVarsForLang(lang, template, vars) {
  const t = template.langs[lang];
  return {
    subject: interpolate(t.subject, vars),
    title: interpolate(t.title, vars),
    hook: interpolate(t.hook, vars),
    paragraphs: t.paragraphs.map((p) => interpolate(p, vars)),
    takeaway: interpolate(t.takeaway, vars)
  };
}

function pickTimelyTheme(sendAt) {
  const jst = new Date(sendAt + 9 * 3600000);
  const year = jst.getUTCFullYear();
  const mmdd = jst.toISOString().slice(5, 10);
  const friReportIdx = fridayReportIndexFor(sendAt);
  const safeReportIdx = (tpl) => (tpl.reportIndex === friReportIdx ? (tpl.fallbackReportIndex != null ? tpl.fallbackReportIndex : (tpl.reportIndex + 1) % REPORT_PATHS.length) : tpl.reportIndex);

  // 1. 季節・カレンダー特集
  const seasonal = TIMELY.seasonal.find((s) => mmdd >= s.window.start && mmdd <= s.window.end);
  if (seasonal) {
    let highlights = [];
    if (seasonal.includeNextYearEvents) {
      highlights = pickHighlightEvents(calendarEvents(new Date(Date.UTC(year + 1, 0, 1)), new Date(Date.UTC(year + 1, 11, 31, 23, 59))), 3);
    } else if (seasonal.includeCurrentYearEvents) {
      highlights = pickHighlightEvents(calendarEvents(new Date(sendAt + DAY), new Date(Date.UTC(year, 5, 30, 23, 59))), 3);
    }
    return {
      id: seasonal.id,
      kind: 'seasonal',
      reportIndex: safeReportIdx(seasonal),
      image: seasonal.image,
      imageStyle: seasonal.imageStyle,
      langs: Object.fromEntries(Object.keys(DATA.ui).map((l) => [l, resolveVarsForLang(l, seasonal, {
        year: String(year),
        nextYear: String(year + 1),
        eventBullets: highlights.length ? formatEventBullets(l, highlights) : ''
      })]))
    };
  }

  // 2. 今後14日以内の大きな星回りイベント解説
  const upcoming = calendarEvents(new Date(sendAt + DAY), new Date(sendAt + 14 * DAY));
  const eclipse = upcoming.find((e) => /eclipse/.test(e.type));
  const shift = upcoming.find((e) => isMajorShift(e));
  const retro = upcoming.find((e) => e.type === 'retrograde');
  const chosen = eclipse ? ['eclipse', eclipse] : shift ? ['major_shift', shift] : retro ? ['retrograde', retro] : null;
  if (chosen) {
    const [key, ev] = chosen;
    const tpl = TIMELY.skyEvents[key];
    return {
      id: `${tpl.id}-${ev.date.toISOString().slice(0, 10)}`,
      kind: 'sky_event',
      reportIndex: safeReportIdx(tpl),
      image: tpl.image,
      imageStyle: tpl.imageStyle,
      langs: Object.fromEntries(Object.keys(DATA.ui).map((l) => {
        const WT = WEEKLY_TEXT[l];
        return [l, resolveVarsForLang(l, tpl, {
          date: WT.date(ev.date).day,
          eventTitle: WT.describe(ev).title
        })];
      }))
    };
  }

  // 3. 通常の12テーマ読み物
  const evergreen = DATA.themes[themeIndexFor(sendAt)];
  return {
    ...evergreen,
    kind: 'evergreen',
    reportIndex: safeReportIdx(evergreen)
  };
}

function buildHeroHtml(theme, t, ui) {
  const imgUrl = `${BASE_URL}${theme.image}`;
  if (theme.imageStyle === 'photo') {
    return `<div style="border:1px solid rgba(139,107,27,0.4); border-radius:10px; overflow:hidden; background:#231b17; margin:0 0 18px;">
      <img src="${esc(imgUrl)}" alt="${esc(t.title)}" style="width:100%; max-width:516px; height:auto; display:block;">
      <div style="padding:14px 18px 16px; text-align:center;">
        <div style="display:inline-block; background:#C9A227; color:#231b17; font-size:11px; font-weight:700; letter-spacing:1.2px; padding:3px 10px; border-radius:12px; margin-bottom:8px;">${esc(ui.kicker)}</div>
        <div style="color:#fff6dc; font-size:18px; font-weight:700; line-height:1.45;">${esc(t.title)}</div>
      </div>
    </div>`;
  }
  return `<div style="border:1px solid #C9A227; border-radius:10px; background:#231b17; padding:20px 18px 18px; text-align:center; margin:0 0 18px;">
      <div style="display:inline-block; background:#C9A227; color:#231b17; font-size:11px; font-weight:700; letter-spacing:1.2px; padding:3px 10px; border-radius:12px; margin-bottom:12px;">${esc(ui.kicker)}</div>
      <img src="${esc(imgUrl)}" width="150" alt="${esc(t.title)}" style="display:block; width:150px; max-width:150px; height:auto; margin:0 auto 12px;">
      <div style="color:#fff6dc; font-size:18px; font-weight:700; line-height:1.45;">${esc(t.title)}</div>
    </div>`;
}

function buildTuesdaySocial(lang, theme, t, ui, { reportName, reportUrl, previewLimit }) {
  const utm = (u) => `${u}${u.includes('?') ? '&' : '?'}utm_source=threads&utm_medium=social&utm_campaign=newsletter_tuesday`;
  const targetUrl = previewLimit
    ? `${reportUrl}?utm_source=threads&utm_medium=social&utm_campaign=newsletter_tuesday#preview-cta`
    : utm(reportUrl);
  const chartUrl = utm(`${BASE_URL}/${lang}/`);
  const postText = trimForThreads([
    `✦ ${t.title}`,
    '',
    t.hook,
    '',
    t.paragraphs[0] || ''
  ].join('\n'), 500);
  const replyText = trimForThreads([
    t.paragraphs[1] || '',
    '',
    `✦ ${ui.pointLabel}`,
    t.takeaway,
    '',
    `▸ ${reportName}`,
    targetUrl,
    chartUrl
  ].filter((x, i, a) => x || (i > 0 && a[i - 1])).join('\n'), 500);
  const xTargetUrl = previewLimit
    ? `${reportUrl}?utm_source=x&utm_medium=social&utm_campaign=newsletter_tuesday#preview-cta`
    : `${reportUrl}?utm_source=x&utm_medium=social&utm_campaign=newsletter_tuesday`;
  const xChartUrl = `${BASE_URL}/${lang}/?utm_source=x&utm_medium=social&utm_campaign=newsletter_tuesday`;
  const xPosts = [
    trimProseForX([`✦ ${t.title}`, '', t.hook].join('\n'), 280),
    trimProseForX([t.paragraphs[0] || '', '', `✦ ${ui.pointLabel}`, t.takeaway].filter(Boolean).join('\n'), 280),
    trimForXWithUrl(`▸ ${reportName}\n${xTargetUrl}`, xChartUrl, 280)
  ].filter(Boolean);
  return {
    imageUrl: `${BASE_URL}${theme.image}`,
    postText,
    replyText,
    x: {
      imageUrl: `${BASE_URL}${theme.image}`,
      posts: xPosts
    }
  };
}

function buildIssue(lang, theme) {
  const ui = DATA.ui[lang];
  const t = theme.langs[lang];
  const WT = WEEKLY_TEXT[lang];
  const isRtl = lang === 'ar';
  const accentSide = isRtl ? 'right' : 'left';
  const padSide = isRtl ? 'left' : 'right';

  const reportIndex = theme.reportIndex;
  const [reportName, reportDesc] = WT.reports[reportIndex];
  const reportUrl = `${BASE_URL}/${lang}${REPORT_PATHS[reportIndex]}`;
  const previewLimit = WT.preview ? PREVIEW_LIMITS[REPORT_PATHS[reportIndex]] : null;
  const previewUrl = `${reportUrl}#preview-cta`;
  const chartUrl = `${BASE_URL}/${lang}/`;

  const subject = `${ui.label}${t.subject}`;
  const heroHtml = buildHeroHtml(theme, t, ui);
  const paragraphHtml = (p) => `<p style="margin:0 0 14px; font-size:15px;">${esc(p).replace(/\n/g, '<br>')}</p>`;

  const html = `<div style="padding:22px 22px 6px;">
    <p style="margin:0 0 14px;">${esc(ui.intro)}</p>
    ${heroHtml}
    <div style="border-${accentSide}:3px solid #C9A227; background:#fbf6ea; padding:10px 14px; border-radius:6px; margin:0 0 16px; font-weight:600; font-size:15px;">
      ${esc(t.hook)}
    </div>
    ${t.paragraphs.map(paragraphHtml).join('\n    ')}
    <div style="border:1px solid rgba(201,162,39,0.55); border-radius:8px; background:#fffaf0; padding:12px 16px; margin:18px 0 22px;">
      <div style="color:#8B6B1B; font-size:13px; font-weight:700; margin-bottom:4px;">✦ ${esc(ui.pointLabel)}</div>
      <div style="font-size:14px; line-height:1.75;">${esc(t.takeaway)}</div>
    </div>
    <p style="margin:0 0 12px; font-size:15px;">${esc(ui.ctaBridge)}</p>
    <h3 style="color:#8B6B1B; font-size:17px; margin:0 0 10px; font-weight:600;">${esc(ui.reportTitle)}</h3>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%; border-collapse:collapse; margin-bottom:22px;"><tr>
      <td style="width:110px; vertical-align:top; padding-${padSide}:12px;"><a href="${esc(reportUrl)}"><img src="${BASE_URL}/img/report-cover.jpg" width="110" alt="" style="display:block; border-radius:6px;"></a></td>
      <td style="vertical-align:top; font-size:15px;">
        <div style="font-weight:700;">${esc(reportName)}</div>
        <div style="font-size:14px; margin:4px 0 8px;">${esc(reportDesc)}</div>
        ${previewLimit ? `<div style="font-size:14px; margin:0 0 10px; color:#123528; font-weight:600;">${esc(WT.preview(previewLimit))}</div>
        <a href="${esc(previewUrl)}" style="display:inline-block; background:#123528; color:#fff6dc; text-decoration:none; padding:10px 18px; border-radius:20px; font-weight:700; border:1px solid #C9A227; margin-bottom:8px;">${esc(WT.previewButton)}</a><br>` : ''}
        <a href="${esc(reportUrl)}" style="color:#8B6B1B; font-weight:700;">${esc(WT.more)}</a>
      </td>
    </tr></table>
    <div style="border:1px solid rgba(139,107,27,0.3); border-radius:8px; background:#fbf6ea; padding:14px 16px; text-align:center;">
      <div style="font-size:15px; font-weight:700; color:#2C221E; margin-bottom:4px;">${esc(ui.chartTitle)}</div>
      <div style="font-size:13px; color:#5A4E48; margin-bottom:12px;">${esc(ui.chartDesc)}</div>
      <a href="${esc(chartUrl)}" style="display:inline-block; background:#8B6B1B; color:#fff; text-decoration:none; padding:10px 22px; border-radius:22px; font-size:14px; font-weight:700;">${esc(ui.chartButton)}</a>
    </div>
  </div>`;

  const text = [
    ui.intro,
    `\n■ ${t.title}`,
    t.hook,
    ...t.paragraphs,
    `\n✦ ${ui.pointLabel}\n${t.takeaway}`,
    `\n${ui.ctaBridge}`,
    `\n■ ${ui.reportTitle}\n${reportName}\n${reportDesc}${previewLimit ? `\n${WT.preview(previewLimit)}\n${WT.previewButton.replace(/ [→←]$/, '')}${WT.colon}${previewUrl}` : ''}\n${reportUrl}`,
    `\n■ ${ui.chartTitle}\n${ui.chartDesc}\n${chartUrl}`
  ].join('\n');

  const social = buildTuesdaySocial(lang, theme, t, ui, { reportName, reportUrl, previewLimit });
  return { subject, html, text, banner: ui.banner, social };
}

function tuesdayCampaign(now = Date.now()) {
  const sendAt = sendTimeForTuesday(now);
  const theme = pickTimelyTheme(sendAt);
  const dateKey = new Date(sendAt + 9 * 3600000).toISOString().slice(0, 10);
  return {
    id: `tuesday-${dateKey}`,
    themeId: theme.id,
    themeKind: theme.kind,
    reportIndex: theme.reportIndex,
    sendAfter: new Date(sendAt).toISOString(),
    windowMs: 2 * DAY,
    tuesday: true,
    langs: Object.fromEntries(Object.keys(DATA.ui).map((l) => [l, {
      ...buildIssue(l, theme),
      sendAfter: new Date(SEND_LOCAL[l] ? localFridayAt(sendAt, SEND_LOCAL[l]) : sendAt).toISOString()
    }]))
  };
}

const TIMELY_THEMES = [...TIMELY.seasonal, ...Object.values(TIMELY.skyEvents)];

module.exports = { tuesdayCampaign, sendTimeForTuesday, themeIndexFor, pickTimelyTheme, THEMES: DATA.themes, TIMELY_THEMES };
