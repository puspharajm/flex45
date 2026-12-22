const SPREADSHEET_ID = 'PASTE_YOUR_SPREADSHEET_ID';
const SHEET_NAME = 'FLEX45';

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('Missing POST request body.');
    }
    const data = JSON.parse(e.postData.contents);
    if (!Array.isArray(data.values)) throw new Error('Invalid values array.');

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    let sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) sheet = ss.insertSheet(SHEET_NAME);

    if (sheet.getLastRow() === 0 && Array.isArray(data.headers)) {
      sheet.appendRow(data.headers);
      sheet.setFrozenRows(1);
    }
    sheet.appendRow(data.values);

    return ContentService.createTextOutput(JSON.stringify({ok:true}))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({ok:false,error:error.message}))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
