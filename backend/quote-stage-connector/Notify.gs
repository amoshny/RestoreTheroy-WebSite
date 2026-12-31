// OPTIONAL isolated test-only notification pilot. Requires explicit owner permission.
// Install this file and the alternate manifest only in the isolated QA project.
// Never import this module into the live CRM or use an external customer recipient.
function rtStageNotifyOne() {
  const props=PropertiesService.getScriptProperties();
  rtStageAssert_(props.getProperty('RT_STAGE_ENABLED')==='true' &&
    props.getProperty('RT_STAGE_NOTIFY_ENABLED')==='true' &&
    props.getProperty('RT_STAGE_NOTIFY_TO')==='arsenij.moshko@gmail.com');
  const id=props.getProperty('RT_STAGE_BOOK_ID');
  const lock=LockService.getScriptLock();rtStageAssert_(lock.tryLock(5000));
  try {
    const book=SpreadsheetApp.getActiveSpreadsheet();
    rtStageAssert_(book && book.getId()===id && book.getName()===RT_STAGE_BOOK_NAME);
    const sheets=book.getSheets();rtStageAssert_(sheets.length===1 && sheets[0].getName()===RT_STAGE_TAB);
    const sheet=sheets[0],receipts=rtStageRows_(sheet);
    const receipt=[...receipts.values()].find(r=>r.row[6]==='ACKED'&&r.row[5]===RT_STAGE_INTENT);
    if(!receipt)return {attempted:0,sentUnverified:0,unknown:0};
    // Mark attempt durably BEFORE invoking MailApp; no automatic retry after an unknown outcome.
    const cell=sheet.getRange(receipt.index,6);cell.setValue('EMAIL_ATTEMPTED');SpreadsheetApp.flush();
    rtStageAssert_(cell.getValue()==='EMAIL_ATTEMPTED');
    try {
      MailApp.sendEmail({to:'arsenij.moshko@gmail.com',
        subject:'Restore Theory INTERNAL STAGE QA receipt '+receipt.row[0],
        body:'Internal synthetic test only. Stage receipt reference '+receipt.row[0]+
          '. CRM-compatible QA row retained and edge ACK confirmed. Not a customer or conversion.'});
    } catch(e) {
      cell.setValue('EMAIL_UNKNOWN');SpreadsheetApp.flush();
      return {attempted:1,sentUnverified:0,unknown:1};
    }
    cell.setValue('EMAIL_SENT_UNVERIFIED');SpreadsheetApp.flush();
    rtStageAssert_(cell.getValue()==='EMAIL_SENT_UNVERIFIED');
    return {attempted:1,sentUnverified:1,unknown:0}; // owner Gmail readback required independently
  } finally {lock.releaseLock();}
}
