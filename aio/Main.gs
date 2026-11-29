/**
 * メイン処理：入力シートの1行を診断する。
 *
 *   1. HPの構造・情報チェック          （SiteAudit.gs）
 *   2. AIに質問して認知・推薦・引用を確認（AiVisibility.gs）
 *   3. 競合サイトとの比較                （Scoring.gs）
 *   4. スコア算出・優先順位づけ          （Scoring.gs）
 *   5. レポート作成（シート＋ドキュメント）（Report.gs）
 */
function diagnoseRow(row) {
  const sheet = getAioSheet_();
  const c = AIO.COL;
  const get = function (col) { return String(sheet.getRange(row, col).getValue() || '').trim(); };
  const input = {
    name: get(c.NAME),
    url: get(c.URL),
    industry: get(c.INDUSTRY),
    area: get(c.AREA),
    competitorUrls: get(c.COMPETITORS).split(/[\s,、，]+/).filter(function (u) { return /\./.test(u); })
  };
  if (!input.name || !input.url || !input.industry) {
    throw new Error('会社名・HPのURL・業種（A〜C列）は必須です。');
  }

  setStatus_(sheet, row, AIO.STATUS.RUNNING);
  SpreadsheetApp.flush();

  const site = auditSite_(input.url);
  const answers = askAllProviders_(buildQueries_(input)).concat(readManualAnswers_(input));
  const analysis = analyzeAnswers_(input, site, answers);
  const competitors = auditCompetitors_(input, analysis, site);
  const gaps = competitorGaps_(site, competitors);
  const score = scoreAll_(site, analysis);
  const actions = prioritizeActions_(score, gaps);

  const detailName = writeDetailSheet_(input, site, analysis, score, actions, competitors, gaps);

  let docUrl = '';
  try {
    const reportText = generateReportText_(input, site, analysis, score, actions, competitors, gaps);
    docUrl = createReportDoc_(input, reportText);
  } catch (e) {
    // レポート文の生成に失敗しても、スコアと詳細シートは残す
    docUrl = 'レポート作成エラー: ' + e.message;
    console.error(e.stack);
  }

  sheet.getRange(row, c.SCORE).setValue(score.aiMeasured ? score.total : score.label);
  sheet.getRange(row, c.TOP_ACTION).setValue(actions.slice(0, 3).map(function (a, i) {
    return (i + 1) + '. ' + a.label;
  }).join('\n'));
  sheet.getRange(row, c.REPORT).setValue(docUrl);
  sheet.getRange(row, c.DETAIL).setValue(detailName);
  setStatus_(sheet, row, AIO.STATUS.DONE);
  return { score: score.label, detail: detailName, report: docUrl };
}

/** ステータスが空 or 「未診断」の行を順に診断（時間切れ前に止める）。 */
function diagnosePendingRows() {
  const sheet = getAioSheet_();
  const started = Date.now();
  const result = { done: 0, errors: 0, remaining: 0 };
  for (let row = 2; row <= sheet.getLastRow(); row++) {
    const status = String(sheet.getRange(row, AIO.COL.STATUS).getValue() || '');
    const name = sheet.getRange(row, AIO.COL.NAME).getValue();
    if (!name || (status && status !== AIO.STATUS.TODO)) continue;
    if (Date.now() - started > AIO.BATCH_TIME_LIMIT_MS) { result.remaining++; continue; }
    try {
      diagnoseRow(row);
      result.done++;
    } catch (e) {
      result.errors++;
      markError_(sheet, row, e);
    }
  }
  return result;
}

function markError_(sheet, row, e) {
  setStatus_(sheet, row, AIO.STATUS.ERROR);
  sheet.getRange(row, AIO.COL.TOP_ACTION).setValue('エラー: ' + e.message);
  console.error('行 ' + row + ' でエラー: ' + e.stack);
}

function setStatus_(sheet, row, status) {
  sheet.getRange(row, AIO.COL.STATUS).setValue(status);
  sheet.getRange(row, AIO.COL.UPDATED_AT).setValue(Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm'));
}

function getAioSheet_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(AIO.SHEET_NAME);
  if (!sheet) throw new Error('シート "' + AIO.SHEET_NAME + '" がありません。メニュー［AIO診断］→［入力シートを作成］を実行してください。');
  return sheet;
}
