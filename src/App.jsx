import { useState, useRef, useEffect } from "react";

/* ============================================================
   AI COUNCIL — Hội đồng AI (bản deploy Vercel)
   Hỏi 1 lần → 4 AI trả lời song song → 1 bản tổng hợp
   Mọi request đi qua /api/chat (serverless proxy, key ở server)
   ============================================================ */

const PROVIDERS = {
  claude: {
    name: "Claude",
    vendor: "Anthropic",
    model: "claude-sonnet-4-6",
    color: "#D97757",
    envVar: "ANTHROPIC_API_KEY",
    keyHint: "sk-ant-... — lấy tại console.anthropic.com",
  },
  openai: {
    name: "ChatGPT",
    vendor: "OpenAI",
    model: "gpt-4o-mini",
    color: "#10A37F",
    envVar: "OPENAI_API_KEY",
    keyHint: "sk-... — lấy tại platform.openai.com/api-keys",
  },
  gemini: {
    name: "Gemini",
    vendor: "Google",
    model: "gemini-2.0-flash",
    color: "#4285F4",
    envVar: "GEMINI_API_KEY",
    keyHint: "AIza... — lấy tại aistudio.google.com/apikey",
  },
  grok: {
    name: "Grok",
    vendor: "xAI",
    model: "grok-3",
    color: "#A9B4D4",
    envVar: "XAI_API_KEY",
    keyHint: "xai-... — lấy tại console.x.ai",
  },
};

const ORDER = ["claude", "openai", "gemini", "grok"];

/* ---------------- Gọi API qua proxy ---------------- */

async function callProvider(id, prompt, keys) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: id,
      prompt,
      key: keys[id]?.trim() || undefined,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data.text || "";
}

function friendlyError(e) {
  const m = String(e?.message || e);
  if (e?.status === 504) return "Quá thời gian chờ (60 giây).";
  if (e?.status === 401 || m.includes("401") || m.includes("key"))
    return m.includes("Chưa có API key")
      ? m
      : "API key sai hoặc chưa được cấp quyền.";
  if (e?.status === 429 || m.includes("429"))
    return "Vượt giới hạn tốc độ hoặc hết quota.";
  if (m.includes("Failed to fetch")) return "Không kết nối được máy chủ.";
  return "Lỗi: " + m.slice(0, 200);
}

// Chẩn đoán chi tiết khi bấm "Kiểm tra kết nối"
function diagnose(id, e) {
  const m = String(e?.message || e);
  const s = e?.status;
  if (m.includes("Failed to fetch"))
    return "Không gọi được /api/chat — nếu đang chạy `npm run dev` thuần Vite thì serverless functions chưa chạy; hãy dùng `vercel dev` (local) hoặc test trên bản đã deploy.";
  if (m.includes("Chưa có API key"))
    return `Server chưa có key: thêm biến môi trường trên Vercel (Settings → Environment Variables) rồi bấm Redeploy, hoặc nhập key vào ô bên trên.`;
  if (s === 401 || m.includes("401") || m.includes("invalid_api_key") || m.includes("API key not valid"))
    return "Key sai hoặc đã bị thu hồi. Copy lại key mới, chú ý không dính khoảng trắng đầu/cuối.";
  if (m.includes("insufficient_quota"))
    return "Tài khoản hết credit — cần nạp thêm tại trang billing của nhà cung cấp.";
  if (s === 429 || m.includes("429"))
    return "Bị giới hạn tốc độ hoặc hết quota. Chờ 1 phút rồi thử lại; nếu vẫn lỗi thì kiểm tra billing.";
  if (s === 403 || m.includes("403"))
    return id === "gemini"
      ? "Key bị chặn quyền — vào aistudio.google.com/apikey kiểm tra API restrictions của key (phải cho phép Generative Language API)."
      : "Key không có quyền truy cập model này. Kiểm tra quyền của key trong console nhà cung cấp.";
  if (m.includes("model") && (m.includes("not found") || m.includes("404")))
    return "Model không tồn tại với tài khoản này — đổi tên model trong api/chat.js (MODELS).";
  if (s === 504) return "Quá thời gian chờ — thử lại.";
  return "Lỗi: " + m.slice(0, 220);
}

/* ---------------- Markdown mini-renderer ---------------- */

function renderInline(text, keyBase) {
  const parts = [];
  let rest = text;
  let i = 0;
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/;
  while (rest.length) {
    const m = rest.match(re);
    if (!m) {
      parts.push(rest);
      break;
    }
    if (m.index > 0) parts.push(rest.slice(0, m.index));
    const tok = m[0];
    if (tok.startsWith("**"))
      parts.push(<strong key={`${keyBase}-b${i}`}>{tok.slice(2, -2)}</strong>);
    else
      parts.push(
        <code key={`${keyBase}-c${i}`} className="md-code">
          {tok.slice(1, -1)}
        </code>
      );
    rest = rest.slice(m.index + tok.length);
    i++;
  }
  return parts;
}

function Markdown({ text }) {
  if (!text) return null;
  const blocks = [];
  const lines = text.split("\n");
  let i = 0,
    k = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(
        <pre key={k++} className="md-pre">
          <code>{buf.join("\n")}</code>
        </pre>
      );
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) {
      blocks.push(
        <div key={k++} className={`md-h md-h${h[1].length}`}>
          {renderInline(h[2], k)}
        </div>
      );
      i++;
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={k++} className="md-ul">
          {items.map((it, j) => (
            <li key={j}>{renderInline(it, `${k}-${j}`)}</li>
          ))}
        </ul>
      );
      continue;
    }
    if (line.trim() === "") {
      i++;
      continue;
    }
    const buf = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,4})\s|^\s*([-*]|\d+\.)\s|^```/.test(lines[i])
    ) {
      buf.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={k++} className="md-p">
        {renderInline(buf.join(" "), k)}
      </p>
    );
  }
  return <div>{blocks}</div>;
}

/* ---------------- Prompt tổng hợp ---------------- */

function buildSynthesisPrompt(question, answers) {
  const body = answers
    .map((a) => `### ${a.name} (${a.vendor}):\n${a.text}`)
    .join("\n\n");
  return `Bạn là trọng tài phân tích của một "hội đồng AI". Dưới đây là câu hỏi của người dùng và câu trả lời từ ${answers.length} AI khác nhau.

CÂU HỎI: ${question}

${body}

NHIỆM VỤ — trả lời bằng tiếng Việt, định dạng Markdown, đúng cấu trúc sau:

## Tổng hợp
(1 câu trả lời hoàn chỉnh, kết hợp điểm mạnh của tất cả các nguồn)

## Đồng thuận
(các AI nhất trí về điều gì — gạch đầu dòng)

## Khác biệt
(AI nào nói khác và khác thế nào — nếu không có, ghi "Không có mâu thuẫn đáng kể")

## Đánh giá
(câu trả lời nào đầy đủ/chính xác nhất và vì sao — ngắn gọn)`;
}

/* ---------------- CSS ---------------- */

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Sora:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap');

  :root{
    --bg:#0B1020; --surface:#121A30; --surface2:#182238; --line:#243052;
    --text:#E9EDF9; --muted:#8D97B8; --acc1:#4F6BFF; --acc2:#9B5CFF;
    --ok:#3DD68C; --err:#FF6B6B;
  }
  [data-theme="light"]{
    --bg:#F3F5FB; --surface:#FFFFFF; --surface2:#EDF0FA; --line:#D8DEF0;
    --text:#151B30; --muted:#5C6685; --acc1:#3D57E8; --acc2:#7E3FE0;
  }
  body{margin:0;}
  .ac-root{min-height:100vh;background:var(--bg);color:var(--text);
    font-family:'Inter',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
    transition:background .25s,color .25s;}
  .ac-wrap{max-width:1100px;margin:0 auto;padding:20px 16px 64px;}
  .ac-display{font-family:'Sora','Inter',sans-serif;}
  .ac-mono{font-family:'JetBrains Mono',monospace;}

  .ac-header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 0 22px;}
  .ac-logo{display:flex;align-items:center;gap:10px;}
  .ac-logo-mark{width:34px;height:34px;border-radius:10px;
    background:linear-gradient(135deg,var(--acc1),var(--acc2));
    display:flex;align-items:center;justify-content:center;font-weight:700;color:#fff;font-size:15px;}
  .ac-logo h1{font-size:18px;font-weight:700;margin:0;letter-spacing:.2px;}
  .ac-logo span{display:block;font-size:11px;color:var(--muted);font-weight:500;}

  .ac-iconbtn{background:var(--surface);border:1px solid var(--line);color:var(--text);
    border-radius:10px;padding:8px 12px;font-size:13px;cursor:pointer;font-weight:500;}
  .ac-iconbtn:hover{border-color:var(--acc1);}
  .ac-iconbtn:focus-visible,.ac-btn:focus-visible,.ac-chip:focus-visible,.ac-tab:focus-visible,
  .ac-input:focus-visible,.ac-key:focus-visible{outline:2px solid var(--acc1);outline-offset:2px;}

  .ac-ask{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:16px;}
  .ac-input{width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--line);
    border-radius:12px;color:var(--text);font-size:15px;padding:13px 14px;resize:vertical;
    min-height:76px;font-family:inherit;}
  .ac-input::placeholder{color:var(--muted);}
  .ac-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;}
  .ac-chip{display:flex;align-items:center;gap:7px;border:1px solid var(--line);background:var(--surface2);
    color:var(--muted);border-radius:999px;padding:6px 13px;font-size:13px;cursor:pointer;font-weight:500;}
  .ac-chip.on{color:var(--text);border-color:var(--chipc);}
  .ac-dot{width:8px;height:8px;border-radius:50%;background:var(--chipc);opacity:.35;}
  .ac-chip.on .ac-dot{opacity:1;}
  .ac-chip .nokey{font-size:10px;color:var(--err);}
  .ac-askrow{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px;flex-wrap:wrap;}
  .ac-btn{background:linear-gradient(135deg,var(--acc1),var(--acc2));color:#fff;border:none;
    border-radius:12px;padding:12px 22px;font-size:15px;font-weight:600;cursor:pointer;
    font-family:'Sora',sans-serif;}
  .ac-btn:disabled{opacity:.5;cursor:not-allowed;}
  .ac-btn.ghost{background:var(--surface2);color:var(--text);border:1px solid var(--line);font-weight:500;}
  .ac-hint{font-size:12px;color:var(--muted);}

  .ac-verdict{margin-top:22px;border-radius:18px;padding:1.5px;
    background:linear-gradient(135deg,var(--acc1),var(--acc2));}
  .ac-verdict-in{background:var(--surface);border-radius:17px;padding:18px;}
  .ac-verdict-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}
  .ac-verdict-title{font-family:'Sora',sans-serif;font-weight:700;font-size:16px;}
  .ac-flow{display:flex;align-items:center;gap:5px;margin-left:auto;}
  .ac-flow .fdot{width:10px;height:10px;border-radius:50%;}
  .ac-flow .farrow{color:var(--muted);font-size:12px;margin:0 2px;}
  .ac-tabs{display:flex;gap:6px;margin:14px 0 6px;flex-wrap:wrap;}
  .ac-tab{background:var(--surface2);border:1px solid var(--line);color:var(--muted);
    border-radius:8px;padding:6px 12px;font-size:12.5px;cursor:pointer;font-weight:500;}
  .ac-tab.on{color:var(--text);border-color:var(--acc1);}

  .ac-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:14px;margin-top:18px;}
  .ac-card{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:15px;
    display:flex;flex-direction:column;min-height:130px;animation:acIn .35s ease both;}
  @keyframes acIn{from{opacity:0;transform:translateY(6px);}to{opacity:1;transform:none;}}
  @media (prefers-reduced-motion: reduce){.ac-card{animation:none;}}
  .ac-card-head{display:flex;align-items:center;gap:9px;}
  .ac-avatar{width:26px;height:26px;border-radius:8px;display:flex;align-items:center;justify-content:center;
    font-size:11px;font-weight:700;color:#0B1020;}
  .ac-card-name{font-weight:600;font-size:14px;}
  .ac-card-model{font-size:11px;color:var(--muted);}
  .ac-card-meta{margin-left:auto;display:flex;align-items:center;gap:8px;font-size:11px;color:var(--muted);}
  .ac-copy{background:none;border:none;color:var(--muted);cursor:pointer;font-size:12px;padding:3px 6px;border-radius:6px;}
  .ac-copy:hover{color:var(--text);background:var(--surface2);}
  .ac-card-body{margin-top:10px;font-size:13.5px;line-height:1.62;flex:1;max-height:340px;overflow:auto;}
  .ac-err{color:var(--err);font-size:13px;}
  .ac-skel{height:11px;border-radius:6px;background:var(--surface2);margin:9px 0;overflow:hidden;position:relative;}
  .ac-skel::after{content:"";position:absolute;inset:0;
    background:linear-gradient(90deg,transparent,rgba(255,255,255,.08),transparent);
    animation:acShim 1.2s infinite;}
  @keyframes acShim{from{transform:translateX(-100%);}to{transform:translateX(100%);}}

  .md-p{margin:0 0 9px;} .md-ul{margin:0 0 9px;padding-left:20px;} .md-ul li{margin:3px 0;}
  .md-h{font-family:'Sora',sans-serif;font-weight:600;margin:13px 0 7px;}
  .md-h2{font-size:15px;color:var(--acc2);} .md-h3{font-size:14px;} .md-h1{font-size:16px;} .md-h4{font-size:13px;}
  [data-theme="light"] .md-h2{color:var(--acc1);}
  .md-code{font-family:'JetBrains Mono',monospace;font-size:12px;background:var(--surface2);
    padding:1.5px 5px;border-radius:5px;}
  .md-pre{background:var(--surface2);border:1px solid var(--line);border-radius:10px;padding:11px;
    overflow:auto;font-size:12px;font-family:'JetBrains Mono',monospace;line-height:1.5;}

  .ac-history{margin-top:26px;}
  .ac-history h3{font-size:13px;color:var(--muted);font-weight:600;margin:0 0 8px;text-transform:uppercase;letter-spacing:.6px;}
  .ac-hitem{width:100%;text-align:left;background:var(--surface);border:1px solid var(--line);color:var(--text);
    border-radius:10px;padding:10px 13px;font-size:13px;cursor:pointer;margin-bottom:7px;font-family:inherit;}
  .ac-hitem:hover{border-color:var(--acc1);}

  .ac-modal-bg{position:fixed;inset:0;background:rgba(5,8,18,.66);display:flex;align-items:center;
    justify-content:center;padding:16px;z-index:50;}
  .ac-modal{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:20px;
    width:100%;max-width:520px;max-height:88vh;overflow:auto;}
  .ac-modal h2{font-family:'Sora',sans-serif;font-size:17px;margin:0 0 4px;}
  .ac-modal .sub{font-size:12.5px;color:var(--muted);margin:0 0 16px;}
  .ac-keyrow{margin-bottom:14px;}
  .ac-keyrow label{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;margin-bottom:6px;}
  .ac-key{width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--line);
    border-radius:10px;color:var(--text);font-size:13px;padding:10px 12px;font-family:'JetBrains Mono',monospace;}
  .ac-keyhint{font-size:11px;color:var(--muted);margin-top:4px;}
  .ac-keytest{font-size:12px;margin-top:5px;}
  .ac-select{background:var(--surface2);border:1px solid var(--line);color:var(--text);border-radius:9px;
    padding:7px 10px;font-size:13px;font-family:inherit;}
`;

function Skeleton() {
  return (
    <div>
      <div className="ac-skel" style={{ width: "92%" }} />
      <div className="ac-skel" style={{ width: "78%" }} />
      <div className="ac-skel" style={{ width: "85%" }} />
      <div className="ac-skel" style={{ width: "55%" }} />
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useState("dark");
  const [serverKeys, setServerKeys] = useState({}); // key nào đã có sẵn trên Vercel
  const [keys, setKeys] = useState({
    claude: "",
    openai: "",
    gemini: "",
    grok: "",
  });
  const [selected, setSelected] = useState({
    claude: true,
    openai: true,
    gemini: true,
    grok: true,
  });
  const [arbiter, setArbiter] = useState("claude");
  const [question, setQuestion] = useState("");
  const [results, setResults] = useState({});
  const [synth, setSynth] = useState(null);
  const [askedQ, setAskedQ] = useState("");
  const [running, setRunning] = useState(false);
  const [tab, setTab] = useState("synth");
  const [history, setHistory] = useState([]);
  const [showSettings, setShowSettings] = useState(false);
  const [keyTest, setKeyTest] = useState({});
  const [copied, setCopied] = useState("");
  const lastExchange = useRef(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then(setServerKeys)
      .catch(() => {});
  }, []);

  const hasKey = (id) => serverKeys[id] || keys[id]?.trim();
  const activeIds = ORDER.filter((id) => selected[id]);
  const usableIds = activeIds.filter(hasKey);

  async function ask(followUp = false) {
    const q = question.trim();
    if (!q || running || usableIds.length === 0) return;

    let prompt = q;
    if (followUp && lastExchange.current) {
      prompt = `Ngữ cảnh — câu hỏi trước: "${lastExchange.current.q}"\nTóm tắt câu trả lời trước: ${lastExchange.current.a.slice(0, 1200)}\n\nCâu hỏi tiếp theo: ${q}`;
    }

    setRunning(true);
    setAskedQ(q);
    setSynth(null);
    setTab("synth");
    const init = {};
    usableIds.forEach((id) => (init[id] = { status: "loading" }));
    setResults(init);

    const settled = await Promise.allSettled(
      usableIds.map(async (id) => {
        const s = performance.now();
        const text = await callProvider(id, prompt, keys);
        return { id, text, ms: Math.round(performance.now() - s) };
      })
    );

    const done = {};
    const answers = [];
    settled.forEach((r, i) => {
      const id = usableIds[i];
      if (r.status === "fulfilled") {
        done[id] = { status: "done", text: r.value.text, ms: r.value.ms };
        answers.push({
          name: PROVIDERS[id].name,
          vendor: PROVIDERS[id].vendor,
          text: r.value.text,
        });
      } else {
        done[id] = { status: "error", error: friendlyError(r.reason) };
      }
    });
    setResults(done);

    if (answers.length >= 1) {
      setSynth({ status: "loading" });
      try {
        const arb = hasKey(arbiter)
          ? arbiter
          : ORDER.find(hasKey) || "claude";
        const text = await callProvider(
          arb,
          buildSynthesisPrompt(q, answers),
          keys
        );
        setSynth({ status: "done", text, arb });
        lastExchange.current = { q, a: text };
        setHistory((h) => [
          { q, results: done, synth: { status: "done", text, arb } },
          ...h,
        ]);
      } catch (e) {
        setSynth({ status: "error", error: friendlyError(e) });
      }
    } else {
      setSynth({
        status: "error",
        error: "Không AI nào trả lời thành công nên chưa thể tổng hợp.",
      });
    }
    setRunning(false);
  }

  function copy(text, tag) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(tag);
      setTimeout(() => setCopied(""), 1500);
    });
  }

  async function testKey(id) {
    setKeyTest((t) => ({ ...t, [id]: { state: "loading" } }));
    try {
      await callProvider(id, "Trả lời đúng 1 từ: OK", keys);
      setKeyTest((t) => ({ ...t, [id]: { state: "ok" } }));
    } catch (e) {
      setKeyTest((t) => ({
        ...t,
        [id]: { state: "fail", detail: diagnose(id, e) },
      }));
    }
  }

  function loadHistory(item) {
    setAskedQ(item.q);
    setResults(item.results);
    setSynth(item.synth);
    setQuestion(item.q);
    setTab("synth");
  }

  const doneCount = Object.values(results).filter(
    (r) => r.status === "done"
  ).length;

  return (
    <div className="ac-root">
      <style>{CSS}</style>
      <div className="ac-wrap">
        {/* Header */}
        <div className="ac-header">
          <div className="ac-logo">
            <div className="ac-logo-mark ac-display">4×</div>
            <div>
              <h1 className="ac-display">AI Council</h1>
              <span>Hỏi một lần — nghe cả hội đồng</span>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              className="ac-iconbtn"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label="Đổi giao diện sáng/tối"
            >
              {theme === "dark" ? "☀️ Sáng" : "🌙 Tối"}
            </button>
            <button className="ac-iconbtn" onClick={() => setShowSettings(true)}>
              ⚙️ Cài đặt API
            </button>
          </div>
        </div>

        {/* Ask panel */}
        <div className="ac-ask">
          <textarea
            className="ac-input"
            placeholder="Nhập câu hỏi của bạn… (Enter để gửi, Shift+Enter xuống dòng)"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(false);
              }
            }}
          />
          <div className="ac-chips">
            {ORDER.map((id) => {
              const p = PROVIDERS[id];
              const noKey = !hasKey(id);
              return (
                <button
                  key={id}
                  className={`ac-chip ${selected[id] ? "on" : ""}`}
                  style={{ "--chipc": p.color }}
                  onClick={() => setSelected((s) => ({ ...s, [id]: !s[id] }))}
                >
                  <span className="ac-dot" />
                  {p.name}
                  {selected[id] && noKey && (
                    <span className="nokey">thiếu key</span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="ac-askrow">
            <div className="ac-hint">
              Sẽ hỏi {usableIds.length}/{activeIds.length} AI · Trọng tài tổng
              hợp:{" "}
              <select
                className="ac-select"
                value={arbiter}
                onChange={(e) => setArbiter(e.target.value)}
              >
                {ORDER.map((id) => (
                  <option key={id} value={id}>
                    {PROVIDERS[id].name}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {lastExchange.current && (
                <button
                  className="ac-btn ghost"
                  disabled={running || !question.trim()}
                  onClick={() => ask(true)}
                >
                  Hỏi tiếp ↳
                </button>
              )}
              <button
                className="ac-btn"
                disabled={running || !question.trim() || usableIds.length === 0}
                onClick={() => ask(false)}
              >
                {running ? "Đang hỏi hội đồng…" : "Hỏi tất cả →"}
              </button>
            </div>
          </div>
        </div>

        {/* Verdict / synthesis */}
        {(synth || running) && (
          <div className="ac-verdict">
            <div className="ac-verdict-in">
              <div className="ac-verdict-head">
                <div className="ac-verdict-title ac-display">
                  Phán quyết của hội đồng
                </div>
                <div className="ac-flow" aria-hidden="true">
                  {usableIds.map((id, i) => (
                    <span
                      key={id}
                      style={{ display: "flex", alignItems: "center" }}
                    >
                      <span
                        className="fdot"
                        style={{
                          background: PROVIDERS[id].color,
                          opacity: results[id]?.status === "done" ? 1 : 0.3,
                        }}
                      />
                      {i < usableIds.length - 1 && (
                        <span className="farrow">·</span>
                      )}
                    </span>
                  ))}
                  <span className="farrow">→</span>
                  <span
                    className="fdot"
                    style={{
                      background:
                        "linear-gradient(135deg,var(--acc1),var(--acc2))",
                    }}
                  />
                </div>
              </div>

              {synth?.status === "done" && (
                <>
                  <div className="ac-tabs">
                    <button
                      className={`ac-tab ${tab === "synth" ? "on" : ""}`}
                      onClick={() => setTab("synth")}
                    >
                      Bản tổng hợp
                    </button>
                    <button
                      className={`ac-tab ${tab === "raw" ? "on" : ""}`}
                      onClick={() => setTab("raw")}
                    >
                      Xem Markdown thô
                    </button>
                    <button
                      className="ac-tab"
                      onClick={() => copy(synth.text, "synth")}
                    >
                      {copied === "synth" ? "Đã copy ✓" : "Copy tổng hợp"}
                    </button>
                    <span
                      className="ac-hint"
                      style={{ marginLeft: "auto", alignSelf: "center" }}
                    >
                      Trọng tài: {PROVIDERS[synth.arb]?.name}
                    </span>
                  </div>
                  {tab === "synth" ? (
                    <Markdown text={synth.text} />
                  ) : (
                    <pre className="md-pre">{synth.text}</pre>
                  )}
                </>
              )}
              {(synth?.status === "loading" || (running && !synth)) && (
                <div style={{ marginTop: 10 }}>
                  <div className="ac-hint" style={{ marginBottom: 6 }}>
                    {doneCount}/{usableIds.length} AI đã trả lời — trọng tài sẽ
                    tổng hợp ngay khi đủ dữ liệu…
                  </div>
                  <Skeleton />
                </div>
              )}
              {synth?.status === "error" && (
                <p className="ac-err" style={{ marginTop: 10 }}>
                  {synth.error}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Provider cards */}
        {askedQ && (
          <div className="ac-grid">
            {usableIds.map((id) => {
              const p = PROVIDERS[id];
              const r = results[id] || {};
              return (
                <div className="ac-card" key={id}>
                  <div className="ac-card-head">
                    <div className="ac-avatar" style={{ background: p.color }}>
                      {p.name[0]}
                    </div>
                    <div>
                      <div className="ac-card-name">{p.name}</div>
                      <div className="ac-card-model ac-mono">{p.model}</div>
                    </div>
                    <div className="ac-card-meta">
                      {r.status === "done" && (
                        <span className="ac-mono">
                          {(r.ms / 1000).toFixed(1)}s
                        </span>
                      )}
                      {r.status === "done" && (
                        <button
                          className="ac-copy"
                          onClick={() => copy(r.text, id)}
                        >
                          {copied === id ? "✓" : "Copy"}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="ac-card-body">
                    {r.status === "loading" && <Skeleton />}
                    {r.status === "done" && <Markdown text={r.text} />}
                    {r.status === "error" && <p className="ac-err">{r.error}</p>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* History */}
        {history.length > 0 && (
          <div className="ac-history">
            <h3>Lịch sử phiên này</h3>
            {history.map((h, i) => (
              <button key={i} className="ac-hitem" onClick={() => loadHistory(h)}>
                {h.q.length > 110 ? h.q.slice(0, 110) + "…" : h.q}
              </button>
            ))}
          </div>
        )}

        {/* Settings modal */}
        {showSettings && (
          <div className="ac-modal-bg" onClick={() => setShowSettings(false)}>
            <div className="ac-modal" onClick={(e) => e.stopPropagation()}>
              <h2>Cài đặt API key</h2>
              <p className="sub">
                Cách khuyến nghị: thêm key vào Environment Variables trên
                Vercel (an toàn nhất, cả nhóm dùng chung). Ô bên dưới chỉ dùng
                để nhập key cá nhân tạm trong phiên — không lưu vào máy.
              </p>
              {ORDER.map((id) => {
                const p = PROVIDERS[id];
                return (
                  <div className="ac-keyrow" key={id}>
                    <label>
                      <span
                        className="ac-dot"
                        style={{ "--chipc": p.color, opacity: 1 }}
                      />
                      {p.name} · {p.vendor}
                      {serverKeys[id] && (
                        <span style={{ color: "var(--ok)", fontSize: 11 }}>
                          ✓ đã cấu hình trên server ({p.envVar})
                        </span>
                      )}
                    </label>
                    <input
                      className="ac-key"
                      type="password"
                      placeholder={
                        serverKeys[id]
                          ? "Không cần nhập — server đã có key"
                          : p.keyHint
                      }
                      value={keys[id]}
                      onChange={(e) =>
                        setKeys((k) => ({ ...k, [id]: e.target.value }))
                      }
                    />
                    <div
                      style={{ display: "flex", gap: 10, alignItems: "center" }}
                    >
                      <button
                        className="ac-tab"
                        style={{ marginTop: 6 }}
                        onClick={() => testKey(id)}
                        disabled={!hasKey(id)}
                      >
                        Kiểm tra kết nối
                      </button>
                      <span className="ac-keytest">
                        {keyTest[id]?.state === "loading" && "Đang kiểm tra…"}
                        {keyTest[id]?.state === "ok" && (
                          <span style={{ color: "var(--ok)" }}>
                            Kết nối thành công ✓
                          </span>
                        )}
                      </span>
                    </div>
                    {keyTest[id]?.state === "fail" && (
                      <p
                        className="ac-err"
                        style={{ margin: "6px 0 0", fontSize: 12, lineHeight: 1.5 }}
                      >
                        ✕ {keyTest[id].detail}
                      </p>
                    )}
                  </div>
                );
              })}
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button className="ac-btn" onClick={() => setShowSettings(false)}>
                  Xong
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
