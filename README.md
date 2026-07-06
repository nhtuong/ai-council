# AI Council — Hỏi một lần, nghe cả hội đồng

Web trợ lý hỏi song song **ChatGPT, Gemini, Grok, Claude** rồi tự động tổng hợp thành 1 câu trả lời (đồng thuận, khác biệt, đánh giá độ tin cậy).

## Kiến trúc

- **Frontend:** React + Vite (thư mục `src/`)
- **Backend:** Vercel Serverless Functions (thư mục `api/`)
  - `api/chat.js` — proxy gọi 4 API AI, **key nằm ở server, không lộ ra trình duyệt**
  - `api/status.js` — báo cho frontend biết AI nào đã có key

## Triển khai lên Vercel (5 phút)

### Cách 1 — Qua GitHub (khuyến nghị)

1. Đẩy code lên GitHub:
   ```bash
   git init && git add . && git commit -m "AI Council"
   git branch -M main
   git remote add origin https://github.com/<username>/ai-council.git
   git push -u origin main
   ```
2. Vào [vercel.com](https://vercel.com) → **Add New → Project** → chọn repo `ai-council`.
3. Vercel tự nhận diện Vite — không cần chỉnh gì, bấm **Deploy**.
4. Vào **Settings → Environment Variables**, thêm các key (chỉ cần key của AI bạn muốn dùng):

   | Tên biến            | Lấy key tại                          |
   |---------------------|--------------------------------------|
   | `ANTHROPIC_API_KEY` | console.anthropic.com                |
   | `OPENAI_API_KEY`    | platform.openai.com/api-keys         |
   | `GEMINI_API_KEY`    | aistudio.google.com/apikey           |
   | `XAI_API_KEY`       | console.x.ai                         |

5. **Deployments → Redeploy** để biến môi trường có hiệu lực. Xong!

### Cách 2 — Qua Vercel CLI

```bash
npm i -g vercel
vercel login
vercel                                    # deploy bản preview
vercel env add ANTHROPIC_API_KEY          # lặp lại cho từng key
vercel env add OPENAI_API_KEY
vercel env add GEMINI_API_KEY
vercel env add XAI_API_KEY
vercel --prod                             # deploy chính thức
```

## Chạy local

```bash
npm install
npm i -g vercel
vercel dev        # chạy cả frontend + serverless functions tại localhost:3000
```

Tạo file `.env.local` để test key ở local (đã có trong `.gitignore`):

```
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
GEMINI_API_KEY=AIza...
XAI_API_KEY=xai-...
```

## Ghi chú

- Không cần đủ 4 key — app tự phát hiện AI nào sẵn sàng và chỉ hỏi những AI đó.
- Người dùng cuối cũng có thể tự nhập key cá nhân trong ⚙️ Cài đặt (key chỉ giữ trong phiên, không lưu).
- Đổi model: sửa object `MODELS` trong `api/chat.js` và `PROVIDERS` trong `src/App.jsx`.
- Thêm AI mới (DeepSeek, Mistral…): thêm 1 nhánh trong `api/chat.js` (chuẩn OpenAI-compatible chỉ mất ~5 dòng) và 1 mục trong `PROVIDERS`.

## Gợi ý nâng cấp

- Streaming (SSE) để hiển thị câu trả lời dần dần
- Đăng nhập + lưu lịch sử vào database (Vercel Postgres / Supabase)
- Chấm điểm câu trả lời và thống kê AI nào "thắng" nhiều nhất
