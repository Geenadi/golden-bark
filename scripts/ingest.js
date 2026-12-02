// Stage 1 of RAG: read knowledge/*.md, split into chunks, embed them and save rag/index.json.
// Run with: npm run ingest   (re-run whenever you edit the knowledge files)
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { chunkMarkdown, embed, EMBEDDING_MODEL, EMBEDDING_DIM } from '../rag/core.js';

const KNOWLEDGE_DIR = new URL('../knowledge/', import.meta.url);
const INDEX_FILE = new URL('../rag/index.json', import.meta.url);

const files = (await readdir(KNOWLEDGE_DIR)).filter((f) => f.endsWith('.md')).sort();
const chunks = [];
for (const file of files) {
  const markdown = await readFile(new URL(file, KNOWLEDGE_DIR), 'utf8');
  chunks.push(...chunkMarkdown(markdown, file));
}
console.log(`Read ${files.length} files → ${chunks.length} chunks. Embedding with ${EMBEDDING_MODEL}…`);

const vectors = await embed(chunks.map((c) => c.text), 'RETRIEVAL_DOCUMENT');
const index = {
  model: EMBEDDING_MODEL,
  dimensions: EMBEDDING_DIM,
  createdAt: new Date().toISOString(),
  chunks: chunks.map((c, i) => ({
    ...c,
    // Round to keep the file small; 6 decimals is far more precision than retrieval needs.
    embedding: vectors[i].map((v) => Number(v.toFixed(6))),
  })),
};

await writeFile(INDEX_FILE, JSON.stringify(index));
console.log(`Saved ${index.chunks.length} chunks to rag/index.json`);
