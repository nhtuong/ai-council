// api/chat.js — Vercel Serverless Function
// Proxy an toàn: key lưu trong Environment Variables của Vercel,
// không bao giờ lộ ra trình duyệt. Người dùng vẫn có thể tự nhập key
// riêng (gửi kèm trong body) nếu server chưa cấu hình.

const ENV_KEYS = {
  openai: "OPENAI_API_KEY",
  gemini: "GEMINI_API_KEY",
  grok: "XAI_API_KEY",
  claude: "ANTHROPIC_API_KEY",
};

const MODELS = {
  openai: "gpt-4o-mini",
  gemini: "gemini-2.0-flash",
  grok: "grok-3",
  claude: "claude-sonnet-4-6",
};

const TIMEOUT_MS = 55000; // dưới giới hạn 60s của Vercel

async function fetchJson(url, options, signal) {
  const res = await fetch(url, { ...options, signal });
  const body = await res.text();
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}: ${body.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return JSON.parse(body);
}

async function callOpenAIStyle(url, model, prompt, key, signal) {
  const data = await fetchJson(
    url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: 1000,
        messages: [{ role: "user", content: prompt }],
      }),
    },
    signal
  );
  return data.choices?.[0]?.message?.content || "";
}

async function callGemini(prompt, key, signal) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODELS.gemini}:generateContent?key=${encodeURIComponent(key)}`;
  const data = await fetchJson(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    },
    signal
  );
  return (
    data.candidates?.[0]?.content?.parts?.map((p) => p.text).join("\n") || ""
  );
}

async function callClaude(prompt, key, signal) {
  const data = await fetchJson(
    "https://api.anthropic.com/v1/messages",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODELS.claude,
        max_tokens: 1000,
        messages: [{ role: "user", content: prompt }],
      }),
    },
    signal
  );
  return (data.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Chỉ hỗ trợ POST" });
  }

  const { provider, prompt, key: userKey } = req.body || {};
  if (!provider || !MODELS[provider]) {
    return res.status(400).json({ error: "Thiếu hoặc sai provider" });
  }
  if (!prompt || typeof prompt !== "string" || prompt.length > 50000) {
    return res.status(400).json({ error: "Prompt không hợp lệ" });
  }

  const key = process.env[ENV_KEYS[provider]] || userKey;
  if (!key) {
    return res.status(401).json({
      error: `Chưa có API key cho ${provider}. Thêm biến môi trường ${ENV_KEYS[provider]} trên Vercel, hoặc nhập key trong Cài đặt.`,
    });
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);

  try {
    let text;
    if (provider === "openai")
      text = await callOpenAIStyle(
        "https://api.openai.com/v1/chat/completions",
        MODELS.openai,
        prompt,
        key,
        ctrl.signal
      );
    else if (provider === "grok")
      text = await callOpenAIStyle(
        "https://api.x.ai/v1/chat/completions",
        MODELS.grok,
        prompt,
        key,
        ctrl.signal
      );
    else if (provider === "gemini")
      text = await callGemini(prompt, key, ctrl.signal);
    else text = await callClaude(prompt, key, ctrl.signal);

    return res.status(200).json({ text, model: MODELS[provider] });
  } catch (e) {
    const status = e.name === "AbortError" ? 504 : e.status || 502;
    return res.status(status).json({ error: String(e.message || e) });
  } finally {
    clearTimeout(timer);
  }
}
