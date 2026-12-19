const ytSearch = require('yt-search');

const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_CACHE_ENTRIES = 400;
const SEARCH_TIMEOUT_MS = 9000;
const lecturesCache = new Map();

// Boilerplate exam/syllabus words that hurt YouTube search and token scoring
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'are', 'was', 'were',
  'about', 'over', 'under', 'all', 'its', 'via', 'per', 'etc', 'part', 'unit',
  'chapter', 'topic', 'topics', 'list', 'paper', 'prelims', 'mains', 'mark', 'marks',
  'qualifying', 'general', 'studies', 'class', 'classes', 'lecture', 'lectures',
  'video', 'videos', 'full', 'complete', 'course', 'hindi', 'english', 'medium',
  'exam', 'exams', 'important', 'notes', 'pdf', 'syllabus', 'overview', 'basics',
  'basic', 'introduction', 'intro', 'special', 'edition', 'series', 'new', 'latest',
  'by', 'in', 'on', 'of', 'to', 'at', 'as', 'or', 'an', 'is', 'be', 'gs',
  // Hindi stop/boilerplate words
  'एवं', 'और', 'तथा', 'का', 'की', 'के', 'को', 'में', 'से', 'पर', 'व', 'या', 'ने',
  'है', 'हैं', 'था', 'थे', 'थी', 'एक', 'यह', 'वह', 'इस', 'उस', 'कि', 'जो', 'भी',
  'विषय', 'सूची', 'अध्याय', 'भाग', 'प्रमुख', 'परिचय', 'महत्वपूर्ण', 'कक्षा', 'संपूर्ण',
  'सामान्य', 'ज्ञान', 'अध्ययन', 'प्रारंभिक', 'मुख्य', 'परीक्षा', 'प्रश्न', 'पत्र', 'अंक',
  'अर्हक', 'विशेष', 'एवम', 'आदि', 'केवल', 'द्वारा', 'लिए'
]);

// Known non-educational spam / entertainment patterns
const NOISE_TITLE_RE = /\b(dj|remix|whatsapp\s*status|status\s*video|reels?|#shorts?|shorts|tiktok|trailer|teaser|unboxing|prank|comedy|roast|reaction|full\s*movie|official\s*video|music\s*video|audio\s*song|video\s*song|song|geet|bhajan|dance\s*pratiyogita|dance\s*competition|stage\s*show|vlogs?|wedding|birthday|news\s*bulletin|breaking\s*news|live\s*news)\b/i;

// Educational intent signals
const EDU_TITLE_RE = /\b(lecture|lec|class|classes|course|complete|full|one\s*shot|oneshot|revision|marathon|concept|explained|explanation|notes|syllabus|tutorial|mcq|mcqs|pyq|pyqs|important\s*questions|practice\s*set|topic\s*wise|part\s*[-–]?\s*\d+|demo\s*class|live\s*class)\b|व्याख्यान|कक्षा|संपूर्ण|रिवीजन|अभ्यास|महत्वपूर्ण|मैराथन|विश्लेषण|अध्ययन|संक्षिप्त|सिद्धांत|परिभाषा|प्रश्नोत्तरी|वस्तुनिष्ठ/i;

const EDU_AUTHOR_RE = /\b(academy|classes|tutorials?|ias|psc|vyapam|study|education|edu|sir|ma'?am|mam|guru|learning|wallah|pathshala|institute|coaching|centre|center|hub|prep|point|zone|mantra|unacademy|drishti|pw|adda\d*|testbook|kautilya|utkarsh|sarthi|umang|yuva|sadhy\w*|competition|mission|vision|target|success|achievers|career|exam|gyan|shiksha|vigyan|vidya|mentor|scholar|school|college|university)\b|अकादमी|क्लासेस|एजुकेशन|स्टडी|पाठशाला|शिक्षा|गुरु|सर|मैम|कोचिंग/i;

const CG_DETECT_RE = /\b(cg|c\.g\.|chhattisgarh|chattisgarh|cgpsc|cg\s*vyapam|vyapam|cgssb|cspdcl|csptcl|cspgcl|bastar|surguja|bilaspur|raipur|durg|mahanadi|sheonath|shivnath|hasdeo|indravati|sirpur|kalachuri|nagvanshi|hareli|pola|panthi|raut|gond|baiga|halbi|chhattisgarhi)\b|छत्तीसगढ़|छत्तीसगढ़ी|बस्तर|सरगुजा|बिलासपुर|रायपुर|महानदी|शिवनाथ|हसदेव|इंद्रावती|सिरपुर|कलचुरी|नागवंशी|हरेली|पोला|पांथी|राउत|गोंड|बैगा|हल्बी/i;

const OTHER_STATE_RE = /\b(uppsc|uppcs|up\s*police|up\s*tet|uptet|upsssc|bpsc|bssc|bihar|rpsc|ras|reet|rajasthan|mppsc|mpsi|mp\s*police|madhya\s*pradesh|mpsc|maharashtra|hssc|haryana|jpsc|jssc|jharkhand|ukpsc|uttarakhand|wbcs|wbpsc|west\s*bengal|kpsc|tnpsc|appsc|tspsc|gpsc|gujarat|ppsc|punjab|odisha|opsc|assam|apsc)\b/i;

const CG_VIDEO_RE = /\b(cg|c\.g\.|chhattisgarh|chattisgarh|cgpsc|cg\s*vyapam|vyapam|cgssb|cg\s*gs|cg\s*gk|cg\s*si|cg\s*police|cspdcl|hostel\s*warden|patwari|adeo|ri\b|acf)\b|छत्तीसगढ़|छत्तीसगढ़ी|सीजीपीएससी|व्यापम/i;

function normalizeText(str) {
  return String(str || '')
    .replace(/[—–|•·:;]+/g, ' ')
    .replace(/["'“”‘’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strip parenthetical exam metadata like "(200 Marks)", "(CG GK)", "(200 Marks — Qualifying)"
 * and paper prefixes like "Prelims Paper 1 —", "Mains Paper 5 — GS III:".
 */
function cleanSyllabusLabel(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw.trim();

  // Ignore pure auto-generated chapter labels like "Prelims Paper 1 — General Studies (200 Marks) Topics / विषय सूची"
  if (/topics\s*\/\s*विषय\s*सूची/i.test(s)) return '';

  // Remove parenthetical metadata tags (marks, qualifying, abbreviations)
  s = s.replace(/\([^)]*(?:marks?|qualifying|cg\s*gk|india\s*gk|general\s*science|general\s*studies|hindi|english|chhattisgarhi|सामान्य\s*ज्ञान|सामान्य\s*हिंदी|सामान्य\s*अंग्रेजी|सामान्य\s*गणित|कंप्यूटर\s*ज्ञान|सामान्य\s*मानसिक\s*योग्यता)[^)]*\)/gi, ' ');

  // Remove exam paper prefixes
  s = s.replace(/^(?:prelims|mains|pre|paper)\s*(?:paper\s*)?\d*\s*[—–\-:]\s*(?:gs\s*[ivx]+\s*[:—–\-]\s*)?/i, '');
  s = s.replace(/\b(?:topics?\s*\/\s*)?विषय\s*सूची\b/gi, ' ');
  s = s.replace(/\b\d+\s*marks?\b/gi, ' ');
  s = s.replace(/\bqualifying\b/gi, ' ');
  s = s.replace(/\bgeneral\s*studies\b/gi, ' ');

  return normalizeText(s);
}

/**
 * Split a topic name into its core label and any comma-separated examples inside parentheses.
 * e.g. "CG भूगोल — नदियां (महानदी, श्यानाथ, हसदेव)" -> { core: "CG भूगोल नदियां", extras: ["महानदी", "श्यानाथ", "हसदेव"] }
 */
function splitTopicAndExamples(raw) {
  if (!raw || typeof raw !== 'string') return { core: '', extras: [] };
  const extras = [];
  const withoutParens = raw.replace(/\(([^()]*)\)/g, (_, inner) => {
    const cleanedInner = String(inner || '').trim();
    if (cleanedInner && !/marks?|qualifying|gk|gs/i.test(cleanedInner)) {
      cleanedInner.split(/[,،/]/).forEach(part => {
        const p = normalizeText(part);
        if (p && p.length >= 2) extras.push(p);
      });
    }
    return ' ';
  });
  return {
    core: cleanSyllabusLabel(withoutParens),
    extras
  };
}

function tokenize(text) {
  const cleaned = normalizeText(text)
    .toLowerCase()
    .replace(/[()[\]{},.!?+&#*@%$]/g, ' ');
  const tokens = cleaned
    .split(/\s+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2 && !STOP_WORDS.has(t) && !/^\d+$/.test(t));
  return Array.from(new Set(tokens));
}

function isHindiText(str) {
  return /[\u0900-\u097F]/.test(String(str || ''));
}

function tokenMatchesText(token, haystackLower) {
  if (!token || !haystackLower) return false;
  if (haystackLower.includes(token)) return true;
  // Simple Hindi inflection tolerance (e.g. नदियां <-> नदी / नदियों, जनजातियां <-> जनजाति)
  if (isHindiText(token) && token.length >= 4) {
    const stem = token.slice(0, token.length - 1);
    if (stem.length >= 3 && haystackLower.includes(stem)) return true;
  }
  return false;
}

function limitWords(query, maxWords = 10) {
  const words = normalizeText(query)
    .replace(/[,+]+/g, ' ')
    .replace(/\s+&\s+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  // Deduplicate adjacent or repeated case-insensitive words while preserving order
  const seen = new Set();
  const deduped = [];
  for (const w of words) {
    const key = w.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(w);
    }
    if (deduped.length >= maxWords) break;
  }
  return deduped.join(' ');
}

function detectCgContext({ topicName, topicNameHi, subjectName, chapterName }) {
  const topicAndChapter = `${chapterName || ''} ${topicName || ''} ${topicNameHi || ''}`;
  if (CG_DETECT_RE.test(topicAndChapter)) return true;
  const sub = String(subjectName || '');
  // Only infer CG context from subjectName if it is NOT a combined multi-subject paper like "Economy + CG Geography"
  if (sub && !sub.includes('+') && CG_DETECT_RE.test(sub)) return true;
  return false;
}

function detectExamTag(examName, isCgTopic) {
  const e = String(examName || '').toLowerCase();
  if (e.includes('cgpsc')) return 'CGPSC';
  if (e.includes('vyapam')) return 'CG Vyapam';
  if (e.includes('cspdcl') || e.includes('csptcl') || e.includes('cspgcl')) return 'CG Vyapam';
  if (isCgTopic) return 'CGPSC';
  return '';
}

function buildSearchPlan({ query, topicName, topicNameHi, subjectName, chapterName, examName, subtopics }) {
  const trimmedCustom = String(query || '').trim();
  const isCgTopic = detectCgContext({ topicName, topicNameHi, subjectName, chapterName });
  const examTag = detectExamTag(examName, isCgTopic);

  if (trimmedCustom) {
    const customQueries = [limitWords(trimmedCustom, 12)];
    if (!/lecture|class|mcq|pyq|one\s*shot|revision/i.test(trimmedCustom)) {
      customQueries.push(limitWords(`${trimmedCustom} lecture class`, 12));
    }
    return {
      isCustom: true,
      isCgTopic,
      examTag,
      primaryQuery: customQueries[0],
      queries: customQueries,
      fallbackQueries: [limitWords(`${trimmedCustom} ${examTag || ''}`, 10)],
      coreTopicTokens: tokenize(trimmedCustom),
      subtopicTokens: [],
      contextTokens: tokenize(`${subjectName || ''} ${chapterName || ''}`),
      suggestions: buildSuggestions({ topicName, topicNameHi, subjectName, chapterName, examTag, isCgTopic })
    };
  }

  const hiSplit = splitTopicAndExamples(topicNameHi);
  const enSplit = splitTopicAndExamples(topicName);
  const chapterClean = cleanSyllabusLabel(chapterName);
  const subjectClean = cleanSyllabusLabel(subjectName);
  const subtopicList = Array.isArray(subtopics)
    ? subtopics.map(s => cleanSyllabusLabel(String(s || ''))).filter(Boolean).slice(0, 3)
    : [];

  const hiCore = hiSplit.core;
  const enCore = enSplit.core;
  const hiExamples = hiSplit.extras.slice(0, 2).join(' ');
  const enExamples = enSplit.extras.slice(0, 2).join(' ');

  // Only include chapter/subject if it adds meaningful context not already in topic
  const pickContext = (baseTopic) => {
    const baseLower = baseTopic.toLowerCase();
    const parts = [];
    if (chapterClean && chapterClean.length <= 45 && !baseLower.includes(chapterClean.toLowerCase())) {
      parts.push(chapterClean);
    } else if (
      subjectClean &&
      !subjectClean.includes('+') &&
      !String(subjectName || '').includes('+') &&
      subjectClean.length <= 35 &&
      !baseLower.includes(subjectClean.toLowerCase())
    ) {
      parts.push(subjectClean);
    }
    return parts.join(' ');
  };

  // Detect whether topic itself mentions Chhattisgarh
  const hiHasCg = /छत्तीसगढ़|\bcg\b/i.test(`${hiCore} ${chapterClean}`);
  const enHasCg = /chhattisgarh|\bcg\b/i.test(`${enCore} ${chapterClean}`);
  const cgPrefixHi = isCgTopic && !hiHasCg ? 'छत्तीसगढ़' : '';
  const cgPrefixEn = isCgTopic && !enHasCg ? 'Chhattisgarh' : '';

  const primaryQueries = [];
  const fallbackQueries = [];

  if (hiCore) {
    const hiCtx = pickContext(hiCore);
    const qHi = limitWords(`${hiCore} ${hiExamples} ${hiCtx || cgPrefixHi} ${examTag} lecture`, 10);
    primaryQueries.push(qHi);
  }

  if (enCore && enCore.toLowerCase() !== hiCore.toLowerCase()) {
    const enCtx = pickContext(enCore);
    const qEn = limitWords(`${enCore} ${enExamples} ${enCtx || cgPrefixEn} ${examTag} class`, 10);
    if (!primaryQueries.some(q => q.toLowerCase() === qEn.toLowerCase())) {
      primaryQueries.push(qEn);
    }
  }

  // Fallback queries (broader, without examples/long chapter noise)
  if (hiCore) {
    fallbackQueries.push(limitWords(`${cgPrefixHi} ${hiCore} ${examTag || 'class'}`, 7));
  }
  if (enCore) {
    fallbackQueries.push(limitWords(`${cgPrefixEn} ${enCore} ${examTag || 'lecture'}`, 7));
  }
  if (subtopicList.length > 0) {
    fallbackQueries.push(limitWords(`${cgPrefixHi || cgPrefixEn} ${subtopicList[0]} ${examTag || 'lecture'}`, 7));
  }

  // Ensure at least one query exists
  if (primaryQueries.length === 0) {
    const rawFallback = limitWords(`${topicNameHi || topicName || subjectClean || 'CGPSC'} lecture`, 8);
    primaryQueries.push(rawFallback);
  }

  const coreTopicTokens = Array.from(new Set([
    ...tokenize(hiCore),
    ...tokenize(enCore)
  ]));

  const subtopicTokens = Array.from(new Set([
    ...tokenize(hiSplit.extras.join(' ')),
    ...tokenize(enSplit.extras.join(' ')),
    ...tokenize(subtopicList.join(' '))
  ])).filter(t => !coreTopicTokens.includes(t));

  const contextTokens = Array.from(new Set([
    ...tokenize(chapterClean),
    ...tokenize(subjectClean)
  ])).filter(t => !coreTopicTokens.includes(t) && !subtopicTokens.includes(t));

  return {
    isCustom: false,
    isCgTopic,
    examTag,
    primaryQuery: primaryQueries[0],
    queries: primaryQueries.slice(0, 2),
    fallbackQueries: fallbackQueries.filter(Boolean).slice(0, 2),
    coreTopicTokens,
    subtopicTokens,
    contextTokens,
    suggestions: buildSuggestions({ topicName, topicNameHi, subjectName, chapterName, examTag, isCgTopic })
  };
}

function buildSuggestions({ topicName, topicNameHi, subjectName, chapterName, examTag, isCgTopic }) {
  const hiCore = splitTopicAndExamples(topicNameHi).core;
  const enCore = splitTopicAndExamples(topicName).core;
  const chapterClean = cleanSyllabusLabel(chapterName);
  const subjectClean = cleanSyllabusLabel(subjectName);
  const bestLabel = hiCore || enCore || subjectClean;
  const tag = examTag || (isCgTopic ? 'CGPSC' : 'GK');
  const cgHint = isCgTopic && !/छत्तीसगढ़|chhattisgarh|\bcg\b/i.test(`${bestLabel} ${chapterClean}`) ? 'Chhattisgarh ' : '';

  const raw = [];
  if (hiCore) raw.push({ label: 'हिंदी क्लास', query: limitWords(`${cgHint}${hiCore} ${tag} class`, 8) });
  if (enCore && enCore.toLowerCase() !== hiCore.toLowerCase()) {
    raw.push({ label: 'English Lecture', query: limitWords(`${cgHint}${enCore} ${tag} lecture`, 8) });
  }
  if (bestLabel) {
    raw.push({ label: 'MCQ / PYQ', query: limitWords(`${cgHint}${bestLabel} ${tag} MCQ PYQ`, 8) });
    raw.push({ label: 'One Shot Revision', query: limitWords(`${cgHint}${bestLabel} one shot revision`, 8) });
  }
  if (chapterClean && chapterClean !== bestLabel && chapterClean.length <= 30) {
    raw.push({ label: 'Full Chapter', query: limitWords(`${chapterClean} ${tag} full class`, 8) });
  }

  // Deduplicate by query
  const seen = new Set();
  return raw.filter(s => {
    const key = s.query.toLowerCase();
    if (!s.query || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 5);
}

function runYtSearchWithTimeout(query) {
  return Promise.race([
    ytSearch({ query, pageStart: 1, pageEnd: 1 }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('YouTube search timeout')), SEARCH_TIMEOUT_MS))
  ]);
}

function formatViews(views) {
  if (!views || typeof views !== 'number') return '';
  if (views >= 1000000) return `${(views / 1000000).toFixed(1)}M`;
  if (views >= 1000) return `${Math.round(views / 1000)}K`;
  return String(views);
}

function scoreVideo(v, plan) {
  const titleRaw = String(v.title || '');
  const titleLower = titleRaw.toLowerCase();
  const descLower = String(v.description || '').toLowerCase();
  const authorLower = String(v.author?.name || '').toLowerCase();
  const combinedText = `${titleLower} ${descLower} ${authorLower}`;
  const seconds = Number(v.seconds || 0);

  let score = 0;

  // Hard noise detection (songs, vlogs, dance competitions, reels, status, etc.)
  const isNoise = !plan.isCustom && NOISE_TITLE_RE.test(`${titleLower} ${authorLower}`);
  if (isNoise) score -= 25;

  // Core topic matching (dual-language: Hindi + English)
  let coreTitleMatches = 0;
  let coreDescMatches = 0;
  for (const tok of plan.coreTopicTokens) {
    if (tokenMatchesText(tok, titleLower)) {
      coreTitleMatches++;
      score += 6;
    } else if (tokenMatchesText(tok, descLower)) {
      coreDescMatches++;
      score += 2;
    }
  }
  if (coreDescMatches > 3) score -= (coreDescMatches - 3) * 2; // cap desc boost at +6

  // Bonus if majority of core tokens appear in the title
  if (plan.coreTopicTokens.length >= 2) {
    const ratio = coreTitleMatches / plan.coreTopicTokens.length;
    if (ratio >= 0.75) score += 8;
    else if (ratio >= 0.5) score += 4;
  }

  // Subtopic / examples matching
  let subtopicMatches = 0;
  for (const tok of plan.subtopicTokens) {
    if (tokenMatchesText(tok, titleLower)) {
      subtopicMatches++;
      if (subtopicMatches <= 3) score += 3;
    }
  }

  // Subject / Chapter context matching
  let contextMatches = 0;
  for (const tok of plan.contextTokens) {
    if (tokenMatchesText(tok, titleLower)) {
      contextMatches++;
      if (contextMatches <= 3) score += 2.5;
    }
  }

  // Regional CG exam relevance
  if (plan.isCgTopic) {
    const hasCg = CG_VIDEO_RE.test(combinedText);
    if (hasCg) {
      score += 8;
    } else if (OTHER_STATE_RE.test(`${titleLower} ${authorLower}`)) {
      score -= 10;
    }
  }

  // Educational signals
  if (EDU_TITLE_RE.test(titleLower)) score += 4;
  if (EDU_AUTHOR_RE.test(authorLower)) score += 4;

  // Duration sweet spot (prefer focused 10 min–2.5 hr lectures over shorts or 12 hr dumps)
  if (seconds > 0 && seconds < 60) {
    score -= 20;
  } else if (seconds >= 60 && seconds < 180) {
    score -= 6;
  } else if (seconds >= 180 && seconds < 600) {
    score += 2;
  } else if (seconds >= 600 && seconds <= 9000) {
    score += 4;
  } else if (seconds > 9000 && seconds <= 21600) {
    score += 2;
  }

  // View count credibility (mild tie-breaker)
  const views = Number(v.views || 0);
  if (views >= 50000) score += 2;
  else if (views >= 10000) score += 1;
  else if (views >= 1000) score += 0.5;

  return {
    ...v,
    matchScore: Math.round(score * 10) / 10,
    coreTitleMatches,
    subtopicMatches,
    isNoise
  };
}

function getRelevanceLabel(score) {
  if (score >= 22) return 'Best Match';
  if (score >= 12) return 'Good Match';
  return 'Related';
}

function pruneCache() {
  if (lecturesCache.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [k, entry] of lecturesCache.entries()) {
    if (now - entry.timestamp > CACHE_TTL_MS) lecturesCache.delete(k);
  }
  while (lecturesCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = lecturesCache.keys().next().value;
    if (!oldestKey) break;
    lecturesCache.delete(oldestKey);
  }
}

async function searchCuratedTopicLectures({
  query,
  topicName,
  topicNameHi,
  subjectName,
  chapterName,
  examName,
  subtopics,
  forceRefresh = false
}) {
  const normalizedSubtopics = Array.isArray(subtopics)
    ? subtopics
    : (typeof subtopics === 'string' && subtopics.trim()
      ? subtopics.split(',').map(s => s.trim()).filter(Boolean)
      : []);

  const cacheKey = JSON.stringify([
    String(query || '').trim().toLowerCase(),
    String(topicName || '').trim().toLowerCase(),
    String(topicNameHi || '').trim().toLowerCase(),
    String(subjectName || '').trim().toLowerCase(),
    String(chapterName || '').trim().toLowerCase(),
    String(examName || '').trim().toLowerCase(),
    normalizedSubtopics.slice(0, 3).map(s => s.toLowerCase())
  ]);

  if (!forceRefresh && lecturesCache.has(cacheKey)) {
    const cached = lecturesCache.get(cacheKey);
    if (Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return { ...cached.payload, fromCache: true };
    }
    lecturesCache.delete(cacheKey);
  }

  const plan = buildSearchPlan({
    query,
    topicName,
    topicNameHi,
    subjectName,
    chapterName,
    examName,
    subtopics: normalizedSubtopics
  });

  // Run primary Hindi & English queries in parallel for fast, bilingual accuracy
  const videoMap = new Map();
  const addVideos = (list) => {
    if (!Array.isArray(list)) return;
    for (const v of list) {
      if (v && v.videoId && !videoMap.has(v.videoId)) {
        videoMap.set(v.videoId, v);
      }
    }
  };

  const primaryResults = await Promise.allSettled(
    plan.queries.map(q => runYtSearchWithTimeout(q))
  );
  for (const r of primaryResults) {
    if (r.status === 'fulfilled' && r.value?.videos) {
      addVideos(r.value.videos);
    }
  }

  // Evaluate initial quality; run fallback queries if pool is small or weak
  let scored = Array.from(videoMap.values()).map(v => scoreVideo(v, plan));
  const strongCount = scored.filter(v => !v.isNoise && v.matchScore >= 12 && (v.coreTitleMatches > 0 || v.subtopicMatches > 0)).length;

  if ((scored.length < 8 || strongCount < 4) && plan.fallbackQueries.length > 0) {
    const fbResults = await Promise.allSettled(
      plan.fallbackQueries.map(q => runYtSearchWithTimeout(q))
    );
    for (const r of fbResults) {
      if (r.status === 'fulfilled' && r.value?.videos) {
        addVideos(r.value.videos);
      }
    }
    scored = Array.from(videoMap.values()).map(v => scoreVideo(v, plan));
  }

  // Filter out clear noise & ultra-short shorts if decent videos exist
  const cleanPool = scored.filter(v => !v.isNoise && (!v.seconds || v.seconds >= 60));
  const matchedPool = cleanPool.filter(v => v.coreTitleMatches > 0 || v.subtopicMatches > 0 || v.matchScore >= 8);

  let finalPool;
  if (matchedPool.length >= 4) {
    finalPool = matchedPool;
  } else if (cleanPool.length > 0) {
    finalPool = cleanPool;
  } else {
    finalPool = scored;
  }

  finalPool.sort((a, b) => b.matchScore - a.matchScore);

  const curatedVideos = finalPool.slice(0, 15).map(v => ({
    videoId: v.videoId,
    title: v.title,
    author: v.author?.name || 'Education Channel',
    duration: v.timestamp || '',
    views: formatViews(v.views),
    ago: v.ago || '',
    thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
    url: `https://www.youtube.com/watch?v=${v.videoId}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${v.videoId}?autoplay=1&rel=0`,
    matchScore: v.matchScore,
    relevanceLabel: getRelevanceLabel(v.matchScore)
  }));

  const payload = {
    success: true,
    searchTerm: plan.primaryQuery,
    queriesUsed: plan.queries,
    suggestions: plan.suggestions,
    total: curatedVideos.length,
    lectures: curatedVideos
  };

  if (curatedVideos.length > 0) {
    lecturesCache.set(cacheKey, { timestamp: Date.now(), payload });
    pruneCache();
  }

  return payload;
}

module.exports = {
  searchCuratedTopicLectures,
  cleanSyllabusLabel,
  buildSearchPlan,
  scoreVideo
};
