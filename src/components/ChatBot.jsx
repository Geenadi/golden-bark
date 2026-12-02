import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { X, Send, BadgeCheck, ArrowRight, Mail, MessageCircle } from 'lucide-react';
import BarkleyIcon from './BarkleyIcon';
import './ChatBot.css';

// Where Barkley's API lives. The site is hosted on cPanel, the API on Vercel,
// so production builds set VITE_CHAT_API_URL (see .env.example). Local dev uses /api/chat.
const CHAT_API_URL = import.meta.env.VITE_CHAT_API_URL || '/api/chat';
const EMAIL = 'info@goldenbarkcinnamon.com';
const WHATSAPP_URL = 'https://wa.me/94706935553';
const PAGE_NAMES = {
  '/products': 'Products',
  '/about': 'About Us',
  '/contact': 'Contact',
};

// Finds emails, Sri Lankan phone numbers and site page paths in an answer.
const LINK_PATTERN =
  /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)|(\+94[\d\s-]{8,13}\d)|((?<![\w/.])\/(?:products|about|contact)(?:#[\w-]+)?(?![\w/]))/g;

// Turns plain answer text into text with clickable email, WhatsApp and page links.
function linkify(text, onNavigate) {
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(LINK_PATTERN)) {
    const [value, email, phone, path] = match;
    if (match.index > last) parts.push(text.slice(last, match.index));
    const key = `${match.index}-${value}`;
    if (email) {
      parts.push(<a key={key} href={`mailto:${email}`}>{email}</a>);
    } else if (phone) {
      parts.push(
        <a key={key} href={`https://wa.me/${phone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">
          {phone}
        </a>,
      );
    } else if (path) {
      // Avoid "Contact page page" when the answer already says "page" after the path.
      const pageFollows = /^\s+page\b/i.test(text.slice(match.index + value.length));
      const name = PAGE_NAMES[path.split('#')[0]] ?? path;
      parts.push(
        <Link key={key} to={path} onClick={onNavigate}>
          {pageFollows ? name : `${name} page`}
        </Link>,
      );
    }
    last = match.index + value.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

// Unique pages behind the sections used for an answer, most relevant first.
// If the best match isn't shown on the website (e.g. the directors), link no page at all.
function pagesFor(sources = []) {
  if (sources.length && !sources[0].page) return [];
  const seen = new Map();
  for (const s of sources) {
    if (s.page && !seen.has(s.page.path)) seen.set(s.page.path, s.page);
  }
  return [...seen.values()].slice(0, 2);
}

const BOT_NAME = 'Barkley';
const MAX_CHARS = 500;
// Greeting for the visitor's own local time of day.
function timeGreeting(hour = new Date().getHours()) {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const welcomeMessage = () => ({
  role: 'assistant',
  welcome: true,
  text: `${timeGreeting()}! I'm ${BOT_NAME}, Golden Bark's AI assistant. Ask me about our cinnamon grades, how we make them, or how to order.`,
});
const SUGGESTIONS = [
  'Which grade is best for retail?',
  'What is the difference between C4 and C5?',
  'Do you offer private labelling?',
  'How do I get a quote?',
];

// Reads the newline-delimited JSON stream from /api/chat.
async function* readEvents(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) if (line.trim()) yield JSON.parse(line);
  }
  if (buffer.trim()) yield JSON.parse(buffer);
}

export default function ChatBot() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(() => [welcomeMessage()]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, open]);

  useEffect(() => {
    // Wait one frame so the newly opened panel's styles apply before focusing the input.
    const frame = open ? requestAnimationFrame(() => inputRef.current?.focus()) : undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // On phones the panel covers the page, so close it when the visitor follows a page link.
  const closeOnMobile = () => {
    if (window.matchMedia('(max-width: 768px)').matches) setOpen(false);
  };

  const updateLast = (fn) =>
    setMessages((prev) => [...prev.slice(0, -1), fn(prev[prev.length - 1])]);

  async function ask(question) {
    const text = question.trim();
    if (!text || loading) return;
    setInput('');
    setLoading(true);

    const history = [...messages.filter((m) => !m.welcome && !m.error), { role: 'user', text }];
    setMessages((prev) => [...prev, { role: 'user', text }, { role: 'assistant', text: '', sources: [] }]);

    try {
      const response = await fetch(CHAT_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: history.map(({ role, text: t }) => ({ role, text: t })),
          // The visitor's local clock, so greetings match their time of day.
          localTime: { hour: new Date().getHours(), minute: new Date().getMinutes() },
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'The assistant is unavailable right now.');
      }
      for await (const event of readEvents(response)) {
        if (event.type === 'sources') {
          // Sources drive the "More details" links. Visitors don't see them; developers can in the console.
          if (import.meta.env.DEV) console.debug('[Barkley] sources for:', text, event.sources);
          updateLast((m) => ({ ...m, sources: event.sources }));
        }
        else if (event.type === 'delta') updateLast((m) => ({ ...m, text: m.text + event.text }));
        else if (event.type === 'error') throw new Error(event.message);
      }
    } catch (err) {
      updateLast((m) => ({ ...m, text: m.text || err.message, error: !m.text }));
    } finally {
      // Page links appear only once the answer has finished streaming.
      updateLast((m) => ({ ...m, done: true }));
      setLoading(false);
    }
  }

  const onSubmit = (e) => {
    e.preventDefault();
    ask(input);
  };

  return (
    <>
      <button
        type="button"
        className={`chatbot-launcher${open ? ' is-open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? `Close ${BOT_NAME}` : `Ask ${BOT_NAME}, Golden Bark's official AI assistant`}
        aria-expanded={open}
        aria-controls="chatbot-panel"
      >
        {open ? <X size={22} /> : <BarkleyIcon size={48} variant="badge" />}
        {!open && <span className="chatbot-tooltip">Ask {BOT_NAME} · AI assistant</span>}
      </button>

      <section
        id="chatbot-panel"
        className={`chatbot-panel${open ? ' is-open' : ''}`}
        role="dialog"
        aria-label={`${BOT_NAME}, Golden Bark's official AI assistant`}
        aria-hidden={!open}
      >
        <header className="chatbot-header">
          <div className="chatbot-identity">
            <span className="chatbot-avatar">
              <BarkleyIcon size={40} variant="badge" />
              <span className="chatbot-status-dot" aria-hidden="true" />
            </span>
            <div>
              <h2 className="chatbot-title">
                {BOT_NAME}
                <span className="chatbot-ai-badge">AI</span>
              </h2>
              <p className="chatbot-subtitle">
                <BadgeCheck size={13} aria-hidden="true" /> Official AI assistant · Golden Bark
              </p>
            </div>
          </div>
          <button type="button" className="chatbot-close" onClick={() => setOpen(false)} aria-label="Close chat">
            <X size={18} />
          </button>
        </header>

        <div className="chatbot-messages" ref={listRef} aria-live="polite">
          {messages.map((m, i) => (
            <div key={i} className={`chatbot-row chatbot-row--${m.role}`}>
              <div className={`chatbot-msg chatbot-msg--${m.role}${m.error ? ' chatbot-msg--error' : ''}`}>
                {m.text ? (
                  <p>{linkify(m.text, closeOnMobile)}</p>
                ) : (
                  <span className="chatbot-typing" aria-label="Barkley is typing">
                    <span /><span /><span />
                  </span>
                )}
              </div>
              {m.role === 'assistant' && m.done && !m.error && m.text && m.sources?.length > 0 && (
                <div className="chatbot-links" aria-label="More details">
                  {pagesFor(m.sources).map((page) => (
                    <Link key={page.path} to={page.path} className="chatbot-link-chip" onClick={closeOnMobile}>
                      {page.label} <ArrowRight size={12} aria-hidden="true" />
                    </Link>
                  ))}
                  <a className="chatbot-link-chip" href={`mailto:${EMAIL}`}>
                    <Mail size={12} aria-hidden="true" /> Email
                  </a>
                  <a className="chatbot-link-chip" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                    <MessageCircle size={12} aria-hidden="true" /> WhatsApp
                  </a>
                </div>
              )}
            </div>
          ))}

          {messages.length === 1 && (
            <div className="chatbot-suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => ask(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>

        <form className="chatbot-form" onSubmit={onSubmit}>
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about grades, samples, orders…"
            maxLength={MAX_CHARS}
            aria-label="Your question"
            tabIndex={open ? 0 : -1}
          />
          <button type="submit" disabled={loading || !input.trim()} aria-label="Send" tabIndex={open ? 0 : -1}>
            <Send size={17} />
          </button>
        </form>
        <p className="chatbot-disclaimer">
          {BOT_NAME} is an AI assistant by Golden Bark Exports. For quotes and detailed enquiries, please contact our team.
        </p>
      </section>
    </>
  );
}
