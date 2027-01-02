/**
 * ESSA's code sender. Lives in the Gmail account that ESSA's codes come from, as a Google Apps Script web app.
 * Plan and setup: docs/plans/email-code.md.
 *
 * It takes an address and a six-digit code from ESSA's server, with the key setUp() made, and sends one message. The
 * words are here and not in the request, so the key can't be used to send anything else.
 */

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
    MailApp.sendEmail({
      to: ask.to,
      name: 'ESSA',
      subject: 'Your ESSA code: ' + ask.code,
      body: 'Your ESSA code is ' + ask.code + '.\n\n'
        + 'Type it in ESSA to confirm this email address. It works for 15 minutes.\n\n'
        + "If you didn't ask for it, you can ignore this email."
    });
  } catch (err) {
    return answer({ ok: false, reason: 'mail' });
  }
  return answer({ ok: true });
}

function answer(what) {
  return ContentService.createTextOutput(JSON.stringify(what)).setMimeType(ContentService.MimeType.JSON);
}
