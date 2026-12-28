// Resend 経由のメール送信。日本語注文は日本語、それ以外は英語。サイト直販（isWeb）では Etsy 向けの文言を外す。
const FROM = process.env.ETSY_MAIL_FROM || 'Libertas Jyotish <info@libertas-jyotish.com>';
const PUBLIC_REPLY_TO = 'info@libertas-jyotish.com';
const OWNER = process.env.ETSY_OWNER_EMAIL || PUBLIC_REPLY_TO;
const { LINK_TTL_DAYS } = require('./_etsy-storage');

const LANGUAGE_NAMES = { en: 'English', ja: '日本語 (Japanese)', es: 'Español', pt: 'Português', ar: 'العربية (Arabic)', id: 'Bahasa Indonesia', fr: 'Français', de: 'Deutsch' };

function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function wrap(inner, { isWeb = false, language = 'en' } = {}) {
  const footer = language === 'ja'
    ? `本鑑定書は自己理解と娯楽を目的としたものであり、医療・法律・財務・心理に関する助言ではありません。${isWeb ? 'Libertas Jyotish（www.libertas-jyotish.com）でのご注文に基づきお送りしています。' : 'Etsy でのご注文に基づき Libertas Jyotish よりお送りしています。'}お問い合わせは ${PUBLIC_REPLY_TO} までご連絡ください。`
    : `This report is for self-reflection and entertainment. It is not medical, legal, financial or psychological advice. Sent by Libertas Jyotish for your ${isWeb ? 'order at www.libertas-jyotish.com' : 'Etsy order'}. Replies to this email reach us directly.`;
  return `<div style="font-family:Georgia,'Noto Serif',serif; max-width:560px; margin:0 auto; padding:24px; border:1px solid rgba(139,107,27,0.35); border-radius:10px; background:#fffdf9; color:#2C221E; line-height:1.7;">
    <h2 style="color:#8B6B1B; text-align:center; border-bottom:1px dashed rgba(139,107,27,0.3); padding-bottom:10px; font-weight:600;">Libertas Jyotish</h2>
    ${inner}
    <p style="font-size:12px; color:#7a6a58; border-top:1px dashed rgba(139,107,27,0.3); padding-top:10px; margin-top:24px;">
      ${footer}
    </p>
  </div>`;
}

async function send({ to, subject, html, text, attachments, replyTo, headers, from }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY is not set');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: from || FROM,
      to: Array.isArray(to) ? to : [to],
      reply_to: replyTo || PUBLIC_REPLY_TO,
      subject,
      html,
      text,
      attachments,
      headers
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Resend ${res.status}: ${data.message || 'unknown error'}`);
  return data.id || '';
}

const PRODUCT_NAMES = {
  natal: 'Vedic astrology birth chart report',
  yearly: 'Vedic astrology year-ahead forecast',
  compat: 'Vedic astrology compatibility report',
  career: 'Vedic astrology career, wealth & calling report',
  palm: 'Kar-Kundali (Vedic palm & birth chart) report',
  karma: 'Karma & Dharma — The Calling of This Lifetime (Vedic astrology report)'
};

const PRODUCT_NAMES_JA = {
  natal: '生涯完全鑑定書',
  yearly: '年間運勢鑑定書（今後 12 か月）',
  compat: '相性鑑定書',
  career: '仕事運・金運・天職 鑑定書',
  palm: '手相×出生図 統合鑑定「カル・クンダリ」',
  karma: 'カルマとダルマ ― 今世の天命 鑑定書'
};

// 手相×出生図: 写真のアップロード案内。日本語注文（サイト直販）は日本語、それ以外は英語。
// retake=true は判読できなかったときの撮り直し依頼。
const UPLOAD_TIPS = {
  en: ['Bright natural light, palm open, camera directly above.', 'Include fingertips to wrist in the frame.', 'Avoid shadows across the lines (no flash needed).'],
  ja: ['明るい自然光の下で、手のひらを開いて真上から。', '指先から手首まで全体が入るように。', '線に影がかからないように（フラッシュは不要）。']
};

function uploadHtml({ name, uploadUrl, language, retake, isWeb = false }) {
  const ja = language === 'ja';
  const tips = UPLOAD_TIPS[ja ? 'ja' : 'en'].map((t) => `<li>${esc(t)}</li>`).join('');
  if (ja) {
    return wrap(`
      <p>${esc(name || 'お客さま')} さま</p>
      <p>${retake ? 'お送りいただいた写真が不鮮明で、線や丘を判読できませんでした。お手数ですが、下記のポイントをご確認のうえ両手の写真をもう一度お送りください（追加料金はございません）。' : 'カル・クンダリ（手相×出生図 統合鑑定）をご購入いただきありがとうございます。鑑定を始めるには、両手の写真 2 枚が必要です。'}</p>
      <p style="text-align:center; margin:20px 0;"><a href="${esc(uploadUrl)}" style="display:inline-block; padding:12px 26px; background:#8B6B1B; color:#fff; text-decoration:none; border-radius:6px;">写真をアップロードする</a></p>
      <p style="font-size:13px; color:#7a6a58;">ボタンが開かない場合はこちら: <a href="${esc(uploadUrl)}">${esc(uploadUrl)}</a><br>（このリンクはご注文専用です。他の方に共有しないでください）</p>
      <ul style="font-size:14px;">${tips}</ul>
      <p style="font-size:14px;">写真は鑑定のみに使用し、原本は納品後 30 日で自動削除します。本人確認や生体認証には使いません。アップロード後 24 時間以内に PDF をメールでお届けします。</p>
      <p>Libertas Jyotish</p>`, { isWeb, language });
  }
  return wrap(`
    <p>Dear ${esc(name || 'friend')},</p>
    <p>${retake ? 'The photos you sent were too unclear for us to read the lines and mounts. Could you please send both palms again, following the tips below? There is no extra charge.' : 'Thank you for ordering the Kar-Kundali (Vedic palm & birth chart) report. To begin your reading we need two photos: your right palm and your left palm.'}</p>
    <p style="text-align:center; margin:20px 0;"><a href="${esc(uploadUrl)}" style="display:inline-block; padding:12px 26px; background:#8B6B1B; color:#fff; text-decoration:none; border-radius:6px;">Upload your palm photos</a></p>
    <p style="font-size:13px; color:#7a6a58;">If the button does not open: <a href="${esc(uploadUrl)}">${esc(uploadUrl)}</a><br>(This link is private to your order. Please do not share it.)</p>
    <ul style="font-size:14px;">${tips}</ul>
    <p style="font-size:14px;">Photos are used only for this reading; the originals are deleted automatically 30 days after delivery and are never used for identification or biometric matching. Your PDF will arrive by email within 24 hours of upload.</p>
    <p>With gratitude,<br>Libertas Jyotish</p>`, { isWeb, language });
}

// Etsy メッセージに貼るアップロード案内（購入者メールが取れない注文用）
function uploadText({ name, uploadUrl, retake }) {
  return [
    `Dear ${name || 'friend'},`,
    '',
    retake
      ? 'The photos you sent were too unclear for us to read the lines and mounts. Could you please upload both palms again (no extra charge)?'
      : 'Thank you for ordering the Kar-Kundali (Vedic palm & birth chart) report. To begin, please upload a photo of your right palm and your left palm here:',
    uploadUrl,
    '',
    ...UPLOAD_TIPS.en.map((t) => `- ${t}`),
    '',
    'Photos are used only for this reading and deleted automatically 30 days after delivery. Your PDF will follow within 24 hours of upload.',
    '',
    'With gratitude,',
    'Libertas Jyotish'
  ].join('\n');
}

function deliveryHtml({ name, product, dob, tob, tobUnknown, place, dobB, tobB, placeB, language, downloadUrl, isWeb = false }) {
  const row = (label, value) => `<tr><td style="padding:3px 12px 3px 0; color:#7a6a58;">${label}</td><td>${esc(value)}</td></tr>`;
  if (language === 'ja') {
    const aLabel = product === 'compat' ? '（1人目）' : '';
    const personB = product === 'compat'
      ? `${row('生年月日（2人目）', dobB)}${row('出生時刻（2人目）', tobB || '12:00（時刻不明）')}${row('出生地（2人目）', placeB)}`
      : '';
    const closing = isWeb
      ? '<p>鑑定書がご自身の歩みを照らす一助となりましたら幸いです。</p>'
      : '<p>もし鑑定書がお役に立ちましたら、Etsy でひと言レビューをお寄せいただけると励みになります。</p>';
    return wrap(`
      <p>${esc(name || 'お客さま')} さま</p>
      <p>ご注文ありがとうございます。${esc(PRODUCT_NAMES_JA[product] || PRODUCT_NAMES_JA.natal)}の PDF をこのメールに添付してお送りします。</p>
      ${downloadUrl ? `<p style="font-size:14px;">こちらからもダウンロードいただけます（有効期限: ${LINK_TTL_DAYS} 日間）: <a href="${esc(downloadUrl)}">${esc(downloadUrl)}</a></p>` : ''}
      <table style="font-size:14px; border-collapse:collapse; margin:12px 0;">
        ${row(`生年月日${aLabel}`, dob)}
        ${row(`出生時刻${aLabel}`, `${tob}${tobUnknown ? '（時刻不明のため正午で算出）' : ''}`)}
        ${row(`出生地${aLabel}`, place)}
        ${personB}
        ${row('鑑定書の言語', LANGUAGE_NAMES[language] || language)}
      </table>
      ${tobUnknown ? '<p style="font-size:14px;">出生時刻が不明のため、アセンダント（ラグナ）とハウス配置は目安となります。月の星座・ナクシャトラ・ダシャーの時期読みは変わらず有効です。後日出生時刻が分かりましたら、このメールにご返信いただければ無料で再発行いたします。</p>' : ''}
      <p>上記の出生データに誤りがある場合は、このメールにご返信ください。修正のうえ再送いたします。</p>
      ${closing}
      <p>Libertas Jyotish</p>`, { isWeb, language });
  }
  const personB = product === 'compat' ? `${row('Date of birth (B)', dobB)}${row('Time of birth (B)', tobB || '12:00 (unknown)')}${row('Place of birth (B)', placeB)}` : '';
  const aLabel = product === 'compat' ? ' (A)' : '';
  const closing = isWeb
    ? '<p>If the report resonates with you, sharing www.libertas-jyotish.com with a friend helps other seekers find this reading. Thank you.</p>'
    : '<p>If the report resonates with you, a short review on Etsy would help other seekers find this reading. Thank you.</p>';
  return wrap(`
    <p>Dear ${esc(name || 'friend')},</p>
    <p>Thank you for your order. Your personalized ${PRODUCT_NAMES[product] || PRODUCT_NAMES.natal} is attached to this email as a PDF.</p>
    ${downloadUrl ? `<p style="font-size:14px;">You can also download it here (link valid for ${LINK_TTL_DAYS} days): <a href="${esc(downloadUrl)}">${esc(downloadUrl)}</a></p>` : ''}
    <table style="font-size:14px; border-collapse:collapse; margin:12px 0;">
      ${row(`Date of birth${aLabel}`, dob)}
      ${row(`Time of birth${aLabel}`, `${tob}${tobUnknown ? ' (unknown — calculated at noon)' : ''}`)}
      ${row(`Place of birth${aLabel}`, place)}
      ${personB}
      ${row('Report language', LANGUAGE_NAMES[language] || language)}
    </table>
    ${tobUnknown ? '<p style="font-size:14px;">Because the birth time was not provided, the ascendant and house positions are approximate. The Moon sign, nakshatra and Dasha timeline remain reliable. If you later learn your birth time, reply to this email and we will re-issue the report at no charge.</p>' : ''}
    <p>If anything in the birth data above is wrong, simply reply to this email and we will correct and resend the report.</p>
    ${closing}
    <p>With gratitude,<br>Libertas Jyotish</p>`, { isWeb, language });
}

const MISSING_LABELS = {
  dob: 'your date of birth (please write it as YYYY-MM-DD, e.g. 1990-05-14)',
  tob: 'your time of birth in 24-hour format (e.g. 14:35), or write "unknown"',
  place: 'your place of birth (city and country)',
  'a.dob': 'date of birth of person A (YYYY-MM-DD, e.g. 1990-05-14)',
  'a.tob': 'time of birth of person A in 24-hour format (e.g. 14:35), or write "unknown"',
  'a.place': 'place of birth of person A (city and country)',
  'b.dob': 'date of birth of person B (YYYY-MM-DD, e.g. 1990-05-14)',
  'b.tob': 'time of birth of person B in 24-hour format (e.g. 14:35), or write "unknown"',
  'b.place': 'place of birth of person B (city and country)'
};

const NOTE_KEY = (n) => n.replace(/^[ab]\./, '');
const NOTE_LABELS = {
  date_ambiguous_day_month: 'The date you entered could be read as either day/month or month/day, so please write it as YYYY-MM-DD.',
  time_needs_am_pm: 'The time you entered could be morning or afternoon, so please add AM/PM or use 24-hour format.'
};

const MISSING_LABELS_JA = {
  dob: '生年月日',
  tob: '出生時刻（分からなければ「時刻不明」にチェック）',
  place: '出生地（市区町村まで。例: 東京都千代田区）',
  'a.dob': '1人目の生年月日',
  'a.tob': '1人目の出生時刻（分からなければ「時刻不明」にチェック）',
  'a.place': '1人目の出生地（市区町村まで。例: 東京都千代田区）',
  'b.dob': '2人目の生年月日',
  'b.tob': '2人目の出生時刻（分からなければ「時刻不明」にチェック）',
  'b.place': '2人目の出生地（市区町村まで。例: 東京都千代田区）'
};
const NOTE_LABELS_JA = {
  date_ambiguous_day_month: '日付が「日/月」とも「月/日」とも読めるため、生年月日をあらためてご入力ください。'
};

function fixButton(fixUrl, label, fallback) {
  return `<p style="text-align:center; margin:20px 0;"><a href="${esc(fixUrl)}" style="display:inline-block; padding:12px 26px; background:#8B6B1B; color:#fff; text-decoration:none; border-radius:6px;">${label}</a></p>
    <p style="font-size:13px; color:#7a6a58; word-break:break-all;">${fallback}: <a href="${esc(fixUrl)}">${esc(fixUrl)}</a></p>`;
}

// reminder=true は未入力のまま日数が経った注文への再送。日本語の注文は日本語、それ以外は英語。
function needsInfoHtml({ name, personalization, missing, notes, language, fixUrl, reminder, isWeb = false }) {
  if (language === 'ja') {
    const items = missing.map((m) => `<li>${esc(MISSING_LABELS_JA[m] || MISSING_LABELS_JA[m.replace(/^a\./, '')] || m)}</li>`).join('');
    const hints = notes.map((n) => NOTE_LABELS_JA[NOTE_KEY(n)]).filter(Boolean).map((t) => `<p style="font-size:14px;">${esc(t)}</p>`).join('');
    return wrap(`
      <p>${esc(name || 'お客さま')} さま</p>
      <p>${reminder ? '先日お願いした出生データのご入力がまだのため、鑑定書の作成を止めてお待ちしています。お手数ですが、次の項目をご入力ください。' : 'ご購入ありがとうございます。ご入力いただいた出生データのうち、次の項目を読み取れなかったため、鑑定書の作成を一時停止しています。'}</p>
      <ul>${items}</ul>
      ${hints}
      ${fixButton(fixUrl, '出生データを入力する', 'ボタンが開かない場合はこちら')}
      <p style="font-size:13px; color:#7a6a58;">（このリンクはご注文専用です。他の方に共有しないでください）</p>
      <p style="font-size:14px; color:#7a6a58;">ご入力内容: <em>${esc(personalization || '（空欄）')}</em></p>
      <p>入力いただくと自動で作成を再開し、通常 24 時間以内にメールでお届けします。</p>
      <p>Libertas Jyotish</p>`, { isWeb, language });
  }
  const items = missing.map((m) => `<li>${esc(MISSING_LABELS[m] || m)}</li>`).join('');
  const hints = notes.map((n) => `<p style="font-size:14px;">${esc(NOTE_LABELS[NOTE_KEY(n)] || n)}</p>`).join('');
  return wrap(`
    <p>Dear ${esc(name || 'friend')},</p>
    <p>${reminder ? 'A quick reminder: your report is on hold until we receive one more detail:' : 'Thank you for your order. Before we can calculate your chart we need one more detail:'}</p>
    <ul>${items}</ul>
    ${hints}
    ${fixButton(fixUrl, 'Enter my birth details', 'If the button does not open')}
    <p style="font-size:13px; color:#7a6a58;">(This link is private to your order. Please do not share it.)</p>
    <p style="font-size:14px; color:#7a6a58;">What you entered at checkout: <em>${esc(personalization || '(empty)')}</em></p>
    <p>Once you submit, your report is prepared automatically and sent by email within 24 hours.</p>
    <p>With gratitude,<br>Libertas Jyotish</p>`, { isWeb, language });
}

// Etsy メッセージに貼るプレーンテキスト（購入者メールが取れない注文用）
function deliveryText({ name, product, dob, tob, tobUnknown, place, dobB, tobB, placeB, language, downloadUrl }) {
  const aLabel = product === 'compat' ? ' (A)' : '';
  return [
    `Dear ${name || 'friend'},`,
    '',
    `Thank you for your order. Your personalized ${PRODUCT_NAMES[product] || PRODUCT_NAMES.natal} (PDF) is ready.`,
    `Download (valid for ${LINK_TTL_DAYS} days): ${downloadUrl}`,
    '',
    `Date of birth${aLabel}: ${dob}`,
    `Time of birth${aLabel}: ${tob}${tobUnknown ? ' (unknown - calculated at noon)' : ''}`,
    `Place of birth${aLabel}: ${place}`,
    ...(product === 'compat' ? [`Date of birth (B): ${dobB}`, `Time of birth (B): ${tobB || '12:00 (unknown)'}`, `Place of birth (B): ${placeB}`] : []),
    `Report language: ${LANGUAGE_NAMES[language] || language}`,
    '',
    ...(tobUnknown ? ['Because the birth time was not provided, the ascendant and house positions are approximate. The Moon sign, nakshatra and Dasha timeline remain reliable. If you later learn your birth time, message us and we will re-issue the report at no charge.', ''] : []),
    'If anything in the birth data above is wrong, just reply here and we will correct and resend the report.',
    'If the report resonates with you, a short review would help other seekers find this reading. Thank you.',
    '',
    'With gratitude,',
    'Libertas Jyotish'
  ].join('\n');
}

function needsInfoText({ name, missing, notes, fixUrl }) {
  return [
    `Dear ${name || 'friend'},`,
    '',
    'Thank you for your order. Before we can calculate your chart we need one more detail:',
    ...missing.map((m) => `- ${MISSING_LABELS[m] || m}`),
    ...notes.map((n) => NOTE_LABELS[NOTE_KEY(n)] || n),
    '',
    `Please enter it here (private link for your order): ${fixUrl}`,
    '',
    'Once you submit, your report is prepared automatically within 24 hours.',
    '',
    'With gratitude,',
    'Libertas Jyotish'
  ].join('\n');
}

function reportSubject(meta = {}) {
  if (meta.language === 'ja') {
    return `【Libertas Jyotish】${PRODUCT_NAMES_JA[meta.product] || PRODUCT_NAMES_JA.natal}をお届けします`;
  }
  return 'Your Vedic Astrology Report from Libertas Jyotish';
}

async function sendReport({ to, name, pdf, filename, meta }) {
  return send({
    to,
    subject: reportSubject(meta),
    html: deliveryHtml({ name, ...meta }),
    attachments: [{ filename, content: pdf.toString('base64') }]
  });
}

async function sendUploadLink({ to, name, uploadUrl, language, retake = false, reminder = false, isWeb = false }) {
  const ja = language === 'ja';
  const subject = ja
    ? (retake ? '【カル・クンダリ】手の写真の撮り直しのお願い' : '【カル・クンダリ】両手の写真をお送りください')
    : (retake ? 'Kar-Kundali: please re-take your palm photos' : 'Kar-Kundali: please upload your palm photos');
  return send({
    to,
    subject: reminder ? `${ja ? '【再送】' : 'Reminder: '}${subject}` : subject,
    html: uploadHtml({ name, uploadUrl, language, retake, isWeb })
  });
}

async function sendNeedsInfo({ to, name, personalization, missing, notes = [], language, fixUrl, reminder = false, isWeb = false }) {
  const ja = language === 'ja';
  const subject = ja ? '【Libertas Jyotish】鑑定書の作成に出生データの入力をお願いします' : 'One more detail needed for your Vedic Astrology Report';
  return send({
    to,
    subject: reminder ? `${ja ? '【再送】' : 'Reminder: '}${subject}` : subject,
    html: needsInfoHtml({ name, personalization, missing, notes, language, fixUrl, reminder, isWeb })
  });
}

// 運営者向け通知。購入者情報の要約と結果だけを送る（鑑定書本文は添えない）。
async function notifyOwner(subject, lines) {
  const { sendInternal } = require('./_owner-mail');
  return sendInternal({
    to: OWNER,
    subject: `[Etsy] ${subject}`,
    html: `<pre style="font-family:monospace; font-size:13px; white-space:pre-wrap;">${esc(lines.join('\n'))}</pre>`
  });
}

module.exports = { send, sendReport, reportSubject, deliveryHtml, uploadHtml, sendNeedsInfo, needsInfoHtml, sendUploadLink, notifyOwner, deliveryText, needsInfoText, uploadText, LANGUAGE_NAMES };
