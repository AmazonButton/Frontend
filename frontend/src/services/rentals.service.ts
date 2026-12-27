import { api } from './api';
import { rentalOrderPayload } from './rental-store-sync';
import {
  publishRentalPackageCreated,
} from './rental-notifications';

export interface RentalPackageItem {
  id?: string | number;
  packageId: string | number;
  packageCode: string;
  packageName: string;
  name?: string;
  description?: string;
  buttonQuantity: number;
  monthlyPrice: number | string;
  monthlyFee?: number;
  depositFee: number | string;
  features?: string[];
  isActive?: boolean;
}

export interface CreateRentalOrderDto {
  addressId?: string;
  pickupStoreId?: string;
  paymentMethod?: 'PAYOS' | 'CASH_STORE';
  packageId: string | number;
  monthsRented: number;
  deliveryAddress?: string;
  recipientName?: string;
  recipientPhone?: string;
  note?: string;
  packageName?: string;
  buttonQuantity?: number;
  totalAmount?: number;
  depositFee?: number;
}

export interface CustomerRentalContract {
  returnedAt?: string | null;
  paymentMethod?: 'PAYOS' | 'CASH_STORE';
  paymentStatus?: string;
  billingPolicy?: string;
  returns?: Array<{
    returnId: string;
    returnCode: string;
    buttonId: string;
    status: string;
    requestedAt?: string;
    receivedAt?: string | null;
    inspectedAt?: string | null;
    inspectionNote?: string | null;
    damageCondition?: 'GOOD' | 'MINOR_DAMAGE' | 'SEVERE_DAMAGE' | null;
    deductionPercent?: number | null;
    refundPercent?: number | null;
    deductionAmount?: number | null;
    refundAmount?: number | null;
  }>;
  refunds?: Array<{
    refundId: string;
    refundCode?: string;
    returnId?: string | null;
    status: string;
    amount: number;
    deductionAmount?: number;
    deductionPercent?: number;
    refundPercent?: number;
    damageCondition?: 'GOOD' | 'MINOR_DAMAGE' | 'SEVERE_DAMAGE';
    refundedAt?: string | null;
  }>;
  depositBreakdown?: { refundedAmount?: number; pendingRefundAmount?: number; holdingAmount?: number };
  chargeId?: string;
  chargeStatus?: string;
  rentFeeAmount?: number;
  totalPayableAmount?: number;
  pickupStoreId?: string;
  collectingStoreId?: string;
  fulfillmentStoreId?: string;
  pickupStore?: { storeId: string; name: string; code?: string; phone?: string; address?: string };
  recipientName?: string;
  recipientPhone?: string;
  deliveryAddress?: string;
  note?: string;
  id?: string | number;
  rentalId: string | number;
  rentalCode: string;
  customerId?: string | number;
  packageId: string | number;
  monthsRented: number;
  totalRentAmount: number | string;
  depositAmount: number | string;
  startDate: string;
  endDate: string;
  status: 'PENDING_PAYMENT' | 'PAID' | 'PENDING_HANDOVER' | 'ACTIVE' | 'EXPIRED' | 'RETURN_REQUESTED' | 'RETURNED' | 'COMPLETED' | 'TERMINATED' | 'CANCELLED' | string;
  createdAt?: string;
  package?: RentalPackageItem;
  buttons?: any[];
}

export const rentalsService = {
  /**
   * Lấy danh sách các gói thuê nút bấm IoT thông minh từ Backend (Dữ liệu thật 100%)
   */
  async listPackages(): Promise<RentalPackageItem[]> {
    try {
      const res = await api.get('/rentals/packages');
      const data = res.data?.data || res.data;
      if (Array.isArray(data)) {
        return data.map((p: any) => ({
          ...p,
          id: p.packageId || p.id,
          packageId: p.packageId || p.id,
          packageName: p.packageName || p.name || 'Gói thuê nút IoT',
          name: p.packageName || p.name || 'Gói thuê nút IoT',
          description: p.description || '',
          buttonQuantity: Number(p.buttonQuantity || 1),
          monthlyPrice: Number(p.monthlyPrice ?? p.monthlyFee ?? 0),
          monthlyFee: Number(p.monthlyPrice ?? p.monthlyFee ?? 0),
          depositFee: Number(p.depositFee || 0),
          isActive: p.isActive !== false,
          features: Array.isArray(p.features) && p.features.length > 0 ? p.features : [
            `${p.buttonQuantity || 1} Nút bấm IoT thông minh chính hãng`,
            'Kiểm định Mức A/B/C/D minh bạch khi trả nút',
            'Hỗ trợ cài đặt & tích hợp đại lý tận nơi',
            'Hoàn cọc theo kết quả kiểm tra khi trả nút',
          ],
        }));
      }
    } catch (e) {
      console.warn('Could not fetch packages from API:', e);
      throw e;
    }
    throw new Error('Dữ liệu danh mục gói thuê không hợp lệ.');
  },

  /**
   * Khách hàng đăng ký gói thuê nút mới (tuân thủ nguyên bản backend CreateRentalOrderDto)
   */
  async createRentalOrder(data: CreateRentalOrderDto): Promise<any> {
    const payload = rentalOrderPayload(data);
    const res = await api.post('/rentals/order', payload);
    const contract = res?.data?.data || res?.data;
    if (res.data?.success === false || !contract || !(contract.rentalId || contract.id) || !contract.status) {
      throw new Error('Chưa xác nhận được hợp đồng mới từ hệ thống. Vui lòng kiểm tra danh sách hợp đồng trước khi đăng ký lại.');
    }
    if (['CANCELLED', 'TERMINATED'].includes(String(contract.status).toUpperCase())) {
      throw new Error('Hệ thống trả về hợp đồng đã hủy thay vì hợp đồng mới chờ thanh toán. Chưa thể xác nhận đăng ký thành công; vui lòng tải lại danh sách và liên hệ hỗ trợ.');
    }
    if (String(contract.fulfillmentStoreId ?? contract.pickupStoreId ?? '') !== payload.pickupStoreId || contract.paymentMethod !== payload.paymentMethod) {
      throw new Error('Hợp đồng trả về chưa khớp cửa hàng hoặc cách thanh toán đã chọn. Vui lòng kiểm tra danh sách hợp đồng, không đăng ký thêm yêu cầu trùng.');
    }

    // Notifications and contact snapshots are persisted by the backend.
    return res.data;
  },

  /**
   * Danh sách các nút/hợp đồng thuê của tài khoản khách hàng hiện tại
   */
  async getMyRentals(): Promise<CustomerRentalContract[]> {
    try {
      const res = await api.get('/rentals/my-rentals');
      if (res.data?.success && Array.isArray(res.data.data)) {
        return res.data.data.map((r: any) => {
          return {
            ...r,
            id: r.rentalId || r.id,
            rentalId: r.rentalId || r.id,
            status: r.status,
          };
        });
      }
    } catch (e) {
      console.warn('Could not fetch my rentals:', e);
      throw e;
    }
    throw new Error('Dữ liệu hợp đồng thuê không hợp lệ.');
  },

  /**
   * Khách hàng thanh toán và ghi nhận hợp đồng thuê
   */
  async payRental(id: string | number, paymentMethod: string = 'PAYOS'): Promise<any> {
    const response = await api.post(`/rentals/${id}/payment-requests`, { paymentMethod });
    if (response.data?.success !== true) throw new Error(response.data?.message || 'Hệ thống chưa xác nhận thanh toán hợp đồng.');
    const latest = await api.get('/rentals/my-rentals');
    const contract = Array.isArray(latest.data?.data) ? latest.data.data.find((item: any) => String(item.rentalId || item.id) === String(id)) : null;
    if (latest.data?.success !== true || !contract || !['PAID', 'PENDING_HANDOVER', 'PAID_PENDING_HANDOVER', 'ACTIVE'].includes(String(contract.status || '').toUpperCase())) {
      throw new Error('Đã gửi yêu cầu nhưng chưa xác nhận được trạng thái hợp đồng. Vui lòng tải lại, không thanh toán lại.');
    }
    return { success: true, data: contract };
  },

  /**
   * Khởi tạo hoặc lấy lại mã QR / link PayOS cho hợp đồng thuê đang PENDING_PAYMENT
   */
  async requestRentalPayosLink(id: string | number): Promise<{
    paymentTransactionId?: string;
    chargeCode?: string;
    orderCode?: number;
    amount?: number;
    checkoutUrl?: string;
    qrCode?: string;
    paymentLinkId?: string;
    status?: string;
  }> {
    const res = await api.post(`/rentals/${encodeURIComponent(String(id))}/payment-requests`, {});
    if (res.data?.success === false) {
      throw new Error(res.data?.message || 'Không thể khởi tạo thanh toán PayOS cho hợp đồng thuê.');
    }
    return res.data?.data ?? res.data ?? {};
  },

  /**
   * Kích hoạt hợp đồng thuê (ADMIN)
   */
  async activateRental(id: string | number): Promise<any> {
    const res = await api.post(`/rentals/${id}/activate`);
    return res.data;
  },

  /**
   * Hủy hợp đồng thuê trước khi bàn giao thiết bị & hoàn 100% tiền cọc (POST /api/v1/rentals/:id/cancel)
   */
  async cancelRental(id: string | number, reason?: string): Promise<any> {
    const res = await api.post(`/rentals/${encodeURIComponent(String(id))}/cancel`, {
      ...(reason && reason.trim() ? { reason: reason.trim() } : {}),
    });
    if (res.data?.success === false) throw new Error(res.data?.message || 'Hệ thống chưa xác nhận hủy hợp đồng.');
    return res.data;
  },

  /**
   * Khách hàng gửi yêu cầu trả nút bấm (chỉ khi nút đang ở IN_CUSTOMER_CUSTODY)
   */
  async requestReturn(id: string | number, buttonId: string | number): Promise<any> {
    const res = await api.post(`/rentals/${encodeURIComponent(String(id))}/return-requests`, {
      buttonId: String(buttonId),
    });
    return res.data;
  },

  /**
   * Khách hàng gửi yêu cầu trả nút bấm trực tiếp từ chi tiết thiết bị (/devices/:id/return-requests)
   */
  async requestDeviceReturn(deviceIdentifier: string | number): Promise<any> {
    const res = await api.post(`/devices/${encodeURIComponent(String(deviceIdentifier))}/return-requests`);
    return res.data;
  },

  // ========================================================
  // ADMIN QUẢN LÝ GÓI THUÊ NÚT BẤM (API DỮ LIỆU THẬT)
  // ========================================================

  /**
   * Danh sách tất cả các gói thuê nút bấm cho Admin (GET /api/v1/admin/rentals/packages)
   */
  async adminListPackages(): Promise<RentalPackageItem[]> {
    try {
      const res = await api.get('/admin/rentals/packages');
      const data = res.data?.data || res.data;
      if (Array.isArray(data)) {
        return data.map((p: any) => ({
          ...p,
          id: p.packageId || p.id,
          packageId: p.packageId || p.id,
          packageName: p.packageName || p.name,
          name: p.packageName || p.name,
          description: p.description || '',
          buttonQuantity: Number(p.buttonQuantity || 1),
          monthlyPrice: Number(p.monthlyPrice ?? p.monthlyFee ?? 0),
          monthlyFee: Number(p.monthlyPrice ?? p.monthlyFee ?? 0),
          depositFee: Number(p.depositFee || 0),
          isActive: p.isActive !== false,
        }));
      }
    } catch (e) {
      throw e;
    }
    throw new Error('Invalid rental package list response');
  },

  /**
   * Admin tạo gói thuê nút bấm mới (POST /api/v1/admin/rentals/packages)
   */
  async adminCreatePackage(payload: {
    packageCode: string;
    packageName: string;
    description?: string;
    buttonQuantity: number;
    monthlyPrice: number;
    depositFee?: number;
  }): Promise<any> {
    const body = {
      packageCode: payload.packageCode.trim().toUpperCase(),
      packageName: payload.packageName.trim(),
      description: payload.description?.trim() || undefined,
      buttonQuantity: Number(payload.buttonQuantity) || 1,
      monthlyPrice: Number(payload.monthlyPrice) || 0,
      depositFee: Number(payload.depositFee) || 0,
    };
    const res = await api.post('/admin/rentals/packages', body);
    const created = res.data?.data || res.data;

    // Thông báo realtime đến role khách hàng: Đã có thêm gói thuê mới
    try {
      publishRentalPackageCreated({
        packageId: created?.packageId || created?.id,
        packageCode: body.packageCode,
        packageName: body.packageName,
        buttonQuantity: body.buttonQuantity,
        monthlyPrice: body.monthlyPrice,
        depositFee: body.depositFee,
        description: body.description,
        timestamp: new Date().toISOString(),
      });
    } catch (_) {}

    return res.data;
  },

  /**
   * Admin cập nhật / bật tắt gói thuê nút (PUT /api/v1/admin/rentals/packages/:id)
   */
  async adminUpdatePackage(
    id: string | number,
    payload: {
      packageName?: string;
      description?: string;
      buttonQuantity?: number;
      monthlyPrice?: number;
      depositFee?: number;
      isActive?: boolean;
    }
  ): Promise<any> {
    const body: any = {};
    if (payload.packageName !== undefined) body.packageName = payload.packageName;
    if (payload.description !== undefined) body.description = payload.description;
    if (payload.buttonQuantity !== undefined) body.buttonQuantity = Number(payload.buttonQuantity);
    if (payload.monthlyPrice !== undefined) body.monthlyPrice = Number(payload.monthlyPrice);
    if (payload.depositFee !== undefined) body.depositFee = Number(payload.depositFee);
    if (payload.isActive !== undefined) body.isActive = Boolean(payload.isActive);

    const res = await api.put(`/admin/rentals/packages/${id}`, body);
    if (res.data?.success !== false) publishRentalPackageCreated({ packageId: id, packageCode: '', packageName: payload.packageName || '', buttonQuantity: payload.buttonQuantity ?? 0, monthlyPrice: payload.monthlyPrice ?? 0, depositFee: payload.depositFee ?? 0 });
    return res.data;
  },

  // ========================================================
  // CỤM 8: CASH VOUCHER, GIA HẠN, PHÂN CÔNG, BÀN GIAO & HOÀN CỌC
  // ========================================================

  async getRentalDetail(id: string | number): Promise<any> {
    const res = await api.get(`/rentals/${encodeURIComponent(String(id))}`);
    return res.data?.data || res.data;
  },

  async issueCashVoucher(rentalId: string | number, payload: { chargeId: string; collectingStoreId: string }): Promise<any> {
    const res = await api.post(`/rentals/${encodeURIComponent(String(rentalId))}/cash-vouchers`, payload);
    return res.data?.data || res.data;
  },

  async getHandoverPreview(storeId: string | number, rentalId: string | number): Promise<any> {
    const res = await api.get(`/stores/${encodeURIComponent(String(storeId))}/rentals/${encodeURIComponent(String(rentalId))}/handover-preview`);
    const data = res.data?.data;
    if (res.data?.success !== true || !data || String(data.rentalId) !== String(rentalId)) {
      throw new Error('Chưa nhận được thông tin bàn giao hợp lệ cho hợp đồng này.');
    }
    return { ...data, availableButtons: data.availableStoreButtons ?? data.availableButtons ?? [] };
  },

  async confirmCashCollection(
    storeId: string | number,
    rentalId: string | number,
    payload: { chargeId: string; voucherToken: string; handover: 'IMMEDIATE'; buttonIds: string[] } | { chargeId: string; voucherToken: string; handover: 'DEFERRED' },
  ): Promise<any> {
    const idempotencyKey = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `cash-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const res = await api.post(
      `/stores/${encodeURIComponent(String(storeId))}/rentals/${encodeURIComponent(String(rentalId))}/confirm-cash-collection`,
      payload,
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return res.data?.data || res.data;
  },

  async getCashReceipt(storeId: string | number, receiptId: string | number): Promise<any> {
    const res = await api.get(`/stores/${encodeURIComponent(String(storeId))}/cash-receipts/${encodeURIComponent(String(receiptId))}`);
    return res.data?.data || res.data;
  },

  async extendRental(rentalId: string | number, additionalMonths: number): Promise<any> {
    const idempotencyKey = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `ext-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const res = await api.post(
      `/rentals/${encodeURIComponent(String(rentalId))}/extensions`,
      { additionalMonths: Number(additionalMonths) },
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return res.data?.data || res.data;
  },

  async adminListRentals(query: { page?: number; pageSize?: number; status?: string; pricingReviewRequired?: boolean } = {}): Promise<{ items: any[]; total: number; page: number; pageSize: number }> {
    const res = await api.get('/admin/rentals', { params: query });
    const body = res.data;
    const items = Array.isArray(body?.data) ? body.data : Array.isArray(body?.items) ? body.items : [];
    const total = Number(body?.pagination?.totalItems ?? body?.pagination?.total ?? body?.total ?? items.length);
    const page = Number(body?.pagination?.page ?? body?.page ?? 1);
    const pageSize = Number(body?.pagination?.pageSize ?? body?.pageSize ?? 20);
    return { items, total, page, pageSize };
  },

  async adminAssignFulfillment(rentalId: string | number, payload: { fulfillmentStoreId: string; buttonIds: string[]; notes?: string }): Promise<any> {
    const res = await api.post(`/admin/rentals/${encodeURIComponent(String(rentalId))}/assign-fulfillment`, payload);
    return res.data?.data || res.data;
  },

  async adminHandoverRental(rentalId: string | number): Promise<any> {
    const res = await api.post(`/admin/rentals/${encodeURIComponent(String(rentalId))}/handover`);
    return res.data?.data || res.data;
  },

  async adminAdjustDuration(rentalId: string | number, payload: { additionalDays: number; reason: string }): Promise<any> {
    const res = await api.post(`/admin/rentals/${encodeURIComponent(String(rentalId))}/adjust-duration`, payload);
    return res.data?.data || res.data;
  },

  async approveDepositRefund(refundId: string | number): Promise<any> {
    const res = await api.post(`/rentals/refunds/${encodeURIComponent(String(refundId))}/approve`);
    return res.data?.data || res.data;
  },

  async adminConfirmDepositRefundPayout(refundId: string | number, providerReferenceId?: string): Promise<any> {
    const res = await api.post(`/admin/rentals/refunds/${encodeURIComponent(String(refundId))}/confirm-payout`, {
      ...(providerReferenceId?.trim() ? { providerReferenceId: providerReferenceId.trim() } : {}),
    });
    return res.data?.data || res.data;
  },

  /**
   * Cửa hàng tra cứu tài khoản khách hàng theo SĐT hoặc Email trước khi tạo hợp đồng (GET /api/v1/stores/:storeId/customers/lookup)
   */
  async lookupStoreCustomer(
    storeId: string,
    query: string,
  ): Promise<{
    customerId: string | null;
    userId: string;
    fullName: string | null;
    phone: string | null;
    email: string | null;
    status: string;
    defaultAddress?: string | null;
  }> {
    const res = await api.get(`/stores/${encodeURIComponent(storeId)}/customers/lookup`, {
      params: { query: query.trim() },
    });
    return res.data?.data ?? res.data;
  },

  /**
   * Cửa hàng tạo hợp đồng thuê nút hộ khách hàng (POST /api/v1/stores/:storeId/rentals)
   */
  async createStoreRental(
    storeId: string,
    payload: {
      customerId?: string | number;
      customerPhone?: string;
      customerEmail?: string;
      recipientName?: string;
      recipientPhone?: string;
      deliveryAddress?: string;
      packageId: string | number;
      buttonQuantity?: number;
      paymentMethod: 'CASH_STORE';
      note?: string;
    },
  ): Promise<any> {
    try {
      const res = await api.post(`/stores/${encodeURIComponent(storeId)}/rentals`, payload);
      return res.data?.data ?? res.data;
    } catch (err: any) {
      const msg = Array.isArray(err?.response?.data?.message)
        ? err.response.data.message.join(' ')
        : String(err?.response?.data?.message || '');
      if (err?.response?.status === 400 && payload.customerId != null && /customerId should not exist/i.test(msg)) {
        const { customerId: _ignored, ...fallbackPayload } = payload;
        const res = await api.post(`/stores/${encodeURIComponent(storeId)}/rentals`, fallbackPayload);
        return res.data?.data ?? res.data;
      }
      throw err;
    }
  },

  /**
   * Cửa hàng gắn nút từ kho & kích hoạt hợp đồng đã thanh toán cọc (POST /api/v1/stores/:storeId/rentals/:rentalId/handover-activate)
   */
  async handoverAndActivateStoreRental(
    storeId: string,
    rentalId: string | number,
    buttonIds: string[],
  ): Promise<any> {
    const res = await api.post(
      `/stores/${encodeURIComponent(storeId)}/rentals/${encodeURIComponent(String(rentalId))}/handover-activate`,
      { buttonIds },
    );
    return res.data?.data ?? res.data;
  },

  /**
   * Chủ cửa hàng thực hiện hoàn tiền cọc nút cho khách hàng (POST /api/v1/stores/:storeId/rentals/:rentalId/refund-deposit)
   */
  async refundStoreRentalDeposit(
    storeId: string,
    rentalId: string | number,
    note?: string,
  ): Promise<any> {
    const res = await api.post(
      `/stores/${encodeURIComponent(storeId)}/rentals/${encodeURIComponent(String(rentalId))}/refund-deposit`,
      { ...(note?.trim() ? { note: note.trim() } : {}) },
    );
    const result = res.data?.data;
    if (res.data?.success !== true || !result || String(result.rentalId) !== String(rentalId)
      || !['REFUNDED', 'PENDING_PAYOUT'].includes(result.status)) {
      throw new Error('Chưa xác nhận được kết quả hoàn cọc. Hãy tải lại hợp đồng để kiểm tra trạng thái trước khi thử lại.');
    }
    return result;
  },
};
