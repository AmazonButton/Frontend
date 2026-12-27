import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { ReturnInspectionPanel } from '../../components/devices/ReturnInspectionPanel';

export const StaffButtonInspectionPage: React.FC<{
  onConfirmed?: () => Promise<void> | void;
  refreshSignal?: number;
}> = ({
  onConfirmed,
  refreshSignal = 0,
}) => {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-teal-200/80 dark:border-teal-900/60 bg-teal-50/60 dark:bg-teal-950/30 p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#0E6BA8] shrink-0 mt-0.5" />
        <div className="text-xs text-slate-700 dark:text-zinc-300 space-y-1">
          <p className="font-bold text-slate-900 dark:text-white">
            Kiểm tra ngoại quan &amp; Bảo hành trả thiết bị gắn với Hợp đồng nút bấm
          </p>
          <p>
            Đánh giá tình trạng phần cứng khi thu hồi (Mức A/B/C/D), xác nhận lỗi kỹ thuật và ghi nhận phiếu bảo hành trả hàng trước khi đưa thiết bị về kho trống.
          </p>
        </div>
      </div>
      <ReturnInspectionPanel onConfirmed={onConfirmed} refreshSignal={refreshSignal} />
    </div>
  );
};
