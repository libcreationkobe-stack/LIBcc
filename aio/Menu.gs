/**
 * スプレッドシートのカスタムメニュー。
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('AIO診断')
    .addItem('選択中の行を診断', 'menuDiagnoseSelected')
    .addItem('未診断の行をまとめて診断', 'menuDiagnosePending')
    .addSeparator()
    .addItem('入力シートを作成', 'menuSetupSheet')
    .addItem('APIキーの設定状況を確認', 'menuCheckKeys')
    .addToUi();
}

function menuDiagnoseSelected() {
  const ui = SpreadsheetApp.getUi();
  const sheet = SpreadsheetApp.getActiveSheet();
  if (sheet.getName() !== AIO.SHEET_NAME) {
    ui.alert('「' + AIO.SHEET_NAME + '」シートで、診断したい行を選択してから実行してください。');
    return;
  }
  const row = sheet.getActiveCell().getRow();
  if (row < 2) { ui.alert('データ行（2行目以降）を選択してください。'); return; }
  try {
    const r = diagnoseRow(row);
    ui.alert('診断が完了しました。\nAIOスコア: ' + r.score + ' / 100\n詳細シート: ' + r.detail + '\nレポート: ' + r.report);
  } catch (e) {
    markError_(sheet, row, e);
    ui.alert('エラー: ' + e.message);
  }
}

function menuDiagnosePending() {
  const r = diagnosePendingRows();
  SpreadsheetApp.getUi().alert('完了: ' + r.done + '件 / エラー: ' + r.errors + '件' +
    (r.remaining ? '\n時間の都合で ' + r.remaining + '件を残しました。もう一度実行してください。' : ''));
}

function menuSetupSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(AIO.SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(AIO.SHEET_NAME, 0);
  sheet.getRange(1, 1, 1, AIO.HEADERS.length).setValues([AIO.HEADERS])
    .setFontWeight('bold').setBackground('#e8f0fe');
  sheet.setFrozenRows(1);
  [160, 220, 120, 110, 220, 80, 80, 260, 220, 160, 120].forEach(function (w, i) { sheet.setColumnWidth(i + 1, w); });
  if (sheet.getLastRow() < 2) {
    sheet.getRange(2, 1, 1, 5).setValues([['（例）株式会社サンプル工務店', 'https://example.com', '工務店', '神戸市', '']]);
  }
  SpreadsheetApp.getUi().alert('入力シートを用意しました。A〜D列（会社名・URL・業種・エリア）を入力して診断してください。');
}

function menuCheckKeys() {
  const lines = [
    ['ANTHROPIC_API_KEY', 'Claude（必須）'],
    ['OPENAI_API_KEY', 'ChatGPT（任意）'],
    ['GEMINI_API_KEY', 'Gemini（任意）'],
    ['PERPLEXITY_API_KEY', 'Perplexity（任意）']
  ].map(function (k) { return (getOptionalProp_(k[0]) ? '✔ ' : '− ') + k[1] + ' … ' + k[0]; });
  SpreadsheetApp.getUi().alert('APIキーの設定状況\n\n' + lines.join('\n') +
    '\n\n設定: Apps Scriptエディタ →［プロジェクトの設定］→［スクリプト プロパティ］');
}
