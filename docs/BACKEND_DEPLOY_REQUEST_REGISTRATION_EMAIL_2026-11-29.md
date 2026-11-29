# 📬 Yêu Cầu Deploy: Tính Năng Gửi Email Xác Nhận Đăng Ký Tài Khoản

**Ngày:** 2026-11-29  
**Gửi đến:** Backend Team (Render Deployment)  
**URL Backend Production:** https://backend-fae8.onrender.com  
**URL Swagger Docs:** https://backend-fae8.onrender.com/doc  

---

## ⚠️ Vấn Đề Hiện Tại

Hiện tại khi người dùng đăng ký tài khoản thành công trên **https://smart-order-button.vercel.app/register**, hệ thống **KHÔNG gửi email xác nhận** về hòm thư của người dùng.

**Nguyên nhân:** Server backend trên Render đang chạy bản code cũ — chưa có tính năng gửi Welcome Email. Code mới đã được phát triển, kiểm thử và **đã được push lên `main` branch** của repo backend.

---

## ✅ Code Đã Sẵn Sàng Trên GitHub

| Repo | Branch | Commit mới nhất |
| :--- | :--- | :--- |
| `AmazonButton/Backend` | `main` | `19ee1a0` - fix(auth): direct registration confirmation without blocking OTP verification |
| `AmazonButton/Backend` | `main` | `78c90f7` - feat(auth,mail): send registration confirmation welcome email on account creation |

**Chỉ cần 1 thao tác:** Vào **Render Dashboard → Deploy latest commit** là xong.

---

## 📋 Tóm Tắt Thay Đổi Trong Code

### File 1: `src/mail/mail.service.ts`

Bổ sung 2 method mới:

```typescript
// Method tạo template HTML email chào mừng
private buildRegistrationSuccessTemplate(params: {
  fullName: string;
  username: string;
  email: string;
  role: string;
  storeName?: string;
  loginUrl?: string;
}): string { ... }

// Method gửi email xác nhận đăng ký
async sendRegistrationConfirmationEmail(params: {
  email: string;
  fullName: string;
  username: string;
  role: string;
  storeName?: string;
}): Promise<boolean> {
  await this.enqueueMail({
    to: params.email,
    subject: '[Smart Order] Xác nhận đăng ký tài khoản thành công',
    text: `...`,
    html: this.buildRegistrationSuccessTemplate(params),
  });
  return true;
}
```

> **Lưu ý kỹ thuật:** Dùng `enqueueMail` (bất đồng bộ, non-blocking) → không ảnh hưởng tốc độ phản hồi API đăng ký.

---

### File 2: `src/auth/auth.service.ts`

Trong hàm `register()`, thay thế `sendRegistrationOtp` → `sendRegistrationConfirmationEmail`:

**Đối với STORE_OWNER:**
```typescript
// Trước (cũ) - Gửi mã OTP kích hoạt gây nhầm lẫn
this.mailService.sendRegistrationOtp(email, registrationOtp).catch(() => {});

// Sau (mới) - Gửi email chào mừng thân thiện
this.mailService.sendRegistrationConfirmationEmail({
  email,
  fullName,
  username,
  role: 'Chủ Cửa Hàng / Đại Lý',
  storeName,
}).catch((err) => {
  this.logger.warn(`Failed to dispatch registration confirmation email: ${err?.message}`);
});
```

**Đối với CUSTOMER:**
```typescript
// Trước (cũ)
this.mailService.sendRegistrationOtp(email, registrationOtp).catch(() => {});

// Sau (mới)
this.mailService.sendRegistrationConfirmationEmail({
  email,
  fullName,
  username,
  role: 'Khách Hàng',
}).catch((err) => {
  this.logger.warn(`Failed to dispatch registration confirmation email: ${err?.message}`);
});
```

> **Lý do bỏ OTP khi đăng ký:** Hiện tại tài khoản được kích hoạt tự động (`status: ACTIVE`) ngay khi tạo. OTP chỉ được dùng cho chức năng **Quên/Đổi mật khẩu** (`POST /api/v1/auth/verify-reset-otp`).

---

## 📧 Nội Dung Email Người Dùng Nhận Được

**Tiêu đề:** `[Smart Order] Xác nhận đăng ký tài khoản thành công`

**Nội dung bao gồm:**
- ✅ Tên đầy đủ người dùng
- ✅ Tên đăng nhập (`@username`)
- ✅ Email liên kết
- ✅ Vai trò tài khoản (Khách Hàng / Chủ Cửa Hàng)
- ✅ Trạng thái: *Đã kích hoạt*
- ✅ Nút bấm **"Truy Cập Nền Tảng Ngay"** dẫn đến `https://smart-order-button.vercel.app/login`

---

## 🔧 Cấu Hình SMTP Cần Có Trên Render

Đảm bảo các biến môi trường sau đã được set trong **Render Environment Variables**:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=ptt24032004@gmail.com
SMTP_PASS=mgfdnauylbqrynaf
SMTP_FROM=ptt24032004@gmail.com
FRONTEND_URL=https://smart-order-button.vercel.app
```

> ⚠️ **Quan trọng:** Nếu `SMTP_PASS` chưa được set trên Render, dịch vụ gửi thư sẽ không hoạt động dù code đúng. Vui lòng kiểm tra lại Environment Variables trên Render Dashboard.

---

## 🚀 Hướng Dẫn Deploy

1. Truy cập [https://dashboard.render.com](https://dashboard.render.com)
2. Chọn service **Backend** (`backend-fae8`)
3. Vào tab **"Manual Deploy"**
4. Bấm **"Deploy latest commit"** (sẽ pull từ `AmazonButton/Backend main`)
5. Chờ build hoàn tất (~2-5 phút)
6. Kiểm tra bằng cách đăng ký tài khoản mới thử trên [https://smart-order-button.vercel.app/register](https://smart-order-button.vercel.app/register)

---

## 🧪 Kiểm Tra Sau Deploy

Sau khi Render deploy xong, tạo tài khoản mới thử nghiệm:
- Điền email thật → Bấm **Hoàn tất đăng ký thành viên**
- Màn hình hiện **"Chào mừng, [Tên]!"** + thông báo email đã gửi
- Kiểm tra hòm thư (cả tab **Hộp thư đến**, **Quảng cáo**, **Spam**)
- Email nên đến trong vòng **10–30 giây**

---

*Tài liệu này được tạo tự động bởi hệ thống CI/CD Frontend — 2026-11-29 22:09 ICT*
