/**
 * スプレッドシートのカスタムメニュー。
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('AIO診断')
    .addItem('選択中の行を診断', 'menuDiagnoseSelected')
    .addItem('未診断の行をまとめて診断', 'menuDiagnosePending')
    .addSeparator()
    .addItem('AIに聞く質問を作成（無料・手動で貼り付け）', 'menuMakeManualQuestions')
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
    ui.alert('診断が完了しました。\nAIOスコア: ' + r.score + '\n詳細シート: ' + r.detail + '\nレポート: ' + r.report);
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

function menuMakeManualQuestions() {
  const ui = SpreadsheetApp.getUi();
  const sheet = SpreadsheetApp.getActiveSheet();
  const row = sheet.getActiveCell().getRow();
  if (sheet.getName() !== AIO.SHEET_NAME || row < 2) {
    ui.alert('「' + AIO.SHEET_NAME + '」シートで、会社の行を選択してから実行してください。');
    return;
  }
  const get = function (col) { return String(sheet.getRange(row, col).getValue() || '').trim(); };
  const input = { name: get(AIO.COL.NAME), industry: get(AIO.COL.INDUSTRY), area: get(AIO.COL.AREA) };
  if (!input.name || !input.industry) { ui.alert('会社名と業種を入力してください。'); return; }
  const n = writeManualQuestions_(input);
  ui.alert('「' + AIO.MANUAL_SHEET_NAME + '」シートに質問を ' + n + ' 行追加しました。\n\n' +
    '1. D列の質問を、無料版の ChatGPT / Gemini / Google検索（AIによる概要）にそのまま聞く\n' +
    '2. 回答をE列に貼り付ける（使わないAIの行は空欄のままでOK）\n' +
    '3.［選択中の行を診断］を実行すると、貼り付けた回答も集計されます\n\n' +
    '※ ログインしていない状態やシークレットウィンドウで聞くと、一般の人に近い回答になります。');
}

function menuCheckKeys() {
  const lines = [
    ['ANTHROPIC_API_KEY', 'Claude（有料）'],
    ['OPENAI_API_KEY', 'ChatGPT（有料）'],
    ['GEMINI_API_KEY', 'Gemini（無料枠あり）'],
    ['PERPLEXITY_API_KEY', 'Perplexity（有料）']
  ].map(function (k) { return (getOptionalProp_(k[0]) ? '✔ ' : '− ') + k[1] + ' … ' + k[0]; });
  const b = llmBackend_();
  const mode = b === 'claude' ? '分析・レポート: Claude' : b === 'gemini' ? '分析・レポート: Gemini（無料枠）'
    : '完全無料モード（ルール判定＋テンプレートのレポート。AIでの見え方は手動貼り付けで計測）';
  SpreadsheetApp.getUi().alert('APIキーの設定状況\n\n' + lines.join('\n') + '\n\n現在のモード: ' + mode +
    '\n\n設定: Apps Scriptエディタ →［プロジェクトの設定］→［スクリプト プロパティ］');
}
