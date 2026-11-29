/**
 * Claude (Anthropic) Messages API の共通処理。
 * GAS には公式SDKが無いため UrlFetchApp で REST を直接呼び出します。
 *
 * server-side fallback（"fallbacks": "default"）を有効にしています。
 * Claudeの安全機構で回答が辞退された場合、サーバー側で自動的に別モデルに切り替えて回答させる設定です。
 */

const CLAUDE_URL = 'https://api.anthropic.com/v1/messages';

/** UrlFetchApp 用のリクエスト（fetch / fetchAll にそのまま渡せる形）を作る。 */
function claudeRequest_(body) {
  const payload = Object.assign({ model: AIO.CLAUDE_MODEL, fallbacks: 'default' }, body);
  return {
    url: CLAUDE_URL,
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-api-key': getProp_('ANTHROPIC_API_KEY'),
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'server-side-fallback-2026-07-01'
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };
}

/** レスポンスを検証してJSONを返す。 */
function parseClaudeResponse_(res) {
  const code = res.getResponseCode();
  const body = res.getContentText();
  if (code !== 200) throw new Error('Claude API失敗 (HTTP ' + code + '): ' + body.slice(0, 500));
  const json = JSON.parse(body);
  if (json.stop_reason === 'refusal') {
    const cat = json.stop_details && json.stop_details.category;
    throw new Error('Claudeが回答を辞退しました' + (cat ? '（' + cat + '）' : ''));
  }
  return json;
}

/** Claudeを呼ぶ（429 / 5xx / 529 は少し待って再試行）。 */
function callClaude_(body) {
  const req = claudeRequest_(body);
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = UrlFetchApp.fetch(req.url, req);
    const code = res.getResponseCode();
    if (code === 429 || code >= 500) {
      lastErr = new Error('Claude API一時エラー (HTTP ' + code + '): ' + res.getContentText().slice(0, 300));
      Utilities.sleep(3000 * (attempt + 1));
      continue;
    }
    return parseClaudeResponse_(res);
  }
  throw lastErr;
}

/** 応答の text ブロックを連結して返す。 */
function claudeText_(json) {
  return (json.content || [])
    .filter(function (b) { return b.type === 'text'; })
    .map(function (b) { return b.text; })
    .join('')
    .trim();
}

/**
 * 構造化出力（JSONスキーマ）でClaudeを呼び、パース済みオブジェクトを返す。
 */
function callClaudeJson_(system, userText, schema, effort) {
  const json = callClaude_({
    max_tokens: 16000,
    system: system,
    output_config: { effort: effort || 'low', format: { type: 'json_schema', schema: schema } },
    messages: [{ role: 'user', content: userText }]
  });
  const text = claudeText_(json);
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error('Claudeの構造化出力を解析できません: ' + text.slice(0, 300));
  }
}
