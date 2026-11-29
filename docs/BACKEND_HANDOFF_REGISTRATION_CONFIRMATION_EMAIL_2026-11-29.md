# Bàn Giao Kỹ Thuật: Tính Năng Gửi Email Xác Nhận Đăng Ký Tài Khoản Thành Công

**Ngày tạo:** 2026-11-29  
**Người lập:** Fullstack Team  
**Phạm vi:** Luồng đăng ký tài khoản (`POST /api/v1/auth/register`) & dịch vụ gửi thư điện tử (`MailService`).  
**Trạng thái mã nguồn:** Đã cập nhật vào repository và sẵn sàng triển khai lên server production.

---

## 1. Bối cảnh & Yêu cầu Người Dùng

* **Vấn đề trước đây:** Khi người dùng hoàn tất đăng ký tài khoản (cả Khách hàng và Chủ gian hàng), hệ thống chỉ gửi email mang tiêu đề `[Smart Order] Mã OTP xác minh tài khoản` kèm 6 chữ số OTP. Trong khi đó, người dùng sau khi đăng ký trên giao diện đã được kích hoạt và tự động đăng nhập vào bảng điều khiển, nên họ không cần nhập OTP này mà mong muốn nhận được một **Email xác nhận đăng ký tài khoản thành công** (Welcome Email) lưu trữ thông tin tài khoản.
* **Yêu cầu mới:** Khi đăng ký tài khoản thành công, hệ thống gửi một email trang trọng xác nhận việc tạo tài khoản, bao gồm thông tin tài khoản (Họ tên, Tên đăng nhập, Email, Vai trò, Trạng thái) kèm liên kết đăng nhập vào hệ sinh thái Smart Order.

---

## 2. Chi Tiết Thay Đổi Trong Mã Nguồn

### 2.1. File 1: `backend/src/mail/mail.service.ts`

Đã bổ sung phương thức `sendRegistrationConfirmationEmail` và template HTML `buildRegistrationSuccessTemplate`:

```typescript
private buildRegistrationSuccessTemplate(params: {
  fullName: string;
  username: string;
  email: string;
  role: string;
  storeName?: string;
  loginUrl?: string;
}): string {
  const loginUrl = params.loginUrl || process.env.FRONTEND_URL || 'https://smart-order-button.vercel.app/login';
  const storeRow = params.storeName
    ? `<tr>
         <td style="padding: 10px 14px; color: #64748b; font-size: 13px; border-bottom: 1px solid #f1f5f9;">Tên cửa hàng:</td>
         <td style="padding: 10px 14px; color: #0f172a; font-size: 13px; font-weight: 600; border-bottom: 1px solid #f1f5f9;">${params.storeName}</td>
       </tr>`
    : '';

  return `
    <div style="max-width: 540px; margin: 20px auto; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
      <div style="background: linear-gradient(135deg, #0284c7, #0369a1); color: #ffffff; padding: 28px 24px; text-align: center;">
        <h2 style="margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.5px;">Smart Order Button Platform</h2>
        <p style="margin: 6px 0 0 0; font-size: 13px; opacity: 0.9;">Hệ sinh thái đặt nhu yếu phẩm thông minh một chạm</p>
      </div>
      <div style="padding: 32px 24px; color: #334155; line-height: 1.6;">
        <div style="text-align: center; margin-bottom: 24px;">
          <div style="display: inline-block; width: 56px; height: 56px; line-height: 56px; border-radius: 50%; background-color: #ecfdf5; color: #059669; font-size: 28px; margin-bottom: 12px;">✓</div>
          <h3 style="margin: 0; color: #0f172a; font-size: 20px; font-weight: 700;">Đăng Ký Tài Khoản Thành Công!</h3>
          <p style="margin: 8px 0 0 0; color: #64748b; font-size: 14px;">Xin chào <strong>${params.fullName}</strong>, chào mừng bạn đã tham gia Smart Order Platform.</p>
        </div>

        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px; margin: 20px 0;">
          <h4 style="margin: 0 0 14px 0; color: #0f172a; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">Thông tin tài khoản</h4>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 10px 14px; color: #64748b; font-size: 13px; border-bottom: 1px solid #f1f5f9; width: 40%;">Tên đăng nhập:</td>
              <td style="padding: 10px 14px; color: #0f172a; font-size: 13px; font-weight: 600; border-bottom: 1px solid #f1f5f9;">@${params.username}</td>
            </tr>
            <tr>
              <td style="padding: 10px 14px; color: #64748b; font-size: 13px; border-bottom: 1px solid #f1f5f9;">Email liên kết:</td>
              <td style="padding: 10px 14px; color: #0f172a; font-size: 13px; font-weight: 600; border-bottom: 1px solid #f1f5f9;">${params.email}</td>
            </tr>
            <tr>
              <td style="padding: 10px 14px; color: #64748b; font-size: 13px; border-bottom: 1px solid #f1f5f9;">Vai trò:</td>
              <td style="padding: 10px 14px; color: #0284c7; font-size: 13px; font-weight: 600; border-bottom: 1px solid #f1f5f9;">${params.role}</td>
            </tr>
            ${storeRow}
            <tr>
              <td style="padding: 10px 14px; color: #64748b; font-size: 13px;">Trạng thái:</td>
              <td style="padding: 10px 14px; color: #059669; font-size: 13px; font-weight: 600;">● Đã kích hoạt hoạt động</td>
            </tr>
          </table>
        </div>

        <div style="text-align: center; margin: 28px 0 24px 0;">
          <a href="${loginUrl}" style="display: inline-block; background: linear-gradient(135deg, #0284c7, #0369a1); color: #ffffff; text-decoration: none; padding: 13px 32px; border-radius: 8px; font-weight: 600; font-size: 14px; box-shadow: 0 4px 6px -1px rgba(2, 132, 199, 0.3);">
            Truy Cập Nền Tảng Ngay &rarr;
          </a>
        </div>

        <p style="font-size: 12px; color: #94a3b8; text-align: center; margin: 0; line-height: 1.5;">
          Để bảo vệ an toàn cho tài khoản, vui lòng không chia sẻ mật khẩu của bạn cho bất kỳ ai.<br />
          Nếu bạn không thực hiện việc đăng ký này, vui lòng liên hệ ngay với bộ phận hỗ trợ của chúng tôi.
        </p>
      </div>
      <div style="background: #f8fafc; padding: 16px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        &copy; 2026 Smart Order Button Platform &bull; Email tự động, vui lòng không phản hồi thư này.
      </div>
    </div>
  `;
}

async sendRegistrationConfirmationEmail(params: {
  email: string;
  fullName: string;
  username: string;
  role: string;
  storeName?: string;
}): Promise<boolean> {
  const text = `Xin chào ${params.fullName},\n\nChúc mừng bạn đã đăng ký tài khoản thành công tại Smart Order Button Platform!\n\nThông tin tài khoản:\n- Tên đăng nhập: @${params.username}\n- Email: ${params.email}\n- Vai trò: ${params.role}${params.storeName ? `\n- Cửa hàng: ${params.storeName}` : ''}\n- Trạng thái: Đã kích hoạt\n\nTruy cập hệ sinh thái Smart Order tại: https://smart-order-button.vercel.app/login\n\nTrân trọng,\nSmart Order Platform Team`;

  await this.enqueueMail({
    to: params.email,
    subject: '[Smart Order] Xác nhận đăng ký tài khoản thành công',
    text,
    html: this.buildRegistrationSuccessTemplate(params),
  });
  return true;
}
```

---

### 2.2. File 2: `backend/src/auth/auth.service.ts`

Trong hàm `register()`:
1. **Đối với Store Owner:**
   ```typescript
   // Dispatch registration confirmation email to store owner's email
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

2. **Đối với Customer:**
   ```typescript
   // Dispatch registration confirmation email to customer's email
   this.mailService.sendRegistrationConfirmationEmail({
     email,
     fullName,
     username,
     role: 'Khách Hàng',
   }).catch((err) => {
     this.logger.warn(`Failed to dispatch registration confirmation email: ${err?.message}`);
   });
   ```

---

### 2.3. File 3: `src/pages/auth/AuthPage.tsx`

Trên giao diện đăng ký thành công, bổ sung thông báo trực quan:
> *"Email xác nhận đăng ký tài khoản đã được gửi đến **[email]**"*
giúp người dùng biết để mở hòm thư Gmail kiểm tra thông tin.

---

## 3. Đặc Điểm Kỹ Thuật
* **Không làm chậm luồng đăng ký:** Sử dụng cơ chế hàng đợi bất đồng bộ (`enqueueMail` / non-blocking promise), phản hồi API trả về trong $\approx 100\text{ms}$.
* **Bảo mật:** Không hiển thị mật khẩu trong email.
* **Khả năng tương thích:** Vẫn giữ nguyên bản ghi OTP trong cơ sở dữ liệu nếu hệ thống cần tra soát về sau.
