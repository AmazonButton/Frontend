import { isWebUrl } from '../../utils/input-validation';
import React, { useCallback, useEffect, useState } from 'react';
import { Cpu, RefreshCw, Send, Trash2, UploadCloud } from 'lucide-react';
import { api } from '../../services/api';
import { toast } from '../../context/ToastContext';

interface OtaRelease {
  id: string;
  version: string;
  binUrl: string;
  notes?: string;
  targetScope: 'ALL' | 'DEVICE';
  targetDeviceId?: string | null;
  createdAt: string;
  createdBy?: string;
}

export const AdminOtaPage: React.FC = () => {
  const [releases, setReleases] = useState<OtaRelease[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [version, setVersion] = useState('4.8.0-ESP32S3-OTA-TEST');
  const [binUrl, setBinUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [targetScope, setTargetScope] = useState<'ALL' | 'DEVICE'>('ALL');
  const [targetDeviceId, setTargetDeviceId] = useState('');

  const loadReleases = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/devices/ota/releases');
      setReleases(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không tải được danh sách bản phát hành OTA.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReleases();
  }, [loadReleases]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isWebUrl(binUrl)) {
      toast.error('Vui lòng nhập đường dẫn tệp cập nhật hợp lệ, bắt đầu bằng http:// hoặc https://.');
      return;
    }
    if (!version.trim() || !binUrl.trim()) {
      toast.error('Vui lòng nhập phiên bản và URL file .bin');
      return;
    }
    if (targetScope === 'DEVICE' && !targetDeviceId.trim()) {
      toast.error('Vui lòng nhập Device ID cụ thể (VD: SOB-000054)');
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/devices/ota/releases', {
        version: version.trim(),
        binUrl: binUrl.trim(),
        notes: notes.trim(),
        targetScope,
        targetDeviceId: targetScope === 'DEVICE' ? targetDeviceId.trim().toUpperCase() : undefined,
      });
      toast.success(`Đã phát hành Firmware ${version.trim()}!`);
      setNotes('');
      await loadReleases();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không thể phát hành bản cập nhật OTA.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      await api.delete(`/devices/ota/releases/${encodeURIComponent(id)}`);
      toast.success('Đã thu hồi thông báo cập nhật.');
      setReleases((prev) => prev.filter((item) => item.id !== id));
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không thể thu hồi thông báo.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <UploadCloud className="w-5 h-5 text-[#0E6BA8]" />
            <span>Cập nhật Firmware nút bấm từ xa (Web OTA)</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Phát hành file .bin cho ESP32-S3 qua Wi-Fi — người dùng nhận cảnh báo và nạp trực tiếp trên trình duyệt.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReleases()}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      <form onSubmit={handlePublish} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-sm font-bold text-slate-900">Phát hành bản Firmware mới</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Phiên bản Firmware</label>
            <input name="adminotapage-vd-4-8-0-esp32s3-ota-test-1"
              type="text"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="VD: 4.8.0-ESP32S3-OTA-TEST"
              className="w-full rounded-xl border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm focus:outline-none focus:border-[#0E6BA8]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Đối tượng nhận thông báo</label>
            <div className="flex gap-2">
              <select name="adminotapage-select-2"
                value={targetScope}
                onChange={(e) => setTargetScope(e.target.value as 'ALL' | 'DEVICE')}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white text-slate-900 focus:outline-none focus:border-[#0E6BA8]"
              >
                <option value="ALL">Tất cả nút (ALL)</option>
                <option value="DEVICE">Theo Device ID</option>
              </select>
              {targetScope === 'DEVICE' && (
                <input name="adminotapage-sob-000054-3"
                  type="text"
                  value={targetDeviceId}
                  onChange={(e) => setTargetDeviceId(e.target.value)}
                  placeholder="SOB-000054"
                  className="flex-1 rounded-xl border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm uppercase focus:outline-none focus:border-[#0E6BA8]"
                />
              )}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">URL file .bin</label>
          <input name="adminotapage-https-tantai-ota-test-ino-bi-4"
            type="url"
            value={binUrl}
            onChange={(e) => setBinUrl(e.target.value)}
            placeholder="https://.../TanTai_OTA_Test.ino.bin"
            className="w-full rounded-xl border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm focus:outline-none focus:border-[#0E6BA8]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú cập nhật</label>
          <textarea name="adminotapage-mo-ta-thay-doi-o-ban-firmwar-5"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Mô tả thay đổi ở bản firmware này..."
            className="w-full rounded-xl border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm focus:outline-none focus:border-[#0E6BA8]"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2.5 rounded-xl bg-[#0E6BA8] text-white text-xs font-semibold hover:bg-[#0B5688] disabled:opacity-60 inline-flex items-center gap-2"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{submitting ? 'Đang phát hành...' : 'Phát hành & Gửi thông báo'}</span>
        </button>
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Thông báo đang hiệu lực ({releases.length})</h2>
        </div>
        {releases.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Chưa có bản phát hành OTA nào đang hiệu lực.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {releases.map((rel) => (
              <div key={rel.id} className="p-4 flex items-start justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-50 text-sky-700 text-xs font-mono font-semibold">
                      <Cpu className="w-3 h-3" />
                      {rel.version}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold">
                      {rel.targetScope === 'ALL' ? 'ALL' : rel.targetDeviceId}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(rel.createdAt).toLocaleString('vi-VN')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 break-all">{rel.binUrl}</p>
                  {rel.notes && <p className="text-xs text-slate-500">{rel.notes}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => void handleRevoke(rel.id)}
                  className="shrink-0 px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Thu hồi</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
