// Standalone Apps Script. Run setup after deploying. Keep the pairing code private.
function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('doc')) {
    const doc = DocumentApp.create('BAAN JERGUN – AI Knowledge');
    doc.getBody().setText('รอข้อมูลจาก Preset Chat');
    doc.saveAndClose();
    props.setProperties({doc:doc.getId(), key:Utilities.getUuid()+Utilities.getUuid()});
  }
  const url = ScriptApp.getService().getUrl();
  console.log('https://docs.google.com/document/d/'+props.getProperty('doc')+'/edit');
  if (url) props.setProperty('pairing', url.replace(/\/dev$/, '/exec')+'#'+props.getProperty('key'));
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  const reply = ok => ContentService.createTextOutput(JSON.stringify({ok})).setMimeType(ContentService.MimeType.JSON);
  try {
    if (!e.postData || e.postData.contents.length > 900000) return reply(false);
    const {time,body,signature} = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    if (!Number.isSafeInteger(time) || Math.abs(Date.now()-time)>180000 ||
        typeof body!=='string' || !body.startsWith('BAAN JERGUN — ') || typeof signature!=='string') return reply(false);
    const mac = Utilities.base64Encode(Utilities.computeHmacSha256Signature(time+'\n'+body,props.getProperty('key'),Utilities.Charset.UTF_8));
    let diff = mac.length ^ signature.length;
    for (let i=0;i<mac.length;i++) diff |= mac.charCodeAt(i) ^ signature.charCodeAt(i);
    if (diff) return reply(false);
    lock.waitLock(20000);
    if (time <= Number(props.getProperty('last'))) return reply(false);
    const doc=DocumentApp.openById(props.getProperty('doc'));
    const section=doc.getBody();
    if (section.getText() !== body) section.setText(body);
    doc.saveAndClose();
    props.setProperty('last',String(time));
    return reply(true);
  } catch (err) { return reply(false); }
  finally { if (lock.hasLock()) lock.releaseLock(); }
}
