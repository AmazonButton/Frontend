import React, { useEffect, useState } from 'react';
import { Link2, Upload, UploadCloud, X } from 'lucide-react';
import { toast } from '../../context/ToastContext';

interface DeviceOtaModalProps {
  isOpen: boolean;
  onClose: () => void;
  deviceId: string;
  defaultBinUrl?: string;
  targetVersion?: string;
  defaultIpAddress?: string | null;
}

const buildDefaultOtaHost = (deviceId: string, defaultIpAddress?: string | null) => {
  const cleanIp = defaultIpAddress?.trim();
  if (cleanIp) {
    return /^https?:\/\//i.test(cleanIp) ? cleanIp : `http://${cleanIp}`;
  }
  return `http://${deviceId.trim().toLowerCase()}.local`;
};

export const DeviceOtaModal: React.FC<DeviceOtaModalProps> = ({
  isOpen,
  onClose,
  deviceId,
  defaultBinUrl = '',
  targetVersion = '',
  defaultIpAddress = null,
}) => {
  const [deviceHost, setDeviceHost] = useState(() => buildDefaultOtaHost(deviceId, defaultIpAddress));
  const [binUrl, setBinUrl] = useState(defaultBinUrl);
  const [binFile, setBinFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'URL' | 'FILE'>(defaultBinUrl ? 'URL' : 'FILE');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDeviceHost(buildDefaultOtaHost(deviceId, defaultIpAddress));
    setBinUrl(defaultBinUrl);
    if (defaultBinUrl) setMode('URL');
  }, [deviceId, defaultBinUrl, defaultIpAddress, isOpen]);

  if (!isOpen) return null;

  const baseHost = deviceHost.trim().replace(/\/+$/, '');

  const handleUpdateFromUrl = async () => {
    if (!binUrl.trim()) {
      toast.error('Vui lòng nhập URL file .bin');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`${baseHost}/update-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: binUrl.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || `Thiết bị trả mã lỗi ${res.status}`);
      }
      toast.success('Đã nạp Firmware qua URL thành công! Nút đang khởi động lại...');
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Không kết nối được tới Web OTA trên nút (kiểm tra cùng mạng Wi-Fi hoặc IP nút).');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateFromFile = async () => {
    if (!binFile) {
      toast.error('Vui lòng chọn file .bin trên máy tính.');
      return;
    }
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append('update', binFile);
      const res = await fetch(`${baseHost}/update`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || `Thiết bị trả mã lỗi ${res.status}`);
      }
      toast.success('Đã nạp file .bin qua Wi-Fi thành công! Nút đang khởi động lại...');
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Không gửi được file .bin tới nút (kiểm tra cùng mạng Wi-Fi hoặc IP nút).');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UploadCloud className="w-4 h-4 text-[#0E6BA8]" />
              <span>Cập nhật Firmware OTA · {deviceId}</span>
            </h3>
            {targetVersion && (
              <p className="text-xs text-sky-700 mt-0.5 font-medium">Phiên bản mục tiêu: {targetVersion}</p>
            )}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Địa chỉ nút trên Wi-Fi (mDNS hoặc IP)</label>
          <input name="deviceotamodal-http-sob-000054-local-1"
            type="text"
            value={deviceHost}
            onChange={(e) => setDeviceHost(e.target.value)}
            placeholder="http://sob-000054.local"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono focus:outline-none focus:border-[#0E6BA8]"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode('URL')}
            className={`py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 ${
              mode === 'URL' ? 'border-[#0E6BA8] bg-sky-50 text-[#0E6BA8]' : 'border-slate-200 text-slate-600'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Nạp từ URL .bin</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('FILE')}
            className={`py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 ${
              mode === 'FILE' ? 'border-[#0E6BA8] bg-sky-50 text-[#0E6BA8]' : 'border-slate-200 text-slate-600'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Chọn file .bin</span>
          </button>
        </div>

        {mode === 'URL' ? (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">URL file .bin</label>
            <input name="deviceotamodal-https-firmware-bin-2"
              type="url"
              value={binUrl}
              onChange={(e) => setBinUrl(e.target.value)}
              placeholder="https://.../firmware.bin"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:border-[#0E6BA8]"
            />
          </div>
        ) : (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Chọn file .bin từ máy tính</label>
            <input name="deviceotamodal-file-3"
              type="file"
              accept=".bin"
              onChange={(e) => setBinFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-semibold"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void (mode === 'URL' ? handleUpdateFromUrl() : handleUpdateFromFile())}
            className="px-4 py-2 rounded-xl bg-[#0E6BA8] text-white text-xs font-semibold hover:bg-[#0B5688] disabled:opacity-60"
          >
            {busy ? 'Đang nạp OTA...' : 'Bắt đầu cập nhật'}
          </button>
        </div>
      </div>
    </div>
  );
};
