import { isWholeNumber } from '../../utils/input-validation';
import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { DeviceTemplate, Product, Device } from '../../types';
import {
  Layers,
  Plus,
  Rocket,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Tag,
  ArrowRight,
  X,
  Sliders,
  Radio,
  Clock,
  Check,
  Cpu,
} from 'lucide-react';
import { Link } from 'react-router-dom';

export const StoreDeviceTemplatesPage: React.FC = () => {
  const { user } = useAuth();
  const isPlatformOps = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'SYSTEM_STAFF'].includes(
    String(user?.role || '')
  );
  const backToDevicesPath =
    user?.role === 'SYSTEM_STAFF'
      ? '/system-staff/devices'
      : isPlatformOps
        ? '/admin/dashboard?section=DEVICES'
        : '/store/devices';
  const portalTarget = typeof document !== 'undefined' ? (document.getElementById('modal-root') || document.body) : null;
  const [templates, setTemplates] = useState<DeviceTemplate[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Create / Edit Modal
  const [showModal, setShowModal] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<DeviceTemplate | null>(null);
  const [templateForm, setTemplateForm] = useState({
    name: '',
    description: '',
    category: 'NÆ°á»›c uá»‘ng',
    defaultProductId: '',
    singlePressAction: 'CREATE_ORDER',
    doublePressAction: 'CANCEL_ORDER',
    longPressAction: 'WIFI_CONFIGURATION',
    defaultQuantity: 1,
    cancelWindowSeconds: 120,
  });
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Deploy Modal
  const [deployingTemplate, setDeployingTemplate] = useState<DeviceTemplate | null>(null);
  const [deployMode, setDeployMode] = useState<'range' | 'select'>('range');
  const [rangePrefix, setRangePrefix] = useState('WATER-');
  const [rangeStart, setRangeStart] = useState('1');
  const [rangeEnd, setRangeEnd] = useState('20');
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>([]);
  const [deployLoading, setDeployLoading] = useState(false);
  const [deployResult, setDeployResult] = useState<any | null>(null);

  // Universal body scroll lock & header submerge whenever any modal is open
  useBodyScrollLock(Boolean(showModal || deployingTemplate));

  const fetchData = async (attempt = 0) => {
    const results = await Promise.allSettled([
        api.get('/device-templates'),
        api.get('/products'),
        api.get('/devices'),
    ]);
    const [templateResult, productResult, deviceResult] = results;
    const failedRequests = results.filter((result) => result.status === 'rejected');

    if (templateResult.status === 'fulfilled' && templateResult.value.data?.success) {
      setTemplates(templateResult.value.data.data);
    }
    if (productResult.status === 'fulfilled' && productResult.value.data?.success) {
      setProducts(productResult.value.data.data);
    }
    if (deviceResult.status === 'fulfilled' && deviceResult.value.data?.success) {
      setDevices(deviceResult.value.data.data);
    }

    if (failedRequests.length > 0) {
      setLoadError('Má»™t pháº§n dá»¯ liá»‡u chÆ°a táº£i Ä‘Æ°á»£c. Há»‡ thá»‘ng sáº½ tá»± thá»­ láº¡i.');
      if (attempt < 2) {
        window.setTimeout(() => void fetchData(attempt + 1), 1000 * (attempt + 1));
      }
    } else {
      setLoadError(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleOpenCreate = () => {
    setEditingTemplate(null);
    setTemplateForm({
      name: '',
      description: '',
      category: 'NÆ°á»›c uá»‘ng',
      defaultProductId: isPlatformOps ? '' : (products[0]?.id || ''),
      singlePressAction: 'CREATE_ORDER',
      doublePressAction: 'CANCEL_ORDER',
      longPressAction: 'WIFI_CONFIGURATION',
      defaultQuantity: 1,
      cancelWindowSeconds: 120,
    });
    setModalError(null);
    setShowModal(true);
  };

  const handleOpenEdit = (t: DeviceTemplate) => {
    setEditingTemplate(t);
    setTemplateForm({
      name: t.name,
      description: t.description || '',
      category: t.category || 'NÆ°á»›c uá»‘ng',
      defaultProductId: t.defaultProductId || '',
      singlePressAction: t.singlePressAction || 'CREATE_ORDER',
      doublePressAction: t.doublePressAction || 'CANCEL_ORDER',
      longPressAction: t.longPressAction || 'WIFI_CONFIGURATION',
      defaultQuantity: t.defaultQuantity || 1,
      cancelWindowSeconds: t.cancelWindowSeconds || 60,
    });
    setModalError(null);
    setShowModal(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!templateForm.name.trim()) {
      setModalError('Vui lÃ²ng nháº­p tÃªn máº«u cáº¥u hÃ¬nh, khÃ´ng chá»‰ nháº­p khoáº£ng tráº¯ng.');
      return;
    }
    setModalLoading(true);
    setModalError(null);

    try {
      const payload: any = {
        name: templateForm.name.trim(),
        description: templateForm.description?.trim() || undefined,
        category: templateForm.category,
        defaultProductId: templateForm.defaultProductId ? String(templateForm.defaultProductId) : undefined,
        singlePressAction: templateForm.singlePressAction || 'CREATE_ORDER',
        doublePressAction: templateForm.doublePressAction || 'CANCEL_ORDER',
        longPressAction: templateForm.longPressAction || 'WIFI_CONFIGURATION',
        defaultQuantity: Number(templateForm.defaultQuantity) || 1,
        cancelWindowSeconds: Number(templateForm.cancelWindowSeconds) || 60,
      };

      if (editingTemplate) {
        await api.patch(`/device-templates/${editingTemplate.id}`, payload);
      } else {
        await api.post('/device-templates', payload);
      }
      setShowModal(false);
      fetchData();
    } catch (err: any) {
      const apiMsg = err.response?.data?.message;
      setModalError(
        Array.isArray(apiMsg)
          ? apiMsg.join(', ')
          : (typeof apiMsg === 'string' ? apiMsg : 'KhÃ´ng thá»ƒ lÆ°u template cáº¥u hÃ¬nh thiáº¿t bá»‹')
      );
    } finally {
      setModalLoading(false);
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    if (!confirm('Báº¡n cÃ³ cháº¯c cháº¯n muá»‘n xÃ³a template nÃ y?')) return;
    try {
      await api.delete(`/device-templates/${id}`);
      fetchData();
    } catch (err: any) {
      alert(err.response?.data?.message || 'KhÃ´ng thá»ƒ xÃ³a template');
    }
  };

  const handleExecuteDeploy = async () => {
    if (!deployingTemplate) return;
    if (deployMode === 'range' && (!rangePrefix.trim() || !isWholeNumber(rangeStart, 1) || !isWholeNumber(rangeEnd, 1) || Number(rangeEnd) < Number(rangeStart))) {
      setDeployResult({ success: false, total: 0, succeeded: 0, failed: 0, results: [], message: 'Vui lÃ²ng nháº­p tiá»n tá»‘ mÃ£ nÃºt vÃ  dáº£i sá»‘ nguyÃªn tá»« 1; sá»‘ káº¿t thÃºc pháº£i lá»›n hÆ¡n hoáº·c báº±ng sá»‘ báº¯t Ä‘áº§u.' });
      return;
    }
    if (deployMode !== 'range' && !selectedDeviceIds.length) {
      setDeployResult({ success: false, total: 0, succeeded: 0, failed: 0, results: [], message: 'Vui lÃ²ng chá»n Ã­t nháº¥t má»™t thiáº¿t bá»‹ Ä‘á»ƒ triá»ƒn khai.' });
      return;
    }
    setDeployLoading(true);
    setDeployResult(null);

    try {
      const payload: any = {};
      if (deployMode === 'range') {
        payload.prefix = rangePrefix.trim().toUpperCase();
        payload.startRange = parseInt(rangeStart, 10);
        payload.endRange = parseInt(rangeEnd, 10);
        payload.padLength = 3;
      } else {
        payload.deviceIds = selectedDeviceIds;
      }

      const res = await api.post(`/device-templates/${deployingTemplate.id}/deploy`, payload);
      const data = res?.data;
      if (data) {
        setDeployResult(data);
        if (data.success || Number(data.succeeded || 0) > 0) {
          fetchData();
        }
      }
    } catch (err: any) {
      const errData = err.response?.data;
      const errResults = Array.isArray(errData?.results) ? errData.results : [];
      setDeployResult({
        success: false,
        total: Number(errData?.total ?? (errResults.length || 1)),
        succeeded: 0,
        failed: Number(errData?.failed ?? (errResults.length || 1)),
        message: errData?.message || 'Triá»ƒn khai tháº¥t báº¡i',
        results: errResults,
      });
    } finally {
      setDeployLoading(false);
    }
  };

  const getCategoryBadgeStyle = (cat?: string | null) => {
    const lower = (cat || '').toLowerCase();
    if (lower.includes('lÆ°Æ¡ng thá»±c') || lower.includes('gáº¡o')) {
      return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200/60 dark:border-amber-800/40';
    }
    if (lower.includes('nÆ°á»›c') || lower.includes('uá»‘ng')) {
      return 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-400 border border-sky-200/60 dark:border-sky-800/40';
    }
    if (lower.includes('gas')) {
      return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200/60 dark:border-rose-800/40';
    }
    return 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700';
  };

  return (
    <div className="max-w-7xl mx-auto w-full space-y-5 text-slate-900 dark:text-slate-100">
      {/* â”€â”€ Page Header (Consistent Executive Card) â”€â”€ */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 dark:bg-sky-950/50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0E6BA8] dark:text-sky-300 border border-sky-200/80 dark:border-sky-800">
              <Layers className="w-3 h-3" />
              Cáº¥u hÃ¬nh chuáº©n hÃ³a
            </span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Máº«u Cáº¥u HÃ¬nh Thiáº¿t Bá»‹
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Chuáº©n hÃ³a ká»‹ch báº£n nÃºt báº¥m, sáº£n pháº©m máº·c Ä‘á»‹nh vÃ  triá»ƒn khai hÃ ng loáº¡t cho tá»‘i Ä‘a 100 thiáº¿t bá»‹ má»—i Ä‘á»£t
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleOpenCreate}
            className="px-3.5 py-2 rounded-xl bg-[#0E6BA8] hover:bg-[#0B5586] text-white text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={2} />
            <span>Táº¡o Máº«u Thiáº¿t Bá»‹ Má»›i</span>
          </button>
          <Link
            to={backToDevicesPath}
            className="px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold transition-colors cursor-pointer"
          >
            Quay láº¡i Danh SÃ¡ch NÃºt
          </Link>
        </div>
      </div>

      {/* â”€â”€ Templates Content â”€â”€ */}
      {loadError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <span>{loadError}</span>
          <button type="button" onClick={() => void fetchData()} className="font-semibold underline underline-offset-2">
            Thá»­ láº¡i ngay
          </button>
        </div>
      )}
      {loading ? (
        <div className="py-20 text-center">
          <div className="inline-flex items-center gap-2 text-xs text-slate-400 tabular-nums">
            <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600 animate-pulse inline-block"></span>
            Äang táº£i dá»¯ liá»‡u máº«u cáº¥u hÃ¬nh...
          </div>
        </div>
      ) : templates.length === 0 ? (
        /* â”€â”€ Empty State â”€â”€ */
        <div className="py-20 text-center space-y-3">
          <Layers className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" strokeWidth={1.25} />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">ChÆ°a cÃ³ máº«u cáº¥u hÃ¬nh nÃ o</h3>
            <p className="text-xs text-slate-400 dark:text-slate-500 max-w-sm mx-auto">
              Táº¡o template máº«u nhÆ° NÃºt NÆ°á»›c La Vie hoáº·c NÃºt Gáº¡o ST25 Ä‘á»ƒ Ã¡p dá»¥ng hÃ ng loáº¡t.
            </p>
          </div>
          <div>
            <button
              type="button"
              onClick={handleOpenCreate}
              className="mt-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0E6BA8] hover:bg-[#0B5586] text-white shadow-sm inline-flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" strokeWidth={2} />
              <span>Táº¡o Máº«u Thiáº¿t Bá»‹ Má»›i</span>
            </button>
          </div>
        </div>
      ) : (
        /* â”€â”€ Templates Grid (Flat Linear / Stripe 3-column Layout) â”€â”€ */
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {templates.map((t) => {
            const product =
              t.defaultProduct ||
              products.find((p) => String(p.id) === String(t.defaultProductId));

            return (
              <div
                key={t.id}
                className="flex flex-col justify-between p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm hover:shadow-md hover:border-slate-300 dark:hover:border-slate-700 transition-all"
              >
                <div>
                  {/* Card Header: Category Badge & Device Count */}
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded uppercase tracking-wider ${getCategoryBadgeStyle(t.category)}`}>
                      {t.category || 'LÆ°Æ¡ng thá»±c'}
                    </span>
                    <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                      {t._count?.devices || 0} nÃºt Ä‘ang dÃ¹ng
                    </span>
                  </div>

                  {/* Title & Description */}
                  <div className="py-3 space-y-1">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                      {t.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {t.description || 'Cáº¥u hÃ¬nh chuáº©n cho há»™ gia Ä‘Ã¬nh'}
                    </p>
                  </div>

                  {/* Flat Product Mapping Section (No nested box border) */}
                  <div className="bg-slate-50/80 dark:bg-slate-800/40 rounded-lg p-3 my-3">
                    <div className="text-xs text-slate-400 dark:text-slate-500 mb-1">
                      Sáº£n pháº©m gáº¯n máº·c Ä‘á»‹nh
                    </div>
                    {product ? (
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100 text-sm truncate">
                          {product.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          {product.price?.toLocaleString()} Ä‘{product.unit ? ` (${product.unit})` : ''}
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400 dark:text-slate-500 italic">
                        ChÆ°a gáº¯n sáº£n pháº©m máº·c Ä‘á»‹nh
                      </div>
                    )}
                  </div>

                  {/* Flat Action Mapping (Vietnamese localized, no nested borders) */}
                  <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 dark:text-slate-500">Nháº¥n 1 láº§n (Single Click)</span>
                      <span className="text-slate-700 dark:text-slate-300 font-medium">
                        {t.singlePressAction === 'CREATE_ORDER' ? 'Táº¡o Ä‘Æ¡n tá»± Ä‘á»™ng' : (t.singlePressAction || 'Táº¡o Ä‘Æ¡n tá»± Ä‘á»™ng')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 dark:text-slate-500">Nháº¥n 2 láº§n (Double Click)</span>
                      <span className="text-slate-700 dark:text-slate-300 font-medium">
                        {t.doublePressAction === 'CANCEL_ORDER' ? 'Há»§y Ä‘Æ¡n vá»«a Ä‘áº·t' : (t.doublePressAction || 'Há»§y Ä‘Æ¡n vá»«a Ä‘áº·t')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 dark:text-slate-500">Thá»i gian cho phÃ©p há»§y</span>
                      <span className="text-slate-700 dark:text-slate-300 font-medium tabular-nums">
                        {t.cancelWindowSeconds || 60} giÃ¢y Ä‘áº§u
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card Footer */}
                <div className="pt-3.5 mt-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center space-x-1">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(t)}
                      className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                      title="Chá»‰nh sá»­a template"
                    >
                      <Edit2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTemplate(t.id)}
                      className="p-1.5 rounded-md hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                      title="XÃ³a template"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setDeployingTemplate(t);
                      setDeployResult(null);
                    }}
                    className="bg-[#0E6BA8] hover:bg-[#0B5586] text-white font-medium text-xs px-3.5 py-2 rounded-lg transition-all active:scale-[0.98] cursor-pointer shadow-sm"
                  >
                    Triá»ƒn khai hÃ ng loáº¡t
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1. CREATE / EDIT TEMPLATE MODAL (With Framer Motion AnimatePresence)       */}
      {/* ========================================================================= */}
      {createPortal(
        <AnimatePresence>
          {showModal && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain responsive-modal overflow-y-auto">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              onClick={() => setShowModal(false)}
              className="fixed inset-0 bg-slate-950/65 backdrop-blur-sm cursor-pointer"
            />

            {/* Modal Dialog */}
            <motion.div
              initial={{ opacity: 0, scale: 0.93, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 14 }}
              transition={{
                type: 'spring',
                damping: 28,
                stiffness: 320,
                mass: 0.8,
              }}
              className="relative z-10 bg-white dark:bg-zinc-900 rounded-xl max-w-lg w-full p-5 shadow-2xl border border-zinc-200 dark:border-zinc-800 space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  {editingTemplate ? 'Chá»‰nh Sá»­a Máº«u Cáº¥u HÃ¬nh' : 'Táº¡o Máº«u Cáº¥u HÃ¬nh Thiáº¿t Bá»‹ Má»›i'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 transition-colors"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>

              {modalError && (
                <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 rounded-md text-xs font-medium">
                  {modalError}
                </div>
              )}

              <form onSubmit={handleSaveTemplate} className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    TÃªn Máº«u Cáº¥u HÃ¬nh *
                  </label>
                  <input name="storedevicetemplatespage-vd-water-button-lavie-20l-1"
                    type="text"
                    required
                    placeholder="VD: WATER BUTTON - Lavie 20L"
                    value={templateForm.name}
                    onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900/20 focus:border-zinc-900 dark:focus:ring-zinc-100/20 dark:focus:border-zinc-100 transition-colors"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      NgÃ nh HÃ ng / Danh Má»¥c
                    </label>
                    <select name="storedevicetemplatespage-select-2"
                      value={templateForm.category}
                      onChange={(e) => setTemplateForm({ ...templateForm, category: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-900/20 focus:border-zinc-900 dark:focus:ring-zinc-100/20 dark:focus:border-zinc-100 transition-colors cursor-pointer"
                    >
                      <option value="NÆ°á»›c uá»‘ng">NÆ°á»›c uá»‘ng</option>
                      <option value="Gas">Gas</option>
                      <option value="Gáº¡o">Gáº¡o</option>
                      <option value="Sá»¯a">Sá»¯a</option>
                      <option value="Nhu yáº¿u pháº©m">Nhu yáº¿u pháº©m</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Sáº£n Pháº©m SKU Máº·c Äá»‹nh {isPlatformOps ? '(KhÃ´ng báº¯t buá»™c)' : '*'}
                    </label>
                    <select name="storedevicetemplatespage-select-3"
                      required={!isPlatformOps}
                      disabled={isPlatformOps && !editingTemplate?.storeId}
                      value={templateForm.defaultProductId}
                      onChange={(e) =>
                        setTemplateForm({ ...templateForm, defaultProductId: e.target.value })
                      }
                      className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-900/20 focus:border-zinc-900 dark:focus:ring-zinc-100/20 dark:focus:border-zinc-100 transition-colors truncate cursor-pointer disabled:opacity-60"
                    >
                      <option value="">
                        {isPlatformOps && !editingTemplate?.storeId
                          ? '-- Template toÃ n cá»¥c (khÃ´ng gáº¯n SKU cá»­a hÃ ng) --'
                          : '-- Chá»n sáº£n pháº©m --'}
                      </option>
                      {products
                        .filter((p) => !editingTemplate?.storeId || String(p.storeId) === String(editingTemplate.storeId))
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.sku})
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    MÃ´ Táº£ Ká»¹ Thuáº­t
                  </label>
                  <textarea name="storedevicetemplatespage-mo-ta-truong-hop-su-dung-cua-4"
                    rows={2}
                    placeholder="MÃ´ táº£ trÆ°á»ng há»£p sá»­ dá»¥ng cá»§a profile nÃºt nÃ y..."
                    value={templateForm.description}
                    onChange={(e) => setTemplateForm({ ...templateForm, description: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900/20 focus:border-zinc-900 dark:focus:ring-zinc-100/20 dark:focus:border-zinc-100 transition-colors"
                  />
                </div>

                {/* Technical Fields: Read-only Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nháº¥n 1 láº§n (Single Click)
                    </label>
                    <input name="storedevicetemplatespage-text-5"
                      type="text"
                      disabled
                      value="Táº¡o Ä‘Æ¡n tá»± Ä‘á»™ng"
                      className="w-full px-3 py-1.5 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg cursor-not-allowed select-none"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nháº¥n 2 láº§n (Double Click)
                    </label>
                    <input name="storedevicetemplatespage-text-6"
                      type="text"
                      disabled
                      value="Há»§y Ä‘Æ¡n vá»«a Ä‘áº·t"
                      className="w-full px-3 py-1.5 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg cursor-not-allowed select-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="px-3.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium transition-colors cursor-pointer"
                  >
                    Há»§y
                  </button>
                  <button
                    type="submit"
                    disabled={modalLoading}
                    className="px-4 py-2 rounded-lg bg-[#0E6BA8] hover:bg-[#0B5586] text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                  >
                    {modalLoading ? 'Äang lÆ°u...' : 'LÆ°u Template'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>,
      (portalTarget || document.body) as HTMLElement
    )}

      {/* ========================================================================= */}
      {/* 2. BULK DEPLOY TEMPLATE MODAL (With Framer Motion AnimatePresence)         */}
      {/* ========================================================================= */}
      {createPortal(
        <AnimatePresence>
          {deployingTemplate && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain responsive-modal overflow-y-auto">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              onClick={() => setDeployingTemplate(null)}
              className="fixed inset-0 bg-slate-950/65 backdrop-blur-sm cursor-pointer"
            />

            {/* Modal Dialog */}
            <motion.div
              initial={{ opacity: 0, scale: 0.93, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 14 }}
              transition={{
                type: 'spring',
                damping: 28,
                stiffness: 320,
                mass: 0.8,
              }}
              className="relative z-10 bg-white dark:bg-slate-900 rounded-xl max-w-lg w-full p-5 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center space-x-2">
                  <Rocket className="w-4 h-4 text-[#0E6BA8]" strokeWidth={2} />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Triá»ƒn Khai Máº«u: {deployingTemplate.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setDeployingTemplate(null)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ãp dá»¥ng cÃ i Ä‘áº·t sáº£n pháº©m vÃ  hÃ nh vi cá»§a template nÃ y tá»›i hÃ ng loáº¡t thiáº¿t bá»‹ mÃ  khÃ´ng cáº§n náº¡p láº¡i firmware vi xá»­ lÃ½.
              </p>

              {/* Mode selection tabs */}
              <div className="flex border-b border-slate-200 dark:border-slate-800 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setDeployMode('range')}
                  className={`pb-2 px-3 transition-colors cursor-pointer ${
                    deployMode === 'range'
                      ? 'border-b-2 border-[#0E6BA8] text-[#0E6BA8] font-semibold'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Theo Dáº£i MÃ£ (VD: WATER-001 â†’ 100)
                </button>
                <button
                  type="button"
                  onClick={() => setDeployMode('select')}
                  className={`pb-2 px-3 transition-colors cursor-pointer ${
                    deployMode === 'select'
                      ? 'border-b-2 border-[#0E6BA8] text-[#0E6BA8] font-semibold'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Chá»n Tá»«ng NÃºt ({selectedDeviceIds.length})
                </button>
              </div>

              {deployMode === 'range' ? (
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Tiá»n tá»‘ mÃ£ thiáº¿t bá»‹ (Prefix)
                    </label>
                    <input name="storedevicetemplatespage-vd-water-7"
                      type="text"
                      placeholder="VD: WATER-"
                      value={rangePrefix}
                      onChange={(e) => setRangePrefix(e.target.value.toUpperCase())}
                      className="w-full px-3 py-1.5 text-xs tabular-nums rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/20 focus:border-[#0E6BA8] transition-colors"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Tá»« sá»‘
                      </label>
                      <input name="storedevicetemplatespage-number-8"
                        type="number"
                        min={1}
                        value={rangeStart}
                        onChange={(e) => setRangeStart(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs tabular-nums rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/20 focus:border-[#0E6BA8] transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Äáº¿n sá»‘
                      </label>
                      <input name="storedevicetemplatespage-number-9"
                        type="number"
                        min={1}
                        value={rangeEnd}
                        onChange={(e) => setRangeEnd(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs tabular-nums rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/20 focus:border-[#0E6BA8] transition-colors"
                      />
                    </div>
                  </div>

                  <div className="p-2.5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 rounded-lg text-xs tabular-nums">
                    Dáº£i sáº½ triá»ƒn khai: {rangePrefix}{rangeStart.padStart(3, '0')} âž” {rangePrefix}{rangeEnd.padStart(3, '0')}
                  </div>
                </div>
              ) : (
                <div className="max-h-48 overflow-y-auto space-y-1 border border-slate-200 dark:border-slate-800 rounded-lg p-2 text-xs">
                  {devices.map((d) => (
                    <label
                      key={d.id}
                      className="flex items-center space-x-2 p-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                    >
                      <input name="storedevicetemplatespage-checkbox-10"
                        type="checkbox"
                        checked={selectedDeviceIds.includes(d.deviceId)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedDeviceIds([...selectedDeviceIds, d.deviceId]);
                          } else {
                            setSelectedDeviceIds(selectedDeviceIds.filter((id) => id !== d.deviceId));
                          }
                        }}
                        className="rounded text-[#0E6BA8] focus:ring-[#0E6BA8]/20 border-slate-300 cursor-pointer"
                      />
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{d.deviceId}</span>
                      <span className="text-slate-400 truncate">({d.customName || 'KhÃ´ng tÃªn'})</span>
                    </label>
                  ))}
                </div>
              )}

              {deployResult && (() => {
                const results: Array<{ deviceId?: string; success?: boolean; reason?: string; message?: string }> =
                  Array.isArray(deployResult.results) ? deployResult.results : [];
                const failedItems = results.filter((r) => !r.success);
                const totalFailed = Number(deployResult.failed ?? failedItems.length);
                const isTotalFailure = !deployResult.success && Number(deployResult.succeeded ?? 0) === 0;
                const isPartial = !isTotalFailure && totalFailed > 0;
                const toneClasses = isTotalFailure
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400'
                  : isPartial
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400';

                return (
                  <div className={`p-2.5 border rounded-lg text-xs space-y-2 ${toneClasses}`}>
                    <div className="font-medium flex items-center gap-2">
                      {isTotalFailure || isPartial ? (
                        <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                      )}
                      <span>
                        {deployResult.message ||
                          (isTotalFailure ? 'Triá»ƒn khai template tháº¥t báº¡i' : 'ÄÃ£ hoÃ n táº¥t triá»ƒn khai template')}
                        {totalFailed > 0 && Number(deployResult.total || 0) > 0
                          ? ` (${totalFailed}/${deployResult.total} tháº¥t báº¡i)`
                          : ''}
                      </span>
                    </div>
                    {failedItems.length > 0 && (
                      <ul className="max-h-32 overflow-y-auto space-y-1 pl-5 list-disc text-[11px] font-normal">
                        {failedItems.map((item, idx) => (
                          <li key={`${item.deviceId || idx}`}>
                            <span className="font-semibold tabular-nums">{item.deviceId || 'Thiáº¿t bá»‹'}:</span>{' '}
                            <span>{item.reason || item.message || 'KhÃ´ng rÃµ lÃ½ do'}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })()}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setDeployingTemplate(null)}
                  className="px-3.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  ÄÃ³ng
                </button>
                <button
                  type="button"
                  disabled={deployLoading}
                  onClick={handleExecuteDeploy}
                  className="px-4 py-2 rounded-lg bg-[#0E6BA8] hover:bg-[#0B5586] text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  {deployLoading ? 'Äang triá»ƒn khai...' : 'Báº¯t Äáº§u Triá»ƒn Khai'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>,
      (portalTarget || document.body) as HTMLElement
    )}
    </div>
  );
};
