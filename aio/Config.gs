/**
 * AIO（AI検索最適化）簡易診断ツール — 設定
 *
 * APIキーは「スクリプト プロパティ」に保存します（コードに直接書かない）。すべて任意です。
 *   （なし）           … 完全無料。HPチェック・競合比較・優先順位・テンプレートのレポート。
 *                        AIでの見え方は「AI回答貼り付け」シートに手で貼った回答から集計
 *   GEMINI_API_KEY     … 無料枠あり。Gemini（Google検索連携）で自動質問＋分析・レポート作成
 *   ANTHROPIC_API_KEY  … 有料。Claude（Web検索）で自動質問＋分析・レポート作成（最も高品質）
 *   OPENAI_API_KEY     … 有料。ChatGPT（Web検索）での自動質問
 *   PERPLEXITY_API_KEY … 有料。Perplexity での自動質問
 * 設定されているAIだけが自動で診断に加わります。
 */
const AIO = {
  // 入力シート名
  SHEET_NAME: 'AIO診断',

  // 手動でAIに聞いた回答を貼り付けるシート名と、質問を作るAIの一覧（無料で使う場合）
  MANUAL_SHEET_NAME: 'AI回答貼り付け',
  MANUAL_AIS: ['ChatGPT', 'Gemini', 'Google（AIによる概要）'],

  // レポート(Googleドキュメント)を保存する Drive フォルダ名（自動作成）
  REPORT_FOLDER_NAME: 'AIO診断レポート',

  // Claude
  CLAUDE_MODEL: 'claude-opus-5-5',

  // 他社AIのモデル名（各社の提供状況に合わせて変更してください）
  OPENAI_MODEL: 'gpt-5',
  GEMINI_MODEL: 'gemini-2.5-flash',
  PERPLEXITY_MODEL: 'sonar',

  // 1つのAIに投げる質問の数（増やすほど精度↑・時間と費用↑。GASの6分制限に注意）
  QUERY_COUNT: 4,

  // サイト比較する競合の最大数
  MAX_COMPETITORS: 3,

  // 「未診断の行をすべて診断」で、この時間を超えたら次の行に進まず止める
  BATCH_TIME_LIMIT_MS: 4 * 60 * 1000,

  // 入力シートの列（1始まり）
  COL: {
    NAME: 1,         // A: 会社名・店名
    URL: 2,          // B: HPのURL
    INDUSTRY: 3,     // C: 業種（例: 歯科医院、工務店、税理士事務所）
    AREA: 4,         // D: エリア（例: 神戸市、兵庫県）
    COMPETITORS: 5,  // E: 競合のURL（任意・改行またはカンマ区切り）
    STATUS: 6,       // F: ステータス
    SCORE: 7,        // G: AIOスコア
    TOP_ACTION: 8,   // H: まずやること
    REPORT: 9,       // I: レポート（ドキュメントURL）
    DETAIL: 10,      // J: 詳細シート名
    UPDATED_AT: 11   // K: 更新日時
  },

  HEADERS: ['会社名・店名', 'HPのURL', '業種', 'エリア', '競合URL（任意）',
            'ステータス', 'AIOスコア', 'まずやること', 'レポート', '詳細シート', '更新日時'],

  STATUS: {
    TODO: '未診断',
    RUNNING: '診断中',
    DONE: '完了',
    ERROR: 'エラー'
  }
};

/** スクリプトプロパティを取得（未設定ならエラー）。 */
function getProp_(key) {
  const v = PropertiesService.getScriptProperties().getProperty(key);
  if (!v) throw new Error('スクリプトプロパティ "' + key + '" が未設定です。');
  return v;
}

/** スクリプトプロパティを取得（未設定なら空文字）。 */
function getOptionalProp_(key) {
  return PropertiesService.getScriptProperties().getProperty(key) || '';
}
