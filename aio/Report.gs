/**
 * 診断結果の出力。
 *   1. Claudeがクライアント向けの診断レポート文を作成
 *   2. 詳細シート（チェック表・AIの回答・競合比較）をスプレッドシートに追加
 *   3. Googleドキュメントのレポートを「AIO診断レポート」フォルダに作成
 */

/** Claude でクライアント向けレポート本文（簡易マークダウン）を作る。 */
function generateReportText_(input, site, analysis, score, actions, competitors, gaps) {
  const data = {
    診断対象: { 会社名: input.name, HP: site.finalUrl, 業種: input.industry, エリア: input.area || '指定なし' },
    AIOスコア: score.total + ' / 100（' + score.rank + '）',
    カテゴリ別: Object.keys(score.byCategory).map(function (k) {
      return k + ': ' + score.byCategory[k].points + ' / ' + score.byCategory[k].max;
    }),
    チェック結果: score.items.map(function (it) {
      return '[' + it.category + '] ' + it.label + ': ' + (STATUS_MARK[it.status] || it.status) +
        ' ' + it.points + '/' + it.max + '点 — ' + it.detail;
    }),
    優先度順の改善候補: actions.slice(0, 10).map(function (a, i) {
      return (i + 1) + '. ' + a.label + '（-' + a.lost + '点・難易度' + a.effort + (a.behindCompetitor ? '・競合に負けている' : '') +
        '）: ' + a.fix;
    }),
    AIの回答: analysis.valid.map(function (a) {
      return a.provider + ' / ' + a.query + ' → ' + (a.mentioned ? '言及あり' + (a.position ? '（' + a.position + '番目）' : '') : '言及なし') +
        (a.cited ? '・自社HPを引用' : '') + '｜回答要約: ' + a.text.slice(0, 300).replace(/\s+/g, ' ');
    }),
    AIの回答によく出る競合: analysis.competitorRanking.slice(0, 8).map(function (c) { return c.name + '（' + c.count + '回）'; }),
    競合サイト比較: competitors.map(function (c) {
      return c.name + ' ' + c.url + ' — ' + (c.site ? 'サイト点 ' + c.siteScore + '/60' : '取得失敗') + '・AI回答での登場 ' + c.aiCount + '回';
    }),
    自社サイト点: siteOnlyScore_(site) + '/60',
    競合ができていて自社ができていないこと: gaps.map(function (g) { return g.label + '（できている競合: ' + g.better.join('、') + '）'; })
  };

  const system =
    'あなたはWebマーケティング会社LIBのAIO（AI検索最適化）コンサルタントです。中小企業の経営者に渡す「AIO簡易診断レポート」を書きます。\n' +
    '方針:\n' +
    '- 専門用語には短い補足を付け、経営者が読んで「何が足りないか」「まず何をするか」が分かるようにする。\n' +
    '- 渡されたデータだけを根拠にし、データに無い数値・事実・競合情報を作らない。\n' +
    '- AIの回答は質問のたびに変わるため、結果は「傾向」として書く。\n' +
    '- 書式は「# 見出し」「## 小見出し」「- 箇条書き」「1. 番号付き」だけを使う。表・太字・絵文字は使わない。\n' +
    '- 前置きや締めの挨拶は書かない。';

  const user =
    '以下の診断データから、次の構成でレポートを書いてください。\n\n' +
    '# AIO簡易診断レポート：' + input.name + '\n' +
    '## 1. 総評（いまの状態をひとことで、3〜5行）\n' +
    '## 2. スコア（総合点とカテゴリ別。何が良くて何が弱いか）\n' +
    '## 3. AIでの見え方（AIに聞くと実際どう答えるか。推薦されるか・正しく知られているか・HPが引用されるか）\n' +
    '## 4. 競合と比べて足りないこと\n' +
    '## 5. まずやること TOP3（今月中に着手できるもの。なぜ効くか・具体的な作業内容）\n' +
    '## 6. 3ヶ月の改善ロードマップ（1ヶ月目／2ヶ月目／3ヶ月目）\n' +
    '## 7. 診断について（AIの回答は変動すること、LIB独自基準のスコアであること）\n\n' +
    '診断データ:\n' + JSON.stringify(data, null, 1);

  const json = callClaude_({
    max_tokens: 16000,
    system: system,
    output_config: { effort: 'medium' },
    messages: [{ role: 'user', content: user }]
  });
  return claudeText_(json);
}

/** 詳細シートを作成してシート名を返す。 */
function writeDetailSheet_(input, site, analysis, score, actions, competitors, gaps) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'MMdd-HHmm');
  const name = ('診断_' + input.name).slice(0, 80) + '_' + stamp;
  const sh = ss.insertSheet(name);
  const W = 7;
  const rows = [];
  const header = [];
  function add(cells, isHeader) {
    const r = cells.slice(0, W);
    while (r.length < W) r.push('');
    rows.push(r);
    if (isHeader) header.push(rows.length);
  }

  add(['AIO簡易診断：' + input.name], true);
  add(['HP', site.finalUrl, '業種', input.industry, 'エリア', input.area || '']);
  add(['AIOスコア', score.total + ' / 100', '判定', score.rank]);
  Object.keys(score.byCategory).forEach(function (k) {
    add([k, score.byCategory[k].points + ' / ' + score.byCategory[k].max]);
  });
  add(['']);

  add(['■ まずやること（優先順）', '', '', '', '', '', ''], true);
  add(['順位', '項目', '失点', '難易度', '競合に負け', '施策']);
  actions.slice(0, 10).forEach(function (a, i) {
    add([i + 1, a.label, -a.lost, a.effort, a.behindCompetitor ? '負けている' : '', a.fix]);
  });
  add(['']);

  add(['■ チェック結果（○できている / △一部 / ×できていない）'], true);
  add(['カテゴリ', '項目', '判定', '点数', '満点', '現状', '改善策']);
  score.items.forEach(function (it) {
    add([it.category, it.label, STATUS_MARK[it.status] || it.status, it.points, it.max, it.detail, it.points < it.max ? it.fix : '']);
  });
  add(['']);

  add(['■ 競合比較（HP構造＋情報の一貫性 60点満点 / AI回答での登場回数）'], true);
  const compHead = ['項目', input.name + '（自社）'].concat(competitors.map(function (c) { return c.name; }));
  add(compHead);
  add(['URL', site.finalUrl].concat(competitors.map(function (c) { return c.url; })));
  add(['サイト点', siteOnlyScore_(site)].concat(competitors.map(function (c) { return c.site ? c.siteScore : '取得失敗'; })));
  add(['AI回答での登場', analysis.valid.filter(function (a) { return a.mentioned; }).length + '回']
    .concat(competitors.map(function (c) { return c.aiCount + '回'; })));
  CHECK_DEFS.filter(function (d) { return d.category !== 'AI認知'; }).forEach(function (d) {
    add([d.label, STATUS_MARK[(site.checks[d.id] || {}).status] || '−'].concat(competitors.map(function (c) {
      return c.site ? (STATUS_MARK[(c.site.checks[d.id] || {}).status] || '−') : '−';
    })));
  });
  if (competitors.length > W - 2) add(['※ 表示は' + (W - 2) + '社まで']);
  add(['']);
  add(['■ 競合ができていて自社ができていないこと'], true);
  if (!gaps.length) add(['（なし）']);
  gaps.forEach(function (g) { add([g.label, 'できている競合: ' + g.better.join('、')]); });
  add(['']);

  add(['■ AIの回答によく出る同業他社'], true);
  analysis.competitorRanking.slice(0, 10).forEach(function (c) { add([c.name, c.count + '回', c.url]); });
  add(['']);

  add(['■ AIの回答（実例）'], true);
  add(['AI', '質問', '自社の言及', '順位', 'HP引用', '情報源（上位3件）', '回答（抜粋）']);
  analysis.answers.forEach(function (a) {
    add([a.provider, a.query,
      a.error ? 'エラー' : a.mentioned ? 'あり' : 'なし',
      a.position || '',
      a.cited ? 'あり' : '',
      (a.sources || []).slice(0, 3).map(function (s) { return s.url || s.title; }).join('\n'),
      a.error ? a.error : a.text.slice(0, 600)]);
  });

  sh.getRange(1, 1, rows.length, W).setValues(rows).setWrap(true).setVerticalAlignment('top');
  header.forEach(function (r) { sh.getRange(r, 1, 1, W).setFontWeight('bold').setBackground('#e8f0fe'); });
  sh.getRange(1, 1).setFontSize(14);
  sh.setColumnWidth(1, 150);
  sh.setColumnWidth(2, 220);
  for (let c = 3; c <= 5; c++) sh.setColumnWidth(c, 110);
  sh.setColumnWidth(6, 260);
  sh.setColumnWidth(7, 420);
  return name;
}

/** レポート本文からGoogleドキュメントを作成し、URLを返す。 */
function createReportDoc_(input, reportText) {
  const stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  const doc = DocumentApp.create('AIO簡易診断レポート_' + input.name + '_' + stamp);
  const body = doc.getBody();
  body.clear();

  reportText.split(/\r?\n/).forEach(function (raw) {
    const line = raw.replace(/\*\*/g, '').trimEnd();
    if (!line.trim()) return;
    let m;
    if ((m = line.match(/^#\s+(.*)/))) body.appendParagraph(m[1]).setHeading(DocumentApp.ParagraphHeading.TITLE);
    else if ((m = line.match(/^##\s+(.*)/))) body.appendParagraph(m[1]).setHeading(DocumentApp.ParagraphHeading.HEADING1);
    else if ((m = line.match(/^###\s+(.*)/))) body.appendParagraph(m[1]).setHeading(DocumentApp.ParagraphHeading.HEADING2);
    else if ((m = line.match(/^(\s*)[-・*]\s+(.*)/))) {
      body.appendListItem(m[2]).setGlyphType(DocumentApp.GlyphType.BULLET).setNestingLevel(m[1].length >= 2 ? 1 : 0);
    } else if ((m = line.match(/^(\s*)\d+[.)．]\s+(.*)/))) {
      body.appendListItem(m[2]).setGlyphType(DocumentApp.GlyphType.NUMBER).setNestingLevel(m[1].length >= 2 ? 1 : 0);
    } else body.appendParagraph(line);
  });
  // DocumentApp.create 直後の空段落を削除
  if (body.getNumChildren() > 1 && body.getChild(0).asText().getText() === '') body.removeChild(body.getChild(0));
  doc.saveAndClose();

  const file = DriveApp.getFileById(doc.getId());
  file.moveTo(getReportFolder_());
  return doc.getUrl();
}

function getReportFolder_() {
  const it = DriveApp.getFoldersByName(AIO.REPORT_FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(AIO.REPORT_FOLDER_NAME);
}
