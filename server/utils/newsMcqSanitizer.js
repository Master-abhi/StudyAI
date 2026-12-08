/**
 * Sanitizes Hindi MCQ options so English translations/clarifications in parentheses
 * are not left exclusively on the correct answer (which makes guessing trivial).
 */

function isPureAcronymParen(inner) {
  const t = String(inner || '').trim();
  return /^[A-Z0-9][A-Z0-9&.\-\/\s]{0,12}$/.test(t) && /[A-Z]{2,}/.test(t) && !/[a-z]/.test(t);
}

function extractTrailingAcronymFromMixedParen(inner) {
  const m = String(inner || '').trim().match(/^.*[A-Za-z]{2,}.*?\s*[-–]\s*([A-Z0-9]{2,12})$/);
  return m ? m[1] : null;
}

function sanitizeHindiMcqOptions(options) {
  if (!Array.isArray(options) || options.length === 0) return options;

  // Pass 1: strip trailing English explanation after Devanagari inside parentheses,
  // e.g. "(मटासी - Red-Yellow Soil)" -> "(मटासी)"
  const pass1 = options.map((opt) => {
    if (typeof opt !== 'string') return opt;
    return opt.replace(/\(([^()]*)\)/g, (full, inner) => {
      const m = inner.match(/^([\u0900-\u097F][^()]*?)\s*[-–\/]\s*([A-Za-z0-9\s,&.'-]+)$/);
      if (m && /[A-Za-z]{2,}/.test(m[2])) {
        return `(${m[1].trim()})`;
      }
      return full;
    });
  });

  // Count how many options have an acronym parenthetical (either pure "(NCS)" or "(English Name - NCS)")
  const acronymOptionCount = pass1.filter((opt) => {
    if (typeof opt !== 'string') return false;
    const matches = [...opt.matchAll(/\(([^()]*)\)/g)];
    return matches.some((m) => isPureAcronymParen(m[1]) || Boolean(extractTrailingAcronymFromMixedParen(m[1])));
  }).length;

  // Pass 2: normalize "(English Name - ACRO)" -> "(ACRO)" if >= 2 options use acronyms, else strip it
  const pass2 = pass1.map((opt) => {
    if (typeof opt !== 'string') return opt;
    return opt.replace(/\(([^()]*)\)/g, (full, inner) => {
      const acro = extractTrailingAcronymFromMixedParen(inner);
      if (acro) {
        return acronymOptionCount >= 2 ? `(${acro})` : '';
      }
      return full;
    });
  });

  const pureAcronymOptionCount = pass2.filter((opt) => {
    if (typeof opt !== 'string') return false;
    return [...opt.matchAll(/\(([^()]*)\)/g)].some((m) => isPureAcronymParen(m[1]));
  }).length;

  const anyParenOptionCount = pass2.filter((opt) => typeof opt === 'string' && /\([^()]*\)/.test(opt)).length;

  const nonAcronymLatinOptionCount = pass2.filter((opt) => {
    if (typeof opt !== 'string') return false;
    return [...opt.matchAll(/\(([^()]*)\)/g)].some((m) => /[A-Za-z]/.test(m[1]) && !isPureAcronymParen(m[1]));
  }).length;

  return pass2.map((opt) => {
    if (typeof opt !== 'string') return opt;
    const cleaned = opt.replace(/\s*\(([^()]*)\)/g, (full, inner) => {
      if (!/[A-Za-z]/.test(inner)) return full;
      if (isPureAcronymParen(inner)) {
        // Remove lone acronym if no other option has parentheses
        if (pureAcronymOptionCount === 1 && anyParenOptionCount === 1) return '';
        return full;
      }
      // Strip non-acronym English parentheticals unless used uniformly across options
      if (nonAcronymLatinOptionCount < Math.min(3, options.length)) return '';
      return full;
    });
    return cleaned.replace(/\s{2,}/g, ' ').replace(/\s+([,।.?!])/g, '$1').trim();
  });
}

function sanitizeMcqItem(mcq) {
  if (!mcq || typeof mcq !== 'object') return mcq;
  const sanitized = { ...mcq };
  if (!sanitized.question && sanitized.question_en) {
    sanitized.question = sanitized.question_en;
  }
  if (!Array.isArray(sanitized.options) && Array.isArray(sanitized.options_en)) {
    sanitized.options = sanitized.options_en;
  }
  if (!sanitized.explanation && sanitized.explanation_en) {
    sanitized.explanation = sanitized.explanation_en;
  }
  if (Array.isArray(sanitized.options_hi)) {
    sanitized.options_hi = sanitizeHindiMcqOptions(sanitized.options_hi);
  }
  return sanitized;
}

function sanitizeNewsIntelligence(intel) {
  if (!intel || typeof intel !== 'object') return intel;
  if (!Array.isArray(intel.mcqs)) return intel;
  return {
    ...intel,
    mcqs: intel.mcqs.map(sanitizeMcqItem)
  };
}

function sanitizeNewsArticle(article) {
  if (!article || typeof article !== 'object') return article;
  if (!article.intelligence) return article;
  return {
    ...article,
    intelligence: sanitizeNewsIntelligence(article.intelligence)
  };
}

module.exports = {
  sanitizeHindiMcqOptions,
  sanitizeMcqItem,
  sanitizeNewsIntelligence,
  sanitizeNewsArticle
};
