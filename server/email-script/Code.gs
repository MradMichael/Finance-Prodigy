/**
 * ESSA's code sender. Lives in the Gmail account that ESSA's codes come from, as a Google Apps Script web app.
 * Plan and setup: docs/plans/email-code.md.
 *
 * It takes an address and a six-digit code from ESSA's server, with the key setUp() made, and sends one message. The
 * words are here and not in the request, so the key can't be used to send anything else. The request can name French or
 * Arabic; anything else is English.
 */

var WORDS = {
  en: {
    subject: 'Your ESSA code: CODE',
    lines: ['Your ESSA code is CODE.', 'Type it in ESSA to confirm this email address. It works for 15 minutes.', "If you didn't ask for it, you can ignore this email."]
  },
  fr: {
    subject: 'Votre code ESSA : CODE',
    lines: ['Votre code ESSA est CODE.', 'Saisissez-le dans ESSA pour confirmer cette adresse e-mail. Il est valable 15 minutes.', 'Si vous ne l’avez pas demandé, vous pouvez ignorer cet e-mail.']
  },
  ar: {
    subject: 'رمز ESSA: CODE',
    lines: ['رمز ESSA هو CODE.', 'يُدخل الرمز في ESSA لتأكيد هذا البريد الإلكتروني. يعمل لمدة 15 دقيقة.', 'إذا لم تطلبه، يمكن تجاهل هذه الرسالة.']
  }
};

function message(to, code, language) {
  var words = language === 'fr' || language === 'ar' ? WORDS[language] : WORDS.en;
  var lines = words.lines.map(function (line) { return line.replace('CODE', code); });
  var mail = { to: to, name: 'ESSA', subject: words.subject.replace('CODE', code), body: lines.join('\n\n') };
  // Arabic reads from the right, which plain text can't ask for.
  if (language === 'ar') mail.htmlBody = '<div dir="rtl">' + lines.map(function (line) { return '<p>' + line + '</p>'; }).join('') + '</div>';
  return mail;
}

/** Run once from the editor: makes the key and shows it in the log, to paste into ESSA's server settings. */
function setUp() {
  var key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('KEY', key);
  console.log('EMAIL_CODE_KEY: ' + key);
  console.log('Emails left today: ' + MailApp.getRemainingDailyQuota());
}

function doPost(e) {
  var ask;
  try { ask = JSON.parse(e.postData.contents); } catch (err) { return answer({ ok: false, reason: 'request' }); }
  var key = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!key || !ask || ask.key !== key) return answer({ ok: false, reason: 'key' });
  // One address, and a code: nothing else is ever sent.
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(ask.to) || !/^\d{6}$/.test(ask.code)) return answer({ ok: false, reason: 'request' });
  if (MailApp.getRemainingDailyQuota() < 1) return answer({ ok: false, reason: 'full' });
  try {
    MailApp.sendEmail(message(ask.to, ask.code, ask.language));
  } catch (err) {
    return answer({ ok: false, reason: 'mail' });
  }
  return answer({ ok: true });
}

function answer(what) {
  return ContentService.createTextOutput(JSON.stringify(what)).setMimeType(ContentService.MimeType.JSON);
}
