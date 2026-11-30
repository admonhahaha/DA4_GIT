# NovaMeet — Ứng Dụng Họp Trực Tuyến Thời Gian Thực (Đồ Án Cơ Sở 4)

**Sinh viên thực hiện:**
- Nguyễn Đức Quốc Doanh (`24ITE027` — `24GITE`)
- Quang Chánh Thắng (`24ITB178` — `24GIT2`)
- **GVHD:** ThS. Trần Thanh Liêm

---

## 1. Kiến trúc Gọn nhẹ, Phân tầng Module & CSDL SQLite Local

Hệ thống được tối ưu gọn nhẹ với điểm khởi chạy duy nhất **`server/index.mjs`** (tích hợp nén Gzip, bộ đệm ETag tĩnh, tự giải phóng cổng và chế độ Demo trực tiếp trên giao diện), kết nối với CSDL quan hệ **`database/novameet.sqlite`**:

```text
DA4/
├── run-app.bat                        # Nhấp đúp để chạy máy chủ Local (http://localhost:3000)
├── run-online.bat                     # Nhấp đúp để mở đường hầm HTTPS Online qua Internet
├── package.json                       # Cấu hình khởi chạy chuẩn (npm start -> node server/index.mjs)
├── Dockerfile                         # Đóng gói triển khai Cloud 24/7 (Render / Railway / Fly.io)
│
├── database/                          # Tầng Cơ sở dữ liệu Local (SQLite)
│   ├── schema.sql                     # Lược đồ 9 bảng chuẩn hóa (DDL + Khóa ngoại + Index)
│   └── novameet.sqlite                # Tệp CSDL SQLite lưu trữ vĩnh viễn trên ổ đĩa
│
├── server/                            # Tầng Backend Runtime (Node.js node:sqlite + RFC6455 WS)
│   ├── index.mjs                      # Điểm khởi chạy duy nhất: HTTP, Gzip/ETag Cache, REST & WS
│   ├── db/
│   │   ├── connection.mjs             # SQLite WAL, bộ đệm Prepared Statement & khôi phục dữ liệu mẫu
│   │   ├── users.repo.mjs             # Tài khoản, băm mật khẩu (scrypt), 2FA & phiên đăng nhập
│   │   ├── rooms.repo.mjs             # Phòng họp, mật khẩu phòng, phòng chờ, biên bản & thống kê KPI
│   │   └── collab.repo.mjs            # Lịch họp, tin nhắn, bình chọn 3 phương án & nét vẽ gộp lô
│   ├── routes/
│   │   ├── auth.routes.mjs            # REST API Xác thực & Trung tâm Tài khoản
│   │   ├── rooms.routes.mjs           # REST API Phòng họp, Mật khẩu, Xóa lịch sử & Biên bản
│   │   └── collab.routes.mjs          # REST API Lịch họp, Chat, Bình chọn & Bảng trắng
│   └── ws/
│       └── signaling.mjs              # WebSocket Signaling (Ping/Pong Keepalive, WebRTC P2P, Quyền Host)
│
├── backend/                           # Tầng Backend Rust (Axum + Tokio + rusqlite dùng chung novameet.sqlite)
│
└── public/                            # Tầng Giao diện Liquid Glass (ES Modules gọn nhẹ, chống giật DOM)
    ├── index.html                     # Giao diện chính tích hợp Đăng nhập nhanh & Khôi phục dữ liệu mẫu
    ├── css/
    │   ├── liquid-glass.css           # Hệ thống mặt kính lỏng & chủ đề hiển thị Sáng / Tối / Tự động
    │   └── animations.css             # Hiệu ứng chuyển cảnh, sóng âm giọng nói & bộ lọc Camera
    └── js/
        ├── app.js                     # Điều phối tổng thể ứng dụng & phím tắt
        ├── state.js                   # Quản lý trạng thái, hàm sanitize XSS & tiện ích DOM
        ├── services/
        │   ├── api.service.js         # Giao tiếp REST API với CSDL SQLite
        │   └── rtc.service.js         # WebSocket tự kết nối lại, WebRTC P2P & truyền màn hình trực tiếp
        └── modules/
            ├── theme.module.js        # Đổi chế độ Sáng / Tối / Tự động
            ├── auth.module.js         # Xác thực mật khẩu bảo mật & duy trì phiên đã đăng nhập
            ├── account.module.js      # Hồ sơ, Ảnh đại diện, Đổi mật khẩu, 2FA, Phiên & Chuyển tài khoản đã xác thực
            ├── dashboard.module.js    # Tổng quan KPI, Tạo/Vào phòng, Khôi phục dữ liệu mẫu & Xuất CSV
            ├── media.module.js        # Xử lý độc lập Micro & Camera, Đo âm lượng tiết kiệm CPU
            ├── room.module.js         # Đối chiếu DOM chống nháy Video, Phòng chờ & Quyền Chủ trì
            └── collab.module.js       # Chat, Bình chọn, Bảng trắng gộp nét 60fps, Phụ đề CC & Ghi hình
```

---

## 2. Các Tối ưu Hiệu năng & Độ Ổn định

1. **Bộ đệm Prepared Statement & Giao dịch SQLite (`connection.mjs`)**: Toàn bộ câu lệnh SQL được biên dịch sẵn một lần trong RAM (`stmtCache`), loại bỏ truy vấn N+1 và gộp ghi đĩa WAL bất đồng bộ — xử lý hàng trăm nét vẽ Bảng trắng chỉ trong vài mili-giây.
2. **Nén Gzip & ETag Tĩnh trên RAM (`server/index.mjs`)**: Tài nguyên tĩnh được nén sẵn và đối chiếu `304 Not Modified`, giúp tải trang tức thì (`<2ms`).
3. **Đối chiếu DOM Chống giật Video (`room.module.js`)**: Tái sử dụng trực tiếp thẻ `<video>` của từng thành viên thay vì vẽ lại toàn bộ lưới, loại bỏ hoàn toàn hiện tượng chớp đen khi bật/tắt mic hoặc giơ tay.
4. **Giữ kết nối Online Bền bỉ (`signaling.mjs` & `rtc.service.js`)**: Tích hợp khung Ping/Pong chuẩn RFC6455 mỗi 25 giây và tự động kết nối lại WebSocket khi mạng chập chờn.
5. **Bảo mật Phiên Đăng nhập Nghiêm ngặt**: Luôn khởi động ở màn hình Đăng nhập khi chưa có phiên; chỉ tự động khôi phục tài khoản khi người dùng đã đăng nhập thành công trước đó trên thiết bị (xác thực qua `Bearer Token` trong bảng `user_sessions`).

---

## 3. Hướng dẫn Khởi chạy

- **Chạy trên máy (Local & LAN)**: Nhấp đúp **`run-app.bat`** hoặc chạy `npm start` (`node server/index.mjs`), mở **`http://localhost:3000`**.
- **Chạy Online qua Internet (HTTPS + WSS)**: Nhấp đúp **`run-online.bat`** để nhận đường dẫn `https://...` chia sẻ cho điện thoại 4G hoặc máy tính khác mạng.
- **Tài khoản mẫu**: `doanh@novameet.vn` / `123456` (Chủ trì) | `thang@novameet.vn` / `123456` (Thành viên).
