/**
 * AIOスコア（LIB独自基準・100点満点）と、優先順位つきの改善施策。
 *
 *   AI認知（40点）       … 実際にAIが推薦・認知・引用しているか
 *   HP構造（35点）       … AIがHPを読み取り・理解しやすいか
 *   情報の一貫性（25点） … 会社情報・SNS・Googleマップが揃って紐付いているか
 *
 * 配点・施策文はここを書き換えればLIBの基準として調整できます。
 * effort: 簡単（数時間〜1日）/ 中（数日〜2週間）/ 重（1ヶ月〜継続）
 */
const CHECK_DEFS = [
  // ---- AI認知（40） ----
  { id: 'aiRecommend', category: 'AI認知', label: 'AIのおすすめに名前が挙がるか', max: 20, effort: '重',
    fix: '「エリア×業種」で選ばれる理由（強み・実績・料金・対応範囲）をHPに明文化し、口コミ・紹介記事・ポータル掲載など第三者サイトでの言及を増やす。' },
  { id: 'aiBrand', category: 'AI認知', label: '会社名で聞いたとき正しく説明されるか', max: 10, effort: '中',
    fix: '会社概要（正式名称・所在地・事業内容・代表者・設立年）をHPにテキストで明記し、Googleビジネスプロフィール・SNSのプロフィールと表記を統一する。' },
  { id: 'aiCited', category: 'AI認知', label: 'AIの回答で自社HPが情報源に使われるか', max: 10, effort: '中',
    fix: 'よくある質問・料金・事例など、AIがそのまま引用しやすい「質問→答え」形式のページを作る。' },

  // ---- HP構造（35） ----
  { id: 'robots', category: 'HP構造', label: 'AIクローラーをブロックしていない', max: 6, effort: '簡単',
    fix: 'robots.txt で OAI-SearchBot / PerplexityBot / Claude-SearchBot などAI検索用クローラーを許可する。' },
  { id: 'schemaOrg', category: 'HP構造', label: '会社・店舗の構造化データ（JSON-LD）', max: 6, effort: '中',
    fix: 'Organization または LocalBusiness の構造化データ（名称・住所・電話・営業時間・URL・sameAs）をトップページに追加する。' },
  { id: 'faq', category: 'HP構造', label: 'FAQ（よくある質問）', max: 4, effort: '中',
    fix: 'お客様から実際によく聞かれる質問10〜20個をFAQページにまとめ、FAQPage の構造化データを付ける。' },
  { id: 'content', category: 'HP構造', label: 'HTML上で読める本文量', max: 4, effort: '重',
    fix: '画像に埋め込んだ文字をテキスト化し、サービス内容・強み・対象エリアを本文で具体的に書く。' },
  { id: 'sitemap', category: 'HP構造', label: 'サイトマップ', max: 3, effort: '簡単',
    fix: 'sitemap.xml を用意し robots.txt に記載、Google Search Console に登録する。' },
  { id: 'title', category: 'HP構造', label: 'ページタイトル', max: 3, effort: '簡単',
    fix: 'タイトルを「会社名｜エリア＋業種＋強み」の形で30〜40文字程度にする。' },
  { id: 'description', category: 'HP構造', label: 'meta description（説明文）', max: 3, effort: '簡単',
    fix: '誰に・何を・どこで提供しているかが分かる説明文を80〜120文字で設定する。' },
  { id: 'llms', category: 'HP構造', label: 'llms.txt', max: 2, effort: '簡単',
    fix: 'サイトの概要と主要ページを箇条書きにした /llms.txt を設置する（効果は発展途上の取り組みのため優先度は低め）。' },
  { id: 'h1', category: 'HP構造', label: 'h1見出し', max: 2, effort: '簡単',
    fix: 'ページの主題（エリア＋業種＋会社名）を表すh1見出しを1つだけ設定する。' },
  { id: 'https', category: 'HP構造', label: 'HTTPS（SSL）', max: 1, effort: '簡単',
    fix: 'SSL証明書を設定し、http から https へ転送する。' },
  { id: 'ogp', category: 'HP構造', label: 'OGP（SNSシェア情報）', max: 1, effort: '簡単',
    fix: 'og:title / og:description / og:image を設定する。' },

  // ---- 情報の一貫性・信頼性（25） ----
  { id: 'phone', category: '情報の一貫性', label: '電話番号の記載', max: 4, effort: '簡単',
    fix: 'フッター等に電話番号をテキストで記載し、Googleビジネスプロフィールと同じ表記にする。' },
  { id: 'address', category: '情報の一貫性', label: '住所の記載', max: 4, effort: '簡単',
    fix: 'フッター等に住所を都道府県からテキストで記載し、Googleビジネスプロフィールと同じ表記にする。' },
  { id: 'about', category: '情報の一貫性', label: '会社概要・店舗情報ページ', max: 4, effort: '簡単',
    fix: '会社概要（または店舗情報・医院案内）ページを作り、全ページから辿れるようにする。' },
  { id: 'sns', category: '情報の一貫性', label: 'SNSとの相互リンク', max: 4, effort: '簡単',
    fix: '運用中のSNS（Instagram・X・YouTube・LINE等）へのリンクをHPに設置し、SNS側のプロフィールにもHPのURLを載せる。' },
  { id: 'sameAs', category: '情報の一貫性', label: '構造化データでSNS・マップと紐付け（sameAs）', max: 3, effort: '簡単',
    fix: '構造化データの sameAs に、SNS・Googleマップ・ポータルサイトのURLを列挙し「同じ会社」だとAIに伝える。' },
  { id: 'map', category: '情報の一貫性', label: 'Googleマップ（ビジネスプロフィール）との連携', max: 3, effort: '簡単',
    fix: 'アクセス欄にGoogleマップを埋め込み、Googleビジネスプロフィールを最新の情報に整える。' },
  { id: 'fresh', category: '情報の一貫性', label: '更新される情報（お知らせ・事例・ブログ）', max: 3, effort: '中',
    fix: '施工事例・お客様の声・コラムなどを月2回以上更新し、「今も活動している会社」だと伝わるようにする。' }
];

const STATUS_MARK = { pass: '○', partial: '△', fail: '×', na: '−' };

/** 判定結果に点数を付ける。 */
function points_(status, max) {
  if (status === 'pass') return max;
  if (status === 'partial') return Math.round(max / 2);
  return 0;
}

/** AI認知の3項目を判定する。 */
function judgeAi_(analysis) {
  const v = analysis.valid;
  const out = {};
  const rec = v.filter(function (a) { return a.qtype === 'recommend'; });
  const brand = v.filter(function (a) { return a.qtype === 'brand'; });

  if (!rec.length) {
    out.aiRecommend = { status: 'na', detail: '推薦系の回答を取得できませんでした', ratio: 0 };
  } else {
    const hit = rec.filter(function (a) { return a.mentioned; });
    const pos = hit.filter(function (a) { return a.position > 0; }).map(function (a) { return a.position; });
    const ratio = hit.length / rec.length;
    out.aiRecommend = {
      status: ratio >= 0.75 ? 'pass' : ratio > 0 ? 'partial' : 'fail', ratio: ratio,
      detail: '推薦系の質問 ' + rec.length + '回中 ' + hit.length + '回で名前が挙がった' +
        (pos.length ? '（平均 ' + (pos.reduce(function (s, x) { return s + x; }, 0) / pos.length).toFixed(1) + '番目）' : '')
    };
  }

  if (!brand.length) {
    out.aiBrand = { status: 'na', detail: '指名系の回答を取得できませんでした', ratio: 0 };
  } else {
    const score = brand.reduce(function (s, a) {
      return s + (a.knowledge === 'accurate' ? 1 : a.knowledge === 'partial' ? 0.5 : 0);
    }, 0) / brand.length;
    const wrong = brand.filter(function (a) { return a.knowledge === 'wrong'; }).length;
    out.aiBrand = {
      status: score >= 0.75 ? 'pass' : score > 0 ? 'partial' : 'fail', ratio: score,
      detail: '会社名での質問 ' + brand.length + '回：正確 ' + brand.filter(function (a) { return a.knowledge === 'accurate'; }).length +
        ' / 一部 ' + brand.filter(function (a) { return a.knowledge === 'partial'; }).length +
        ' / 誤り ' + wrong + ' / 知らない ' + brand.filter(function (a) { return a.knowledge === 'unknown'; }).length
    };
  }

  if (!v.length) {
    out.aiCited = { status: 'na', detail: 'AIの回答を取得できませんでした', ratio: 0 };
  } else {
    const cited = v.filter(function (a) { return a.cited; }).length;
    const ratio = Math.min(1, (cited / v.length) / 0.5); // 半分の回答で引用されれば満点
    out.aiCited = {
      status: ratio >= 1 ? 'pass' : cited ? 'partial' : 'fail', ratio: ratio,
      detail: '全 ' + v.length + '回答中 ' + cited + '回で自社HPが情報源として使われた'
    };
  }
  return out;
}

/**
 * サイト判定とAI判定を合わせて採点する。
 * @return {{total:number, byCategory:Object, items:Array}}
 */
function scoreAll_(site, analysis) {
  const ai = judgeAi_(analysis);
  const items = CHECK_DEFS.map(function (d) {
    let st, pts;
    if (d.category === 'AI認知') {
      st = ai[d.id];
      pts = st.status === 'na' ? 0 : Math.round(d.max * st.ratio);
    } else {
      st = site.checks[d.id] || { status: 'fail', detail: '判定できませんでした' };
      pts = points_(st.status, d.max);
    }
    return Object.assign({}, d, { status: st.status, detail: st.detail, points: pts });
  });

  const byCategory = {};
  items.forEach(function (it) {
    if (!byCategory[it.category]) byCategory[it.category] = { points: 0, max: 0 };
    byCategory[it.category].points += it.points;
    byCategory[it.category].max += it.max;
  });
  // AIの回答が1件も無いとき（APIキーなし・貼り付けなし）は AI認知を「未計測」とし、60点満点で評価
  const aiMeasured = analysis.valid.length > 0;
  const scored = aiMeasured ? items : items.filter(function (it) { return it.category !== 'AI認知'; });
  if (!aiMeasured) delete byCategory['AI認知'];
  const total = scored.reduce(function (s, it) { return s + it.points; }, 0);
  const max = scored.reduce(function (s, it) { return s + it.max; }, 0);
  return {
    total: total, max: max, aiMeasured: aiMeasured, label: total + ' / ' + max + (aiMeasured ? '' : '（AI認知は未計測）'),
    byCategory: byCategory, items: scored,
    rank: aiMeasured ? rankOf_(Math.round(total / max * 100))
      : rankOf_(Math.round(total / max * 100)).charAt(0) + '（HP・情報面の評価。AIでの見え方は未計測）'
  };
}

function rankOf_(total) {
  if (total >= 80) return 'A（AI検索で選ばれやすい状態）';
  if (total >= 60) return 'B（基礎はできている。差別化が課題）';
  if (total >= 40) return 'C（AIに十分伝わっていない）';
  return 'D（AI検索ではほぼ見つからない状態）';
}

/** HP構造＋情報の一貫性だけの点数（競合とのサイト比較用、60点満点）。 */
function siteOnlyScore_(site) {
  return CHECK_DEFS.filter(function (d) { return d.category !== 'AI認知'; })
    .reduce(function (s, d) { return s + points_((site.checks[d.id] || {}).status, d.max); }, 0);
}

/**
 * 改善施策の優先順位：失っている点数 × やりやすさ で並べる。
 * competitorGaps に含まれる項目（競合はできていて自社はできていない）は優先度を上げる。
 */
function prioritizeActions_(score, competitorGaps) {
  const effortWeight = { '簡単': 3, '中': 2, '重': 1.2 };
  const gapIds = (competitorGaps || []).map(function (g) { return g.id; });
  return score.items
    .filter(function (it) { return it.points < it.max; })
    .map(function (it) {
      const lost = it.max - it.points;
      const priority = lost * effortWeight[it.effort] * (gapIds.indexOf(it.id) >= 0 ? 1.3 : 1);
      return Object.assign({}, it, { lost: lost, priority: priority, behindCompetitor: gapIds.indexOf(it.id) >= 0 });
    })
    .sort(function (a, b) { return b.priority - a.priority; });
}

// ---------------- 競合比較 ----------------

/**
 * 競合サイトを診断する。入力された競合URLを優先し、足りなければAIの回答に多く出た競合を使う。
 * @return {Array<{name, url, aiCount, site, siteScore, error}>}
 */
function auditCompetitors_(input, analysis, targetSite) {
  const list = [];
  const seenHosts = [targetSite.host];

  input.competitorUrls.forEach(function (u) {
    const h = getHost_(u);
    if (h && seenHosts.indexOf(h) < 0) { seenHosts.push(h); list.push({ name: '', url: u }); }
  });
  analysis.competitorRanking.forEach(function (c) {
    const h = getHost_(c.url);
    if (list.length < AIO.MAX_COMPETITORS && c.url && h && seenHosts.indexOf(h) < 0) {
      seenHosts.push(h);
      list.push({ name: c.name, url: c.url });
    }
  });

  return list.slice(0, AIO.MAX_COMPETITORS).map(function (c) {
    const out = { name: c.name, url: c.url, aiCount: 0, site: null, siteScore: null, error: '' };
    try {
      out.site = auditSite_(c.url);
      out.siteScore = siteOnlyScore_(out.site);
      if (!out.name) out.name = out.site.siteName;
    } catch (e) {
      out.error = e.message;
      if (!out.name) out.name = getHost_(c.url);
    }
    const host = getHost_(c.url);
    out.aiCount = analysis.valid.filter(function (a) {
      return textMentions_(a.text, out.name, host) || sourcesInclude_(a.sources, host);
    }).length;
    return out;
  });
}

/** 競合の誰かができていて、自社ができていない項目。 */
function competitorGaps_(targetSite, competitors) {
  const ok = competitors.filter(function (c) { return c.site; });
  return CHECK_DEFS.filter(function (d) { return d.category !== 'AI認知'; })
    .map(function (d) {
      const mine = (targetSite.checks[d.id] || {}).status;
      const better = ok.filter(function (c) {
        return points_((c.site.checks[d.id] || {}).status, d.max) > points_(mine, d.max);
      }).map(function (c) { return c.name; });
      return { id: d.id, label: d.label, mine: mine, better: better };
    })
    .filter(function (g) { return g.better.length; });
}
