// api/status.js — cho frontend biết server đã có key của AI nào
// (chỉ trả về true/false, không bao giờ trả về key)

export default function handler(req, res) {
  res.status(200).json({
    claude: Boolean(process.env.ANTHROPIC_API_KEY),
    openai: Boolean(process.env.OPENAI_API_KEY),
    gemini: Boolean(process.env.GEMINI_API_KEY),
    grok: Boolean(process.env.XAI_API_KEY),
  });
}
