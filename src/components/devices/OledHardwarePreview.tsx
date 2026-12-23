import React, { useMemo, useState } from 'react';
import {
  Battery,
  Bluetooth,
  CheckCircle2,
  Clock,
  Cpu,
  Hand,
  Lock,
  Moon,
  RefreshCw,
  RotateCcw,
  Wifi,
} from 'lucide-react';
import { KEYPAD_GUIDE_ITEMS } from '../../services/device-keymap';

export interface PreviewKeySlot {
  keyNum: number;
  storeId: string;
  storeName: string;
  productId: string;
  productName: string;
  price: number;
  qty: number;
  enabled: boolean;
  outOfStock?: boolean;
}

interface OledHardwarePreviewProps {
  device: any;
  slots: PreviewKeySlot[];
  stores: Array<{ id: string; name: string }>;
  activeStoreId: string;
  isDirty: boolean;
  lastSavedAt: Date | null;
  lastBleSyncedAt: Date | null;
  bleBusy: boolean;
  onSyncBle: () => Promise<void> | void;
  onBackToEditor?: () => void;
}

type SimulatorMode = 'HOME' | 'STORE_SELECT' | 'QTY_PICK' | 'CANCEL_CONFIRM' | 'SLEEP';

const toAsciiDisplay = (input: string): string =>
  String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();

const formatOledLine = (slot: PreviewKeySlot): string => {
  const asciiName = toAsciiDisplay(slot.productName || `Mon ${slot.keyNum}`);
  if (slot.outOfStock) {
    return `${slot.keyNum}.${asciiName.slice(0, 12)} [HET]`;
  }
  const suffix = ` x${slot.qty}`;
  const maxNameLen = Math.max(4, 19 - suffix.length);
  return `${slot.keyNum}.${asciiName.slice(0, maxNameLen)}${suffix}`;
};

export const OledHardwarePreview: React.FC<OledHardwarePreviewProps> = ({
  device,
  slots,
  stores,
  activeStoreId,
  isDirty,
  lastSavedAt,
  lastBleSyncedAt,
  bleBusy,
  onSyncBle,
  onBackToEditor,
}) => {
  const [simMode, setSimMode] = useState<SimulatorMode>('HOME');
  const [homePage, setHomePage] = useState(0);
  const [storePage, setStorePage] = useState(0);
  const [overrideStoreId, setOverrideStoreId] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<string>(
    'Đang mô phỏng màn hình OLED 128×64 theo cấu hình hiện tại.',
  );

  const activeSlots = useMemo(() => {
    const base = slots.filter((s) => Boolean(s.productId && s.storeId && s.enabled));
    if (overrideStoreId) {
      return base.filter((s) => s.storeId === overrideStoreId);
    }
    return base;
  }, [slots, overrideStoreId]);

  const lockedCount = useMemo(
    () => slots.filter((s) => Boolean(s.productId && !s.enabled)).length,
    [slots],
  );

  const totalHomePages = Math.max(1, Math.ceil(activeSlots.length / 4));
  const safeHomePage = Math.min(homePage, totalHomePages - 1);
  const visibleHomeSlots = activeSlots.slice(safeHomePage * 4, safeHomePage * 4 + 4);

  const totalStorePages = Math.max(1, Math.ceil(Math.max(1, stores.length) / 4));
  const safeStorePage = Math.min(storePage, totalStorePages - 1);
  const visibleStores = stores.slice(safeStorePage * 4, safeStorePage * 4 + 4);

  const currentStoreObj = stores.find(
    (s) => s.id === (overrideStoreId || activeStoreId || activeSlots[0]?.storeId),
  );
  const headerStoreLabel = toAsciiDisplay(
    currentStoreObj?.name || activeSlots[0]?.storeName || 'SmartOrder',
  ).slice(0, 11);

  const battery = device?.batteryLevel ?? device?.telemetry?.batteryLevel ?? null;
  const isOnline = Boolean(device?.lastSeenAt);

  const handleVirtualKey = (key: string) => {
    if (key === 'D') {
      if (simMode === 'SLEEP') {
        setSimMode('HOME');
        setLastFeedback('Phím D: Đã đánh thức nút bấm và kết nối lại Wi-Fi.');
      } else {
        setSimMode('SLEEP');
        setLastFeedback('Phím D: Chuyển sang ngủ sâu (Deep Sleep) tiết kiệm pin.');
      }
      return;
    }

    if (simMode === 'SLEEP') {
      setLastFeedback('Nút đang ngủ sâu — bấm phím D để mở nguồn lại.');
      return;
    }

    if (key === 'C') {
      if (simMode === 'STORE_SELECT') {
        setStorePage((p) => (p + 1) % totalStorePages);
        setLastFeedback('Phím C: Lật trang danh sách cửa hàng.');
      } else {
        setSimMode('STORE_SELECT');
        setStorePage(0);
        setLastFeedback('Phím C: Mở danh sách cửa hàng (bấm 1–9 chọn shop, 0 về mặc định Web, * thoát).');
      }
      return;
    }

    if (key === 'B') {
      setSimMode('QTY_PICK');
      setLastFeedback('Phím B: Mở chế độ đổi số lượng (chọn món 1..9 → nhập 1..99 → bấm # lưu).');
      return;
    }

    if (key === '*') {
      if (simMode === 'HOME') {
        setSimMode('CANCEL_CONFIRM');
        setLastFeedback('Phím *: Mở xác nhận hủy đơn vừa đặt (trong cửa sổ hủy 120 giây).');
      } else {
        setSimMode('HOME');
        setLastFeedback('Phím *: Quay lại màn hình chính OLED.');
      }
      return;
    }

    if (key === '#') {
      if (simMode === 'HOME') {
        if (totalHomePages > 1) {
          const next = (safeHomePage + 1) % totalHomePages;
          setHomePage(next);
          setLastFeedback(`Phím #: Lật sang trang ${next + 1}/${totalHomePages}.`);
        } else {
          setLastFeedback('Phím #: Chỉ có 1 trang món (≤ 4 phím đang bật).');
        }
      } else if (simMode === 'STORE_SELECT') {
        setStorePage((p) => (p + 1) % totalStorePages);
        setLastFeedback('Phím #: Lật trang cửa hàng.');
      } else if (simMode === 'CANCEL_CONFIRM') {
        setSimMode('HOME');
        setLastFeedback('Phím #: Đã xác nhận hủy đơn gần nhất!');
      } else {
        setSimMode('HOME');
        setLastFeedback('Phím #: Đã lưu thay đổi.');
      }
      return;
    }

    if (key === 'A') {
      setLastFeedback('Phím A: Giữ 5 giây trên nút cứng để bật Bluetooth đồng bộ.');
      return;
    }

    if (key === '0' && simMode === 'STORE_SELECT') {
      setOverrideStoreId(null);
      setSimMode('HOME');
      setHomePage(0);
      setLastFeedback('Phím 0: Đã khôi phục Keymap mặc định theo cấu hình Web!');
      return;
    }

    if (/^[1-9]$/.test(key)) {
      const kNum = Number(key);
      if (simMode === 'STORE_SELECT') {
        const picked = visibleStores[kNum - 1];
        if (picked) {
          setOverrideStoreId(picked.id);
          setSimMode('HOME');
          setHomePage(0);
          setLastFeedback(`Đã chuyển nhanh sang cửa hàng "${picked.name}".`);
        }
        return;
      }
      const matched = slots.find((s) => s.keyNum === kNum);
      if (!matched || !matched.productId) {
        setLastFeedback(`Phím ${kNum}: Chưa gán sản phẩm.`);
      } else if (!matched.enabled) {
        setLastFeedback(`Phím ${kNum}: Đang bị khóa — màn hình OLED sẽ báo "PHIM BI KHOA!".`);
      } else if (matched.outOfStock) {
        setLastFeedback(`Phím ${kNum}: Sản phẩm hết hàng — đèn LED nháy đỏ và OLED báo [HET].`);
      } else {
        setSimMode('HOME');
        setLastFeedback(
          `Phím ${kNum}: Đặt ngay ${matched.qty}× "${matched.productName}" (${matched.storeName})!`,
        );
      }
    }
  };

  return (
    <div className="space-y-5">
      {/* Banner trạng thái đồng bộ & 2 bước tiếp theo */}
      <div className="rounded-2xl border border-sky-200/80 bg-gradient-to-r from-sky-50/90 via-white to-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0E6BA8] px-2.5 py-0.5 text-[11px] font-bold text-white">
                <Cpu className="w-3.5 h-3.5" />
                <span>Xem trước màn hình nút cứng &amp; Đồng bộ</span>
              </span>
              {isDirty ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                  Đang xem bản nháp chưa lưu
                </span>
              ) : lastSavedAt ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  <CheckCircle2 className="w-3 h-3" />
                  Đã lưu Cloud lúc {lastSavedAt.toLocaleTimeString('vi-VN')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                  Đang hiển thị cấu hình đã lưu trên Cloud
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600">
              Kiểm tra cách tên món hiển thị trên màn hình OLED 128×64 và chọn 1 trong 2 cách đồng bộ xuống nút bấm thật:
            </p>
          </div>
          {onBackToEditor && (
            <button
              type="button"
              onClick={onBackToEditor}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Quay lại chỉnh 9 phím</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <Wifi className="w-4 h-4 text-emerald-600" />
                Cách 1: Tự động qua Wi-Fi (~60 giây)
              </span>
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">
                Khuyên dùng
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Chỉ cần bật nút (nếu màn hình tắt, bấm phím <strong>D</strong> để mở nguồn). Khi có Wi-Fi, nút tự tải cấu hình mới mỗi <strong>60 giây</strong> — hoặc bấm <strong>C → 0</strong> để tải ngay.
            </p>
          </div>

          <div className="rounded-xl border border-sky-200 bg-white p-4 flex flex-col justify-between gap-2.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Bluetooth className="w-4 h-4 text-[#0E6BA8]" />
                  Cách 2: Đồng bộ ngay qua Bluetooth
                </span>
                {lastBleSyncedAt && (
                  <span className="text-[10.5px] font-semibold text-[#0E6BA8]">
                    Đã gửi {lastBleSyncedAt.toLocaleTimeString('vi-VN')}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Trên nút cứng, giữ phím <strong>A trong 5 giây</strong> (màn hình hiện BLE) rồi bấm nút bên dưới.
              </p>
            </div>
            <button
              type="button"
              disabled={bleBusy || !device}
              onClick={() => void onSyncBle()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0E6BA8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B5586] disabled:opacity-50 cursor-pointer shadow-sm"
            >
              <Bluetooth className="w-3.5 h-3.5" />
              <span>{bleBusy ? 'Đang đồng bộ...' : 'Đồng bộ xuống nút ngay'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Khu vực mô phỏng OLED 128x64 + Bàn phím cứng 4x4 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Cột trái: Màn hình OLED giả lập */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Màn hình OLED 128×64 trên nút</h3>
              <p className="text-[11px] text-slate-500">
                Chữ được bỏ dấu tự động và hiển thị tối đa 4 món mỗi trang (bấm # để lật trang).
              </p>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-600">
              <span className={`inline-flex items-center gap-1 ${isOnline ? 'text-emerald-600' : 'text-slate-400'}`}>
                <Wifi className="w-3.5 h-3.5" />
                {isOnline ? 'Online' : 'Chờ'}
              </span>
              <span className="inline-flex items-center gap-1">
                <Battery className="w-3.5 h-3.5 text-emerald-600" />
                {battery == null ? '—' : `${battery}%`}
              </span>
            </div>
          </div>

          {/* OLED Bezel */}
          <div className="rounded-2xl bg-slate-950 border-4 border-slate-800 p-4 font-mono text-sky-300 shadow-inner min-h-[210px] flex flex-col justify-between select-none">
            {simMode === 'SLEEP' ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center space-y-2 text-slate-500 py-8">
                <Moon className="w-6 h-6" />
                <p className="text-xs font-bold tracking-wider">DANG TAT NGUON (SLEEP)</p>
                <p className="text-[10.5px]">Bấm phím D để mở nguồn lại</p>
              </div>
            ) : simMode === 'CANCEL_CONFIRM' ? (
              <div className="space-y-2 py-2">
                <p className="text-xs font-bold text-amber-300 border-b border-slate-800 pb-1.5">
                  HUY DON HANG?
                </p>
                <p className="text-xs text-sky-200">Trong vong 2 phut (120s)</p>
                <p className="text-xs text-emerald-300">Bam # : Xac nhan huy</p>
                <p className="text-xs text-slate-400 mt-auto pt-4">*: Thoat ve trang chinh</p>
              </div>
            ) : simMode === 'QTY_PICK' ? (
              <div className="space-y-2 py-1">
                <p className="text-xs font-bold border-b border-slate-800 pb-1">
                  CHON MON DOI SO LUONG
                </p>
                {activeSlots.slice(0, 4).map((s) => (
                  <p key={s.keyNum} className="text-xs truncate">
                    {s.keyNum}.{toAsciiDisplay(s.productName).slice(0, 14)} (x{s.qty})
                  </p>
                ))}
                <p className="text-[10.5px] text-slate-400 pt-2 border-t border-slate-800">
                  1-9:Chon mon | #:Trang | *:Huy
                </p>
              </div>
            ) : simMode === 'STORE_SELECT' ? (
              <div className="space-y-2 py-1">
                <p className="text-xs font-bold border-b border-slate-800 pb-1">
                  CUA HANG ({safeStorePage + 1}/{totalStorePages})
                </p>
                {visibleStores.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3">Chua co cua hang dong bo</p>
                ) : (
                  visibleStores.map((st, idx) => (
                    <p key={st.id} className="text-xs truncate">
                      {idx + 1}.{toAsciiDisplay(st.name).slice(0, 17)}
                      {overrideStoreId === st.id ? ' *' : ''}
                    </p>
                  ))
                )}
                <p className="text-[10.5px] text-slate-400 pt-2 border-t border-slate-800">
                  1-9:Chon | 0:Mac dinh | *:Thoat
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between border-b border-slate-800 pb-1.5 text-xs">
                  <span className="font-bold text-white truncate">
                    {headerStoreLabel}
                    {overrideStoreId ? '*' : ''}
                  </span>
                  <span className="text-[11px] text-sky-300">
                    WiFi {battery == null ? '--%' : `${battery}%`}
                  </span>
                </div>

                <div className="space-y-1.5 py-2 flex-1">
                  {visibleHomeSlots.length === 0 ? (
                    <p className="text-xs text-slate-400 py-4 text-center">
                      CHUA CO SAN PHAM NAO
                    </p>
                  ) : (
                    visibleHomeSlots.map((slot) => (
                      <p
                        key={slot.keyNum}
                        className={`text-xs tracking-tight truncate ${
                          slot.outOfStock ? 'text-rose-400' : 'text-sky-200'
                        }`}
                      >
                        {formatOledLine(slot)}
                      </p>
                    ))
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-slate-800 pt-1.5 text-[10.5px] text-slate-400">
                  <span>
                    {totalHomePages > 1 ? '#:Trang B:SL C:Shop' : '1-9:Dat B:SL C:Shop'}
                  </span>
                  <span>
                    Tr.{safeHomePage + 1}/{totalHomePages}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className="text-slate-600 font-medium">{lastFeedback}</p>
            {lockedCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                <Lock className="w-3 h-3" />
                {lockedCount} phím đang khóa (ẩn khỏi danh sách)
              </span>
            )}
          </div>
        </div>

        {/* Cột phải: Bàn phím cứng 4x4 bấm thử + Chú thích phím */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Hand className="w-4 h-4 text-[#0E6BA8]" />
              <span>Bấm thử bàn phím 4×4 &amp; Chức năng từng phím</span>
            </h3>
            {overrideStoreId && (
              <button
                type="button"
                onClick={() => {
                  setOverrideStoreId(null);
                  setSimMode('HOME');
                  setHomePage(0);
                }}
                className="text-[11px] font-semibold text-[#0E6BA8] hover:underline cursor-pointer"
              >
                Về Keymap Web
              </button>
            )}
          </div>

          <div className="grid grid-cols-4 gap-2 max-w-xs mx-auto">
            {['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'].map(
              (k) => {
                const isFn = ['A', 'B', 'C', 'D', '*', '#'].includes(k);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => handleVirtualKey(k)}
                    className={`h-11 rounded-xl border font-mono text-sm font-extrabold transition-all active:scale-95 cursor-pointer ${
                      isFn
                        ? 'border-sky-200 bg-sky-50 text-[#0E6BA8] hover:bg-sky-100'
                        : 'border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {k}
                  </button>
                );
              },
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-1">
            {KEYPAD_GUIDE_ITEMS.map((item) => (
              <div
                key={item.keyLabel}
                className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 space-y-0.5"
              >
                <p className="font-bold text-slate-900">
                  <span className="inline-block rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono text-[10.5px] text-[#0E6BA8] mr-1.5">
                    {item.keyLabel}
                  </span>
                  {item.title}
                </p>
                <p className="text-[11px] text-slate-500 leading-snug">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
