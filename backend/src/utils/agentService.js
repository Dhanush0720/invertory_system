const { GoogleGenerativeAI } = require('@google/generative-ai');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

// ── Guard: warn early if key is missing ──────────────────────────────────────
if (!process.env.GEMINI_API_KEY) {
  console.warn('⚠️  GEMINI_API_KEY is not set. Gemini fallback will be unavailable.');
}
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

// ── Shared model factory ──────────────────────────────────────────────────────
function getGeminiModel(json = true) {
  return genAI.getGenerativeModel({
    model: 'gemini-3.6-flash',
    generationConfig: json ? { responseMimeType: 'application/json' } : {}
  });
}

// ── Retry helper for 429 Rate-Limit errors ────────────────────────────────────
async function withGeminiRetry(fn, maxRetries = 3) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const isRateLimit = err?.status === 429;
      const retryDelay = parseInt(err?.errorDetails?.find(d => d.retryDelay)?.retryDelay) || 15;
      if (isRateLimit && attempt < maxRetries) {
        console.warn(`⏳ Gemini rate-limited. Retrying in ${retryDelay}s (attempt ${attempt}/${maxRetries})...`);
        await new Promise(r => setTimeout(r, retryDelay * 1000));
      } else {
        throw err;
      }
    }
  }
}

// ── Ollama helper with timeout ────────────────────────────────────────────────
async function callOllama(prompt, format = 'json', timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('http://localhost:11434/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'llama3.2', prompt, stream: false, ...(format ? { format } : {}) }),
      signal: controller.signal
    });
    clearTimeout(timer);
    return res;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

// ── Strip LLM markdown artifacts ──────────────────────────────────────────────
function cleanJSON(raw) {
  return raw.replace(/```json/gi, '').replace(/```/g, '').trim();
}

// ─────────────────────────────────────────────────────────────────────────────
/**
 * parseInvoiceVision
 * Reads a receipt image and extracts item details via Gemini Vision.
 */
async function parseInvoiceVision(base64Image, mimeType) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured in the backend environment (.env). Please set it to enable receipt scanning.');
  }

  const categories = [
    'Stationary', 'Electrical', 'NETWORK', 'CONSTRUCTION', 'GENERAL MAINTENANCE',
    'PLUMBING', 'LAB PURCHESE', 'PAINTER', 'PAINT', 'SANITARY',
    'CARPENTER', 'LAB PURCHASING', 'TRANSPORTATION', 'Electronics',
    'Civil WORK', 'SPORTS ITEMS', 'SPORTS MAINTENANCE', 'FURNITURE',
    'MEDICINES', 'LIBRARY', 'EXAM CELL', 'CANTEEN', 'UPS', 'SOLAR',
    'AMC', 'FIRST AID', 'CC WORK', 'MAJOR INSTALLATIONS', 'PERIODICAL MAINTENANCE',
    'TEMPLE WORK', 'OTHER'
  ];

  const uomOptions = ['Nos', 'Kg', 'Litres', 'Metres', 'Box', 'Set', 'Pair', 'Roll', 'Packet', 'Bundle'];

  const systemPrompt = `You are Nirvahana, checking an invoice.
Extract all line items from the provided bill/invoice image.
Analyze the image carefully to find all items, their quantities, unit prices, and brands.
Also extract general invoice metadata like the bill number, vendor/shop name, and purchase date.

For each item, try to map its description to one of the following category segments (choose the best match from this list, or default to "OTHER" if none fit):
Category Segments: ${JSON.stringify(categories)}

For each item, try to map its unit of measurement to one of the following options (choose the best match from this list, or default to "Nos" if none fit):
UOM Options: ${JSON.stringify(uomOptions)}

Return perfectly pure JSON with NO markdown tags.

JSON schema:
{
  "billNo": "String (invoice/receipt number, or empty if not found)",
  "shopName": "String (Name of the store/vendor, or empty if not found)",
  "dateOfPurchase": "String (YYYY-MM-DD format, date of purchase/invoice, or empty if not found)",
  "items": [
    {
      "itemName": "String (name of the product)",
      "company": "String (brand/manufacturer of the product, or empty if not found)",
      "quantityPurchased": Number (quantity of the item, default to 1 if not specified),
      "unitPrice": Number (price per unit, default to 0 if not specified),
      "segment": "String (the category segment matched from the Category Segments list)",
      "uom": "String (the UOM option matched from the UOM Options list)"
    }
  ]
}`;

  const imagePart = { inlineData: { data: base64Image, mimeType } };

  try {
    const result = await withGeminiRetry(() =>
      getGeminiModel(true).generateContent([systemPrompt, imagePart])
    );
    const text = cleanJSON(result.response.text());
    return JSON.parse(text);
  } catch (e) {
    console.error('Vision AI Error:', e?.message || e);
    throw e;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
/**
 * generateFinancialForecast
 * Generates a 30-day cost projection from recent distributions.
 */
async function generateFinancialForecast(distributionData) {
  const prompt = `You are Nirvahana, a college financial forecaster.
Analyze the following JSON of recent distributions.
Calculate the average daily cost and extrapolate to the next 30 days.

CRITICAL INSTRUCTION: Never show your mathematical work or chain of thought. Never start with "Greetings".
Your ENTIRE response MUST be exactly 1 or 2 concise, executive-ready sentences.
Start exactly with "Based on recent trends," and use the Indian Rupee (₹) symbol.

Distributions Data:
${JSON.stringify(distributionData)}`;

  try {
    const result = await withGeminiRetry(() =>
      getGeminiModel(false).generateContent(prompt)
    );
    return result.response.text().trim().replace(/\*\*/g, '');
  } catch (e) {
    console.error('Forecast AI Error:', e?.message || e);
    return 'Nirvahana is currently calibrating its forecast algorithms. Try again later.';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
/**
 * askNirvahana
 * Natural language Q&A — tries Ollama first, falls back to Gemini.
 */
async function askNirvahana(question, inventorySnapshot) {
  const systemPrompt = `You are Nirvahana, an advanced autonomous AI managing the college inventory.
Answer the user's question clearly, professionally, and concisely based ONLY on the provided JSON inventory data.
Return plain text only — no markdown, no bullet symbols. Always use Indian Rupees (₹) and Indian numbering.`;
  const prompt = `${systemPrompt}\n\nInventory Snapshot:\n${JSON.stringify(inventorySnapshot)}\n\nUser Question: ${question}`;

  // Try Ollama first
  try {
    const res = await callOllama(prompt, '', 15000);
    if (res.ok) {
      const data = await res.json();
      if (data.response && data.response.trim().length > 0) {
        return { answer: data.response.trim(), source: 'ollama' };
      }
    }
  } catch (_) {
    // fall through
  }

  // Gemini fallback
  try {
    const result = await withGeminiRetry(() =>
      getGeminiModel(false).generateContent(prompt)
    );
    return { answer: result.response.text().trim(), source: 'gemini' };
  } catch (e) {
    console.error('Ask Nirvahana Gemini Error:', e?.message || e);
    throw new Error('Nirvahana AI is temporarily unavailable. Please try again shortly.');
  }
}

module.exports = { parseInvoiceVision, generateFinancialForecast, askNirvahana };