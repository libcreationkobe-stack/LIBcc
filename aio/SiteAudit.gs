/**
 * HPの構造・情報チェック（AIに読み取られやすいか / 情報が揃っているか）。
 * トップページ・robots.txt・llms.txt・sitemap.xml を取得して判定します。
 *
 * 返り値の checks は Scoring.gs の配点表（CHECK_DEFS）の id と対応します。
 */

/** AIの検索用クローラー（ブロックするとAI検索に出にくくなる） */
const AI_SEARCH_BOTS = ['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Claude-SearchBot', 'Claude-User'];
/** AIの学習用クローラー（ブロックは方針次第。検索表示への影響は限定的） */
const AI_TRAINING_BOTS = ['GPTBot', 'Google-Extended', 'ClaudeBot', 'CCBot', 'Applebot-Extended'];

const PREFECTURES = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県',
  '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県',
  '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県', '鳥取県',
  '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県',
  '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'];

const UA = 'Mozilla/5.0 (compatible; LIB-AIO-Checker/1.0)';

/**
 * サイトを診断する。
 * @param {string} url
 * @return {{url:string, finalUrl:string, origin:string, host:string, siteName:string,
 *           title:string, description:string, textSample:string, checks:Object}}
 */
function auditSite_(url) {
  url = normalizeUrl_(url);
  const page = fetchFollow_(url);
  if (page.code !== 200) {
    throw new Error('HPを取得できませんでした (HTTP ' + page.code + '): ' + url);
  }
  const origin = getOrigin_(page.finalUrl);

  // robots.txt / llms.txt / sitemap.xml はまとめて並列取得
  const extra = fetchAllSafe_([origin + '/robots.txt', origin + '/llms.txt', origin + '/sitemap.xml']);
  const robotsTxt = extra[0].code === 200 && !looksLikeHtml_(extra[0].text) ? extra[0].text : '';
  const llmsOk = extra[1].code === 200 && !looksLikeHtml_(extra[1].text) && extra[1].text.trim().length > 20;
  const sitemapOk = /Sitemap:\s*\S+/i.test(robotsTxt) ||
    (extra[2].code === 200 && /<(urlset|sitemapindex)/i.test(extra[2].text));

  return analyzeHtml_(page.html, {
    url: url,
    finalUrl: page.finalUrl,
    origin: origin,
    robotsTxt: robotsTxt,
    llmsOk: llmsOk,
    sitemapOk: sitemapOk
  });
}

/** HTMLと付帯情報から各チェックを判定する（通信なし。テストしやすいよう分離）。 */
function analyzeHtml_(html, ctx) {
  const lower = html.toLowerCase();
  const title = decodeEntities_(matchFirst_(html, /<title[^>]*>([\s\S]*?)<\/title>/i)).trim();
  const description = decodeEntities_(getMeta_(html, 'description')).trim();
  const ogSiteName = decodeEntities_(getMeta_(html, 'og:site_name')).trim();
  const text = visibleText_(html);
  const links = extractLinks_(html);
  const ld = parseJsonLd_(html);
  const checks = {};

  // ---- HP構造（AIが読み取りやすいか） ----
  const robots = analyzeRobots_(ctx.robotsTxt);
  if (robots.allBlocked || robots.searchBlocked.length) {
    checks.robots = r_('fail', 'AI検索のクローラーをブロックしています: ' +
      (robots.allBlocked ? '全クローラー(User-agent: *)' : robots.searchBlocked.join(', ')));
  } else if (robots.trainingBlocked.length) {
    checks.robots = r_('partial', '学習用AIクローラーのみブロック: ' + robots.trainingBlocked.join(', ') +
      '（AI検索への影響は限定的ですが、方針の確認を推奨）');
  } else {
    checks.robots = r_('pass', ctx.robotsTxt ? 'AIクローラーのブロックなし' : 'robots.txtなし（ブロックなし）');
  }

  checks.llms = ctx.llmsOk ? r_('pass', '/llms.txt あり') : r_('fail', '/llms.txt なし');
  checks.sitemap = ctx.sitemapOk ? r_('pass', 'サイトマップあり') : r_('fail', 'サイトマップが見つかりません');
  checks.https = /^https:/i.test(ctx.finalUrl) ? r_('pass', 'HTTPS対応') : r_('fail', 'HTTPのまま（非SSL）');

  if (!title) checks.title = r_('fail', 'titleタグがありません');
  else if (title.length < 8 || title.length > 60) checks.title = r_('partial', 'タイトルの長さが不適切（' + title.length + '文字）: ' + title);
  else checks.title = r_('pass', title);

  if (!description) checks.description = r_('fail', 'meta descriptionがありません');
  else if (description.length < 40 || description.length > 200) checks.description = r_('partial', '説明文の長さが不適切（' + description.length + '文字）');
  else checks.description = r_('pass', description.slice(0, 80) + (description.length > 80 ? '…' : ''));

  const h1Count = (html.match(/<h1[\s>]/gi) || []).length;
  checks.h1 = h1Count === 1 ? r_('pass', 'h1が1つ') :
    h1Count === 0 ? r_('fail', 'h1見出しがありません') : r_('partial', 'h1が' + h1Count + '個（1つが理想）');

  const orgTypes = ld.types.filter(isOrgType_);
  if (orgTypes.length) {
    const hasDetail = ld.hasAddress && ld.hasTelephone;
    checks.schemaOrg = hasDetail ? r_('pass', '構造化データあり: ' + uniq_(orgTypes).join(', '))
      : r_('partial', '構造化データ(' + uniq_(orgTypes).join(', ') + ')はあるが住所/電話番号が未記載');
  } else {
    checks.schemaOrg = r_('fail', ld.types.length ? '会社・店舗の構造化データなし（あるのは: ' + uniq_(ld.types).join(', ') + '）'
      : '構造化データ(JSON-LD)なし');
  }

  const faqLink = links.some(function (l) { return /faq|よくある|ご質問|q&a|q＆a/i.test(l.href + ' ' + l.text); });
  if (ld.types.indexOf('FAQPage') >= 0) checks.faq = r_('pass', 'FAQの構造化データあり');
  else if (faqLink || /よくある(ご)?質問|faq|q&a/i.test(text)) checks.faq = r_('partial', 'FAQはあるが構造化データ(FAQPage)なし');
  else checks.faq = r_('fail', 'FAQ（よくある質問）が見当たりません');

  const len = text.length;
  checks.content = len >= 1500 ? r_('pass', 'トップページの本文 約' + len + '文字')
    : len >= 500 ? r_('partial', 'トップページの本文が少なめ（約' + len + '文字）')
    : r_('fail', 'HTML上の本文がほぼない（約' + len + '文字）。画像のみ/JavaScript描画の可能性');

  const ogOk = getMeta_(html, 'og:title') && getMeta_(html, 'og:description') && getMeta_(html, 'og:image');
  checks.ogp = ogOk ? r_('pass', 'OGP設定あり') : r_('fail', 'OGP（SNSシェア用情報）が不足');

  // ---- 情報の一貫性・信頼性 ----
  const phone = matchFirst_(text, /(0\d{1,4}[-‐－ー−\s]?\d{1,4}[-‐－ー−\s]?\d{3,4})/) ||
    (links.filter(function (l) { return /^tel:/i.test(l.href); })[0] || {}).href || '';
  checks.phone = phone ? r_('pass', '電話番号: ' + phone.replace(/^tel:/i, '')) : r_('fail', 'トップページに電話番号の記載なし');

  const pref = PREFECTURES.filter(function (p) { return text.indexOf(p) >= 0; })[0];
  const addrMatch = pref ? matchFirst_(text, new RegExp('(' + pref + '[^\\s　]{2,30}?[市区町村郡][^\\s　]{0,20})')) : '';
  checks.address = addrMatch ? r_('pass', '住所: ' + addrMatch) :
    pref ? r_('partial', '都道府県名はあるが住所が読み取れません') : r_('fail', 'トップページに住所の記載なし');

  const aboutLink = links.filter(function (l) {
    if (/linkedin\.com|facebook\.com|instagram\.com|twitter\.com|x\.com\/|youtube\.com|wantedly\.com|indeed\.com/i.test(l.href)) return false;
    return /会社概要|会社案内|企業情報|事業所|店舗情報|医院案内|院長|代表|プロフィール|about|company|profile|access|アクセス/i.test(l.text + ' ' + l.href);
  })[0];
  checks.about = aboutLink ? r_('pass', '会社/店舗情報ページへのリンクあり: ' + (aboutLink.text || aboutLink.href).slice(0, 40))
    : r_('fail', '会社概要・店舗情報ページへのリンクが見当たりません');

  const snsNames = [];
  [['instagram.com', 'Instagram'], ['x.com/', 'X'], ['twitter.com', 'X'], ['facebook.com', 'Facebook'],
    ['youtube.com', 'YouTube'], ['tiktok.com', 'TikTok'], ['line.me', 'LINE'], ['note.com', 'note']]
    .forEach(function (s) {
      if (links.some(function (l) { return l.href.toLowerCase().indexOf(s[0]) >= 0; }) && snsNames.indexOf(s[1]) < 0) snsNames.push(s[1]);
    });
  checks.sns = snsNames.length >= 2 ? r_('pass', 'SNSリンク: ' + snsNames.join(', '))
    : snsNames.length === 1 ? r_('partial', 'SNSリンク1つ: ' + snsNames[0]) : r_('fail', 'SNSへのリンクなし');

  checks.sameAs = ld.sameAs.length ? r_('pass', '構造化データのsameAsでSNS等と紐付け済み（' + ld.sameAs.length + '件）')
    : r_('fail', '構造化データでSNS・Googleマップ等と紐付けていない（sameAsなし）');

  const mapOk = /google\.[a-z.]+\/maps|maps\.google\.|maps\.app\.goo\.gl|goo\.gl\/maps/i.test(lower);
  checks.map = mapOk ? r_('pass', 'Googleマップの埋め込み/リンクあり') : r_('fail', 'Googleマップ（ビジネスプロフィール）へのリンクなし');

  const newsLink = links.some(function (l) { return /お知らせ|ニュース|新着|ブログ|コラム|事例|実績|news|blog|column|works|case/i.test(l.text + ' ' + l.href); });
  checks.fresh = newsLink ? r_('pass', 'お知らせ/ブログ/事例ページあり') : r_('fail', '更新される情報（お知らせ・ブログ・事例）が見当たりません');

  return {
    url: ctx.url,
    finalUrl: ctx.finalUrl,
    origin: ctx.origin,
    host: getHost_(ctx.finalUrl),
    siteName: ogSiteName || title.split(/\s*[|｜\-–—:：]\s*/)[0] || getHost_(ctx.finalUrl),
    title: title,
    description: description,
    textSample: text.slice(0, 1500),
    checks: checks
  };
}

// ---------------- robots.txt ----------------

/** robots.txt を解析し、AIクローラーが "/" を拒否されているか判定。 */
function analyzeRobots_(txt) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  (txt || '').split(/\r?\n/).forEach(function (raw) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) return;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else if ((key === 'disallow' || key === 'allow') && cur) {
      cur.rules.push({ type: key, path: val });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  });

  function blocksRoot(group) {
    if (!group) return false;
    const dis = group.rules.some(function (r) { return r.type === 'disallow' && r.path === '/'; });
    const allowRoot = group.rules.some(function (r) { return r.type === 'allow' && (r.path === '/' || r.path === '/*'); });
    return dis && !allowRoot;
  }
  function groupFor(bot) {
    const b = bot.toLowerCase();
    return groups.filter(function (g) { return g.agents.indexOf(b) >= 0; })[0] ||
      groups.filter(function (g) { return g.agents.indexOf('*') >= 0; })[0];
  }

  const star = groups.filter(function (g) { return g.agents.indexOf('*') >= 0; })[0];
  return {
    allBlocked: blocksRoot(star) && AI_SEARCH_BOTS.every(function (b) { return blocksRoot(groupFor(b)); }),
    searchBlocked: AI_SEARCH_BOTS.filter(function (b) { return blocksRoot(groupFor(b)); }),
    trainingBlocked: AI_TRAINING_BOTS.filter(function (b) { return blocksRoot(groupFor(b)); })
  };
}

// ---------------- HTML helpers ----------------

function parseJsonLd_(html) {
  const out = { types: [], sameAs: [], hasAddress: false, hasTelephone: false };
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    let data;
    try { data = JSON.parse(m[1].trim()); } catch (e) { continue; }
    walkLd_(data, out);
  }
  return out;
}

function walkLd_(node, out) {
  if (Array.isArray(node)) { node.forEach(function (n) { walkLd_(n, out); }); return; }
  if (!node || typeof node !== 'object') return;
  const t = node['@type'];
  if (t) (Array.isArray(t) ? t : [t]).forEach(function (x) { out.types.push(String(x)); });
  if (node.sameAs) out.sameAs = out.sameAs.concat(Array.isArray(node.sameAs) ? node.sameAs : [node.sameAs]);
  if (node.address) out.hasAddress = true;
  if (node.telephone) out.hasTelephone = true;
  Object.keys(node).forEach(function (k) {
    if (k !== '@type' && typeof node[k] === 'object') walkLd_(node[k], out);
  });
}

function isOrgType_(t) {
  return /Organization|Corporation|LocalBusiness|Store|Shop|Restaurant|Cafe|Bakery|Bar|Clinic|Dentist|Physician|Hospital|MedicalBusiness|Pharmacy|Salon|Spa|Agent|Attorney|Notary|LegalService|AccountingService|FinancialService|ProfessionalService|Contractor|Plumber|Electrician|RoofingContractor|HomeAndConstructionBusiness|AutoRepair|AutomotiveBusiness|Hotel|LodgingBusiness|School|EducationalOrganization|FitnessCenter|SportsActivityLocation|ChildCare|EmploymentAgency|TravelAgency|InsuranceAgency/i.test(t);
}

function visibleText_(html) {
  return decodeEntities_(html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractLinks_(html) {
  const links = [];
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    links.push({ href: m[1], text: visibleText_(m[2]).slice(0, 60) });
  }
  return links;
}

function getMeta_(html, name) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return matchFirst_(html, new RegExp('<meta[^>]+(?:name|property)=["\']' + esc + '["\'][^>]*content=["\']([^"\']*)["\']', 'i')) ||
    matchFirst_(html, new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:name|property)=["\']' + esc + '["\']', 'i'));
}

function decodeEntities_(s) {
  return (s || '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); })
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); });
}

function matchFirst_(s, re) {
  const m = (s || '').match(re);
  return m ? m[1] : '';
}

function looksLikeHtml_(s) {
  return /<(!doctype|html|head|body)[\s>]/i.test((s || '').slice(0, 500));
}

function r_(status, detail) { return { status: status, detail: detail }; }

function uniq_(arr) { return arr.filter(function (x, i) { return arr.indexOf(x) === i; }); }

// ---------------- URL / fetch helpers ----------------

function normalizeUrl_(url) {
  url = String(url || '').trim();
  if (!url) throw new Error('HPのURLが空です。');
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  return url;
}

function getOrigin_(url) { return matchFirst_(url, /^(https?:\/\/[^\/?#]+)/i); }

function getHost_(url) {
  return matchFirst_(String(url || ''), /^(?:https?:\/\/)?([^\/?#:]+)/i).toLowerCase().replace(/^www\./, '');
}

function resolveUrl_(base, loc) {
  if (/^https?:\/\//i.test(loc)) return loc;
  if (/^\/\//.test(loc)) return base.split(':')[0] + ':' + loc;
  if (/^\//.test(loc)) return getOrigin_(base) + loc;
  return base.replace(/[^\/]*$/, '') + loc;
}

/** リダイレクトを手動で追い、最終URLとHTMLを返す。 */
function fetchFollow_(url) {
  let current = url;
  for (let i = 0; i < 6; i++) {
    const res = UrlFetchApp.fetch(current, {
      followRedirects: false, muteHttpExceptions: true, headers: { 'User-Agent': UA }
    });
    const code = res.getResponseCode();
    if (code >= 300 && code < 400) {
      const loc = headerOf_(res, 'location');
      if (!loc) return { code: code, finalUrl: current, html: '' };
      current = resolveUrl_(current, loc);
      continue;
    }
    return { code: code, finalUrl: current, html: code === 200 ? decodeBody_(res) : '' };
  }
  throw new Error('リダイレクトが多すぎます: ' + url);
}

/** 複数URLを並列取得（失敗しても例外にせず code:0 を返す）。 */
function fetchAllSafe_(urls) {
  const reqs = urls.map(function (u) {
    return { url: u, muteHttpExceptions: true, headers: { 'User-Agent': UA } };
  });
  let responses;
  try {
    responses = UrlFetchApp.fetchAll(reqs);
  } catch (e) {
    responses = reqs.map(function (r) {
      try { return UrlFetchApp.fetch(r.url, r); } catch (e2) { return null; }
    });
  }
  return responses.map(function (res) {
    if (!res) return { code: 0, text: '' };
    const code = res.getResponseCode();
    return { code: code, text: code === 200 ? decodeBody_(res) : '' };
  });
}

function headerOf_(res, name) {
  const h = res.getHeaders();
  const key = Object.keys(h).filter(function (k) { return k.toLowerCase() === name; })[0];
  return key ? String(h[key]) : '';
}

/** 文字コードを判定してテキスト化（Shift_JIS / EUC-JP のサイトにも対応）。 */
function decodeBody_(res) {
  const ct = headerOf_(res, 'content-type');
  let cs = matchFirst_(ct, /charset=["']?([\w-]+)/i);
  if (cs) {
    try { return res.getContentText(normalizeCharset_(cs)); } catch (e) { /* fallthrough */ }
  }
  const t = res.getContentText('UTF-8');
  cs = matchFirst_(t.slice(0, 4000), /<meta[^>]+charset=["']?([\w-]+)/i);
  if (cs && !/utf-?8/i.test(cs)) {
    try { return res.getContentText(normalizeCharset_(cs)); } catch (e) { /* fallthrough */ }
  }
  return t;
}

function normalizeCharset_(cs) {
  if (/shift[_-]?jis|sjis|x-sjis|windows-31j|cp932/i.test(cs)) return 'Shift_JIS';
  if (/euc-?jp/i.test(cs)) return 'EUC-JP';
  return cs;
}
