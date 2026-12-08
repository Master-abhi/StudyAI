/**
 * Sanitizes Hindi MCQ options so English translations/clarifications in parentheses
 * are not left exclusively on the correct answer (which makes guessing trivial).
 */

function isPureAcronymParen(inner: string): boolean {
  const t = String(inner || '').trim();
  return /^[A-Z0-9][A-Z0-9&.\-\/\s]{0,12}$/.test(t) && /[A-Z]{2,}/.test(t) && !/[a-z]/.test(t);
}

function extractTrailingAcronymFromMixedParen(inner: string): string | null {
  const m = String(inner || '').trim().match(/^.*[A-Za-z]{2,}.*?\s*[-–]\s*([A-Z0-9]{2,12})$/);
  return m ? m[1] : null;
}

export function sanitizeHindiMcqOptions(options: string[]): string[] {
  if (!Array.isArray(options) || options.length === 0) return options;

  // Pass 1: strip trailing English explanation after Devanagari inside parentheses
  const pass1 = options.map((opt) => {
    if (typeof opt !== 'string') return opt;
    return opt.replace(/\(([^()]*)\)/g, (full, inner: string) => {
      const m = inner.match(/^([\u0900-\u097F][^()]*?)\s*[-–\/]\s*([A-Za-z0-9\s,&.'-]+)$/);
      if (m && /[A-Za-z]{2,}/.test(m[2])) {
        return `(${m[1].trim()})`;
      }
      return full;
    });
  });

  const acronymOptionCount = pass1.filter((opt) => {
    if (typeof opt !== 'string') return false;
    const matches = Array.from(opt.matchAll(/\(([^()]*)\)/g));
    return matches.some((m) => isPureAcronymParen(m[1]) || Boolean(extractTrailingAcronymFromMixedParen(m[1])));
  }).length;

  // Pass 2: normalize "(English Name - ACRO)" -> "(ACRO)" if >= 2 options use acronyms, else strip it
  const pass2 = pass1.map((opt) => {
    if (typeof opt !== 'string') return opt;
    return opt.replace(/\(([^()]*)\)/g, (full, inner: string) => {
      const acro = extractTrailingAcronymFromMixedParen(inner);
      if (acro) {
        return acronymOptionCount >= 2 ? `(${acro})` : '';
      }
      return full;
    });
  });

  const pureAcronymOptionCount = pass2.filter((opt) => {
    if (typeof opt !== 'string') return false;
    return Array.from(opt.matchAll(/\(([^()]*)\)/g)).some((m) => isPureAcronymParen(m[1]));
  }).length;

  const anyParenOptionCount = pass2.filter((opt) => typeof opt === 'string' && /\([^()]*\)/.test(opt)).length;

  const nonAcronymLatinOptionCount = pass2.filter((opt) => {
    if (typeof opt !== 'string') return false;
    return Array.from(opt.matchAll(/\(([^()]*)\)/g)).some((m) => /[A-Za-z]/.test(m[1]) && !isPureAcronymParen(m[1]));
  }).length;

  return pass2.map((opt) => {
    if (typeof opt !== 'string') return opt;
    const cleaned = opt.replace(/\s*\(([^()]*)\)/g, (full, inner: string) => {
      if (!/[A-Za-z]/.test(inner)) return full;
      if (isPureAcronymParen(inner)) {
        if (pureAcronymOptionCount === 1 && anyParenOptionCount === 1) return '';
        return full;
      }
      if (nonAcronymLatinOptionCount < Math.min(3, options.length)) return '';
      return full;
    });
    return cleaned.replace(/\s{2,}/g, ' ').replace(/\s+([,।.?!])/g, '$1').trim();
  });
}

export function sanitizeNewsIntelligenceMcqs<T extends { mcqs?: any[] }>(intel: T): T {
  if (!intel || typeof intel !== 'object' || !Array.isArray(intel.mcqs)) return intel;
  return {
    ...intel,
    mcqs: intel.mcqs.map((mcq) => {
      if (!mcq || typeof mcq !== 'object') return mcq;
      return {
        ...mcq,
        question: mcq.question || mcq.question_en || '',
        options: Array.isArray(mcq.options) ? mcq.options : (Array.isArray(mcq.options_en) ? mcq.options_en : []),
        explanation: mcq.explanation || mcq.explanation_en || '',
        ...(Array.isArray(mcq.options_hi) ? { options_hi: sanitizeHindiMcqOptions(mcq.options_hi) } : {})
      };
    })
  };
}
