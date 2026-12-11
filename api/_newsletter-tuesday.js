// 毎週火曜20時（各言語の地域の現地時間）に送る「インド占星術コラム」メール（8言語）。
// 12テーマの読み物を週替わりで届け、金曜「今週の空」とは別の鑑定書を1本紹介する（Gemini は使わない）。
const { DAY } = require('./_sky-events');
const { localFridayAt, REPORT_PATHS, PREVIEW_LIMITS, SEND_LOCAL, TEXT: WEEKLY_TEXT } = require('./_newsletter-weekly');
const DATA = require('../data/newsletter/tuesday-themes.json');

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

// 同じ週の金曜「今週の空」のおすすめ鑑定書と被らないよう、週番号に +3 した位置のテーマを選ぶ
function themeIndexFor(sendAt) {
  const fridayStart = sendAt + 3 * DAY + 4 * 3600000;
  const weekIndex = Math.floor(fridayStart / (7 * DAY));
  const n = DATA.themes.length;
  return (((weekIndex + 3) % n) + n) % n;
}

function buildHeroHtml(theme, t, ui, lang) {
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
  const heroHtml = buildHeroHtml(theme, t, ui, lang);

  const html = `<div style="padding:22px 22px 6px;">
    <p style="margin:0 0 14px;">${esc(ui.intro)}</p>
    ${heroHtml}
    <div style="border-${accentSide}:3px solid #C9A227; background:#fbf6ea; padding:10px 14px; border-radius:6px; margin:0 0 16px; font-weight:600; font-size:15px;">
      ${esc(t.hook)}
    </div>
    ${t.paragraphs.map((p) => `<p style="margin:0 0 14px; font-size:15px;">${esc(p)}</p>`).join('\n    ')}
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

  return { subject, html, text, banner: ui.banner };
}

function tuesdayCampaign(now = Date.now()) {
  const sendAt = sendTimeForTuesday(now);
  const idx = themeIndexFor(sendAt);
  const theme = DATA.themes[idx];
  const dateKey = new Date(sendAt + 9 * 3600000).toISOString().slice(0, 10);
  return {
    id: `tuesday-${dateKey}`,
    themeId: theme.id,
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

module.exports = { tuesdayCampaign, sendTimeForTuesday, themeIndexFor, THEMES: DATA.themes };
