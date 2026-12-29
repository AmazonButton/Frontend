import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Boxes,
  CheckSquare,
  Clock,
  Cpu,
  History,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { toast } from '../../context/ToastContext';
import {
  isAllocatedDevice,
  isUnassignedWarehouseDevice,
  resolveCustodyStoreId,
  resolveCustodyStoreMeta,
} from '../../utils/device-custody';

export interface BulkCsvRowInput {
  rowId: string;
  deviceId: string;
  buttonCode: string;
  serialNumber: string;
  macAddress: string;
  buttonName: string;
}

export interface BulkCsvValidatedRow extends BulkCsvRowInput {
  errors: string[];
  isValid: boolean;
}

export const SAMPLE_BULK_CSV = [
  'deviceId,buttonCode,serialNumber,macAddress,buttonName',
  'SOB-202601,BTN-2026-01,SN-9901,AA:BB:CC:DD:EE:01,Nut Bam Nuoc 01',
  'SOB-202602,BTN-2026-02,SN-9902,AA:BB:CC:DD:EE:02,Nut Bam Nuoc 02',
].join('\n');

const BULK_CODE_REGEX = /^[A-Za-z0-9_-]{3,50}$/;
const BULK_MAC_REGEX = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/;

const splitCsvLine = (line: string, delimiter: string): string[] => {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
};

const normalizeCsvHeaderKey = (raw: string): string =>
  raw.trim().toLowerCase().replace(/[\s_-]+/g, '');

export function parseBulkCsvText(rawText: string): BulkCsvRowInput[] {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '');
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return [];

  const firstLine = lines[0];
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const firstCells = splitCsvLine(firstLine, delimiter).map(normalizeCsvHeaderKey);
  const headerAliases: Record<string, keyof Omit<BulkCsvRowInput, 'rowId'>> = {
    deviceid: 'deviceId',
    madid: 'deviceId',
    buttoncode: 'buttonCode',
    code: 'buttonCode',
    serialnumber: 'serialNumber',
    serial: 'serialNumber',
    macaddress: 'macAddress',
    mac: 'macAddress',
    buttonname: 'buttonName',
    customname: 'buttonName',
    name: 'buttonName',
  };

  const colMap: Partial<Record<keyof Omit<BulkCsvRowInput, 'rowId'>, number>> = {};
  let hasHeader = false;
  firstCells.forEach((key, idx) => {
    const target = headerAliases[key];
    if (target) {
      hasHeader = true;
      if (colMap[target] === undefined) {
        colMap[target] = idx;
      }
    }
  });

  const dataLines = hasHeader ? lines.slice(1) : lines;
  return dataLines.map((line, index) => {
    const cells = splitCsvLine(line, delimiter);
    const getCell = (field: keyof Omit<BulkCsvRowInput, 'rowId'>, fallbackIndex: number) => {
      const idx = hasHeader ? colMap[field] : fallbackIndex;
      return idx !== undefined && cells[idx] !== undefined ? cells[idx].trim() : '';
    };
    return {
      rowId: `csv-row-${index + 1}-${Math.random().toString(36).slice(2, 7)}`,
      deviceId: getCell('deviceId', 0),
      buttonCode: getCell('buttonCode', 1),
      serialNumber: getCell('serialNumber', 2),
      macAddress: getCell('macAddress', 3),
      buttonName: getCell('buttonName', 4),
    };
  });
}

export function validateBulkCsvRows(rows: BulkCsvRowInput[]): BulkCsvValidatedRow[] {
  const deviceIdCounts = new Map<string, number>();
  const buttonCodeCounts = new Map<string, number>();

  for (const row of rows) {
    const devKey = row.deviceId.trim().toUpperCase();
    const codeKey = row.buttonCode.trim().toUpperCase();
    if (devKey) {
      deviceIdCounts.set(devKey, (deviceIdCounts.get(devKey) || 0) + 1);
    }
    if (codeKey) {
      buttonCodeCounts.set(codeKey, (buttonCodeCounts.get(codeKey) || 0) + 1);
    }
  }

  return rows.map((row) => {
    const errors: string[] = [];
    const dev = row.deviceId.trim();
    const code = row.buttonCode.trim();
    const mac = row.macAddress.trim();

    if (!dev && !code) {
      errors.push('Cần nhập tối thiểu Mã thiết bị (deviceId) hoặc Mã nút (buttonCode).');
    }
    if (dev) {
      if (!BULK_CODE_REGEX.test(dev)) {
        errors.push('Mã thiết bị chỉ gồm chữ, số, _, - (3-50 ký tự).');
      }
      if ((deviceIdCounts.get(dev.toUpperCase()) || 0) > 1) {
        errors.push(`Trùng Mã thiết bị (${dev.toUpperCase()}) trong danh sách.`);
      }
    }
    if (code) {
      if (!BULK_CODE_REGEX.test(code)) {
        errors.push('Mã nút chỉ gồm chữ, số, _, - (3-50 ký tự).');
      }
      if ((buttonCodeCounts.get(code.toUpperCase()) || 0) > 1) {
        errors.push(`Trùng Mã nút (${code.toUpperCase()}) trong danh sách.`);
      }
    }
    if (mac && !BULK_MAC_REGEX.test(mac)) {
      errors.push('Địa chỉ MAC không hợp lệ (định dạng XX:XX:XX:XX:XX:XX).');
    }

    return {
      ...row,
      errors,
      isValid: errors.length === 0,
    };
  });
}

export interface PlatformDevicesWorkspaceProps {
  unassignedDevices?: any[];
  allDevices?: any[];
  stores?: any[];
  onRefresh?: () => Promise<void> | void;
  viewMode?: 'ALL' | 'WAREHOUSE' | 'ALLOCATED';
}

const PAGE_SIZE = 20;
const STORE_PAGE_SIZE = 50;

const isCanceledRequest = (err: any, signal: AbortSignal): boolean =>
  signal.aborted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED';

const compareDeviceAsc = (a: any, b: any): number =>
  String(a?.deviceId || a?.buttonCode || '').localeCompare(
    String(b?.deviceId || b?.buttonCode || ''),
    undefined,
    { numeric: true, sensitivity: 'base' },
  );

export const PlatformDevicesWorkspace: React.FC<PlatformDevicesWorkspaceProps> = ({
  unassignedDevices: initialUnassigned,
  allDevices: initialDevices,
  stores: initialStores = [],
  onRefresh,
  viewMode = 'ALL',
}) => {
  // Server-paginated Unassigned Warehouse state (sorted low-to-high)
  const [unassignedList, setUnassignedList] = useState<any[]>(() =>
    Array.isArray(initialUnassigned)
      ? initialUnassigned.filter(isUnassignedWarehouseDevice).sort(compareDeviceAsc)
      : []
  );
  const [unassignedPage, setUnassignedPage] = useState(1);
  const [unassignedTotal, setUnassignedTotal] = useState(() =>
    Array.isArray(initialUnassigned) ? initialUnassigned.length : 0
  );
  const [unassignedTotalPages, setUnassignedTotalPages] = useState(1);
  const [unassignedSearch, setUnassignedSearch] = useState('');
  const [loadingUnassigned, setLoadingUnassigned] = useState(false);

  // Server-paginated Allocated Devices state (keyed on custodyStoreId & inventoryState)
  const [allocatedDevices, setAllocatedDevices] = useState<any[]>(() =>
    Array.isArray(initialDevices)
      ? initialDevices.filter(isAllocatedDevice).sort(compareDeviceAsc)
      : []
  );
  const [allocatedPage, setAllocatedPage] = useState(1);
  const [allocatedTotal, setAllocatedTotal] = useState(() =>
    Array.isArray(initialDevices) ? initialDevices.filter(isAllocatedDevice).length : 0
  );
  const [allocatedTotalPages, setAllocatedTotalPages] = useState(1);
  const [deviceStoreFilter, setDeviceStoreFilter] = useState<string>('ALL');
  const [deviceSearchQuery, setDeviceSearchQuery] = useState<string>('');
  const [loadingAllocated, setLoadingAllocated] = useState(false);

  // Server-paginated & server-searchable Stores state (distinguishes valid empty [] from load errors)
  const [serverStores, setServerStores] = useState<any[]>(initialStores);
  const [storePage, setStorePage] = useState(1);
  const [storeTotalPages, setStoreTotalPages] = useState(1);
  const [storeSearchQuery, setStoreSearchQuery] = useState('');
  const [storeTotal, setStoreTotal] = useState(initialStores.length);
  const [storeLoadedOnce, setStoreLoadedOnce] = useState(false);
  const [loadingStores, setLoadingStores] = useState(false);
  const [storesError, setStoresError] = useState('');

  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>([]);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [showAllocateModal, setShowAllocateModal] = useState(false);
  const [batchCount, setBatchCount] = useState(20);
  const [batchPrefix, setBatchPrefix] = useState('BTN');
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [isProcessingBatch, setIsProcessingBatch] = useState(false);

  const [showFactoryResetModal, setShowFactoryResetModal] = useState(false);
  const [resetDeviceIdInput, setResetDeviceIdInput] = useState('');
  const [isFactoryResetting, setIsFactoryResetting] = useState(false);

  const [historyDevice, setHistoryDevice] = useState<any | null>(null);
  const [historyData, setHistoryData] = useState<any | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  const formatDurationVi = (seconds?: number | null) => {
    const s = Math.max(0, Math.floor(Number(seconds || 0)));
    const mins = Math.floor(s / 60);
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const m = mins % 60;
    const parts: string[] = [];
    if (d > 0) parts.push(`${d} ngày`);
    if (h > 0) parts.push(`${h} giờ`);
    if (m > 0 || parts.length === 0) parts.push(`${m} phút`);
    return parts.join(' ');
  };

  const openDeviceHistory = async (dev: any) => {
    const targetId = String(dev?.deviceId || dev?.buttonCode || dev?.id || '');
    if (!targetId) return;
    setHistoryDevice(dev);
    setHistoryData(null);
    setHistoryError('');
    setHistoryLoading(true);
    try {
      const res = await api.get(`/devices/${encodeURIComponent(targetId)}/history`);
      if (res.data?.success) {
        setHistoryData(res.data.data);
      } else {
        setHistoryError(res.data?.message || 'Không tải được lịch sử vòng đời thiết bị.');
      }
    } catch (err: any) {
      setHistoryError(err?.response?.data?.message || 'Không tải được lịch sử vòng đời thiết bị.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const unassignedAbortRef = useRef<AbortController | null>(null);
  const unassignedGenRef = useRef(0);
  const allocatedAbortRef = useRef<AbortController | null>(null);
  const allocatedGenRef = useRef(0);
  const storesAbortRef = useRef<AbortController | null>(null);
  const storesGenRef = useRef(0);
  const storeLoadedOnceRef = useRef(storeLoadedOnce);
  storeLoadedOnceRef.current = storeLoadedOnce;
  const initialStoresRef = useRef(initialStores);
  initialStoresRef.current = initialStores;

  const loadUnassigned = useCallback(async () => {
    unassignedAbortRef.current?.abort();
    const controller = new AbortController();
    unassignedAbortRef.current = controller;
    const gen = ++unassignedGenRef.current;

    setLoadingUnassigned(true);
    try {
      const res = await api.get('/devices/unassigned', {
        params: {
          page: unassignedPage,
          pageSize: PAGE_SIZE,
          sortOrder: 'asc',
          ...(unassignedSearch.trim() ? { search: unassignedSearch.trim() } : {}),
        },
        signal: controller.signal,
      });
      if (controller.signal.aborted || gen !== unassignedGenRef.current) return;
      if (res.data?.success && Array.isArray(res.data.data)) {
        const items = res.data.data.filter(isUnassignedWarehouseDevice).sort(compareDeviceAsc);
        const p = res.data.pagination || {};
        const rawTotal = p.totalItems ?? p.total;
        const total = rawTotal !== undefined && Number.isFinite(Number(rawTotal)) ? Number(rawTotal) : items.length;
        setUnassignedList(items);
        setUnassignedTotal(total);
        setUnassignedTotalPages(
          Math.max(1, Number(p.totalPages) || Math.ceil(total / PAGE_SIZE) || 1)
        );
      }
    } catch (err) {
      if (isCanceledRequest(err, controller.signal) || gen !== unassignedGenRef.current) return;
    } finally {
      if (gen === unassignedGenRef.current) {
        setLoadingUnassigned(false);
      }
    }
  }, [unassignedPage, unassignedSearch]);

  const loadAllocated = useCallback(async () => {
    allocatedAbortRef.current?.abort();
    const controller = new AbortController();
    allocatedAbortRef.current = controller;
    const gen = ++allocatedGenRef.current;

    setLoadingAllocated(true);
    try {
      const res = await api.get('/devices', {
        params: {
          page: allocatedPage,
          pageSize: PAGE_SIZE,
          allocatedOnly: 'true',
          sortOrder: 'asc',
          ...(deviceStoreFilter !== 'ALL' ? { custodyStoreId: deviceStoreFilter } : {}),
          ...(deviceSearchQuery.trim() ? { search: deviceSearchQuery.trim() } : {}),
        },
        signal: controller.signal,
      });
      if (controller.signal.aborted || gen !== allocatedGenRef.current) return;
      if (res.data?.success && Array.isArray(res.data.data)) {
        const items = res.data.data.filter(isAllocatedDevice).sort(compareDeviceAsc);
        const p = res.data.pagination || {};
        const rawTotal = p.totalItems ?? p.total;
        const total = rawTotal !== undefined && Number.isFinite(Number(rawTotal)) ? Number(rawTotal) : items.length;
        setAllocatedDevices(items);
        setAllocatedTotal(total);
        setAllocatedTotalPages(
          Math.max(1, Number(p.totalPages) || Math.ceil(total / PAGE_SIZE) || 1)
        );
      }
    } catch (err) {
      if (isCanceledRequest(err, controller.signal) || gen !== allocatedGenRef.current) return;
    } finally {
      if (gen === allocatedGenRef.current) {
        setLoadingAllocated(false);
      }
    }
  }, [allocatedPage, deviceStoreFilter, deviceSearchQuery]);

  const loadStores = useCallback(async () => {
    storesAbortRef.current?.abort();
    const controller = new AbortController();
    storesAbortRef.current = controller;
    const gen = ++storesGenRef.current;

    setLoadingStores(true);
    setStoresError('');
    try {
      const res = await api.get('/stores', {
        params: {
          page: storePage,
          pageSize: STORE_PAGE_SIZE,
          ...(storeSearchQuery.trim() ? { search: storeSearchQuery.trim() } : {}),
        },
        signal: controller.signal,
      });
      if (controller.signal.aborted || gen !== storesGenRef.current) return;
      if (res.data?.success && Array.isArray(res.data.data)) {
        const rows = res.data.data;
        setServerStores(rows);
        setStoreLoadedOnce(true);
        const p = res.data.pagination || {};
        const rawTotal = p.totalItems ?? p.total;
        const total =
          rawTotal !== undefined && Number.isFinite(Number(rawTotal))
            ? Number(rawTotal)
            : rows.length;
        setStoreTotal(total);
        setStoreTotalPages(
          Math.max(1, Number(p.totalPages) || Math.ceil(total / STORE_PAGE_SIZE) || 1)
        );
      }
    } catch (err: any) {
      if (isCanceledRequest(err, controller.signal) || gen !== storesGenRef.current) return;
      setStoresError(
        err?.response?.data?.message || err?.message || 'Không tải được danh sách cửa hàng.'
      );
      if (!storeLoadedOnceRef.current && !storeSearchQuery.trim() && initialStoresRef.current.length > 0) {
        setServerStores(initialStoresRef.current);
      }
    } finally {
      if (gen === storesGenRef.current) {
        setLoadingStores(false);
      }
    }
  }, [storePage, storeSearchQuery]);

  useEffect(() => {
    void loadUnassigned();
    return () => {
      unassignedAbortRef.current?.abort();
    };
  }, [loadUnassigned]);

  useEffect(() => {
    void loadAllocated();
    return () => {
      allocatedAbortRef.current?.abort();
    };
  }, [loadAllocated]);

  useEffect(() => {
    void loadStores();
    return () => {
      storesAbortRef.current?.abort();
    };
  }, [loadStores]);

  const refreshAll = async () => {
    await Promise.all([loadUnassigned(), loadAllocated(), loadStores()]);
    if (onRefresh) await onRefresh();
  };

  const stores = storeLoadedOnce ? serverStores : initialStores;

  const toggleDeviceSelect = (devId: string) => {
    setSelectedDeviceIds((prev) =>
      prev.includes(devId) ? prev.filter((id) => id !== devId) : [...prev, devId]
    );
  };

  const toggleSelectAll = () => {
    if (selectedDeviceIds.length === unassignedList.length && unassignedList.length > 0) {
      setSelectedDeviceIds([]);
    } else {
      setSelectedDeviceIds(unassignedList.map((d) => d.deviceId));
    }
  };

  const handleBatchGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProcessingBatch(true);
    try {
      const res = await api.post('/devices/batch-generate', {
        count: Number(batchCount),
        prefix: batchPrefix.trim().toUpperCase(),
      });
      if (res.data?.success) {
        toast.success(res.data.message || 'Tạo lô nút bấm thành công');
        setShowBatchModal(false);
        setUnassignedPage(1);
        await refreshAll();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể tạo lô nút bấm');
    } finally {
      setIsProcessingBatch(false);
    }
  };

  const handleAllocateDevices = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStoreId) {
      toast.warning('Vui lòng chọn cửa hàng cần cấp phát nút');
      return;
    }
    if (selectedDeviceIds.length === 0) {
      toast.warning('Vui lòng chọn ít nhất 1 nút bấm từ kho');
      return;
    }

    const selectedStore = stores.find(
      (store) => String(store.id || store.storeId) === selectedStoreId
    );
    if (!selectedStore || (selectedStore.status && selectedStore.status !== 'ACTIVE')) {
      toast.warning('Chỉ có thể bàn giao thiết bị cho cửa hàng đang hoạt động.');
      return;
    }

    setIsProcessingBatch(true);
    try {
      const res = await api.post('/devices/allocate-store', {
        storeId: selectedStoreId,
        deviceIds: selectedDeviceIds,
      });
      if (res.data?.success) {
        setShowAllocateModal(false);
        setSelectedDeviceIds([]);
        setAllocatedPage(1);
        toast.success(res.data.message || 'Cấp phát nút bấm thành công!');
        await refreshAll();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể cấp phát nút');
    } finally {
      setIsProcessingBatch(false);
    }
  };

  const handleFactoryReset = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const targetId = resetDeviceIdInput.trim();
    if (!targetId) {
      toast.warning('Vui lòng nhập hoặc chọn mã thiết bị cần khôi phục về kho');
      return;
    }
    const targetDev = allocatedDevices.find((d) => d.deviceId === targetId);
    if (targetDev?.customerId && targetDev?.status === 'ACTIVE') {
      toast.warning('Thiết bị đang được khách thuê. Phải hoàn tất quy trình trả nút/trả hợp đồng trước khi khôi phục về kho trống.');
      return;
    }

    setIsFactoryResetting(true);
    try {
      const res = await api.post(`/devices/${encodeURIComponent(targetId)}/factory-reset`);
      if (res.data?.success) {
        toast.success(
          res.data.message || `Đã khôi phục và đưa nút [${targetId}] về kho hệ thống thành công!`
        );
        const reclaimed = allocatedDevices.find((d) => d.deviceId === targetId);
        setShowFactoryResetModal(false);
        setResetDeviceIdInput('');
        setSelectedDeviceIds((prev) => prev.filter((id) => id !== targetId));
        if (reclaimed) {
          setAllocatedDevices((prev) => prev.filter((d) => d.deviceId !== targetId));
          setAllocatedTotal((prev) => Math.max(0, prev - 1));
          setUnassignedList((prev) => {
            const exists = prev.some((d) => d.deviceId === targetId);
            if (exists) return prev;
            const warehouseItem = {
              ...reclaimed,
              customerId: null,
              customer: null,
              custodyStoreId: null,
              custodyStore: null,
              inventoryState: 'IN_PLATFORM_WAREHOUSE',
              status: 'UNASSIGNED',
            };
            return [...prev, warehouseItem].sort(compareDeviceAsc).slice(0, PAGE_SIZE);
          });
          setUnassignedTotal((prev) => prev + 1);
        }
        setUnassignedPage(1);
        await refreshAll();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể khôi phục cài đặt gốc thiết bị');
    } finally {
      setIsFactoryResetting(false);
    }
  };

  const visibleAllocated = allocatedDevices;
  const selectableIds = visibleAllocated
    .filter((d) => !d.customerId)
    .map((d) => d.deviceId);
  const allAllocatedSelected =
    selectableIds.length > 0 &&
    selectableIds.every((id) => selectedDeviceIds.includes(id));

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 shadow-sm space-y-4">
      {viewMode !== 'ALLOCATED' && (
        <>
          <div className="admin-toolbar flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-100 dark:border-zinc-800">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 flex items-center justify-center shrink-0">
            <Cpu className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-zinc-900 dark:text-white flex items-center gap-2">
              <span>Kho Nút Bấm Trống & Bàn Giao Đại Lý</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700">
                {unassignedTotal} nút chưa phân bổ
              </span>
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Tạo lô thiết bị mới, phân bổ cho cửa hàng và khôi phục thiết bị xuất xưởng.
            </p>
          </div>
        </div>

        <div className="admin-actions flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBatchModal(true)}
            className="px-3.5 py-2 rounded-lg bg-[#0E6BA8] hover:bg-[#0B5586] text-white text-xs font-medium shadow-sm flex items-center gap-1.5 active:scale-[0.97] transition-all cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Tạo Lô Nút Bấm Mới</span>
          </button>
          <button
            type="button"
            disabled={selectedDeviceIds.length === 0}
            onClick={() => setShowAllocateModal(true)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
              selectedDeviceIds.length > 0
                ? 'bg-[#0E6BA8] hover:bg-[#0B5586] text-white shadow-sm active:scale-[0.97] cursor-pointer'
                : 'bg-slate-100 border border-slate-200 text-slate-600 cursor-not-allowed dark:bg-zinc-800/40 dark:border-zinc-800 dark:text-zinc-600'
            }`}
          >
            <Send className="w-4 h-4" />
            <span>Cấp Phát Cho Cửa Hàng ({selectedDeviceIds.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setResetDeviceIdInput('');
              setShowFactoryResetModal(true);
            }}
            className="px-3.5 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-medium flex items-center gap-1.5 active:scale-[0.97] transition-all cursor-pointer shadow-sm"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Khôi phục về kho</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-zinc-600 dark:text-zinc-400">
          Trang {unassignedPage}/{unassignedTotalPages} · Tổng trong kho:{' '}
          <strong>{unassignedTotal}</strong> thiết bị chưa phân bổ.
        </p>
        <div className="flex items-center gap-2">
          <input name="platformdevicesworkspace-tim-nut-trong-kho-ma-ten-1"
            type="text"
            value={unassignedSearch}
            onChange={(e) => {
              setUnassignedSearch(e.target.value);
              setUnassignedPage(1);
            }}
            placeholder="Tìm nút trong kho (mã / tên)..."
            aria-label="Tìm nút chưa phân bổ"
            className="px-3 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0E6BA8]"
          />
          <button
            type="button"
            disabled={loadingUnassigned}
            onClick={() => void loadUnassigned()}
            aria-label="Tải lại kho trống"
            className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-[#0E6BA8] cursor-pointer disabled:opacity-40"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingUnassigned ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {unassignedList.length === 0 ? (
        <div className="p-10 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl text-center space-y-2 bg-zinc-50/50 dark:bg-zinc-900/50">
          <Boxes className="w-8 h-8 text-zinc-600 mx-auto" />
          <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            {unassignedSearch.trim() ? 'Không tìm thấy nút phù hợp trong kho trống' : 'Kho nút tổng đang trống'}
          </p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Nhấn nút <strong className="text-zinc-700 dark:text-zinc-300">"Tạo Lô Nút Bấm Mới"</strong>{' '}
            để nạp mã thiết bị vào hệ thống.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div
            tabIndex={0}
            role="region"
            aria-label="Danh sách nút bấm trong kho"
            className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-lg"
          >
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 font-semibold text-[10px]">
                <tr>
                  <th scope="col" className="py-2.5 px-3 w-10">
                    <button
                      type="button"
                      aria-label="Chọn tất cả thiết bị"
                      onClick={toggleSelectAll}
                      className="flex items-center cursor-pointer"
                    >
                      {selectedDeviceIds.length === unassignedList.length &&
                      unassignedList.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-[#0E6BA8]" />
                      ) : (
                        <Square className="w-4 h-4 text-zinc-600" />
                      )}
                    </button>
                  </th>
                  <th scope="col" className="py-2.5 px-3">Mã thiết bị</th>
                  <th scope="col" className="py-2.5 px-3">Tên kết nối</th>
                  <th scope="col" className="py-2.5 px-3">Trạng thái</th>
                  <th scope="col" className="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
                {unassignedList.map((dev) => {
                const isSelected = selectedDeviceIds.includes(dev.deviceId);
                return (
                  <tr
                    key={dev.id || dev.deviceId}
                    onClick={() => toggleDeviceSelect(dev.deviceId)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-zinc-100/70 dark:bg-zinc-800/60'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                    }`}
                  >
                    <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        aria-label={`Chọn thiết bị ${dev.deviceId}`}
                        aria-pressed={isSelected}
                        onClick={() => toggleDeviceSelect(dev.deviceId)}
                        className="cursor-pointer"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-[#0E6BA8]" />
                        ) : (
                          <Square className="w-4 h-4 text-zinc-600" />
                        )}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-zinc-900 dark:text-white">
                      <span className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs">
                        {dev.deviceId}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 dark:text-zinc-300">
                      <span className="text-[11px] font-sans text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded">
                        {String(dev.deviceId || '').toUpperCase().startsWith('SOB-')
                          ? dev.deviceId
                          : `SOB-${dev.deviceId}`}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                        Trong Kho Trống
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openDeviceHistory(dev)}
                          className="px-2 py-1 rounded text-[11px] font-medium text-[#0E6BA8] dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/50 border border-sky-200/70 dark:border-sky-800/60 transition-colors inline-flex items-center gap-1 cursor-pointer"
                          title="Xem lịch sử từng khách hàng và vòng đời nút bấm"
                        >
                          <History className="w-3 h-3" />
                          <span>Lịch sử dùng</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetDeviceIdInput(dev.deviceId);
                            setShowFactoryResetModal(true);
                          }}
                          className="px-2 py-1 rounded text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 border border-rose-200/60 dark:border-rose-900/50 transition-colors inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Khôi phục cài đặt gốc</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          {unassignedTotalPages > 1 && (
            <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
              <span>
                Trang {unassignedPage} / {unassignedTotalPages} · Tổng {unassignedTotal} nút
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={loadingUnassigned || unassignedPage <= 1}
                  onClick={() => setUnassignedPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                >
                  Trước
                </button>
                <button
                  type="button"
                  disabled={loadingUnassigned || unassignedPage >= unassignedTotalPages}
                  onClick={() => setUnassignedPage((p) => Math.min(unassignedTotalPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                >
                  Sau
                </button>
              </div>
            </div>
          )}
        </div>
      )}
        </>
      )}

      {viewMode !== 'WAREHOUSE' && (
      <div className="pt-5 border-t border-zinc-200 dark:border-zinc-800 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
              <span>Nút Bấm Đã Cấp Cho Cửa Hàng</span>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-sky-50 dark:bg-sky-950/40 text-[#0E6BA8] dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                {allocatedTotal} nút
              </span>
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Theo dõi nút bấm đang bàn giao tại cửa hàng đối tác. Bấm "Khôi phục về kho" để thu hồi về Kho Nút Bấm Trống ở trên.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input name="platformdevicesworkspace-tim-ma-nut-cua-hang-2"
              type="text"
              value={deviceSearchQuery}
              onChange={(e) => {
                setDeviceSearchQuery(e.target.value);
                setAllocatedPage(1);
              }}
              placeholder="Tìm mã nút, cửa hàng..."
              className="w-52 px-3 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0E6BA8]"
            />
            <select name="platformdevicesworkspace-loc-nut-theo-cua-hang-3"
              value={deviceStoreFilter}
              onChange={(e) => {
                setDeviceStoreFilter(e.target.value);
                setAllocatedPage(1);
              }}
              aria-label="Lọc nút theo cửa hàng"
              className="w-56 px-3 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0E6BA8]"
            >
              <option value="ALL">Tất cả cửa hàng ({allocatedTotal} nút)</option>
              {stores.map((store) => {
                const sid = String(store.id || store.storeId);
                return (
                  <option key={sid} value={sid}>
                    {store.name || store.storeName} ({store.code || store.storeCode || `#${sid}`})
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              disabled={loadingAllocated}
              onClick={() => void loadAllocated()}
              aria-label="Tải lại nút đã cấp"
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-[#0E6BA8] cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingAllocated ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {visibleAllocated.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 py-8 text-center text-xs text-zinc-500">
            Chưa có nút bấm nào phù hợp bộ lọc đang ở cửa hàng.
          </div>
        ) : (
          <div className="space-y-2">
            <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-zinc-50 dark:bg-zinc-900/60 text-zinc-500 dark:text-zinc-400 border-b border-zinc-200 dark:border-zinc-800">
                  <tr>
                    <th scope="col" className="py-2.5 px-3 w-10">
                      <button
                        type="button"
                        aria-label="Chọn tất cả nút chưa gắn khách"
                        disabled={selectableIds.length === 0}
                        onClick={() => {
                          if (allAllocatedSelected) {
                            setSelectedDeviceIds((prev) =>
                              prev.filter((id) => !selectableIds.includes(id))
                            );
                          } else {
                            setSelectedDeviceIds((prev) =>
                              Array.from(new Set([...prev, ...selectableIds]))
                            );
                          }
                        }}
                        className="flex items-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {allAllocatedSelected ? (
                          <CheckSquare className="w-4 h-4 text-[#0E6BA8]" />
                        ) : (
                          <Square className="w-4 h-4 text-zinc-500" />
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 font-medium">Mã Thiết Bị</th>
                    <th className="py-2.5 px-3 font-medium">Cửa Hàng Đang Giữ</th>
                    <th className="py-2.5 px-3 font-medium">Khách Hàng</th>
                    <th className="py-2.5 px-3 font-medium">Trạng Thái</th>
                    <th className="py-2.5 px-3 font-medium text-right">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
                  {visibleAllocated.map((dev) => {
                    const { storeName, storeCode } = resolveCustodyStoreMeta(dev, stores);
                    const canSelect = !dev.customerId;
                    const isSelected = selectedDeviceIds.includes(dev.deviceId);
                  return (
                    <tr
                      key={dev.id || dev.deviceId}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-sky-50/60 dark:bg-sky-950/20'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          disabled={!canSelect}
                          onClick={() => toggleDeviceSelect(dev.deviceId)}
                          aria-label={`Chọn nút ${dev.deviceId}`}
                          className="flex items-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-[#0E6BA8]" />
                          ) : (
                            <Square className="w-4 h-4 text-zinc-500" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-3.5 font-semibold text-zinc-900 dark:text-white">
                        <span className="px-2.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-sm">
                          {dev.deviceId}
                        </span>
                        {dev.buttonCode && (
                          <div className="mt-1 text-xs font-mono font-normal text-zinc-500 dark:text-zinc-400">
                            {dev.buttonCode}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-zinc-800 dark:text-zinc-200">
                        <span className="font-medium">{storeName}</span>
                        {storeCode && (
                          <span className="ml-1.5 text-xs px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400">
                            {storeCode}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-zinc-600 dark:text-zinc-400">
                        {dev.customer?.fullName ||
                          (dev.customerId ? `Khách #${dev.customerId}` : 'Chưa gắn khách')}
                      </td>
                      <td className="py-3 px-3.5">
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border ${
                            dev.customerId && dev.status === 'ACTIVE'
                              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              : dev.status === 'ACTIVE'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700'
                          }`}
                        >
                          {dev.customerId && dev.status === 'ACTIVE'
                            ? 'Đang thuê · Chờ trả nút'
                            : dev.status === 'ACTIVE'
                              ? 'Đang hoạt động'
                              : dev.status === 'INACTIVE' || dev.status === 'UNASSIGNED'
                                ? 'Chưa kích hoạt'
                                : dev.status || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openDeviceHistory(dev)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#0E6BA8] dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/50 border border-sky-200/70 dark:border-sky-800/60 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                            title="Xem lịch sử qua từng khách hàng và vòng đời"
                          >
                            <History className="w-3.5 h-3.5" />
                            <span>Lịch sử</span>
                          </button>
                          {dev.customerId && dev.status === 'ACTIVE' ? (
                            <button
                              type="button"
                              onClick={() => toast.warning('Phải hoàn tất quy trình trả nút/trả hợp đồng trước khi khôi phục về kho trống.')}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 transition-colors inline-flex items-center gap-1.5 cursor-not-allowed"
                              title="Hoàn tất trả nút trước khi khôi phục về kho"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Chờ trả nút</span>
                            </button>
                          ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setResetDeviceIdInput(dev.deviceId);
                              setShowFactoryResetModal(true);
                            }}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 border border-rose-200/60 dark:border-rose-900/50 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Khôi phục về kho</span>
                          </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {allocatedTotalPages > 1 && (
            <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
              <span>
                Trang {allocatedPage} / {allocatedTotalPages} · Tổng {allocatedTotal} nút đã cấp
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={loadingAllocated || allocatedPage <= 1}
                  onClick={() => setAllocatedPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                >
                  Trước
                </button>
                <button
                  type="button"
                  disabled={loadingAllocated || allocatedPage >= allocatedTotalPages}
                  onClick={() => setAllocatedPage((p) => Math.min(allocatedTotalPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                >
                  Sau
                </button>
              </div>
            </div>
          )}
        </div>
        )}
      </div>
      )}

      {/* Batch Generate Modal */}
      {createPortal(
        <AnimatePresence>
          {showBatchModal && (
            <div className="admin-ui admin-modal fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain responsive-modal overflow-y-auto">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowBatchModal(false)}
                className="fixed inset-0 bg-slate-950/65 backdrop-blur-sm cursor-pointer"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 12 }}
                className="relative z-10 bg-white dark:bg-zinc-900 rounded-xl max-w-md w-full p-5 shadow-2xl border border-zinc-200 dark:border-zinc-800"
              >
                <div className="flex items-center space-x-3 mb-3">
                  <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-white flex items-center justify-center">
                    <Boxes className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">
                      Tạo Lô Nút Bấm Mới
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Sinh mã serial, mã ghép nối & kho nút chưa phân bổ
                    </p>
                  </div>
                </div>
                <form onSubmit={handleBatchGenerate} className="space-y-3 mt-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Số lượng nút bấm
                    </label>
                    <input name="platformdevicesworkspace-number-4"
                      type="number"
                      min={1}
                      max={200}
                      required
                      value={batchCount}
                      onChange={(e) => setBatchCount(Number(e.target.value))}
                      className="w-full px-3 py-1.5 text-xs border border-zinc-200 dark:border-zinc-800 rounded-lg bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Tiền tố mã thiết bị
                    </label>
                    <input name="platformdevicesworkspace-btn-5"
                      type="text"
                      required
                      maxLength={8}
                      value={batchPrefix}
                      onChange={(e) => setBatchPrefix(e.target.value.toUpperCase())}
                      placeholder="BTN"
                      className="w-full px-3 py-1.5 text-xs border border-zinc-200 dark:border-zinc-800 rounded-lg bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-white font-medium focus:outline-none focus:border-zinc-900"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={isProcessingBatch}
                      onClick={() => setShowBatchModal(false)}
                      className="px-3.5 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={isProcessingBatch}
                      className="px-4 py-1.5 text-xs font-medium text-white bg-[#0E6BA8] hover:bg-[#0B5586] rounded-lg cursor-pointer shadow-sm"
                    >
                      {isProcessingBatch ? 'Đang tạo...' : 'Xác Nhận Tạo Lô Nút'}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Allocate Modal */}
      {createPortal(
        <AnimatePresence>
          {showAllocateModal && (
            <div className="admin-ui admin-modal fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain responsive-modal overflow-y-auto">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowAllocateModal(false)}
                className="fixed inset-0 bg-slate-950/65 backdrop-blur-sm cursor-pointer"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 12 }}
                className="relative z-10 bg-white dark:bg-zinc-900 rounded-xl max-w-lg w-full p-5 shadow-2xl border border-zinc-200 dark:border-zinc-800"
              >
                <div className="flex items-center space-x-3 mb-3">
                  <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-white flex items-center justify-center">
                    <Send className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">
                      Cấp Phát Nút Cho Cửa Hàng
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Bàn giao <strong>{selectedDeviceIds.length}</strong> nút bấm đã chọn
                    </p>
                  </div>
                </div>
                <form onSubmit={handleAllocateDevices} className="space-y-3 mt-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Chọn Cửa Hàng nhận bàn giao nút (Trang {storePage}/{storeTotalPages} · {stores.length}/{storeTotal} cửa hàng)
                    </label>
                    <input name="platformdevicesworkspace-tim-cua-hang-theo-ten-hoac-m-6"
                      type="text"
                      value={storeSearchQuery}
                      onChange={(e) => {
                        setStoreSearchQuery(e.target.value);
                        setStorePage(1);
                      }}
                      placeholder="Tìm cửa hàng theo tên hoặc mã trên máy chủ..."
                      className="mb-2 w-full px-3 py-1.5 text-xs border border-zinc-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white focus:outline-none focus:border-[#0E6BA8]"
                    />
                    {storesError && (
                      <p className="mb-2 text-[11px] text-rose-600 dark:text-rose-400">
                        {storesError}
                      </p>
                    )}
                    <select name="platformdevicesworkspace-select-7"
                      required
                      value={selectedStoreId}
                      onChange={(e) => setSelectedStoreId(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-zinc-200 dark:border-zinc-800 rounded-lg bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-900"
                    >
                      <option value="">
                        {stores.length === 0 && storeLoadedOnce
                          ? '-- Không có cửa hàng khớp từ khóa --'
                          : '-- Chọn Cửa Hàng --'}
                      </option>
                      {stores
                        .filter((store) => !store.status || store.status === 'ACTIVE')
                        .map((store) => {
                          const sId = store.id || store.storeId;
                          return (
                            <option key={sId} value={sId}>
                              {store.name} ({store.code}) -{' '}
                              {store.ownerName || store.owner?.fullName || 'Chủ shop'}
                            </option>
                          );
                        })}
                    </select>
                    {storeTotalPages > 1 && (
                      <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
                        <span>Trang cửa hàng {storePage}/{storeTotalPages}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={loadingStores || storePage <= 1}
                            onClick={() => setStorePage((p) => Math.max(1, p - 1))}
                            className="px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                          >
                            Trước
                          </button>
                          <button
                            type="button"
                            disabled={loadingStores || storePage >= storeTotalPages}
                            onClick={() => setStorePage((p) => Math.min(storeTotalPages, p + 1))}
                            className="px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                          >
                            Sau
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="max-h-36 overflow-y-auto p-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg flex flex-wrap gap-1.5 text-[11px]">
                    {selectedDeviceIds.map((id) => (
                      <span
                        key={id}
                        className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 font-medium"
                      >
                        {id}
                      </span>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={isProcessingBatch}
                      onClick={() => setShowAllocateModal(false)}
                      className="px-3.5 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={isProcessingBatch}
                      className="px-4 py-1.5 text-xs font-medium text-white bg-[#0E6BA8] hover:bg-[#0B5586] rounded-lg cursor-pointer shadow-sm"
                    >
                      {isProcessingBatch ? 'Đang bàn giao...' : 'Xác Nhận Bàn Giao'}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Factory Reset Modal */}
      {createPortal(
        <AnimatePresence>
          {showFactoryResetModal && (
            <div className="admin-ui admin-modal fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain responsive-modal overflow-y-auto">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => !isFactoryResetting && setShowFactoryResetModal(false)}
                className="fixed inset-0 bg-slate-950/65 backdrop-blur-sm cursor-pointer"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 12 }}
                className="relative z-10 bg-white dark:bg-zinc-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-zinc-200 dark:border-zinc-800 space-y-4"
              >
                <div className="flex items-center space-x-3 pb-3 border-b border-zinc-100 dark:border-zinc-800">
                  <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center border border-rose-200 dark:border-rose-800 shrink-0">
                    <RotateCcw className="w-5 h-5 stroke-[2]" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Khôi phục nút về kho hệ thống
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      Xóa liên kết khách hàng/cửa hàng và đưa nút trở lại Kho Nút Bấm Trống
                    </p>
                  </div>
                </div>
                <form onSubmit={handleFactoryReset} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                      Mã thiết bị
                    </label>
                    <input name="platformdevicesworkspace-vd-btn-1891001-8"
                      type="text"
                      required
                      placeholder="VD: BTN-1891001"
                      value={resetDeviceIdInput}
                      onChange={(e) => setResetDeviceIdInput(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 text-xs font-bold border border-zinc-200 dark:border-zinc-700 rounded-lg bg-zinc-50 dark:bg-zinc-950 text-slate-900 dark:text-white focus:outline-none focus:border-[#0E6BA8]"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={isFactoryResetting}
                      onClick={() => setShowFactoryResetModal(false)}
                      className="px-3.5 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={isFactoryResetting}
                      className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                    >
                      {isFactoryResetting ? 'Đang khôi phục...' : 'Xác Nhận Khôi Phục'}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {createPortal(
        <AnimatePresence>
          {historyDevice && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm cursor-pointer"
                onClick={() => setHistoryDevice(null)}
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: 6 }}
                className="relative z-10 w-full max-w-3xl rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-6 shadow-2xl max-h-[88vh] flex flex-col gap-5"
              >
                <div className="flex items-start justify-between gap-3 border-b border-zinc-100 dark:border-zinc-800 pb-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#0E6BA8]/10 text-[#0E6BA8] flex items-center justify-center shrink-0">
                      <History className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          Vòng đời &amp; Lịch sử khách hàng
                        </h3>
                        <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 font-mono text-xs font-bold text-[#0E6BA8]">
                          {historyDevice.deviceId}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 mt-1">
                        Theo dõi toàn bộ lượt bàn giao qua từng khách hàng, cửa hàng và thời lượng sử dụng.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHistoryDevice(null)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white cursor-pointer"
                    aria-label="Đóng"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {historyLoading ? (
                  <p className="py-12 text-center text-sm text-zinc-500">Đang tải lịch sử vòng đời nút bấm...</p>
                ) : historyError ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                    {historyError}
                  </div>
                ) : historyData && (
                  <div className="overflow-y-auto space-y-5 pr-1 text-sm">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="rounded-2xl border border-slate-200/90 dark:border-zinc-800 p-3.5 bg-slate-50/70 dark:bg-zinc-950">
                        <div className="text-xs font-medium text-zinc-500">Số khách đã dùng</div>
                        <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">{historyData.summary?.uniqueCustomersCount ?? 0}</div>
                      </div>
                      <div className="rounded-2xl border border-slate-200/90 dark:border-zinc-800 p-3.5 bg-slate-50/70 dark:bg-zinc-950">
                        <div className="text-xs font-medium text-zinc-500">Lượt thuê / giao</div>
                        <div className="text-2xl font-extrabold text-[#0E6BA8] mt-1 tabular-nums">{historyData.summary?.totalUsageSessions ?? 0}</div>
                      </div>
                      <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/50 p-3.5 bg-emerald-50/50 dark:bg-emerald-950/20">
                        <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Tổng thời gian dùng</div>
                        <div className="text-sm font-extrabold text-emerald-800 dark:text-emerald-300 mt-1.5 leading-snug">{formatDurationVi(historyData.summary?.totalUsageSeconds)}</div>
                      </div>
                      <div className="rounded-2xl border border-slate-200/90 dark:border-zinc-800 p-3.5 bg-slate-50/70 dark:bg-zinc-950">
                        <div className="text-xs font-medium text-zinc-500">Thu hồi / Luân chuyển</div>
                        <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">{historyData.summary?.totalReturns ?? 0} <span className="text-sm font-semibold text-zinc-400">/ {historyData.summary?.totalMovements ?? 0}</span></div>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <h4 className="text-sm font-bold text-slate-800 dark:text-zinc-200 flex items-center gap-2">
                        <Clock className="w-4 h-4 text-[#0E6BA8]" />
                        <span>Lượt sử dụng theo khách hàng ({historyData.usageSessions?.length || 0})</span>
                      </h4>
                      {(!historyData.usageSessions || historyData.usageSessions.length === 0) ? (
                        <div className="rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 py-8 text-center text-xs text-zinc-500">
                          Thiết bị chưa từng được bàn giao cho khách hàng.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {historyData.usageSessions.map((sess: any, idx: number) => (
                            <div key={`${sess.rentalId}-${idx}`} className="rounded-2xl border border-slate-200/90 dark:border-zinc-800 p-4 space-y-3 bg-white dark:bg-zinc-950 shadow-2xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 text-xs font-bold inline-flex items-center justify-center">
                                    {idx + 1}
                                  </span>
                                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                                    {sess.customerName || 'Khách hàng'}
                                  </span>
                                  {sess.customerPhone && (
                                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 font-mono text-xs text-slate-600 dark:text-zinc-300">
                                      {sess.customerPhone}
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${sess.isOngoing ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-sky-50 text-sky-700 border border-sky-200'}`}>
                                    {sess.isOngoing ? 'Đang sử dụng' : 'Đã thu hồi'}
                                  </span>
                                  <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-zinc-800 font-mono text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                                    #{sess.rentalCode}
                                  </span>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-100 dark:border-zinc-800 p-3 text-xs">
                                <div>
                                  <div className="text-[11px] text-zinc-500">Cửa hàng</div>
                                  <div className="font-semibold text-slate-800 dark:text-zinc-200 mt-0.5 truncate">{sess.storeName || '—'}</div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-zinc-500">Giao → Trả</div>
                                  <div className="font-medium text-slate-700 dark:text-zinc-300 mt-0.5 tabular-nums">
                                    {sess.handedOverAt ? new Date(sess.handedOverAt).toLocaleString('vi-VN') : '—'}
                                    <span className="mx-1 text-zinc-400">→</span>
                                    {sess.returnedAt ? new Date(sess.returnedAt).toLocaleString('vi-VN') : 'Chưa trả'}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-zinc-500">Thời lượng sử dụng</div>
                                  <div className="font-bold text-[#0E6BA8] mt-0.5">{formatDurationVi(sess.durationSeconds)}</div>
                                </div>
                              </div>

                              {sess.inspectionNote && (
                                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
                                  <span className="font-semibold">Kiểm định trả:</span> {sess.inspectionNote}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {Array.isArray(historyData.movements) && historyData.movements.length > 0 && (
                      <div className="space-y-2.5">
                        <h4 className="text-sm font-bold text-slate-800 dark:text-zinc-200">Lịch sử điều chuyển &amp; thu hồi ({historyData.movements.length})</h4>
                        <div className="space-y-2">
                          {historyData.movements.map((mv: any) => (
                            <div key={mv.movementId} className="rounded-xl border border-slate-200/80 dark:border-zinc-800 px-3.5 py-2.5 bg-slate-50/60 dark:bg-zinc-950/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div>
                                <span className="font-semibold text-slate-800 dark:text-zinc-200">{mv.sourceStoreName || mv.sourceType} → {mv.destStoreName || mv.destType}</span>
                                {mv.reason && <span className="text-zinc-500"> · {mv.reason}</span>}
                              </div>
                              <span className="text-zinc-500 tabular-nums">{mv.createdAt ? new Date(mv.createdAt).toLocaleString('vi-VN') : ''}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
};
