/**
 * 방학 알림장 메일 발송 창구 (Google Apps Script).
 * 방학 알림장 앱이 보낸 요청 가운데 열쇠(RELAY_KEY)가 맞는 것만 받아,
 * 이 스크립트 주인의 지메일로 메일을 보낸다. 설치 방법은 docs/mail-setup-guide.md 참조.
 * 이 파일에는 열쇠나 주소를 적지 않는다. 열쇠는 "스크립트 속성"에 넣는다.
 */
function doPost(e) {
  function out(ok, reason) {
    var body = reason ? { ok: ok, reason: reason } : { ok: ok };
    return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
  }
  try {
    var key = PropertiesService.getScriptProperties().getProperty('RELAY_KEY');
    var req = JSON.parse(e.postData.contents);
    if (!key || key.length < 20 || req.key !== key) return out(false, 'KEY');
    var to = req.to, subject = req.subject, text = req.text;
    if (!Array.isArray(to) || to.length < 1 || to.length > 10) return out(false, 'TO');
    for (var i = 0; i < to.length; i++) {
      if (typeof to[i] !== 'string' || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to[i])) return out(false, 'TO');
    }
    if (typeof subject !== 'string' || subject.length < 1 || subject.length > 200) return out(false, 'SUBJECT');
    if (typeof text !== 'string' || text.length < 1 || text.length > 20000) return out(false, 'TEXT');
    MailApp.sendEmail({ to: to.join(','), subject: subject, body: text, name: '방학 알림장' });
    return out(true);
  } catch (err) {
    return out(false, 'ERROR');
  }
}
