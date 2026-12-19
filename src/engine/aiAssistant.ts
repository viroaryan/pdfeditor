import { extractFullDocumentText } from './mupdfEngine';
import { convertTextToPdf } from './pdfToolkit';

export interface AiSettings {
  provider: 'local' | 'gemini' | 'openai' | 'ollama';
  apiKey: string;
  model: string;
  endpoint: string;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: 'local',
  apiKey: '',
  model: 'gemini-2.5-flash',
  endpoint: 'http://localhost:11434/api/generate',
};

export interface SensitiveFinding {
  kind: 'Email' | 'Phone' | 'Card/Account' | 'SSN/Tax ID' | 'PAN/Aadhaar';
  value: string;
  pageIndex: number;
}

export interface LocalEntityExtraction {
  emails: string[];
  phones: string[];
  dates: string[];
  amounts: string[];
  sensitiveFindings: SensitiveFinding[];
}

export const PII_PATTERNS: Array<{ kind: SensitiveFinding['kind']; regex: RegExp }> = [
  { kind: 'Email', regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { kind: 'Card/Account', regex: /\b\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}\b/g },
  { kind: 'SSN/Tax ID', regex: /\b\d{3}-\d{2}-\d{4}\b/g },
  {
    kind: 'Phone',
    regex: /(?:\+\d{1,3}[\s-]\d{5}[\s-]\d{5}|\(\d{3}\)\s?\d{3}[-\s]\d{4}|\+\d{1,3}[\s-]\d{10}\b)/g,
  },
  { kind: 'PAN/Aadhaar', regex: /\b(?:[A-Z]{5}\d{4}[A-Z]|\d{4}\s\d{4}\s\d{4})\b/g },
];

export function extractDocumentEntities(pdfBytes: Uint8Array): LocalEntityExtraction {
  const pages = extractFullDocumentText(pdfBytes);
  const emails = new Set<string>();
  const phones = new Set<string>();
  const dates = new Set<string>();
  const amounts = new Set<string>();
  const sensitiveFindings: SensitiveFinding[] = [];

  const dateRegex =
    /\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/gi;
  const amountRegex = /(?:[$€£₹]|Rs\.?|USD|INR)\s?\d{1,3}(?:,\d{2,3})*(?:\.\d{2})?/g;

  for (const p of pages) {
    for (const pat of PII_PATTERNS) {
      pat.regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pat.regex.exec(p.text)) !== null) {
        const val = m[0].trim();
        if (pat.kind === 'Email') emails.add(val);
        if (pat.kind === 'Phone') phones.add(val);
        sensitiveFindings.push({ kind: pat.kind, value: val, pageIndex: p.pageIndex });
      }
    }
    for (const m of p.text.match(dateRegex) || []) dates.add(m);
    for (const m of p.text.match(amountRegex) || []) amounts.add(m);
  }

  return {
    emails: Array.from(emails),
    phones: Array.from(phones),
    dates: Array.from(dates),
    amounts: Array.from(amounts),
    sensitiveFindings,
  };
}

export function analyzeDocumentStats(pdfBytes: Uint8Array): string {
  const pages = extractFullDocumentText(pdfBytes);
  const combined = pages.map((p) => p.text).join('\n');
  const words = combined.trim().split(/\s+/).filter(Boolean);
  const chars = combined.replace(/\s+/g, '').length;
  const readMinutes = Math.max(1, Math.ceil(words.length / 220));
  const hasDevanagari = /[\u0900-\u097F]/.test(combined);
  const hasArabic = /[\u0600-\u06FF]/.test(combined);
  const emptyPages = pages.filter((p) => p.text.trim().length < 5).map((p) => p.pageIndex + 1);

  return [
    `Pages: ${pages.length}`,
    `Words: ${words.length.toLocaleString()} (${chars.toLocaleString()} non-space chars)`,
    `Estimated Reading Time: ~${readMinutes} min`,
    `Scripts Detected: ${['Latin', hasDevanagari ? 'Devanagari (Hindi)' : '', hasArabic ? 'Arabic (RTL)' : '']
      .filter(Boolean)
      .join(', ')}`,
    emptyPages.length > 0
      ? `Scanned / Blank Pages (no text layer): Page ${emptyPages.join(', ')} — run OCR Studio`
      : 'Text Layer: All pages contain selectable text',
  ].join('\n');
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20);
}

function localExtractiveSummary(text: string, maxSentences = 5): string {
  const sentences = splitSentences(text);
  if (sentences.length === 0) {
    return 'No extractable text found in this document. Run OCR Studio if it is a scanned PDF.';
  }
  if (sentences.length <= maxSentences) {
    return sentences.map((s) => `• ${s}`).join('\n');
  }

  const stopWords = new Set([
    'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were',
    'have', 'has', 'you', 'your', 'can', 'will', 'not', 'but', 'all', 'any',
  ]);
  const freq = new Map<string, number>();
  for (const s of sentences) {
    for (const w of s.toLowerCase().split(/[^a-z0-9\u0900-\u097F]+/)) {
      if (w.length > 3 && !stopWords.has(w)) {
        freq.set(w, (freq.get(w) || 0) + 1);
      }
    }
  }
  const scored = sentences.map((s, idx) => {
    const words = s.toLowerCase().split(/[^a-z0-9\u0900-\u097F]+/);
    const score =
      words.reduce((acc, w) => acc + (freq.get(w) || 0), 0) / Math.max(1, Math.sqrt(words.length)) +
      (idx === 0 ? 4 : 0);
    return { s, idx, score };
  });
  const top = scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSentences)
    .sort((a, b) => a.idx - b.idx);
  return top.map((t) => `• ${t.s}`).join('\n');
}

function localExcerptSearch(text: string, question: string): string {
  const qWords = question
    .toLowerCase()
    .split(/[^a-z0-9\u0900-\u097F]+/)
    .filter((w) => w.length > 2);
  const sentences = splitSentences(text);
  if (sentences.length === 0) return 'No readable text found. Run OCR on scanned pages first.';

  const ranked = sentences
    .map((s) => {
      const lower = s.toLowerCase();
      const hits = qWords.reduce((acc, qw) => acc + (lower.includes(qw) ? 1 : 0), 0);
      return { s, hits };
    })
    .filter((r) => r.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 5);

  if (ranked.length === 0) {
    return `No direct keyword excerpts matched "${question}". Connect Gemini, OpenAI, or local Ollama in settings for generative Q&A.`;
  }

  return `Matching excerpts from document:\n\n${ranked.map((r) => `• ${r.s}`).join('\n')}`;
}

export async function runAiTask(
  pdfBytes: Uint8Array,
  task:
    | 'summarize'
    | 'keypoints'
    | 'stats'
    | 'outline'
    | 'entities'
    | 'qa'
    | 'translate-hi'
    | 'translate-en',
  inputText: string,
  settings: AiSettings
): Promise<string> {
  if (task === 'stats') {
    return analyzeDocumentStats(pdfBytes);
  }

  if (task === 'entities') {
    const ent = extractDocumentEntities(pdfBytes);
    return [
      `Emails (${ent.emails.length}): ${ent.emails.join(', ') || 'None'}`,
      `Phones (${ent.phones.length}): ${ent.phones.join(', ') || 'None'}`,
      `Dates (${ent.dates.length}): ${ent.dates.join(', ') || 'None'}`,
      `Currency Amounts (${ent.amounts.length}): ${ent.amounts.join(', ') || 'None'}`,
      `Sensitive PII (${ent.sensitiveFindings.length}): ${
        ent.sensitiveFindings.map((f) => `[P${f.pageIndex + 1} ${f.kind}] ${f.value}`).join(' | ') || 'None'
      }`,
    ].join('\n\n');
  }

  const pages = extractFullDocumentText(pdfBytes);
  const fullText = pages.map((p) => `[Page ${p.pageIndex + 1}]\n${p.text}`).join('\n\n');

  // Live configured LLM provider (Gemini / OpenAI / Local Ollama)
  if (settings.provider !== 'local') {
    const promptMap: Record<string, string> = {
      summarize: 'Provide a concise executive summary of this PDF in bullet points.',
      keypoints: 'Extract the most important factual key points from this PDF.',
      outline: 'Extract a clean hierarchical outline with page numbers for this PDF.',
      qa: `Answer accurately using only the provided PDF:\n${inputText}`,
      'translate-hi': `Translate faithfully into Hindi (Devanagari):\n${inputText || fullText.slice(0, 4000)}`,
      'translate-en': `Translate faithfully into English:\n${inputText || fullText.slice(0, 4000)}`,
    };
    const prompt = `${promptMap[task]}\n\n--- DOCUMENT ---\n${fullText.slice(0, 14000)}`;

    if (settings.provider === 'gemini' && settings.apiKey) {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${settings.model || 'gemini-2.5-flash'}:generateContent?key=${encodeURIComponent(settings.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        }
      );
      if (!resp.ok) throw new Error(`Gemini API HTTP ${resp.status}`);
      const data = await resp.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return text;
    } else if (settings.provider === 'openai' && settings.apiKey) {
      const resp = await fetch(settings.endpoint || 'https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.apiKey}`,
        },
        body: JSON.stringify({
          model: settings.model || 'gpt-4o-mini',
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      if (!resp.ok) throw new Error(`OpenAI API HTTP ${resp.status}`);
      const data = await resp.json();
      const text = data?.choices?.[0]?.message?.content;
      if (text) return text;
    } else if (settings.provider === 'ollama') {
      const resp = await fetch(settings.endpoint || 'http://localhost:11434/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: settings.model || 'llama3.2', prompt, stream: false }),
      });
      if (!resp.ok) throw new Error(`Ollama HTTP ${resp.status}`);
      const data = await resp.json();
      if (data?.response) return data.response;
    }
  }

  // Honest local algorithmic analysis (no fake generative templates)
  switch (task) {
    case 'summarize':
      return `Executive Summary (${pages.length} page${pages.length > 1 ? 's' : ''}):\n\n${localExtractiveSummary(fullText, 5)}`;
    case 'keypoints':
      return `Key Ranked Sentences:\n\n${localExtractiveSummary(fullText, 7)}`;
    case 'outline': {
      const headings: string[] = [];
      for (const p of pages) {
        const lines = p.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        for (const l of lines) {
          if (l.length >= 4 && l.length <= 75 && (/^([A-Z]\.|[0-9]+\.|[A-Z0-9\s\-:&]{6,})$/.test(l) || l.endsWith(':'))) {
            headings.push(`P${p.pageIndex + 1} · ${l}`);
          }
        }
      }
      return headings.length > 0
        ? headings.slice(0, 25).join('\n')
        : pages.map((p) => `P${p.pageIndex + 1} · ${p.text.trim().slice(0, 60) || '(Image / Blank Page)'}`).join('\n');
    }
    case 'qa':
      return localExcerptSearch(fullText, inputText);
    case 'translate-hi':
    case 'translate-en':
      return 'Translation requires an active LLM provider. Click the settings icon above and connect Gemini, OpenAI, or local Ollama.';
    default:
      return localExtractiveSummary(fullText, 5);
  }
}

export async function generatePdfFromPrompt(
  prompt: string,
  settings: AiSettings
): Promise<Uint8Array> {
  const title = prompt.trim().slice(0, 64) || 'Document';
  if (settings.provider === 'local') {
    // Honest clean starter PDF built from the user's actual text/notes
    return convertTextToPdf(prompt.trim(), title);
  }
  const seed = await convertTextToPdf(prompt, title);
  const generated = await runAiTask(
    seed,
    'qa',
    `Write a clean, well-structured professional document for this request:\n${prompt}`,
    settings
  );
  return convertTextToPdf(generated, title);
}
