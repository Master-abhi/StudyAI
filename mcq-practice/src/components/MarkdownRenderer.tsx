import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';

interface MarkdownRendererProps {
  content: string;
  className?: string;
  pClassName?: string;
}

// ─── Mermaid diagram block ─────────────────────────────────────────────────
let mermaidInitialized = false;

const sanitizeMermaidCode = (code: string): string => {
  let cleaned = code;
  // 1. Fix invalid arrow label endings like "-->|text|> Node" or "-->|text|-> Node"
  cleaned = cleaned.replace(/-->\s*\|([^|]+)\|\s*(?:>|-->|->)\s*/g, '-->|$1| ');
  // 2. Quote node labels containing parentheses if not already quoted
  cleaned = cleaned.replace(/(\b\w+)\s*\[\s*([^"\]\n]*\([^)\n]+\)[^"\]\n]*)\s*\]/g, '$1["$2"]');
  cleaned = cleaned.replace(/(\b\w+)\s*\(\s*([^")\n]*\([^)\n]+\)[^")\n]*)\s*\)/g, '$1("$2")');
  return cleaned;
};

const MermaidDiagram = React.memo(({ code }: { code: string }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const renderId = `mermaid-${Math.random().toString(36).slice(2)}`;

    const render = async () => {
      const mermaid = (await import('mermaid')).default;

      if (!mermaidInitialized) {
        mermaid.initialize({
          startOnLoad: false,
          theme: 'dark',
          themeVariables: {
            background: '#0B0E14',
            primaryColor: '#F5A623',
            primaryTextColor: '#E6EDF3',
            primaryBorderColor: '#30363D',
            lineColor: '#8B949E',
            secondaryColor: '#161B22',
            tertiaryColor: '#21262D',
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: '13px',
          },
        });
        mermaidInitialized = true;
      }

      if (!ref.current || cancelled) return;

      try {
        const sanitizedCode = sanitizeMermaidCode(code);
        const { svg } = await mermaid.render(renderId, sanitizedCode);
        if (!cancelled && ref.current) {
          ref.current.innerHTML = svg;
          setError(null);
        }
      } catch (err) {
        if (!cancelled && ref.current) {
          setError(String(err));
        }
      }
    };

    render();
    return () => { cancelled = true; };
  }, [code]);

  if (error) {
    return (
      <pre className="my-4 overflow-x-auto rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-400">
        [Diagram Error] {error}
      </pre>
    );
  }

  return (
    <div
      ref={ref}
      className="my-4 flex justify-center overflow-x-auto rounded-lg border border-border bg-[#0B0E14] p-4"
    />
  );
});
MermaidDiagram.displayName = 'MermaidDiagram';




// Convert raw expressions like x^2 = 4ay, y^2 = -4ax, (a+b)^2, 10^-5, \(...\), \sqrt{...}, \dfrac{...} etc. to KaTeX math
export const formatSuperscriptsAndMath = (text: string): string => {
  if (!text) return '';

  let normalized = text;

  // Convert LaTeX delimiters \(...\) and \[...\] to $...$ and $$...$$
  normalized = normalized.replace(/\\\[([\s\S]*?)\\\]/g, (_match, m) => `$$${m}$$`);
  normalized = normalized.replace(/\\\(([\s\S]*?)\\\)/g, (_match, m) => `$${m}$`);

  // 1. If text already contains explicit LaTeX delimiters ($...$ or $$...$$), don't break them
  const parts = normalized.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)/g);

  return parts.map((part, index) => {
    // Odd index parts are delimited LaTeX blocks - preserve them as is
    if (index % 2 === 1) {
      return part;
    }

    let processed = part;

    // Auto-wrap raw LaTeX commands missing $ delimiters, e.g.: 2\sqrt{2}, \dfrac{3}{4}, 1 \dfrac{1}{8}, \sqrt{50}
    processed = processed.replace(/((?:-?\d+(?:\.\d+)?\s*)?\\(?:d?frac|sqrt|times|div|pm|mp|le|ge|neq|approx|alpha|beta|theta|pi)\b(?:\{[^{}]*\}(?:\{[^{}]*\})?|[a-zA-Z0-9]*))/g, (_match, m) => `$${m.trim()}$`);

    // Convert HTML <sup> and <sub> tags to unicode or markdown/math if present
    processed = processed.replace(/<sup>(.*?)<\/sup>/gi, (_match, sup) => `^{${sup}}`);
    processed = processed.replace(/<sub>(.*?)<\/sub>/gi, (_match, sub) => `_{${sub}}`);

    // Match mathematical equations/expressions containing caret powers (^) e.g.:
    // x^2 = -4ay, y^2 = 4ax, x^2 = 4ay, 10^-5, (x - h)^2 = 4a(y - k)
    // If the entire line/clause looks like a math formula containing '=', wrap the formula in math:
    // Otherwise wrap individual base^exp in math
    processed = processed.replace(/([a-zA-Z0-9α-ωΑ-Ω\u0900-\u097F\(\)]+)\^(\{?[+-]?[a-zA-Z0-9α-ωΑ-Ω\u0900-\u097F]+\}?)/g, (_match, base, exp) => {
      const cleanExp = exp.startsWith('{') && exp.endsWith('}') ? exp.slice(1, -1) : exp;
      return `$${base}^{${cleanExp}}$`;
    });

    return processed;
  }).join('');
};

const preserveSingleNewlines = (text: string): string => {
  if (!text) return '';
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let inCodeBlock = false;
  let inTable = false;
  let inMathBlock = false;

  const processedLines: string[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      processedLines.push(line);
      continue;
    }
    if (trimmed.startsWith('$$')) {
      inMathBlock = !inMathBlock;
      processedLines.push(line);
      continue;
    }

    if (trimmed.startsWith('|')) {
      if (!inTable && idx > 0 && lines[idx - 1].trim() !== '' && !lines[idx - 1].trim().startsWith('|')) {
        processedLines.push('');
      }
      inTable = true;
      processedLines.push(line);
      continue;
    } else if (inTable) {
      inTable = false;
    }

    if (inCodeBlock || inTable || inMathBlock) {
      processedLines.push(line);
      continue;
    }
    if (trimmed === '' || line.endsWith('  ') || line.endsWith('\\')) {
      processedLines.push(line);
      continue;
    }
    const nextLine = lines[idx + 1];
    if (nextLine !== undefined) {
      const nextTrimmed = nextLine.trim();
      if (
        nextTrimmed !== '' &&
        !nextTrimmed.startsWith('```') &&
        !nextTrimmed.startsWith('$$') &&
        !nextTrimmed.startsWith('|') &&
        !nextTrimmed.startsWith('-') &&
        !nextTrimmed.startsWith('*') &&
        !nextTrimmed.startsWith('#') &&
        !/^\d+\./.test(nextTrimmed)
      ) {
        processedLines.push(line + '  ');
        continue;
      }
    }
    processedLines.push(line);
  }

  return processedLines.join('\n');
};

export const MarkdownRenderer = React.memo(({ content, className = '', pClassName }: MarkdownRendererProps) => {
  const processedContent = React.useMemo(() => {
    const withPreservedNewlines = preserveSingleNewlines(content);
    return formatSuperscriptsAndMath(withPreservedNewlines);
  }, [content]);

  const rehypeSanitizePlugin = React.useMemo(() => {
    const BLOCKED_TAGS = new Set([
      'script', 'style', 'iframe', 'object', 'embed', 'applet', 'form',
      'input', 'button', 'textarea', 'select', 'meta', 'link', 'base', 'svg', 'math'
    ]);
    const URL_ATTRS = new Set(['href', 'src', 'xlinkHref', 'formAction', 'action', 'poster']);

    const sanitizeNode = (node: any): any => {
      if (!node || typeof node !== 'object') return node;
      if (node.type === 'element') {
        const tag = String(node.tagName || '').toLowerCase();
        if (BLOCKED_TAGS.has(tag)) {
          return null;
        }
        if (node.properties && typeof node.properties === 'object') {
          for (const key of Object.keys(node.properties)) {
            const lowerKey = key.toLowerCase();
            if (lowerKey.startsWith('on') || lowerKey === 'srcdoc' || lowerKey === 'style') {
              delete node.properties[key];
              continue;
            }
            if (URL_ATTRS.has(key) || URL_ATTRS.has(lowerKey)) {
              const val = String(node.properties[key] || '').trim().toLowerCase();
              if (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:text/html')) {
                delete node.properties[key];
              }
            }
          }
        }
      }
      if (Array.isArray(node.children)) {
        node.children = node.children.map(sanitizeNode).filter(Boolean);
      }
      return node;
    };

    return () => (tree: any) => sanitizeNode(tree);
  }, []);

  return (
    <div className={`markdown-content select-text font-sans break-words ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeRaw, rehypeSanitizePlugin, rehypeKatex]}
        components={{
          h1: ({ node, ...props }) => (
            <h1 className="text-sm font-black my-2.5 text-saffron border-b border-border pb-1 uppercase tracking-wider" {...props} />
          ),
          h2: ({ node, ...props }) => (
            <h2 className="text-xs font-black my-2 text-saffron uppercase tracking-wide" {...props} />
          ),
          h3: ({ node, ...props }) => (
            <h3 className="text-xs font-bold my-1.5 text-text" {...props} />
          ),
          p: ({ node, ...props }) => (
            <p className={pClassName !== undefined ? pClassName : "mb-2 last:mb-0 leading-relaxed text-xs sm:text-sm break-words"} {...props} />
          ),
          ul: ({ node, ...props }) => (
            <ul className="list-disc pl-5 mb-2.5 flex flex-col gap-1 text-xs sm:text-sm" {...props} />
          ),
          ol: ({ node, ...props }) => (
            <ol className="list-decimal pl-5 mb-2.5 flex flex-col gap-1 text-xs sm:text-sm" {...props} />
          ),
          li: ({ node, ...props }) => (
            <li className="mb-0.5" {...props} />
          ),
          table: ({ node, ...props }) => (
            <div className="overflow-x-auto my-3 rounded-xl border border-border bg-bg-s3/20 max-w-full shadow-sm">
              <table className="min-w-full divide-y divide-border border-collapse text-left" {...props} />
            </div>
          ),
          thead: ({ node, ...props }) => (
            <thead className="bg-bg-s3/80" {...props} />
          ),
          tbody: ({ node, ...props }) => (
            <tbody className="divide-y divide-border" {...props} />
          ),
          tr: ({ node, ...props }) => (
            <tr className="hover:bg-bg-s3/40 transition-colors" {...props} />
          ),
          th: ({ node, ...props }) => (
            <th className="px-3 py-2 text-left text-[10px] font-black uppercase tracking-wider text-text-muted border-r last:border-r-0 border-border" {...props} />
          ),
          td: ({ node, ...props }) => (
            <td className="px-3 py-2 text-xs text-text border-r last:border-r-0 border-border" {...props} />
          ),
          img: ({ src, alt }) => (
            <img src={src} alt={alt} className="max-h-[400px] w-full object-contain rounded-lg border border-border my-4" />
          ),
          code: ({ node, className, children, ...props }) => {
            const match = /language-(\w+)/.exec(className || '');
            const lang = match?.[1];

            // ── Mermaid block: render as 2D diagram ──
            if (lang === 'mermaid') {
              return <MermaidDiagram code={String(children).replace(/\n$/, '')} />;
            }

            // ── Plotly block: ignore/remove ──
            if (lang === 'plotly') {
              return null;
            }

            const inline = !match;
            return inline ? (
              <code className="bg-[#0B0E14] text-saffron px-1 py-0.5 rounded font-mono text-[11px]" {...props}>
                {children}
              </code>
            ) : (
              <pre className="bg-[#0B0E14] p-3 rounded-lg overflow-x-auto font-mono text-[11px] border border-border my-2 text-left">
                <code className={className} {...props}>
                  {children}
                </code>
              </pre>
            );
          },
          strong: ({ node, ...props }) => (
            <strong className="font-bold text-saffron" {...props} />
          ),
        }}
      >
        {processedContent}
      </ReactMarkdown>
    </div>
  );
});
MarkdownRenderer.displayName = 'MarkdownRenderer';
