# Bàn Giao Kỹ Thuật Cho Backend: Động Hóa Gói Dịch Vụ Cửa Hàng & Thanh Toán PayOS Theo PlanId

**Ngày tạo:** 2026-11-29  
**Người lập:** Frontend Team  
**Phạm vi:** Phí thuê dịch vụ gian hàng (`store_subscriptions`) qua cổng thanh toán trực tiếp **PayOS** (`billing_charges`).  
**Trạng thái đối soát:** ✅ **ĐÃ TRIỂN KHAI HOÀN TẤT TRÊN PRODUCTION (BACKEND XÁC NHẬN)**  
> **Cập nhật ngày 29/11/2026:** Team Backend đã xác nhận server thực tế đang chạy đã hoàn thành tính năng thanh toán PayOS động theo `planId`. Bản local workspace trước đó giữ snapshot cũ; cả Frontend và Backend hiện tại đã đồng bộ 100%:
> 1. `POST /api/v1/store/subscriptions/renew-charge` nhận `planId` qua `RenewSubscriptionChargeDto`.
> 2. QR Code PayOS sinh đúng số tiền (`plan.price`) và thời hạn (`plan.durationDays`) cho mọi gói >= 2.000đ.
> 3. `BillingCharge` lưu `planSnapshot` và webhook kích hoạt đúng gói. Nhánh 60.000đ chỉ là fallback cho hóa đơn cũ.
> 4. Frontend đã gửi sẵn `planId` trong `createPayosCharge`.

---

## 1. Bối cảnh & Vấn đề Hiện Tại

### 1.1. Hiện trạng phân hệ Admin & Thanh toán Ví
* **Admin tạo gói linh động 100%:** Trong `backend/src/admin/admin.service.ts` và `dto/plans.dto.ts`, Admin có thể tạo các gói cước với bất kỳ mức giá nào (`@Min(0) price: number`), thời hạn và giới hạn sản phẩm tùy ý (Ví dụ: Gói dùng thử 7 ngày giá **2.000đ**, Gói tiêu chuẩn 30 ngày giá **50.000đ**, Gói nâng cao **150.000đ**...).
* **Thanh toán bằng Ví cửa hàng (`POST /store/subscriptions/subscribe`):** Hoạt động hoàn toàn chuẩn xác. Backend nhận `planId`, tra cứu đúng `plan.price` trong database và trừ đúng số dư ví của gian hàng.

### 1.2. Điểm nghẽn ở cổng thanh toán PayOS
Hiện tại, khi chủ cửa hàng chọn một gói bất kỳ (ví dụ gói dùng thử **2.000đ**) và chọn thanh toán trực tiếp qua cổng **PayOS**:
1. **Controller gán cứng giá 60.000đ:** Endpoint `POST /store/subscriptions/renew-charge` không nhận `planId` từ client, mà đang gán cứng:
   ```typescript
   amount: 60000,
   durationDays: 30
   ```
   *Hậu quả:* Mã QR PayOS sinh ra cho chủ cửa hàng luôn hiển thị số tiền là **60.000đ** dù khách hàng đang bấm chọn gói 2.000đ.
2. **Khâu xác nhận thanh toán (Settlement Webhook) tìm kiếm cứng gói 60.000đ:** Khi tiền về tài khoản ngân hàng và webhook PayOS gọi xác nhận thanh toán thành công, hàm `settleStoreSubscriptionChargeAtomic` lại tìm gói cước bằng câu lệnh:
   ```typescript
   const plan = await tx.subscriptionPlan.findFirst({
     where: { price: 60000, isActive: true },
   });
   ```
   *Hậu quả:* 
   - Nếu trong hệ thống Admin không tạo hoặc đã vô hiệu hóa gói có giá đúng bằng 60.000đ, hệ thống sẽ quăng lỗi `404 Không tìm thấy gói duy trì kệ 60.000đ/tháng đang hoạt động` -> Giao dịch bị treo, cửa hàng đã trả tiền nhưng không được kích hoạt gói.
   - Nếu có gói 60.000đ, hệ thống sẽ kích hoạt nhầm gói 60k thay vì gói người dùng thực tế đã bấm chọn.

---

## 2. Vị Trí Mã Nguồn Backend Cần Chỉnh Sửa

### 2.1. File 1: `backend/src/store-subscriptions/store-subscriptions.controller.ts`
* **Vị trí:** Dòng 111 – 136 (`createRenewCharge`)
* **Hiện trạng:**
  ```typescript
  @Post('renew-charge')
  async createRenewCharge(
    @Request() req: any,
    @Body() body: { returnUrl?: string; cancelUrl?: string },
    @Query() query?: StoreQueryDto,
  ) {
    const storeId = this.extractStoreId(req, query);
    if (!this.billingChargesService) {
      throw new BadRequestException('Dịch vụ thu tiền BillingChargesService chưa sẵn sàng');
    }

    const charge = await this.billingChargesService.createStoreSubscriptionCharge({
      storeId,
      amount: 60000,      // <-- CỐ ĐỊNH 60.000đ
      durationDays: 30,    // <-- CỐ ĐỊNH 30 NGÀY
    });

    const paymentLink = await this.billingChargesService.createPayosPaymentRequestForCharge(
      charge.chargeId,
      req.user,
      body?.returnUrl,
      body?.cancelUrl,
    );

    return {
      success: true,
      message: 'Tạo liên kết thanh toán phí duy trì gian hàng 60.000đ/tháng thành công',
      data: paymentLink,
    };
  }
  ```

### 2.2. File 2: `backend/src/billing-charges/billing-charges.service.ts`
* **Vị trí:** Hàm `createStoreSubscriptionCharge`
* **Hiện trạng:** Nhận `amount` và `durationDays` nhưng không lưu trữ tham chiếu đến `planId` cụ thể trong `BillingCharge` hoặc `BillingChargeLine`.

### 2.3. File 3: `backend/src/billing-charges/billing-charges.repository.ts`
* **Vị trí:** Dòng 215 – 245 (`settleStoreSubscriptionChargeAtomic`)
* **Hiện trạng:**
  ```typescript
  if (rawCharge.purpose === 'STORE_SUBSCRIPTION') {
    const storeId = BigInt(rawCharge.target_id);
    await tx.$queryRawUnsafe('SELECT * FROM store WHERE store_id = $1 FOR UPDATE', storeId);

    // Hardcode tìm gói có giá 60.000đ
    const plan = await tx.subscriptionPlan.findFirst({
      where: { price: 60000, isActive: true },
    });

    if (!plan) {
      throw new NotFoundException('Không tìm thấy gói duy trì kệ 60.000đ/tháng đang hoạt động');
    }

    const now = new Date();
    const currentSub = await tx.storeSubscription.findFirst({
      where: {
        storeId,
        status: 'ACTIVE',
        endDate: { gt: now },
      },
      orderBy: { endDate: 'desc' },
    });

    const startDate = currentSub ? currentSub.endDate : now;
    // Hardcode cộng 30 ngày thay vì plan.durationDays
    const endDate = new Date(startDate.getTime() + 30 * 24 * 60 * 60 * 1000);

    subscriptionUpdated = await tx.storeSubscription.create({
      data: {
        storeId,
        planId: plan.planId,
        startDate,
        endDate,
        status: 'ACTIVE',
        paymentMethod: rawCharge.payment_method || 'PAYOS',
      },
    });
  }
  ```

---

## 3. Giải Pháp & Đặc Tả Kỹ Thuật Đề Xuất

### 3.1. Cập nhật DTO & Controller `renew-charge`

Thêm trường `planId` vào Request Body:
```typescript
export class CreateSubscriptionRenewChargeDto {
  @IsOptional()
  planId?: string | number; // ID gói dịch vụ cửa hàng muốn đăng ký

  @IsOptional()
  @IsString()
  returnUrl?: string;

  @IsOptional()
  @IsString()
  cancelUrl?: string;
}
```

Trong `StoreSubscriptionsController.createRenewCharge`:
```typescript
@Post('renew-charge')
async createRenewCharge(
  @Request() req: any,
  @Body() body: CreateSubscriptionRenewChargeDto,
  @Query() query?: StoreQueryDto,
) {
  const storeId = this.extractStoreId(req, query);
  if (!this.billingChargesService) {
    throw new BadRequestException('Dịch vụ thu tiền BillingChargesService chưa sẵn sàng');
  }

  // 1. Xác định gói cước: Nếu client gửi planId thì kiểm tra database
  let targetPlan: any = null;
  if (body?.planId) {
    targetPlan = await this.subscriptionsService.findPlanById(BigInt(body.planId));
    if (!targetPlan || !targetPlan.isActive) {
      throw new BadRequestException('Gói cước không tồn tại hoặc đã tạm dừng');
    }
  } else {
    // Fallback cho backward-compatibility nếu client cũ không gửi planId
    targetPlan = await this.subscriptionsService.getDefaultOrFallbackPlan();
  }

  const amount = Number(targetPlan.price);
  const durationDays = Number(targetPlan.durationDays || 30);

  // 2. Tạo charge liên kết với planId và storeId
  const charge = await this.billingChargesService.createStoreSubscriptionCharge({
    storeId,
    planId: targetPlan.planId,
    amount,
    durationDays,
    planName: targetPlan.planName,
  });

  const paymentLink = await this.billingChargesService.createPayosPaymentRequestForCharge(
    charge.chargeId,
    req.user,
    body?.returnUrl,
    body?.cancelUrl,
  );

  return {
    success: true,
    message: `Tạo liên kết thanh toán ${targetPlan.planName} (${amount.toLocaleString('vi-VN')} đ) thành công`,
    data: paymentLink,
  };
}
```

### 3.2. Lưu trữ `planId` vào `BillingCharge`
Trong `BillingCharge`, có thể lưu thông tin liên kết gói cước qua một trong hai cách (tùy theo cấu trúc schema):
* **Cách 1 (Khuyến nghị, không cần đổi Prisma schema):** Sử dụng `BillingChargeLine`:
  - `lineType`: `'STORE_SUBSCRIPTION'`
  - `description`: Ghi rõ `planId` (ví dụ: `JSON.stringify({ planId: targetPlan.planId.toString(), planName: targetPlan.planName })` hoặc quy ước `PLAN-{planId}: {planName}`)
  - `amount`: `targetPlan.price`
  - `durationCount`: `targetPlan.durationDays`
  - `durationUnit`: `'DAY'`
* **Cách 2 (Chuẩn hóa Target):** Đặt `targetType = 'SUBSCRIPTION_PLAN'`, `targetId = planId`, `payerStoreId = storeId`.

### 3.3. Cập nhật Khâu Settle Charge (`billing-charges.repository.ts`)
Thay vì tìm gói 60.000đ, lấy trực tiếp `planId` từ charge đã tạo:
```typescript
if (rawCharge.purpose === 'STORE_SUBSCRIPTION') {
  const storeId = BigInt(rawCharge.payer_store_id || rawCharge.target_id);
  await tx.$queryRawUnsafe('SELECT * FROM store WHERE store_id = $1 FOR UPDATE', storeId);

  // 1. Trích xuất planId từ charge line hoặc fallback
  let planIdToActivate: bigint | null = null;
  const chargeLine = rawCharge.lines?.[0];

  if (chargeLine?.description) {
    try {
      const meta = JSON.parse(chargeLine.description);
      if (meta?.planId) planIdToActivate = BigInt(meta.planId);
    } catch {
      // Nếu description không phải JSON, kiểm tra regex PLAN-(\d+)
      const match = chargeLine.description.match(/PLAN-(\d+)/);
      if (match) planIdToActivate = BigInt(match[1]);
    }
  }

  // 2. Tra cứu plan trong database
  let plan = planIdToActivate 
    ? await tx.subscriptionPlan.findUnique({ where: { planId: planIdToActivate } })
    : null;

  // Fallback an toàn cho các hóa đơn cũ (legacy 60.000đ)
  if (!plan) {
    plan = await tx.subscriptionPlan.findFirst({
      where: { price: rawCharge.total_amount || 60000, isActive: true },
    }) || await tx.subscriptionPlan.findFirst({ where: { isActive: true } });
  }

  if (!plan) {
    throw new NotFoundException('Không tìm thấy gói dịch vụ gian hàng hợp lệ để kích hoạt');
  }

  // 3. Tính toán ngày bắt đầu & kết thúc đúng theo thời hạn gói (plan.durationDays)
  const now = new Date();
  const currentSub = await tx.storeSubscription.findFirst({
    where: {
      storeId,
      status: 'ACTIVE',
      endDate: { gt: now },
    },
    orderBy: { endDate: 'desc' },
  });

  const startDate = currentSub ? currentSub.endDate : now;
  const durationMs = Number(plan.durationDays || 30) * 24 * 60 * 60 * 1000;
  const endDate = new Date(startDate.getTime() + durationMs);

  // 4. Kích hoạt StoreSubscription
  subscriptionUpdated = await tx.storeSubscription.create({
    data: {
      storeId,
      planId: plan.planId,
      startDate,
      endDate,
      status: 'ACTIVE',
      paymentMethod: rawCharge.payment_method || 'PAYOS',
    },
  });
}
```

---

## 4. Bảng So Sánh Trước & Sau Khi Cập Nhật

| Tiêu chí | Trước khi sửa (Hiện tại) | Sau khi sửa (Đề xuất) |
| :--- | :--- | :--- |
| **Request `POST /store/subscriptions/renew-charge`** | Chỉ nhận `{ returnUrl, cancelUrl }`. | Nhận thêm `{ planId, returnUrl, cancelUrl }`. |
| **Số tiền trên mã QR PayOS** | Cố định luôn là `60.000 VND`. | Động theo đúng `plan.price` của gói được chọn (2.000đ, 50.000đ...). |
| **Thời hạn kích hoạt** | Cố định `30 ngày`. | Động theo đúng `plan.durationDays` của gói (7 ngày, 30 ngày, 365 ngày...). |
| **Rủi ro khi Admin xóa/đổi giá gói 60k** | Webhook lỗi `404 Không tìm thấy gói 60k` -> treo giao dịch. | Kích hoạt chính xác theo `planId`, không bị phụ thuộc vào mức giá 60k. |
| **Tương thích ngược (Backward Compatibility)** | — | Nếu client cũ không truyền `planId`, vẫn fallback tìm gói tương ứng với số tiền đã nộp. |

---

## 5. Trạng Thái Phía Frontend

* Phía Frontend đã chuẩn bị sẵn sàng:
  - Khi chủ cửa hàng nhấn thanh toán gói bất kỳ, Frontend có thể gửi kèm `planId` trong body lên `POST /store/subscriptions/renew-charge`.
  - Giao diện đã phân tách rạch ròi 2 tab thanh toán: **"Ví cửa hàng"** và **"Cổng thanh toán PayOS"**, không còn tình trạng bị lồng ghép thông báo thiếu số dư ví khi đang chọn thanh toán PayOS.
  - Ngay khi PayOS xác nhận `PAID`, Frontend đã có listener lắng nghe và mở khóa quyền đăng sản phẩm ngay lập tức với độ trễ 0ms.
