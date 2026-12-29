# TikTok Region Checker (Vercel)

Web tool siêu gọn (0 dependencies) giúp xác định **cụm máy chủ lưu trữ gốc (`StoreRegion` / TOS cluster)** của tài khoản TikTok — không bị đánh lừa bởi Proxy IP (`locationCreated`).

## Tính năng
- Nhận **link đầy đủ** (`tiktok.com/@.../video/...`), **link rút gọn** (`vt.tiktok.com`, `vm.tiktok.com`, `tiktok.com/t/...`), hoặc **dán thẳng Video ID 19 chữ số** (hỗ trợ dán nhiều dòng).
- Đọc trực tiếp cụm lưu trữ **TOS** từ TikTok:
  - `no1a` / `euttp` → **Châu Âu / Anh (EU / UK)**
  - `alisg` → **Châu Á (APAC: VN, JP, KR, SG, SEA...)**
  - `useast5` / `useast8` → **Mỹ (US)**
  - `maliva` / `useast2a` → **Châu Mỹ / Quốc tế (LatAm / MX / CA)**
- So sánh cụm server gốc với `locationCreated` để phát hiện tài khoản đang cắm Proxy khác vùng.
- Giải mã **Snowflake Video ID** (`item_ts`, `shard`, độ lệch `item_ts - createTime`) và tự động fallback nếu video bị ẩn/xóa.
- Chừa sẵn biến môi trường tùy chọn `PROXY_URL` trên Vercel (`http://user:pass@host:port`) phòng trường hợp lưu lượng cao cần chạy qua proxy.

## Deploy lên Vercel
1. Vào [vercel.com/new](https://vercel.com/new) → chọn repo **`tiktok-region-checker`**.
2. Giữ nguyên cấu hình mặc định (Framework: `Other`, không cần Build Command) → bấm **Deploy**.
