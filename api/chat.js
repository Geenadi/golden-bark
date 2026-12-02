// Stage 2 of RAG: answer a visitor's question.
// Deployed as a Vercel serverless function at POST /api/chat, and served by vite.config.js in local dev.
//
// Response is newline-delimited JSON (one object per line):
//   {"type":"sources","sources":[{"title","heading","score","page":{"path","label"}}]}
//   {"type":"delta","text":"..."}            (repeated while the answer streams)
//   {"type":"error","message":"..."}         (only if something fails mid-stream)
import { readFile } from 'node:fs/promises';
import { getClient, retrieve, buildContext, SYSTEM_PROMPT, CHAT_MODEL, MIN_SCORE, pageFor } from '../rag/core.js';

const MAX_MESSAGE_CHARS = 500;
const MAX_HISTORY_TURNS = 6;
const RATE_LIMIT = { max: 20, windowMs: 10 * 60 * 1000 };

let indexPromise;
function loadIndex() {
  indexPromise ??= readFile(new URL('../rag/index.json', import.meta.url), 'utf8')
    .then(JSON.parse)
    .catch((err) => {
      indexPromise = undefined;
      throw new Error(`Could not load rag/index.json — run "npm run ingest" first. (${err.message})`);
    });
  return indexPromise;
}

// Best-effort per-IP limit. Serverless instances don't share memory, so this slows abuse
// rather than guaranteeing a hard cap; use a shared store (e.g. Upstash Redis) for a strict limit.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_LIMIT.windowMs);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > RATE_LIMIT.max;
}

// The website (on cPanel) and this API (on Vercel) live on different domains, so the browser
// needs CORS headers. ALLOWED_ORIGINS lists the site's addresses, comma-separated, e.g.
// "https://goldenbarkcinnamon.com,https://www.goldenbarkcinnamon.com". Empty = allow any (local dev).
function allowedOrigins() {
  return (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

function corsHeaders(request) {
  const origin = request.headers.get('origin');
  const allowed = allowedOrigins();
  if (!origin || (allowed.length && !allowed.includes(origin))) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

// Blocks browsers on other websites from using the bot (and your Gemini quota).
function originBlocked(request) {
  const origin = request.headers.get('origin');
  const allowed = allowedOrigins();
  return Boolean(origin && allowed.length && !allowed.includes(origin));
}

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

// Accepts [{ role: 'user' | 'assistant', text: string }, ...] ending with a user message.
function parseMessages(body) {
  const messages = body?.messages;
  if (!Array.isArray(messages) || !messages.length) return null;
  const clean = messages
    .slice(-MAX_HISTORY_TURNS)
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.text === 'string')
    .map((m) => ({ role: m.role, text: m.text.trim().slice(0, MAX_MESSAGE_CHARS * 2) }))
    .filter((m) => m.text);
  const last = clean.at(-1);
  if (!last || last.role !== 'user' || last.text.length > MAX_MESSAGE_CHARS) return null;
  return clean;
}

// Turns the browser's { hour, minute } into a note like "Visitor's local time: 14:05 (afternoon)."
// The time of day is worked out here, not trusted from the client.
function describeLocalTime(localTime) {
  const hour = Number(localTime?.hour);
  const minute = Number(localTime?.minute);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return '';
  }
  const period = hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 17 ? 'afternoon' : 'evening';
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return `Visitor's local time: ${hhmm} (${period}).\n`;
}

// Browser "preflight" check before the cross-domain POST.
export function OPTIONS(request) {
  if (originBlocked(request)) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request) {
  const cors = corsHeaders(request);
  if (originBlocked(request)) return json(403, { error: 'Not allowed.' });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  if (rateLimited(ip)) {
    return json(429, { error: 'Too many messages. Please wait a few minutes, or contact us on WhatsApp.' }, cors);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'Invalid JSON body.' }, cors);
  }
  const messages = parseMessages(body);
  const timeNote = describeLocalTime(body?.localTime);
  if (!messages) {
    return json(400, { error: `Send a non-empty question of at most ${MAX_MESSAGE_CHARS} characters.` }, cors);
  }

  let chunks;
  try {
    const index = await loadIndex();
    // Retrieve with the latest question plus the previous user turn, so follow-ups
    // like "what about H1?" still find the right section.
    const userTurns = messages.filter((m) => m.role === 'user').slice(-2).map((m) => m.text);
    chunks = await retrieve(index, userTurns.join('\n'));
  } catch (err) {
    console.error('[chat] retrieval failed:', err);
    return json(502, { error: 'The assistant is unavailable right now. Please contact us on WhatsApp or email.' }, cors);
  }

  // Earlier turns go in as plain history; the context is attached only to the latest question.
  const contents = messages.map((m, i) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [
      {
        text:
          i === messages.length - 1
            ? `${buildContext(chunks)}\n\n${timeNote}Visitor question: ${m.text}`
            : m.text,
      },
    ],
  }));

  const encoder = new TextEncoder();
  const send = (controller, obj) => controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
  const sources = chunks
    .filter((c) => c.score >= MIN_SCORE)
    .map((chunk) => ({
      title: chunk.title,
      heading: chunk.heading,
      score: Number(chunk.score.toFixed(3)),
      page: pageFor(chunk),
    }));

  const stream = new ReadableStream({
    async start(controller) {
      send(controller, { type: 'sources', sources });
      try {
        const response = await getClient().models.generateContentStream({
          model: CHAT_MODEL,
          contents,
          config: { systemInstruction: SYSTEM_PROMPT, maxOutputTokens: 600 },
        });
        for await (const chunk of response) {
          if (chunk.text) send(controller, { type: 'delta', text: chunk.text });
        }
      } catch (err) {
        console.error('[chat] generation failed:', err);
        send(controller, {
          type: 'error',
          message: 'Sorry, something went wrong. Please try again or contact us on WhatsApp.',
        });
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', ...cors },
  });
}
