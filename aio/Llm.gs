/**
 * 分析・レポート作成に使うAIの切り替え。
 *
 *   ANTHROPIC_API_KEY あり → Claude（有料・最も高品質）
 *   GEMINI_API_KEY だけ    → Gemini（Google AI Studio の無料枠で使える）
 *   どちらも無し           → AIを使わない（ルールで判定し、テンプレートでレポートを作る）＝完全無料
 */

/** 使えるAIの名前（'claude' / 'gemini' / ''）。 */
function llmBackend_() {
  if (getOptionalProp_('ANTHROPIC_API_KEY')) return 'claude';
  if (getOptionalProp_('GEMINI_API_KEY')) return 'gemini';
  return '';
}

/** 文章を生成する。 */
function llmText_(system, user, effort) {
  const b = llmBackend_();
  if (b === 'claude') {
    return claudeText_(callClaude_({
      max_tokens: 16000,
      system: system,
      output_config: { effort: effort || 'medium' },
      messages: [{ role: 'user', content: user }]
    }));
  }
  if (b === 'gemini') return callGeminiText_(system, user, false);
  throw new Error('分析用のAPIキー（ANTHROPIC_API_KEY または GEMINI_API_KEY）がありません。');
}

/** JSONスキーマに沿ったオブジェクトを生成する。 */
function llmJson_(system, user, schema, effort) {
  const b = llmBackend_();
  if (b === 'claude') return callClaudeJson_(system, user, schema, effort);
  if (b === 'gemini') {
    const text = callGeminiText_(system,
      user + '\n\n次のJSONスキーマに厳密に従ったJSONだけを出力してください。\n' + JSON.stringify(schema), true);
    try {
      return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    } catch (e) {
      throw new Error('GeminiのJSON出力を解析できません: ' + text.slice(0, 300));
    }
  }
  throw new Error('分析用のAPIキー（ANTHROPIC_API_KEY または GEMINI_API_KEY）がありません。');
}

/** Gemini（検索なし）でテキスト生成。無料枠の回数制限(429)は少し待って再試行。 */
function callGeminiText_(system, user, asJson) {
  const req = {
    url: 'https://generativelanguage.googleapis.com/v1beta/models/' + AIO.GEMINI_MODEL + ':generateContent',
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': getProp_('GEMINI_API_KEY') },
    payload: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: asJson ? { responseMimeType: 'application/json' } : {}
    }),
    muteHttpExceptions: true
  };
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = UrlFetchApp.fetch(req.url, req);
    const code = res.getResponseCode();
    if (code === 429 || code >= 500) {
      lastErr = new Error('Gemini API一時エラー (HTTP ' + code + '): ' + res.getContentText().slice(0, 300));
      Utilities.sleep(10000 * (attempt + 1));
      continue;
    }
    const json = checkJson_(res, 'Gemini');
    const cand = (json.candidates || [])[0] || {};
    const text = ((cand.content && cand.content.parts) || []).map(function (p) { return p.text || ''; }).join('').trim();
    if (!text) throw new Error('Geminiの応答が空です（' + (cand.finishReason || '理由不明') + '）');
    return text;
  }
  throw lastErr;
}
