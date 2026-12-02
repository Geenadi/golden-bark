# Golden Bark Exports — Website

The website for Golden Bark Exports Pvt Ltd, a Ceylon cinnamon exporter in Ambalangoda, Sri Lanka. Built with React 19, Vite and Three.js, with an AI assistant that answers visitor questions using retrieval-augmented generation (RAG).

## Barkley — Golden Bark's official AI assistant (RAG chatbot)

Barkley answers questions about cinnamon grades, the production process, ordering and contact details. It always presents itself as an AI made by Golden Bark (an "AI" badge, an "Official Golden Bark assistant" label and a disclaimer), answers **only** from the company's own content, cites the sections it used, and sends visitors to the export team for anything it doesn't know, such as prices.

### Architecture

```
          ┌─────────────── Stage 1: indexing (npm run ingest) ───────────────┐
          │                                                                   │
knowledge/*.md ──► split into sections ──► Gemini embeddings ──► rag/index.json
                    (rag/core.js)          (RETRIEVAL_DOCUMENT)   (chunks + 768-d vectors)

          ┌─────────────── Stage 2: answering (POST /api/chat) ──────────────┐
          │                                                                   │
Visitor question ──► embed (RETRIEVAL_QUERY) ──► cosine similarity, top 4 ──► drop scores < 0.55
                                                                                     │
ChatBot.jsx ◄── streamed NDJSON (sources + text) ◄── Gemini Flash-Lite ◄── system rules + context + question
```

| Part | File | What it does |
|---|---|---|
| Knowledge base | `knowledge/*.md` | Company facts in Markdown, one `##` section per topic |
| RAG core | `rag/core.js` | Chunking, embeddings, cosine retrieval, system prompt |
| Indexer | `scripts/ingest.js` | Builds `rag/index.json` from the knowledge base |
| API | `api/chat.js` | Validates input, rate-limits, retrieves, streams the answer |
| Widget | `src/components/ChatBot.jsx` | Floating chat panel with suggestions and source labels |
| Icon | `src/components/BarkleyIcon.jsx` | SVG mark: a friendly bot face with a cinnamon leaf on its antenna |
| Evaluation | `scripts/eval.js` | Retrieval accuracy (Hit@1 / Hit@4) on 18 test questions |

### Design decisions

- **No vector database.** About 30 chunks fit in a JSON file and an in-memory search takes under a millisecond. A vector database (pgvector, Pinecone) becomes worth it at thousands of chunks.
- **Section-based chunking.** Each `##` section is one self-contained topic, and each chunk keeps its document title and heading, so retrieval matches whole ideas instead of arbitrary character windows.
- **Asymmetric embeddings.** Documents are embedded with `RETRIEVAL_DOCUMENT` and questions with `RETRIEVAL_QUERY`, which Gemini optimises for search.
- **Grounded answers.** The prompt restricts the model to the retrieved context. A similarity threshold stops weakly related chunks from being passed in, so out-of-scope questions get "I don't know, contact the team" instead of a guess.
- **Follow-up questions.** Retrieval uses the latest two user turns, so "what about H1?" still finds the right section.
- **Streaming.** The API streams newline-delimited JSON. Sources arrive first, then the answer text token by token.
- **Abuse limits.** Questions are capped at 500 characters, history at 6 turns, and each IP at 20 messages per 10 minutes (per serverless instance).

### Setup

1. Get a free API key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Copy `.env.example` to `.env.local` and paste the key:
   ```bash
   cp .env.example .env.local
   ```
3. Build the index (re-run whenever you edit `knowledge/`):
   ```bash
   npm run ingest
   ```
4. Start the site. The dev server also serves `/api/chat`:
   ```bash
   npm run dev
   ```
5. Check retrieval quality:
   ```bash
   npm run eval
   ```
   Add `-- --answers` to also print the generated answers.

### Deploying

The website and the bot are hosted separately:

- **Website:** static files on cPanel (Apache). `npm run build` and upload `dist/`. `public/.htaccess` makes page addresses like `/about` work on refresh.
- **Bot API:** only `api/chat.js` runs on Vercel. `vercel.json` skips the website build and bundles `rag/index.json` with the function.

1. Import the GitHub repository in Vercel and deploy.
2. In **Project → Settings → Environment Variables**, add `GEMINI_API_KEY` and `ALLOWED_ORIGINS` (the website's addresses, comma-separated). Only those sites can call the API.
3. Put `VITE_CHAT_API_URL=https://<project>.vercel.app/api/chat` in `.env.production`, then build the website for cPanel.

### Updating what the bot knows

Edit or add Markdown files in `knowledge/`, using `##` headings for each topic. Then run `npm run ingest`, check `npm run eval`, and commit the updated `rag/index.json`.

### Free-tier notes

The Gemini API free tier has per-minute and per-day request limits, and Google may use free-tier prompts to improve its products. That is acceptable here because the knowledge base is public website content. Don't put private data in `knowledge/`.

## Development

```bash
npm install
npm run dev      # http://localhost:3000
npm run build
npm run lint
```
