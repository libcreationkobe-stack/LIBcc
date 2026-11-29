/**
 * AI検索での認知・推薦・引用状況のチェック。
 *
 * 各AIにWeb検索つきで「〇〇でおすすめの△△は？」などの質問を投げ、
 *   - 回答に診断先の会社名が出るか（推薦されるか・何番目か）
 *   - 会社名で聞いたとき、正しく知っているか
 *   - 診断先のHPが情報源として引用されるか
 *   - 代わりにどの競合が挙がっているか
 * を集計します。
 *
 * ⚠️ APIの回答は、一般ユーザーがアプリで見る回答と完全には一致しません（傾向をつかむ目的）。
 */

/** 質問テンプレートを作る（type: recommend=推薦系 / brand=指名系）。 */
function buildQueries_(input) {
  const area = input.area ? input.area + 'で' : '';
  const ind = input.industry;
  const all = [
    { type: 'recommend', text: area + 'おすすめの' + ind + 'を教えてください。' },
    { type: 'brand', text: input.name + '（' + (input.area ? input.area + 'の' : '') + ind + '）について教えてください。どんな特徴がありますか？' },
    { type: 'recommend', text: area + '評判の良い' + ind + 'を比較して、選ぶポイントと一緒に教えてください。' },
    { type: 'brand', text: input.name + 'の評判や口コミはどうですか？' },
    { type: 'recommend', text: area + ind + 'を探しています。信頼できるところはどこですか？' },
    { type: 'recommend', text: area + '人気の' + ind + 'ランキングを教えて。' }
  ];
  return all.slice(0, Math.max(2, AIO.QUERY_COUNT)).map(function (q, i) {
    return { id: 'Q' + (i + 1), type: q.type, text: q.text };
  });
}

/** 診断に使うAI（APIキーが設定されているものだけ）。 */
function getActiveProviders_() {
  return [
    { id: 'claude', label: 'Claude', keyProp: 'ANTHROPIC_API_KEY', build: buildClaudeSearch_, parse: parseClaudeSearch_ },
    { id: 'chatgpt', label: 'ChatGPT', keyProp: 'OPENAI_API_KEY', build: buildOpenAiSearch_, parse: parseOpenAiSearch_ },
    { id: 'gemini', label: 'Gemini', keyProp: 'GEMINI_API_KEY', build: buildGeminiSearch_, parse: parseGeminiSearch_ },
    { id: 'perplexity', label: 'Perplexity', keyProp: 'PERPLEXITY_API_KEY', build: buildPerplexitySearch_, parse: parsePerplexitySearch_ }
  ].filter(function (p) { return !!getOptionalProp_(p.keyProp); });
}

/**
 * 全AI×全質問を並列で問い合わせる。
 * @return {Array<{provider, query, queryId, qtype, text, sources:Array<{url,title}>, error}>}
 */
function askAllProviders_(queries) {
  const providers = getActiveProviders_();
  if (!providers.length) return []; // APIキーなし → 手動で貼り付けた回答だけで診断

  const jobs = [];
  providers.forEach(function (p) {
    queries.forEach(function (q) { jobs.push({ provider: p, query: q }); });
  });
  const requests = jobs.map(function (j) { return j.provider.build(j.query.text, getOptionalProp_(j.provider.keyProp)); });

  let responses;
  try {
    responses = UrlFetchApp.fetchAll(requests);
  } catch (e) {
    // 通信エラーが1件でもあると fetchAll 全体が失敗するため、1件ずつにフォールバック
    responses = requests.map(function (r) {
      try { return UrlFetchApp.fetch(r.url, r); } catch (e2) { return { error: e2.message }; }
    });
  }

  return jobs.map(function (j, i) {
    const base = {
      provider: j.provider.label, queryId: j.query.id, query: j.query.text, qtype: j.query.type,
      text: '', sources: [], error: ''
    };
    try {
      const res = responses[i];
      if (res.error) throw new Error(res.error);
      return Object.assign(base, j.provider.parse(res, j));
    } catch (e) {
      base.error = e.message;
      return base;
    }
  });
}

// ---------------- Claude（web_search ツール） ----------------

const SEARCH_SYSTEM =
  'あなたは一般の人が使うAI検索アシスタントです。必要に応じてウェブ検索し、日本のユーザーの質問に日本語で答えてください。' +
  '具体的な会社名・店名を挙げられる場合は挙げてください。回答は簡潔に。';

function claudeSearchBody_(messages) {
  return {
    max_tokens: 8000,
    system: SEARCH_SYSTEM,
    output_config: { effort: 'low' },
    tools: [{
      type: 'web_search_20260209', name: 'web_search', max_uses: 3,
      user_location: { type: 'approximate', country: 'JP', timezone: 'Asia/Tokyo' }
    }],
    messages: messages
  };
}

function buildClaudeSearch_(query) {
  return claudeRequest_(claudeSearchBody_([{ role: 'user', content: query }]));
}

function parseClaudeSearch_(res, job) {
  let json = parseClaudeResponse_(res);
  let content = json.content || [];
  // サーバー側の検索ループが途中で止まった場合（pause_turn）は続きを依頼
  for (let n = 0; json.stop_reason === 'pause_turn' && n < 3; n++) {
    json = callClaude_(claudeSearchBody_([
      { role: 'user', content: job.query.text },
      { role: 'assistant', content: content }
    ]));
    content = content.concat(json.content || []);
  }
  const sources = [];
  content.forEach(function (b) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
      b.content.forEach(function (r) { if (r.url) sources.push({ url: r.url, title: r.title || '' }); });
    }
    if (b.type === 'text' && b.citations) {
      b.citations.forEach(function (c) { if (c.url) sources.push({ url: c.url, title: c.title || '' }); });
    }
  });
  return { text: claudeText_({ content: content }), sources: dedupeSources_(sources) };
}

// ---------------- ChatGPT（OpenAI Responses API + web_search） ----------------

function buildOpenAiSearch_(query, key) {
  return {
    url: 'https://api.openai.com/v1/responses',
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + key },
    payload: JSON.stringify({
      model: AIO.OPENAI_MODEL,
      tools: [{ type: 'web_search', user_location: { type: 'approximate', country: 'JP' } }],
      input: query
    }),
    muteHttpExceptions: true
  };
}

function parseOpenAiSearch_(res) {
  const json = checkJson_(res, 'OpenAI');
  let text = '';
  const sources = [];
  (json.output || []).forEach(function (item) {
    if (item.type !== 'message') return;
    (item.content || []).forEach(function (c) {
      if (c.type === 'output_text') {
        text += c.text || '';
        (c.annotations || []).forEach(function (a) {
          if (a.type === 'url_citation' && a.url) sources.push({ url: a.url, title: a.title || '' });
        });
      }
    });
  });
  return { text: text.trim(), sources: dedupeSources_(sources) };
}

// ---------------- Gemini（Google検索グラウンディング） ----------------

function buildGeminiSearch_(query, key) {
  return {
    url: 'https://generativelanguage.googleapis.com/v1beta/models/' + AIO.GEMINI_MODEL + ':generateContent',
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': key },
    payload: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: query }] }],
      tools: [{ google_search: {} }]
    }),
    muteHttpExceptions: true
  };
}

function parseGeminiSearch_(res) {
  const json = checkJson_(res, 'Gemini');
  const cand = (json.candidates || [])[0] || {};
  const text = ((cand.content && cand.content.parts) || []).map(function (p) { return p.text || ''; }).join('').trim();
  // Geminiの引用URLは転送用URLのため、title（=ドメイン名）も照合に使う
  const sources = ((cand.groundingMetadata && cand.groundingMetadata.groundingChunks) || [])
    .filter(function (c) { return c.web; })
    .map(function (c) { return { url: c.web.uri || '', title: c.web.title || '' }; });
  return { text: text, sources: dedupeSources_(sources) };
}

// ---------------- Perplexity（Sonar API） ----------------

function buildPerplexitySearch_(query, key) {
  return {
    url: 'https://api.perplexity.ai/chat/completions',
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + key },
    payload: JSON.stringify({
      model: AIO.PERPLEXITY_MODEL,
      messages: [{ role: 'user', content: query }]
    }),
    muteHttpExceptions: true
  };
}

function parsePerplexitySearch_(res) {
  const json = checkJson_(res, 'Perplexity');
  const msg = ((json.choices || [])[0] || {}).message || {};
  let sources = (json.search_results || []).map(function (s) { return { url: s.url, title: s.title || '' }; });
  if (!sources.length) sources = (json.citations || []).map(function (u) { return { url: u, title: '' }; });
  // 本文中の [1] などの引用番号は読みやすさのため除去
  return { text: String(msg.content || '').replace(/\[\d+\]/g, '').trim(), sources: dedupeSources_(sources) };
}

// ---------------- 共通 ----------------

function checkJson_(res, name) {
  const code = res.getResponseCode();
  const body = res.getContentText();
  if (code !== 200) throw new Error(name + ' API失敗 (HTTP ' + code + '): ' + body.slice(0, 300));
  return JSON.parse(body);
}

function dedupeSources_(sources) {
  const seen = {};
  return sources.filter(function (s) {
    const k = s.url || s.title;
    if (!k || seen[k]) return false;
    seen[k] = true;
    return true;
  });
}

/** 回答の情報源に、指定ドメインのページが含まれるか。 */
function sourcesInclude_(sources, host) {
  if (!host) return false;
  return sources.some(function (s) {
    const h = getHost_(s.url);
    const t = String(s.title || '').toLowerCase().replace(/^www\./, '');
    return h === host || h.endsWith('.' + host) || t === host;
  });
}

/** 会社名の表記ゆれを吸収して比較用に正規化。 */
function normalizeName_(name) {
  return String(name || '')
    .replace(/株式会社|有限会社|合同会社|一般社団法人|医療法人(社団|財団)?|社会福祉法人|\(株\)|（株）|\(有\)|（有）/g, '')
    .replace(/[\s　・]/g, '')
    .toLowerCase();
}

/** 回答テキストに会社名（またはドメイン）が出ているか。 */
function textMentions_(text, name, host) {
  const t = normalizeName_(text);
  const n = normalizeName_(name);
  return (n.length >= 2 && t.indexOf(n) >= 0) || (!!host && String(text).toLowerCase().indexOf(host) >= 0);
}

/**
 * 回答を分析し（AIのAPIキーがあればAI、無ければルールで判定）、診断先の言及・順位・正確さと、挙がった競合を抽出する。
 */
function analyzeAnswers_(input, site, answers) {
  const valid = answers.filter(function (a) { return !a.error && a.text; });
  const items = valid.map(function (a, i) {
    return '### 回答' + i + '（' + a.provider + ' / ' + (a.qtype === 'brand' ? '指名質問' : '推薦質問') + '）\n' +
      '質問: ' + a.query + '\n回答:\n' + a.text.slice(0, 4000);
  }).join('\n\n');

  let extracted = { results: [] };
  if (valid.length && !llmBackend_()) {
    extracted = analyzeAnswersByRule_(input, site, valid);
  } else if (valid.length) {
    const schema = {
      type: 'object',
      properties: {
        results: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              index: { type: 'integer' },
              target_mentioned: { type: 'boolean' },
              target_position: { type: 'integer' },
              target_knowledge: { type: 'string', enum: ['accurate', 'partial', 'wrong', 'unknown'] },
              sentiment: { type: 'string', enum: ['positive', 'neutral', 'negative', 'none'] },
              competitors: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { name: { type: 'string' }, url: { type: 'string' } },
                  required: ['name', 'url'],
                  additionalProperties: false
                }
              }
            },
            required: ['index', 'target_mentioned', 'target_position', 'target_knowledge', 'sentiment', 'competitors'],
            additionalProperties: false
          }
        }
      },
      required: ['results'],
      additionalProperties: false
    };
    const system =
      'あなたはAI検索の回答を分析するアナリストです。各回答について、診断対象の会社がどう扱われているかを判定します。\n' +
      '- target_mentioned: 回答の中で診断対象の会社が名前で言及されているか\n' +
      '- target_position: 会社名が列挙されている場合の診断対象の順番（1始まり）。列挙なし/言及なしは0\n' +
      '- target_knowledge: 診断対象について、HPの情報と照らして accurate=正しく説明 / partial=一部のみ・あいまい / wrong=誤り・別の会社と混同 / unknown=知らない・言及なし\n' +
      '- sentiment: 診断対象への評価の印象。言及なしは none\n' +
      '- competitors: 回答に挙がった、診断対象以外の同業の会社・店舗名（最大10件）。URLが本文に出ていれば url に、無ければ空文字\n' +
      '回答に書かれていないことを推測で補わないでください。';
    const user =
      '## 診断対象\n会社名: ' + input.name + '\nHP: ' + site.finalUrl + '\n業種: ' + input.industry +
      '\nエリア: ' + (input.area || '指定なし') +
      '\nHPのタイトル: ' + site.title + '\nHPの説明文: ' + site.description +
      '\nHPの本文抜粋: ' + site.textSample.slice(0, 800) +
      '\n\n## AIの回答（index は「回答N」の N）\n' + items;
    extracted = llmJson_(system, user, schema, 'low');
  }

  const byIndex = {};
  (extracted.results || []).forEach(function (r) { byIndex[r.index] = r; });

  valid.forEach(function (a, i) {
    const r = byIndex[i] || {};
    a.mentioned = !!r.target_mentioned || textMentions_(a.text, input.name, site.host);
    a.position = r.target_position || 0;
    a.knowledge = r.target_knowledge || 'unknown';
    a.sentiment = r.sentiment || 'none';
    a.competitors = (r.competitors || []).filter(function (c) {
      return !textMentions_(c.name, input.name, '') && getHost_(c.url) !== site.host;
    });
    a.cited = sourcesInclude_(a.sources, site.host);
  });

  // 競合の登場回数を集計
  const compMap = {};
  valid.forEach(function (a) {
    a.competitors.forEach(function (c) {
      const key = normalizeName_(c.name);
      if (!key) return;
      if (!compMap[key]) compMap[key] = { name: c.name, url: c.url || '', count: 0 };
      compMap[key].count++;
      if (!compMap[key].url && c.url) compMap[key].url = c.url;
    });
  });
  const competitorRanking = Object.keys(compMap).map(function (k) { return compMap[k]; })
    .sort(function (a, b) { return b.count - a.count; });

  return { answers: answers, valid: valid, competitorRanking: competitorRanking };
}

// ---------------- 手動で貼り付けた回答（無料） ----------------

/**
 * 「AI回答貼り付け」シートから、この会社の回答を読み込む。
 * 無料版の ChatGPT / Gemini / GoogleのAIによる概要 などに手で質問し、回答を貼り付けたもの。
 */
function readManualAnswers_(input) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(AIO.MANUAL_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();
  return values
    .filter(function (r) { return String(r[0]).trim() === input.name && String(r[4]).trim(); })
    .map(function (r, i) {
      const text = String(r[4]).trim();
      const urls = text.match(/https?:\/\/[^\s)\]」』>"']+/g) || [];
      return {
        provider: String(r[1]).trim() || '手動', queryId: 'M' + (i + 1), query: String(r[3]).trim(),
        qtype: String(r[2]).indexOf('指名') >= 0 ? 'brand' : 'recommend',
        text: text, sources: dedupeSources_(urls.map(function (u) { return { url: u, title: '' }; })), error: ''
      };
    });
}

/** 診断する会社の質問を「AI回答貼り付け」シートに書き出す。 */
function writeManualQuestions_(input) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(AIO.MANUAL_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(AIO.MANUAL_SHEET_NAME);
    sheet.getRange(1, 1, 1, 5).setValues([['会社名', 'AI', '種類', '質問（コピーしてAIに聞く）', '回答（ここに貼り付け）']])
      .setFontWeight('bold').setBackground('#e8f0fe');
    sheet.setFrozenRows(1);
    [160, 150, 60, 380, 500].forEach(function (w, i) { sheet.setColumnWidth(i + 1, w); });
  }
  const rows = [];
  buildQueries_(input).forEach(function (q) {
    AIO.MANUAL_AIS.forEach(function (ai) {
      rows.push([input.name, ai, q.type === 'brand' ? '指名' : '推薦', q.text, '']);
    });
  });
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 5).setValues(rows).setWrap(true).setVerticalAlignment('top');
  return rows.length;
}

// ---------------- ルールによる判定（AIを使わない・無料） ----------------

const UNKNOWN_PHRASES = /見つかりません|見当たりません|情報がありません|情報は(ありません|限られ)|わかりません|分かりません|確認できません|存じません|把握していません|特定できません/;
const GENERIC_WORDS = /ポイント|特徴|おすすめ|オススメ|選び方|まとめ|注意|料金|費用|価格|口コミ|評判|メリット|デメリット|比較|理由|サービス|対応|実績|結論|概要|参考|ランキング|エリア|地域|一覧|確認|相談|注意点|その他|補足|方法|ステップ|チェック|質問|回答/;

function analyzeAnswersByRule_(input, site, valid) {
  return {
    results: valid.map(function (a, i) {
      const names = extractListedNames_(a.text, input.industry);
      const mentioned = textMentions_(a.text, input.name, site.host);
      let pos = 0;
      names.forEach(function (n, k) { if (!pos && textMentions_(n, input.name, '')) pos = k + 1; });
      let knowledge = 'unknown';
      if (mentioned && !UNKNOWN_PHRASES.test(a.text)) {
        const related = (input.area && a.text.indexOf(input.area.replace(/[都道府県市区町村]$/, '')) >= 0) ||
          a.text.indexOf(input.industry) >= 0;
        knowledge = related ? 'accurate' : 'partial';
      }
      const urls = (a.text.match(/https?:\/\/[^\s)\]」』>"']+/g) || []);
      return {
        index: i,
        target_mentioned: mentioned,
        target_position: pos,
        target_knowledge: knowledge,
        sentiment: mentioned ? 'neutral' : 'none',
        competitors: names.map(function (n) {
          const u = urls.filter(function (x) { return x.indexOf(n) >= 0; })[0] || '';
          return { name: n, url: u };
        })
      };
    })
  };
}

/** 箇条書き・番号付き・太字から会社名/店名らしきものを抜き出す。 */
function extractListedNames_(text, industry) {
  const out = [];
  function push(n) {
    n = String(n || '').replace(/^[「『【\[]|[」』】\]]$/g, '').trim();
    if (n.length < 2 || n.length > 30 || GENERIC_WORDS.test(n) || /^https?:/.test(n)) return;
    if (out.indexOf(n) < 0) out.push(n);
  }
  // 番号付き・見出しの項目は会社名として扱い、ただの箇条書きは「会社名らしい」ものだけ拾う
  const bizLike = new RegExp((industry ? industry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '|' : '') +
    '株式会社|有限会社|合同会社|会社|店|院|所|社|堂|屋|館|建設|工務店|ホーム|ハウス|住宅|クリニック|事務所|サロン|スタジオ|センター|[ァ-ヶー]{4,}|[A-Za-z]{3,}');
  String(text).split(/\r?\n/).forEach(function (line) {
    const m = line.match(/^\s*(?:(\d+[.)．、]|#{1,4})|[-*・●■◆▶])\s*(?:\*\*)?([^*：:（(|｜\-–—、。]{2,40})/);
    if (m && (m[1] || bizLike.test(m[2]))) push(m[2].trim());
  });
  const re = /\*\*([^*\n]{2,30})\*\*/g;
  let b;
  while ((b = re.exec(text)) !== null) push(b[1].replace(/[：:]$/, ''));
  return out.slice(0, 15);
}
