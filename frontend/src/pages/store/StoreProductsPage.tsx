import { formatVndInput, isWholeNumber, parseVndInput } from '../../utils/input-validation';
import { ProductDiscountPanel } from '../../components/products/ProductDiscountPanel';
import { DiscountPrice } from '../../components/products/DiscountPrice';
import { useProductDiscounts } from '../../hooks/useProductDiscounts';
// @refresh reset
import { formatMetric } from '../../services/dashboard-metrics';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { api, productsService, mediaService } from '../../services';
import { notifyCatalogChanged } from '../../services/catalog-sync';
import { toast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { getSocket, subscribeToStore } from '../../services/socket';
import { useDashboardRefresh } from '../../hooks/useDashboardRefresh';
import { useStoreListingAccess } from '../../hooks/useStoreListingAccess';
import { isStoreSuspended } from '../../services/store-status';
import { Link } from 'react-router-dom';
import { Product } from '../../types';
import {
  Tag,
  Package,
  Plus,
  AlertTriangle,
  Search,
  X,
  SlidersHorizontal,
  Boxes,
  Radio,
  Check,
  ChevronDown,
  Pencil,
  Save,
  Upload,
  Image as ImageIcon,
  Trash2,
  EyeOff,
  Eye,
  Layers,
} from 'lucide-react';

const tableContainerVariants: Variants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.05,
    },
  },
};

const tableRowVariants: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.2, ease: 'easeOut' },
  },
};

/**
 * Tự động chuẩn hóa URL hình ảnh sản phẩm để đáp ứng tiêu chuẩn @IsUrl của Backend.
 * Nếu là đường dẫn tương đối (/assets/...) hoặc localhost, tự động map sang domain chính thức để Backend không bị lỗi 400.
 */
export const sanitizeProductImageUrl = (url?: string): string | undefined => {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (
    !trimmed ||
    trimmed.startsWith('data:') ||
    trimmed.includes('\\') ||
    trimmed.startsWith('file:') ||
    trimmed.startsWith('blob:')
  ) {
    return undefined;
  }

  // Nếu là đường dẫn tương đối trong assets nội bộ
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('assets/')) {
    const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return `https://buttontdash.vercel.app${cleanPath}`;
  }

  // Nếu là URL localhost dev server
  if (trimmed.includes('localhost:') || trimmed.includes('127.0.0.1:')) {
    const assetIndex = trimmed.indexOf('/assets/');
    if (assetIndex !== -1) {
      return `https://buttontdash.vercel.app${trimmed.substring(assetIndex)}`;
    }
    return undefined;
  }

  let candidate = trimmed;
  // Nếu thiếu giao thức https:// (ví dụ user dán res.cloudinary.com/...)
  if (!candidate.startsWith('http://') && !candidate.startsWith('https://')) {
    if (candidate.startsWith('//')) {
      candidate = `https:${candidate}`;
    } else if (candidate.includes('.') && candidate.includes('/') && !candidate.includes(' ')) {
      candidate = `https://${candidate}`;
    } else {
      return undefined;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (['http:', 'https:'].includes(parsed.protocol) && parsed.hostname.includes('.')) {
      return candidate;
    }
  } catch {
    return undefined;
  }

  return undefined;
};

export const extractProductErrorMessage = (err: any, defaultMsg: string): string => {
  const data = err?.response?.data;
  if (!data) return err?.message || defaultMsg;
  if (Array.isArray(data.errors) && data.errors.length > 0) {
    return data.errors.map((e: any) => (typeof e === 'string' ? e : e.message || JSON.stringify(e))).join('; ');
  }
  if (Array.isArray(data.message) && data.message.length > 0) {
    return data.message.map((m: any) => (typeof m === 'string' ? m : m.message || JSON.stringify(m))).join('; ');
  }
  if (typeof data.message === 'string' && data.message.trim()) {
    return data.message.trim();
  }
  if (typeof data.error === 'string' && data.error.trim()) {
    return data.error.trim();
  }
  return err.message || defaultMsg;
};

export const StoreProductsPage: React.FC = () => {
  const { user } = useAuth();
  const listingAccess = useStoreListingAccess(user);
  const isSuspended = isStoreSuspended(user);
  const [products, setProducts] = useState<Product[]>(() => { try { const raw = typeof window !== 'undefined' ? window.sessionStorage?.getItem('sob_cached_store_products') : null; if (raw) { const p = JSON.parse(raw); if (Array.isArray(p) && p.length > 0) return p; } } catch {} return []; });
  const discountProductIds = useMemo(() => products.map((p) => String(p.id)), [products]);
  const { discounts, now: discountNow } = useProductDiscounts(discountProductIds);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize] = useState(20);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [inventoryStats, setInventoryStats] = useState<{
    totalSkus: number;
    totalOnHand: number;
    totalReserved: number;
    lowStockSkus: number;
  } | null>(null);
  const [loading, setLoading] = useState(() => { try { return !(typeof window !== 'undefined' && window.sessionStorage?.getItem('sob_cached_store_products')); } catch { return true; } });
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');

  // Store Categories CRUD state (Item 10.1)
  interface StoreCategoryItem {
    categoryId: string | number;
    categoryName: string;
    parentCategoryId?: string | number | null;
    status?: string;
    children?: StoreCategoryItem[];
  }
  const [storeCategories, setStoreCategories] = useState<StoreCategoryItem[]>([]);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [catLoading, setCatLoading] = useState(false);
  const [catSaving, setCatSaving] = useState(false);
  const [catEditId, setCatEditId] = useState<string | null>(null);
  const [catNameInput, setCatNameInput] = useState('');
  const [catParentInput, setCatParentInput] = useState('');
  const [catStatusInput, setCatStatusInput] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');

  // New Product Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState('Nước uống');
  const [unit, setUnit] = useState('Bình 20L');
  const [price, setPrice] = useState('68000');
  const [stock, setStock] = useState('100');
  const [imageUrl, setImageUrl] = useState('');
  const [imageUploading, setImageUploading] = useState(false);
  const [submitLoading, setSubmitLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const productRequest = useRef(0);
  const [productsReady, setProductsReady] = useState(() => { try { return Boolean(typeof window !== 'undefined' && window.sessionStorage?.getItem('sob_cached_store_products')); } catch { return false; } });
  const [productsError, setProductsError] = useState('');

  // Edit Product Modal State
  const [discountProduct, setDiscountProduct] = useState<Product | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editName, setEditName] = useState('');
  const [editBrand, setEditBrand] = useState('');
  const [editSku, setEditSku] = useState('');
  const [editCategory, setEditCategory] = useState('Nước uống');
  const [editUnit, setEditUnit] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editStock, setEditStock] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const editFileInputRef = useRef<HTMLInputElement>(null);
  const [statusConfirmation, setStatusConfirmation] = useState<{
    productId: string;
    productName: string;
    currentStatus?: string;
  } | null>(null);
  const [statusUpdating, setStatusUpdating] = useState(false);

  // Inline Price Editing
  const [editingPriceProductId, setEditingPriceProductId] = useState<string | null>(null);
  const [editingPrice, setEditingPrice] = useState('');
  const [savingPrice, setSavingPrice] = useState(false);

  // Universal body scroll lock & header submerge
  useBodyScrollLock(showAddModal || !!editingProduct || !!statusConfirmation || showCategoryModal);

  const flattenCategories = (items: StoreCategoryItem[]): StoreCategoryItem[] => {
    const out: StoreCategoryItem[] = [];
    const walk = (list: StoreCategoryItem[]) => {
      for (const item of list) {
        out.push(item);
        if (Array.isArray(item.children) && item.children.length > 0) {
          walk(item.children);
        }
      }
    };
    walk(items);
    return out;
  };

  const fetchStoreCategories = async () => {
    const storeId = user?.storeId;
    if (!storeId) return;
    setCatLoading(true);
    try {
      const res = await api.get(`/stores/${storeId}/categories`, { params: { mode: 'tree' } });
      const rows = res.data?.data ?? res.data ?? [];
      if (Array.isArray(rows)) {
        setStoreCategories(rows);
      }
    } catch {
      // Keep default fallback categories if store categories API returns empty or offline
    } finally {
      setCatLoading(false);
    }
  };

  const resetCategoryForm = () => {
    setCatEditId(null);
    setCatNameInput('');
    setCatParentInput('');
    setCatStatusInput('ACTIVE');
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const storeId = user?.storeId;
    const trimmed = catNameInput.trim();
    if (!storeId) {
      toast.error('Không xác định được cửa hàng hiện tại.');
      return;
    }
    if (!trimmed) {
      toast.error('Vui lòng nhập tên danh mục.');
      return;
    }
    setCatSaving(true);
    try {
      const payload: Record<string, any> = {
        categoryName: trimmed,
        status: catStatusInput,
      };
      if (catParentInput) {
        payload.parentCategoryId = Number(catParentInput) || catParentInput;
      } else if (catEditId) {
        payload.parentCategoryId = null;
      }
      if (catEditId) {
        await api.patch(`/categories/${catEditId}`, payload);
        toast.success('Đã cập nhật danh mục.');
      } else {
        await api.post(`/stores/${storeId}/categories`, payload);
        toast.success('Đã tạo danh mục mới.');
      }
      resetCategoryForm();
      await fetchStoreCategories();
    } catch (err: any) {
      toast.error(extractProductErrorMessage(err, 'Không thể lưu danh mục.'));
    } finally {
      setCatSaving(false);
    }
  };

  const handleDeleteCategory = async (cat: StoreCategoryItem) => {
    if (!window.confirm(`Bạn có chắc muốn xóa danh mục "${cat.categoryName}"?`)) return;
    setCatSaving(true);
    try {
      await api.delete(`/categories/${cat.categoryId}`);
      toast.success(`Đã xóa danh mục "${cat.categoryName}".`);
      if (catEditId === String(cat.categoryId)) resetCategoryForm();
      await fetchStoreCategories();
    } catch (err: any) {
      toast.error(extractProductErrorMessage(err, 'Không thể xóa danh mục này (có thể đang có sản phẩm hoặc danh mục con).'));
    } finally {
      setCatSaving(false);
    }
  };

  useEffect(() => {
    if (user?.storeId) {
      void fetchStoreCategories();
    }
  }, [user?.storeId]);

  const fetchProducts = async (targetPage = currentPage, ignoreFilters = false) => {
    const request = ++productRequest.current;
    try {
      const params: any = {
        page: targetPage,
        pageSize,
      };
      if (!ignoreFilters && searchQuery.trim()) params.search = searchQuery.trim();
      if (!ignoreFilters && categoryFilter !== 'ALL') params.category = categoryFilter;

      const [res, statsRes] = await Promise.allSettled([
        api.get('/products', { params }),
        api.get('/analytics/inventory').catch(() => null),
      ]);

      if (request !== productRequest.current) return;
      if (res.status === 'fulfilled' && res.value.data?.success && Array.isArray(res.value.data?.data)) {
        setProductsReady(true); setProductsError('');
        const mappedList = res.value.data.data.map((p: any) => ({
          ...p,
          id: String(p.id || p.productId),
          name: p.name || p.productName || 'Sản phẩm',
          sku: p.sku || p.productCode || '—',
          brand: p.brand || 'Khác',
          category: p.category?.categoryName || (typeof p.category === 'string' ? p.category : 'Nhu yếu phẩm'),
          unit: p.unit || 'Đơn vị',
          price: Number(p.price || p.basePrice || 0),
          stock: Number(p.stock !== undefined ? p.stock : (p.inventory?.quantityOnHand ?? 0)),
          reservedStock: Number(p.reservedStock ?? p.inventory?.reservedQuantity ?? 0),
          minStockAlert: Number(p.minStockAlert ?? p.inventory?.minStockAlert ?? 5),
          imageUrl: p.imageUrl || p.thumbnailUrl || (p.images?.[0]?.imageUrl || ''),
        }));
        setProducts(mappedList);
        try { if (typeof window !== 'undefined' && window.sessionStorage) window.sessionStorage.setItem('sob_cached_store_products', JSON.stringify(mappedList)); } catch {}
        if (res.value.data.pagination) {
          setTotalItems(res.value.data.pagination.totalItems || 0);
          setTotalPages(res.value.data.pagination.totalPages || 1);
          setCurrentPage(res.value.data.pagination.page || targetPage);
        }
      } else {
        throw new Error('Invalid product list');
      }

      if (statsRes.status === 'fulfilled' && statsRes.value?.data?.success && statsRes.value?.data?.data?.summary) {
        const sum = statsRes.value.data.data.summary;
        setInventoryStats({
          totalSkus: Number(sum.totalSkus || sum.total_skus || 0),
          totalOnHand: Number(sum.totalOnHand || sum.total_on_hand || 0),
          totalReserved: Number(sum.totalReserved || sum.total_reserved || 0),
          lowStockSkus: Number(sum.lowStockSkus || sum.low_stock_skus || 0),
        });
      }
    } catch (e) {
      if (request !== productRequest.current) return;
      setProductsError('Chưa cập nhật được tồn kho. Dữ liệu đã tải được giữ lại; mục chưa tải hiển thị —.');
      toast.error('Không tải được danh sách sản phẩm. Vui lòng thử lại.');

    } finally {
      if (request === productRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (products.length === 0) { setProductsReady(false); } setProductsError('');
    fetchProducts(currentPage);
  }, [currentPage, categoryFilter, searchQuery]);

  useEffect(() => {
    if (user?.storeId) {
      subscribeToStore(user.storeId);
    }

    const socket = getSocket();
    const handleRefresh = () => {
      fetchProducts();
    };

    socket.on('PRODUCT_CREATED', handleRefresh);
    socket.on('PRODUCT_UPDATED', handleRefresh);
    socket.on('PRODUCT_DELETED', handleRefresh);
    socket.on('PRODUCT_STOCK_CHANGED', handleRefresh);
    socket.on('ORDER_CREATED', handleRefresh);

    return () => {
      ++productRequest.current;
      socket.off('PRODUCT_CREATED', handleRefresh);
      socket.off('PRODUCT_UPDATED', handleRefresh);
      socket.off('PRODUCT_DELETED', handleRefresh);
      socket.off('PRODUCT_STOCK_CHANGED', handleRefresh);
      socket.off('ORDER_CREATED', handleRefresh);
    };
  }, [user?.storeId]);

  // Xử lý upload ảnh sản phẩm lên Cloudinary
  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>, isEdit = false) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/') && !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml'].includes(file.type)) {
      alert('Vui lòng chọn file hình ảnh (PNG, JPG, WebP, SVG, GIF...)');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      alert('Dung lượng ảnh tối đa là 5MB. Vui lòng chọn ảnh nhỏ hơn.');
      return;
    }

    // Tải ảnh trực tiếp lên Cloudinary qua API /media/upload của Backend
    setImageUploading(true);
    mediaService.uploadImage(file)
      .then((res: any) => {
        const uploadedUrl =
          res?.data?.secureUrl ||
          res?.data?.url ||
          res?.data?.data?.secureUrl ||
          res?.data?.data?.url ||
          res?.secureUrl ||
          res?.url;
        if (uploadedUrl) {
          if (isEdit) {
            setEditImageUrl(uploadedUrl);
          } else {
            setImageUrl(uploadedUrl);
          }
        }
      })
      .catch((error: any) => {
        const message = error.response?.data?.message || 'Tải ảnh thất bại. Vui lòng thử lại.';
        alert(Array.isArray(message) ? message.join(', ') : message);
      })
      .finally(() => setImageUploading(false));
  };

  const resetAddForm = () => {
    setName('');
    setBrand('');
    setSku('');
    setCategory('Nước uống');
    setUnit('Bình 20L');
    setPrice('68000');
    setStock('100');
    setImageUrl('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLoading) return;

    const currentUser = typeof user !== 'undefined' ? user : undefined;
    if (currentUser?.role === 'STORE_OWNER') {
      try { if (!await listingAccess.assertAllowed(true)) return; }
      catch (error: any) { toast.error(error.message || 'Vui lòng kiểm tra gói dịch vụ trước khi đăng sản phẩm.'); return; }
    }
    if (currentUser && !currentUser.storeId && currentUser.role !== 'SUPER_ADMIN') {
      const msg = 'Tài khoản hiện tại chưa được liên kết với cửa hàng nào để tạo sản phẩm. Vui lòng đăng nhập bằng tài khoản Chủ cửa hàng (STORE_OWNER).';
      if (typeof toast?.error === 'function') {
        toast.error(msg);
      } else {
        alert(msg);
      }
      return;
    }

    if (imageUploading) {
      if (typeof toast?.warning === 'function') {
        toast.warning('Ảnh đang được tải lên. Vui lòng đợi trong giây lát trước khi lưu sản phẩm.');
      } else {
        alert('Image is still uploading. Please wait before saving the product.');
      }
      return;
    }
    if (imageUrl.startsWith('data:')) {
      if (typeof toast?.warning === 'function') {
        toast.warning('Ảnh chưa hoàn tất tải lên hệ thống. Vui lòng tải lại ảnh trước khi lưu.');
      } else {
        alert('Image upload did not complete. Please upload the image again before saving.');
      }
      return;
    }

    const cleanName = name.trim();
    if (!cleanName) {
      toast.error('Vui lòng nhập tên sản phẩm.');
      return;
    }

    const numPrice = Number(price);
    if (!isWholeNumber(price)) {
      toast.error('Đơn giá phải là số nguyên không âm, không được bỏ trống. Ví dụ: 2000.');
      return;
    }

    const numStock = Number(stock);
    if (!isWholeNumber(stock)) {
      toast.error('Tồn kho phải là số nguyên không âm, không được bỏ trống. Ví dụ: 10.');
      return;
    }

    const cleanUnit = unit.trim() || 'Bình 20L';
    const cleanBrand = brand.trim() || 'Khác';
    const cleanSku = sku.trim().toUpperCase() || `SKU-${Date.now().toString(36).toUpperCase()}`;
    const sanitizeFn = typeof sanitizeProductImageUrl === 'function' ? sanitizeProductImageUrl : (u?: string) => u?.trim() || undefined;
    const validImageUrl = sanitizeFn(imageUrl);

    setSubmitLoading(true);

    try {
      const payload: any = {
        name: cleanName,
        brand: cleanBrand,
        sku: cleanSku,
        category,
        unit: cleanUnit,
        price: numPrice,
        stock: numStock,
      };
      if (validImageUrl) {
        payload.imageUrl = validImageUrl;
      }

      const res = await api.post('/products', payload);

      if (res.data.success) {
        const createdRaw = res.data.data;
        if (createdRaw && (createdRaw.id || createdRaw.productId)) {
          const createdMapped: Product = {
            ...createdRaw,
            id: String(createdRaw.id || createdRaw.productId),
            name: createdRaw.name || createdRaw.productName || cleanName,
            sku: createdRaw.sku || createdRaw.productCode || cleanSku,
            brand: createdRaw.brand || cleanBrand,
            category: createdRaw.category?.categoryName || (typeof createdRaw.category === 'string' ? createdRaw.category : category),
            unit: createdRaw.unit || cleanUnit,
            price: Number(createdRaw.price ?? createdRaw.basePrice ?? numPrice),
            stock: Number(createdRaw.stock ?? createdRaw.inventory?.quantityOnHand ?? numStock),
            reservedStock: Number(createdRaw.reservedStock ?? createdRaw.inventory?.reservedQuantity ?? 0),
            minStockAlert: Number(createdRaw.minStockAlert ?? 5),
            imageUrl: createdRaw.imageUrl || createdRaw.thumbnailUrl || validImageUrl || '',
          };
          setProducts((prev) => {
            const next = [createdMapped, ...prev.filter((item) => String(item.id) !== String(createdMapped.id))];
            try { window.sessionStorage?.setItem('sob_cached_store_products', JSON.stringify(next)); } catch {}
            return next;
          });
        }
        setShowAddModal(false);
        resetAddForm();
        notifyCatalogChanged();
        toast.success('Thêm sản phẩm thành công.');
        if (currentUser?.role === 'STORE_OWNER') void listingAccess.refresh();
        setCurrentPage(1);
        setSearchQuery('');
        setCategoryFilter('ALL');
        await fetchProducts(1, true);
      } else {
        throw new Error(res.data?.message || 'Không thể tạo sản phẩm');
      }
    } catch (err: any) {
      const getErrMsg = typeof extractProductErrorMessage === 'function' ? extractProductErrorMessage : (e: any, fallback: string) => e?.response?.data?.message || e?.message || fallback;
      const errorMsg = getErrMsg(err, 'Không thể tạo sản phẩm. Vui lòng kiểm tra lại thông tin.');
      if (typeof toast?.error === 'function') {
        toast.error(errorMsg);
      } else {
        alert(errorMsg);
      }
      console.error('Lỗi tạo sản phẩm:', err);
      if (err?.response?.data) {
        console.error('Chi tiết lỗi từ máy chủ:', err.response.data);
      }
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleOpenEdit = (prod: Product) => {
    setEditingProduct(prod);
    setEditName(prod.name);
    setEditBrand(prod.brand);
    setEditSku(prod.sku);
    setEditCategory(prod.category);
    setEditUnit(prod.unit);
    setEditPrice(String(prod.price));
    setEditStock(String(prod.stock));
    setEditImageUrl(prod.imageUrl || '');
  };

  const handleUpdateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    if (imageUploading) {
      toast.warning('Ảnh đang được tải lên. Vui lòng đợi trong giây lát trước khi lưu sản phẩm.');
      return;
    }
    if (editImageUrl.startsWith('data:')) {
      toast.warning('Ảnh chưa hoàn tất tải lên hệ thống. Vui lòng tải lại ảnh trước khi lưu.');
      return;
    }

    const cleanName = editName.trim();
    if (!cleanName) {
      toast.error('Vui lòng nhập tên sản phẩm.');
      return;
    }

    const numPrice = parseFloat(editPrice);
    if (!isWholeNumber(editPrice)) {
      toast.error('Đơn giá phải là số nguyên không âm, không được bỏ trống. Ví dụ: 2000.');
      return;
    }

    const numStock = parseInt(editStock, 10);
    if (!isWholeNumber(editStock)) {
      toast.error('Tồn kho phải là số nguyên không âm, không được bỏ trống. Ví dụ: 10.');
      return;
    }

    const cleanUnit = editUnit.trim() || 'Cái';
    const cleanBrand = editBrand.trim() || 'Khác';
    const validImageUrl = sanitizeProductImageUrl(editImageUrl);

    setEditLoading(true);

    try {
      const updatePayload: any = {
        name: cleanName,
        brand: cleanBrand,
        category: editCategory,
        unit: cleanUnit,
        price: numPrice,
        stock: numStock,
      };
      if (validImageUrl) {
        updatePayload.imageUrl = validImageUrl;
      }

      const res = await api.put(`/products/${editingProduct.id}`, updatePayload);

      if (res.data.success) {
        toast.success('Cập nhật sản phẩm thành công!');
        setEditingProduct(null);
        fetchProducts();
      } else {
        throw new Error(res.data?.message || 'Không thể cập nhật sản phẩm');
      }
    } catch (err: any) {
      const errorMsg = extractProductErrorMessage(err, 'Không thể cập nhật sản phẩm. Vui lòng kiểm tra lại thông tin.');
      toast.error(errorMsg);
      console.error('Lỗi cập nhật sản phẩm:', err);
      if (err?.response?.data) {
        console.error('Chi tiết lỗi từ máy chủ:', err.response.data);
      }
    } finally {
      setEditLoading(false);
    }
  };

  const handleToggleProductStatus = async (productId: string, productName: string, currentStatus?: string) => {
    setStatusConfirmation({ productId, productName, currentStatus });
  };

  const handleConfirmProductStatus = async () => {
    if (!statusConfirmation) return;
    const isCurrentlyInactive = statusConfirmation.currentStatus === 'INACTIVE';
    const nextStatus = isCurrentlyInactive ? 'ACTIVE' : 'INACTIVE';
    if (user?.role === 'STORE_OWNER' && nextStatus === 'ACTIVE') {
      try { if (!await listingAccess.assertAllowed(false)) return; }
      catch (error: any) { toast.error(error.message || 'Gói dịch vụ chưa đủ điều kiện đăng bán.'); return; }
    }
    const actionLabel = isCurrentlyInactive ? 'kích hoạt lại' : 'ngừng kinh doanh (vô hiệu hóa)';

    setStatusUpdating(true);
    try {
      const res = await api.put(`/products/${statusConfirmation.productId}`, { status: nextStatus });
      if (res.data.success) {
        setStatusConfirmation(null);
        await fetchProducts();
      }
    } catch (err: any) {
      alert(err.response?.data?.message || `Không thể ${actionLabel} sản phẩm`);
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleStockUpdate = async (productId: string, currentStock: number, delta: number) => {
    const nextStock = Math.max(0, currentStock + delta);
    try {
      const res = await productsService.updateStock(productId, { availableStock: nextStock });
      if (res.success) {
        setProducts((prev) =>
          prev.map((p) => (p.id === productId ? { ...p, stock: nextStock } : p))
        );
      }
    } catch (e: any) {
      alert(e.response?.data?.message || 'Lỗi cập nhật tồn kho');
    }
  };

  const startEditingPrice = (product: Product) => {
    setEditingPriceProductId(product.id);
    setEditingPrice(String(product.price));
  };

  const handlePriceUpdate = async (productId: string) => {
    const nextPrice = Number(editingPrice);
    if (!isWholeNumber(editingPrice, 1)) {
      alert('Vui lòng nhập giá là số nguyên lớn hơn 0, ví dụ: 2000.');
      return;
    }

    setSavingPrice(true);
    try {
      const res = await productsService.update(productId, { price: nextPrice });
      if (res.success) {
        setProducts((prev) =>
          prev.map((product) =>
            product.id === productId ? { ...product, price: nextPrice } : product
          )
        );
        setEditingPriceProductId(null);
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Không thể cập nhật giá sản phẩm');
    } finally {
      setSavingPrice(false);
    }
  };

  useDashboardRefresh(() => { if (!submitLoading && !editLoading && !savingPrice && !statusUpdating) return fetchProducts(); }, 'products:' + user?.id + ':' + user?.storeId, true);
  // Metrics summary
  const totalSkus = inventoryStats ? inventoryStats.totalSkus : (totalItems || (products || []).length);
  const totalStockCount = inventoryStats ? inventoryStats.totalOnHand : (products || []).reduce((acc, p) => acc + (Number(p.stock) || 0), 0);
  const totalReserved = inventoryStats ? inventoryStats.totalReserved : (products || []).reduce((acc, p) => acc + (Number(p.reservedStock) || 0), 0);
  const lowStockCount = inventoryStats ? inventoryStats.lowStockSkus : (products || []).filter((p) => (Number(p.stock) || 0) <= (Number(p.minStockAlert ?? 5))).length;

  // Filtered products
  const filteredProducts = useMemo(() => {
    const list = Array.isArray(products) ? products : [];
    return list.filter((prod) => {
      const cat = prod.category || 'Nhu yếu phẩm';
      const matchesCategory = categoryFilter === 'ALL' || cat === categoryFilter;
      const q = searchQuery.toLowerCase().trim();
      if (!q) return matchesCategory;
      const pName = (prod.name || '').toLowerCase();
      const pSku = (prod.sku || '').toLowerCase();
      const pBrand = (prod.brand || '').toLowerCase();
      const pCat = cat.toLowerCase();
      const matchesSearch =
        pName.includes(q) ||
        pSku.includes(q) ||
        pBrand.includes(q) ||
        pCat.includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [products, categoryFilter, searchQuery]);

  const flatStoreCategories = useMemo(() => flattenCategories(storeCategories), [storeCategories]);
  const selectableCategoryNames = useMemo(() => {
    const defaults = ['Nước uống', 'Gas', 'Gạo', 'Sữa', 'Nhu yếu phẩm'];
    const dynamicNames = flatStoreCategories
      .filter((c) => (c.status || 'ACTIVE') === 'ACTIVE' && c.categoryName?.trim())
      .map((c) => c.categoryName.trim());
    return Array.from(new Set([...dynamicNames, ...defaults]));
  }, [flatStoreCategories]);
  const categories = useMemo(() => ['ALL', ...selectableCategoryNames], [selectableCategoryNames]);

  return (
    <div className="space-y-6 text-zinc-900 dark:text-zinc-100">
      {discountProduct && <ProductDiscountPanel product={discountProduct} onClose={() => setDiscountProduct(null)}/> }
      {!user?.storeId && user?.role !== 'SUPER_ADMIN' && (
        <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl flex items-center gap-3 text-xs text-amber-800 dark:text-amber-200 animate-in fade-in">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            <strong>Lưu ý:</strong> Tài khoản của bạn hiện chưa được liên kết với cửa hàng nào. Vui lòng đăng nhập bằng tài khoản Chủ cửa hàng (ví dụ: <code className="px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 font-mono">store@smartorder.local</code>) để đăng hoặc cập nhật sản phẩm.
          </span>
        </div>
      )}

      {/* 1. Command Bar Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-zinc-200 dark:border-zinc-800">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              Quản Lý Tồn Kho & Sản Phẩm
            </h1>
            <span className="flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              INVENTORY-TELEMETRY
            </span>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Định danh SKU, hình ảnh hiển thị cho khách hàng, định mức tồn kho và liên kết với Smart Order Button
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => {
              resetCategoryForm();
              setShowCategoryModal(true);
              void fetchStoreCategories();
            }}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-semibold transition-all cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-[#287DA8]" />
            <span>Quản lý danh mục</span>
          </motion.button>
          <motion.button
            type="button"
            disabled={isSuspended || (user?.role === 'STORE_OWNER' && !listingAccess.allowed)}
            title={user?.role === 'STORE_OWNER' && !listingAccess.allowed ? listingAccess.reason : undefined}
            whileTap={{ scale: 0.96 }}
            onClick={() => {
              if (isSuspended) {
                toast.error('Tài khoản của bạn bị ngừng hoạt động. Không thể tạo sản phẩm mới.');
                return;
              }
              if (user?.role === 'STORE_OWNER' && !listingAccess.allowed) {
                toast.error(listingAccess.reason || 'Cửa hàng chưa đăng ký gói dịch vụ. Vui lòng đăng ký gói dịch vụ để có thể đăng sản phẩm bán lên sàn.');
                return;
              }
              resetAddForm();
              setShowAddModal(true);
            }}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#287DA8] hover:bg-[#206588] text-white text-xs font-semibold shadow-[0_2px_8px_rgba(40,125,168,0.25)] transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm Sản Phẩm Mới</span>
          </motion.button>
        </div>
      </div>

      {productsError && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">{productsError}</p>}
      {user?.role === 'STORE_OWNER' && (
        <section aria-label="Điều kiện đăng sản phẩm" className={`rounded-xl border p-4 text-sm ${
          listingAccess.allowed
            ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-300'
            : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {listingAccess.checking || listingAccess.error ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                    {listingAccess.checking ? 'Đang kiểm tra gói dịch vụ…' : 'Chưa kiểm tra được gói dịch vụ'}
                  </span>
                ) : listingAccess.isGrandfathered ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                    🛡️ Cửa hàng hiện hữu (Miễn trừ gói dịch vụ)
                  </span>
                ) : listingAccess.allowed ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                    ✅ Gói dịch vụ còn hiệu lực
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                    ⚠️ Yêu cầu gói dịch vụ
                  </span>
                )}
                <span className="font-semibold text-xs text-zinc-600 dark:text-zinc-400">
                  {listingAccess.checking || listingAccess.error
                    ? 'Quyền đăng sản phẩm: Chưa xác nhận'
                    : listingAccess.isGrandfathered
                    ? 'Quyền đăng sản phẩm: Không giới hạn'
                    : listingAccess.allowed
                    ? `${listingAccess.totalProducts ?? 0}/${listingAccess.subscription?.plan?.maxProducts ?? '—'} sản phẩm`
                    : 'Quyền đăng sản phẩm: Đang bị khóa'}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-zinc-700 dark:text-zinc-300">
                {listingAccess.checking
                  ? 'Đang kiểm tra gói dịch vụ…'
                  : listingAccess.error
                  ? listingAccess.error
                  : listingAccess.isGrandfathered
                  ? 'Cửa hàng của bạn thuộc nhóm cửa hàng thành viên ban đầu, được miễn trừ bắt buộc đăng ký gói và toàn quyền đăng bán sản phẩm không giới hạn.'
                  : listingAccess.allowed
                  ? `Cửa hàng đang sử dụng ${listingAccess.subscription?.plan?.planName || 'gói dịch vụ'}. Bạn có thể đăng mới hoặc mở bán lại sản phẩm trong giới hạn của gói.`
                  : (listingAccess.reason || 'Cửa hàng chưa đăng ký gói dịch vụ. Vui lòng đăng ký gói dịch vụ để có thể đăng sản phẩm bán lên sàn.')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={listingAccess.checking}
                onClick={() => void listingAccess.refresh()}
                className="inline-flex min-h-9 items-center justify-center rounded-lg border border-current/20 px-3 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50 transition-colors"
              >
                Kiểm tra lại
              </button>
              <Link
                to={user?.role === 'STORE_OWNER' && !listingAccess.allowed ? '/store/service-plans' : '/store/finance#subscription-current'}
                className="inline-flex min-h-9 items-center justify-center rounded-lg bg-[#287DA8] px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-[#206588] transition-colors"
              >
                {listingAccess.checking || listingAccess.error ? 'Xem gói dịch vụ' : listingAccess.allowed ? 'Quản lý gói dịch vụ' : 'Đăng ký gói dịch vụ ngay →'}
              </Link>
            </div>
          </div>
        </section>
      )}
      {/* 2. Unified Inline Metrics Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 bg-white dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 dark:divide-zinc-800">
        <div className="p-3.5 flex flex-col justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Tổng Mặt Hàng (SKUs)
          </span>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-zinc-900 dark:text-zinc-100">
              {formatMetric(productsReady ? totalSkus : null)}
            </span>
            <span className="text-[11px] font-mono text-zinc-400">mã hàng</span>
          </div>
        </div>

        <div className="p-3.5 flex flex-col justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Tổng Tồn Kho
          </span>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-zinc-900 dark:text-zinc-100">
              {formatMetric(productsReady ? totalStockCount : null)}
            </span>
            <span className="text-[11px] font-mono text-zinc-400">đơn vị</span>
          </div>
        </div>

        <div className="p-3.5 flex flex-col justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Đang Giữ Cho Đơn
          </span>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-zinc-900 dark:text-zinc-100">
              {formatMetric(productsReady ? totalReserved : null)}
            </span>
            <span className="text-[11px] font-mono text-zinc-400">chờ xuất kho</span>
          </div>
        </div>

        <div className="p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Cảnh Báo Tồn Thấp
            </span>
            <span
              className={`w-2 h-2 rounded-full ${
                lowStockCount > 0 ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'
              }`}
            ></span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold font-mono ${
                lowStockCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-zinc-900 dark:text-zinc-100'
              }`}
            >
              {formatMetric(productsReady ? lowStockCount : null)}
            </span>
            <span className="text-[11px] text-zinc-400">
              {lowStockCount > 0 ? 'cần nhập thêm' : 'ổn định'}
            </span>
          </div>
        </div>
      </div>

      {/* 3. Filter Tabs & Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
        {/* Category Filter Pills */}
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-none pb-1 sm:pb-0 relative">
          {categories.map((cat) => {
            const isActive = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`relative px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors z-10 cursor-pointer ${
                  isActive
                    ? 'text-white font-semibold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-[#287DA8] dark:hover:text-white hover:bg-[#287DA8]/5 dark:hover:bg-zinc-800/60'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="activeProductCategory"
                    className="absolute inset-0 bg-[#287DA8] rounded-lg -z-10 shadow-[0_2px_8px_rgba(40,125,168,0.25)] pointer-events-none"
                    transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                  />
                )}
                <span>{cat === 'ALL' ? 'Tất Cả Danh Mục' : cat}</span>
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="relative sm:w-72">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm tên, SKU, nhãn..."
            className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg bg-white dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 dark:focus:border-zinc-400 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 4. High-Density Operational Data Table */}
      <div className="bg-white dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden shadow-xs">
        {loading ? (
          <div className="py-16 text-center text-xs font-mono text-zinc-400">
            Đang nạp danh mục sản phẩm kho...
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <Package className="w-8 h-8 text-zinc-300 dark:text-zinc-700 mx-auto" />
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Không có sản phẩm nào khớp với bộ lọc hiện tại
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                  <th className="py-2.5 px-4 font-medium">Sản Phẩm & Quy Cách</th>
                  <th className="py-2.5 px-4 font-medium">Mã SKU</th>
                  <th className="py-2.5 px-4 font-medium">Danh Mục</th>
                  <th className="py-2.5 px-4 font-medium">Đơn Giá</th>
                  <th className="py-2.5 px-4 font-medium">Tồn Khả Dụng</th>
                  <th className="py-2.5 px-4 font-medium">Đang Giữ</th>
                  <th className="py-2.5 px-4 font-medium text-center">Điều Chỉnh Kho</th>
                  <th className="py-2.5 px-4 font-medium text-right">Thao Tác</th>
                </tr>
              </thead>
              <motion.tbody
                variants={tableContainerVariants}
                initial="hidden"
                animate="show"
                className="divide-y divide-zinc-100 dark:divide-zinc-800/60 text-xs"
              >
                {filteredProducts.map((prod) => {
                  const availableStock = prod.stock - prod.reservedStock;
                  const isLow = prod.stock <= prod.minStockAlert;

                  const isInactive = prod.status === 'INACTIVE';

                  return (
                    <motion.tr
                      key={prod.id}
                      variants={tableRowVariants}
                      className={`transition-colors group ${
                        isInactive
                          ? 'opacity-65 bg-zinc-50/50 dark:bg-zinc-900/30 hover:bg-zinc-100/50 dark:hover:bg-zinc-900/50'
                          : 'hover:bg-zinc-50/80 dark:hover:bg-zinc-900/40'
                      }`}
                    >
                      {/* Sản Phẩm & Hình Ảnh Thumbnail */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(prod)}
                            className="w-11 h-11 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700/80 overflow-hidden shrink-0 flex items-center justify-center cursor-pointer hover:ring-2 hover:ring-[#287DA8]/50 transition-all group/thumb relative"
                            title="Bấm để sửa hình ảnh và thông tin"
                          >
                            {prod.imageUrl ? (
                              <img
                                crossOrigin={/^https:\/\/res\.cloudinary\.com\//i.test(prod.imageUrl) ? 'anonymous' : undefined}
                                src={prod.imageUrl}
                                alt={prod.name}
                                loading="lazy"
                                decoding="async"
                                width={44}
                                height={44}
                                className="w-full h-full object-contain p-0.5 group-hover/thumb:scale-110 transition-transform duration-200"
                                onError={(e) => {
                                  (e.target as HTMLElement).style.display = 'none';
                                }}
                              />
                            ) : (
                              <Package className="w-5 h-5 text-zinc-400" />
                            )}
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/thumb:opacity-100 transition-opacity flex items-center justify-center text-white text-[9px] font-semibold">
                              Sửa
                            </div>
                          </button>
                          <div className="min-w-0">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                              <span className={`truncate ${isInactive ? 'line-through text-zinc-500 dark:text-zinc-400' : ''}`}>
                                {prod.name}
                              </span>
                              {isInactive && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 font-mono font-medium shrink-0">
                                  NGỪNG BÁN
                                </span>
                              )}
                              {!prod.imageUrl && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 font-normal shrink-0">
                                  Chưa có ảnh
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono mt-0.5">
                              {prod.brand} • Quy cách: {prod.unit}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Mã SKU (Monospace) */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700">
                          {prod.sku}
                        </span>
                      </td>

                      {/* Danh Mục */}
                      <td className="py-3 px-4 whitespace-nowrap text-zinc-600 dark:text-zinc-400">
                        {prod.category}
                      </td>

                      {/* Đơn Giá (Monospace) */}
                      <td className="py-3 px-4 whitespace-nowrap font-mono font-bold text-zinc-900 dark:text-zinc-100">
                        {editingPriceProductId === prod.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              min="1"
                              step="1000"
                              value={editingPrice}
                              onChange={(event) => setEditingPrice(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') handlePriceUpdate(prod.id);
                                if (event.key === 'Escape') setEditingPriceProductId(null);
                              }}
                              autoFocus
                              aria-label={`Giá mới cho ${prod.name}`}
                              className="w-32 rounded-md border border-zinc-300 bg-white px-2 py-1 text-right text-xs dark:border-zinc-700 dark:bg-zinc-900"
                            />
                            <span className="text-xs">₫</span>
                            <button
                              type="button"
                              disabled={savingPrice}
                              onClick={() => handlePriceUpdate(prod.id)}
                              title="Lưu giá"
                              aria-label="Lưu giá"
                              className="rounded p-1 text-emerald-600 hover:bg-emerald-50 disabled:opacity-50 dark:hover:bg-emerald-950 cursor-pointer"
                            >
                              <Save className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={savingPrice}
                              onClick={() => setEditingPriceProductId(null)}
                              title="Hủy sửa giá"
                              aria-label="Hủy sửa giá"
                              className="rounded p-1 text-zinc-500 hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <DiscountPrice price={prod.price} discounts={discounts[prod.id]} now={discountNow} />
                            <button
                              type="button"
                              onClick={() => startEditingPrice(prod)}
                              title="Chỉnh sửa giá nhanh"
                              aria-label={`Chỉnh sửa giá ${prod.name}`}
                              className="rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-zinc-100 hover:text-zinc-800 group-hover:opacity-100 dark:hover:bg-zinc-800 dark:hover:text-white cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>

                      {/* Tồn Kho Khả Dụng (LED Status Indicator) */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-mono">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isLow ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'
                            }`}
                          ></span>
                          <span
                            className={`font-bold ${
                              isLow
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-zinc-900 dark:text-zinc-100'
                            }`}
                          >
                            {availableStock}
                          </span>
                          <span className="text-[11px] text-zinc-400">/ Tổng {prod.stock}</span>
                          {isLow && (
                            <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400 ml-1">
                              [TỒN THẤP]
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Đang Giữ */}
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-zinc-500 dark:text-zinc-400">
                        {prod.reservedStock} {prod.unit.split(' ')[0]}
                      </td>

                      {/* Minimalist Inline Steppers */}
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.94 }}
                            onClick={() => handleStockUpdate(prod.id, prod.stock, -5)}
                            className="px-2 py-0.5 rounded bg-transparent border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 active:bg-zinc-900 active:text-white dark:active:bg-zinc-100 dark:active:text-zinc-900 font-mono text-[11px] font-medium transition-colors cursor-pointer"
                            title="Trừ 5 cái"
                          >
                            -5
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.94 }}
                            onClick={() => handleStockUpdate(prod.id, prod.stock, -1)}
                            className="px-2 py-0.5 rounded bg-transparent border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 active:bg-zinc-900 active:text-white dark:active:bg-zinc-100 dark:active:text-zinc-900 font-mono text-[11px] font-medium transition-colors cursor-pointer"
                            title="Trừ 1 cái"
                          >
                            -1
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.94 }}
                            onClick={() => handleStockUpdate(prod.id, prod.stock, 1)}
                            className="px-2 py-0.5 rounded bg-transparent border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 active:bg-zinc-900 active:text-white dark:active:bg-zinc-100 dark:active:text-zinc-900 font-mono text-[11px] font-medium transition-colors cursor-pointer"
                            title="Cộng 1 cái"
                          >
                            +1
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.94 }}
                            onClick={() => handleStockUpdate(prod.id, prod.stock, 10)}
                            className="px-2 py-0.5 rounded bg-transparent border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 active:bg-zinc-900 active:text-white dark:active:bg-zinc-100 dark:active:text-zinc-900 font-mono text-[11px] font-medium transition-colors cursor-pointer"
                            title="Cộng 10 cái"
                          >
                            +10
                          </motion.button>
                        </div>
                      </td>

                      {/* Thao Tác Chi Tiết */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isSuspended}
                            onClick={() => setDiscountProduct(prod)}
                            title="Quản lý giảm giá"
                            aria-label={`Quản lý giảm giá ${prod.name}`}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[#287DA8] hover:bg-[#287DA8]/10"
                          >
                            <Tag size={14}/>
                            <span className="hidden sm:inline text-[11px] font-medium">Giảm giá</span>
                          </button>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.94 }}
                            onClick={() => handleOpenEdit(prod)}
                            className="p-1.5 rounded-md text-zinc-500 hover:text-[#287DA8] hover:bg-[#287DA8]/10 dark:text-zinc-400 dark:hover:text-[#287DA8] dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                            title="Sửa hình ảnh & thông tin"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.94 }}
                            onClick={() => handleToggleProductStatus(prod.id, prod.name, prod.status)}
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-1.5 transition-colors cursor-pointer ${
                              isInactive
                                ? 'text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/50'
                                : 'text-zinc-500 hover:bg-amber-50 hover:text-amber-600 dark:text-zinc-400 dark:hover:bg-amber-950/50 dark:hover:text-amber-400'
                            }`}
                            title={isInactive ? 'Kích hoạt lại sản phẩm để bán' : 'Ngừng kinh doanh (vô hiệu hóa sản phẩm)'}
                          >
                            {isInactive ? (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline text-[11px] font-medium">Bật lại</span>
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline text-[11px] font-medium">Ngừng bán</span>
                              </>
                            )}
                          </motion.button>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })}
              </motion.tbody>
            </table>
            {totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                <div>
                  Hiển thị {(currentPage - 1) * pageSize + 1} - {Math.min(currentPage * pageSize, totalItems)} trên tổng số {totalItems} sản phẩm
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.max(1, currentPage - 1);
                      setCurrentPage(next);
                    }}
                    disabled={currentPage <= 1}
                    className="px-2.5 py-1 rounded bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
                  >
                    Trước
                  </button>
                  <span className="px-2 py-1 font-medium text-zinc-700 dark:text-zinc-300">
                    Trang {currentPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.min(totalPages, currentPage + 1);
                      setCurrentPage(next);
                    }}
                    disabled={currentPage >= totalPages}
                    className="px-2.5 py-1 rounded bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
                  >
                    Sau
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5. Add Product Modal */}
      {createPortal(
        <AnimatePresence>
          {showAddModal && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain responsive-modal overflow-y-auto">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                onClick={() => setShowAddModal(false)}
                className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm cursor-pointer"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.93, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 12 }}
                transition={{
                  type: 'spring',
                  damping: 28,
                  stiffness: 350,
                  mass: 0.8,
                }}
                className="relative z-10 w-full max-w-xl bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-2xl p-5 space-y-4 max-h-[92vh] overflow-y-auto"
              >
                <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
                  <div>
                    <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                      <span>Thêm Sản Phẩm Nhu Yếu Phẩm Mới</span>
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Cấu hình sản phẩm, hình ảnh hiển thị cho khách hàng & liên kết Smart Order Button
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="p-1 rounded-md text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleCreateProduct} className="space-y-4 text-xs">
                  {/* Tên Sản Phẩm */}
                  <div>
                    <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Tên Sản Phẩm *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="VD: Nước khoáng Lavie 20L"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors"
                    />
                  </div>

                  {/* Thương Hiệu & SKU */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Thương Hiệu *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="VD: Nestlé Waters / Petrolimex"
                        value={brand}
                        onChange={(e) => setBrand(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Mã SKU (Monospace) *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="VD: WTR-LAV-20L"
                        value={sku}
                        onChange={(e) => setSku(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 font-mono placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors"
                      />
                    </div>
                  </div>

                  {/* Danh Mục & Đơn Vị */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Danh Mục
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors cursor-pointer"
                      >
                        {selectableCategoryNames.map((catName) => (
                          <option key={catName} value={catName}>
                            {catName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Đơn Vị Quy Cách *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Bình 20L, Bình 12kg, Bao 25kg..."
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors"
                      />
                    </div>
                  </div>

                  {/* Đơn Giá & Tồn Kho */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Đơn Giá Bán (VNĐ) *
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        value={formatVndInput(price)}
                        onChange={(e) => setPrice(parseVndInput(e.target.value))}
                        placeholder="VD: 20.000"
                        className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors" title="Nhập số nguyên không âm, ví dụ: 20.000"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Tồn Ban Đầu *
                      </label>
                      <input
                        type="number"
                        required
                        value={stock}
                        onChange={(e) => setStock(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors" min="0" step="1" title="Nhập số nguyên không âm, ví dụ: 2000"
                      />
                    </div>
                  </div>

                  {/* PHẦN HÌNH ẢNH SẢN PHẨM (MỚI BỔ SUNG ĐẦY ĐỦ) */}
                  <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-[#287DA8]" />
                        <span>Hình Ảnh Sản Phẩm (Hiển thị cho khách hàng)</span>
                      </label>
                      <span className="text-[11px] text-zinc-400">Tùy chọn</span>
                    </div>

                    <div className="flex items-start gap-3">
                      {/* Box xem trước ảnh (Preview) */}
                      <div className="w-20 h-20 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 shrink-0 overflow-hidden relative flex items-center justify-center shadow-xs">
                        {imageUrl ? (
                          <>
                            <img
                              crossOrigin={/^https:\/\/res\.cloudinary\.com\//i.test(imageUrl) ? 'anonymous' : undefined}
                              src={imageUrl}
                              alt="Xem trước ảnh sản phẩm"
                              className="w-full h-full object-contain p-1"
                              onError={() => alert('Đường dẫn ảnh không tải được. Vui lòng kiểm tra lại URL!')}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setImageUrl('');
                                if (fileInputRef.current) fileInputRef.current.value = '';
                              }}
                              className="absolute top-1 right-1 p-0.5 rounded-full bg-red-600 hover:bg-red-700 text-white shadow-xs cursor-pointer"
                              title="Xóa ảnh này"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </>
                        ) : (
                          <div className="text-center p-1 text-zinc-400">
                            <ImageIcon className="w-6 h-6 mx-auto mb-0.5 opacity-40" />
                            <span className="text-[9px] block leading-tight">Chưa có ảnh</span>
                          </div>
                        )}
                      </div>

                      {/* Các lựa chọn: Nhập link hoặc Tải ảnh */}
                      <div className="flex-1 space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Dán link ảnh (https://...) hoặc tải ảnh từ máy"
                            value={imageUrl}
                            onChange={(e) => setImageUrl(e.target.value)}
                            className="flex-1 px-2.5 py-1.5 rounded-md bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 text-xs focus:outline-none focus:ring-1 focus:ring-[#287DA8]"
                          />
                          <label className="px-3 py-1.5 rounded-md bg-white dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium cursor-pointer flex items-center gap-1.5 shrink-0 border border-zinc-200 dark:border-zinc-700 transition-colors shadow-2xs">
                            <Upload className="w-3.5 h-3.5 text-[#287DA8]" />
                            <span>Tải từ máy</span>
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept="image/*"
                              onChange={(e) => handleImageFileChange(e, false)}
                              className="hidden"
                            />
                          </label>
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          Ảnh này sẽ hiển thị trên trang Mua hàng cho khách và đại diện nút Smart Button.
                        </p>
                      </div>
                    </div>

                  </div>

                  <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setShowAddModal(false)}
                      className="px-3.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-700 rounded-md transition-colors cursor-pointer"
                    >
                      Hủy
                    </button>
                    <motion.button
                      type="submit"
                      whileTap={{ scale: 0.96 }}
                      disabled={submitLoading}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-[#287DA8] hover:bg-[#206588] rounded-md shadow-[0_2px_8px_rgba(40,125,168,0.25)] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {submitLoading ? 'Đang lưu...' : 'Lưu Sản Phẩm'}
                    </motion.button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* 6. Edit Product & Image Modal */}
      {createPortal(
        <AnimatePresence>
          {editingProduct && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain responsive-modal overflow-y-auto">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                onClick={() => setEditingProduct(null)}
                className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm cursor-pointer"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.93, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 12 }}
                transition={{
                  type: 'spring',
                  damping: 28,
                  stiffness: 350,
                  mass: 0.8,
                }}
                className="relative z-10 w-full max-w-xl bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-2xl p-5 space-y-4 max-h-[92vh] overflow-y-auto"
              >
                <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
                  <div>
                    <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                      <Pencil className="w-4 h-4 text-[#287DA8]" />
                      <span>Chỉnh Sửa Sản Phẩm & Hình Ảnh</span>
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Cập nhật hình ảnh, thông số và đơn giá cho SKU: {editingProduct.sku}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingProduct(null)}
                    className="p-1 rounded-md text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleUpdateProduct} className="space-y-4 text-xs">
                  {/* Tên Sản Phẩm */}
                  <div>
                    <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Tên Sản Phẩm *
                    </label>
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors"
                    />
                  </div>

                  {/* Thương Hiệu & SKU */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Thương Hiệu *
                      </label>
                      <input
                        type="text"
                        required
                        value={editBrand}
                        onChange={(e) => setEditBrand(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Mã SKU
                      </label>
                      <input
                        type="text"
                        disabled
                        value={editSku}
                        className="w-full px-3 py-1.5 rounded-md bg-zinc-100 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400 font-mono cursor-not-allowed"
                      />
                    </div>
                  </div>

                  {/* Danh Mục & Đơn Vị */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Danh Mục
                      </label>
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors cursor-pointer"
                      >
                        {selectableCategoryNames.map((catName) => (
                          <option key={catName} value={catName}>
                            {catName}
                          </option>
                        ))}
                        {editCategory && !selectableCategoryNames.includes(editCategory) && (
                          <option value={editCategory}>{editCategory}</option>
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Đơn Vị Quy Cách *
                      </label>
                      <input
                        type="text"
                        required
                        value={editUnit}
                        onChange={(e) => setEditUnit(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors"
                      />
                    </div>
                  </div>

                  {/* Đơn Giá & Tồn Kho */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Đơn Giá Bán (VNĐ) *
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        value={formatVndInput(editPrice)}
                        onChange={(e) => setEditPrice(parseVndInput(e.target.value))}
                        placeholder="VD: 20.000"
                        className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors" title="Nhập số nguyên không âm, ví dụ: 20.000"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Tổng Tồn Kho *
                      </label>
                      <input
                        type="number"
                        required
                        value={editStock}
                        onChange={(e) => setEditStock(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:ring-2 focus:ring-[#287DA8]/20 focus:border-[#287DA8] transition-colors" min="0" step="1" title="Nhập số nguyên không âm, ví dụ: 2000"
                      />
                    </div>
                  </div>

                  {/* CHỈNH SỬA HÌNH ẢNH SẢN PHẨM */}
                  <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-[#287DA8]" />
                        <span>Hình Ảnh Sản Phẩm (Hiển thị cho khách hàng)</span>
                      </label>
                    </div>

                    <div className="flex items-start gap-3">
                      {/* Box xem trước ảnh (Preview) */}
                      <div className="w-20 h-20 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 shrink-0 overflow-hidden relative flex items-center justify-center shadow-xs">
                        {editImageUrl ? (
                          <>
                            <img
                              crossOrigin={/^https:\/\/res\.cloudinary\.com\//i.test(editImageUrl) ? 'anonymous' : undefined}
                              src={editImageUrl}
                              alt="Xem trước ảnh"
                              className="w-full h-full object-contain p-1"
                              onError={() => alert('Đường dẫn ảnh không tải được!')}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setEditImageUrl('');
                                if (editFileInputRef.current) editFileInputRef.current.value = '';
                              }}
                              className="absolute top-1 right-1 p-0.5 rounded-full bg-red-600 hover:bg-red-700 text-white shadow-xs cursor-pointer"
                              title="Xóa ảnh này"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </>
                        ) : (
                          <div className="text-center p-1 text-zinc-400">
                            <ImageIcon className="w-6 h-6 mx-auto mb-0.5 opacity-40" />
                            <span className="text-[9px] block leading-tight">Chưa có ảnh</span>
                          </div>
                        )}
                      </div>

                      {/* Các lựa chọn: Nhập link hoặc Tải ảnh */}
                      <div className="flex-1 space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Dán link ảnh (https://...) hoặc tải ảnh từ máy"
                            value={editImageUrl}
                            onChange={(e) => setEditImageUrl(e.target.value)}
                            className="flex-1 px-2.5 py-1.5 rounded-md bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 text-xs focus:outline-none focus:ring-1 focus:ring-[#287DA8]"
                          />
                          <label className="px-3 py-1.5 rounded-md bg-white dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium cursor-pointer flex items-center gap-1.5 shrink-0 border border-zinc-200 dark:border-zinc-700 transition-colors shadow-2xs">
                            <Upload className="w-3.5 h-3.5 text-[#287DA8]" />
                            <span>Tải từ máy</span>
                            <input
                              ref={editFileInputRef}
                              type="file"
                              accept="image/*"
                              onChange={(e) => handleImageFileChange(e, true)}
                              className="hidden"
                            />
                          </label>
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          Khách hàng xem trên Storefront sẽ nhìn thấy ảnh này ngay sau khi lưu.
                        </p>
                      </div>
                    </div>

                  </div>

                  <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setEditingProduct(null)}
                      className="px-3.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-700 rounded-md transition-colors cursor-pointer"
                    >
                      Hủy
                    </button>
                    <motion.button
                      type="submit"
                      whileTap={{ scale: 0.96 }}
                      disabled={editLoading}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-[#287DA8] hover:bg-[#206588] rounded-md shadow-[0_2px_8px_rgba(40,125,168,0.25)] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {editLoading ? 'Đang lưu...' : 'Cập Nhật Sản Phẩm'}
                    </motion.button>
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
          {showCategoryModal && (
            <div className="fixed inset-0 z-[105] flex items-center justify-center p-4 responsive-modal overflow-y-auto">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => !catSaving && setShowCategoryModal(false)}
                className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                className="relative z-10 w-full max-w-2xl rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden"
              >
                <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 px-5 py-4">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#287DA8]/10 text-[#287DA8]">
                      <Layers className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Quản lý danh mục sản phẩm</h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">Cây danh mục cửa hàng dùng để phân loại và lọc sản phẩm.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCategoryModal(false)}
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
                  <form onSubmit={handleSaveCategory} className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                        {catEditId ? 'Chỉnh sửa danh mục' : 'Thêm danh mục mới'}
                      </span>
                      {catEditId && (
                        <button
                          type="button"
                          onClick={resetCategoryForm}
                          className="text-xs font-medium text-[#287DA8] hover:underline"
                        >
                          Hủy sửa
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">Tên danh mục *</label>
                        <input
                          type="text"
                          value={catNameInput}
                          onChange={(e) => setCatNameInput(e.target.value)}
                          placeholder="Ví dụ: Đồ uống đóng chai"
                          className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:border-[#287DA8] focus:outline-none"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">Danh mục cha (tùy chọn)</label>
                        <select
                          value={catParentInput}
                          onChange={(e) => setCatParentInput(e.target.value)}
                          className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:border-[#287DA8] focus:outline-none"
                        >
                          <option value="">— Danh mục gốc —</option>
                          {flatStoreCategories
                            .filter((c) => String(c.categoryId) !== catEditId)
                            .map((c) => (
                              <option key={c.categoryId} value={String(c.categoryId)}>
                                {c.categoryName}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">Trạng thái</label>
                        <select
                          value={catStatusInput}
                          onChange={(e) => setCatStatusInput(e.target.value as 'ACTIVE' | 'INACTIVE')}
                          className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:border-[#287DA8] focus:outline-none"
                        >
                          <option value="ACTIVE">Đang dùng (ACTIVE)</option>
                          <option value="INACTIVE">Tạm ẩn (INACTIVE)</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={catSaving}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#287DA8] hover:bg-[#206588] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>{catSaving ? 'Đang lưu...' : catEditId ? 'Cập nhật danh mục' : 'Tạo danh mục'}</span>
                      </button>
                    </div>
                  </form>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        Danh mục hiện tại ({flatStoreCategories.length})
                      </h4>
                      <button
                        type="button"
                        onClick={() => void fetchStoreCategories()}
                        disabled={catLoading}
                        className="text-[11px] font-medium text-[#287DA8] hover:underline disabled:opacity-50"
                      >
                        {catLoading ? 'Đang tải...' : 'Làm mới'}
                      </button>
                    </div>

                    {catLoading && flatStoreCategories.length === 0 ? (
                      <p className="py-6 text-center text-xs text-zinc-500">Đang tải danh mục cửa hàng...</p>
                    ) : flatStoreCategories.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 p-6 text-center text-xs text-zinc-500">
                        Cửa hàng chưa tạo danh mục riêng. Hệ thống đang hiển thị các danh mục mặc định (Nước uống, Gas, Gạo, Sữa, Nhu yếu phẩm).
                      </div>
                    ) : (
                      <div className="divide-y divide-zinc-100 dark:divide-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40">
                        {flatStoreCategories.map((cat) => {
                          const parent = flatStoreCategories.find((p) => String(p.categoryId) === String(cat.parentCategoryId));
                          const isInactive = cat.status === 'INACTIVE';
                          return (
                            <div key={cat.categoryId} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                    {parent ? `${parent.categoryName} › ` : ''}{cat.categoryName}
                                  </span>
                                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${isInactive ? 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'}`}>
                                    {isInactive ? 'Tạm ẩn' : 'Hoạt động'}
                                  </span>
                                </div>
                                <p className="text-[11px] text-zinc-400 mt-0.5">Mã #{cat.categoryId}</p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCatEditId(String(cat.categoryId));
                                    setCatNameInput(cat.categoryName);
                                    setCatParentInput(cat.parentCategoryId ? String(cat.parentCategoryId) : '');
                                    setCatStatusInput(isInactive ? 'INACTIVE' : 'ACTIVE');
                                  }}
                                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1"
                                >
                                  <Pencil className="h-3 w-3" /> Sửa
                                </button>
                                <button
                                  type="button"
                                  disabled={catSaving}
                                  onClick={() => void handleDeleteCategory(cat)}
                                  className="rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50/60 dark:bg-rose-950/30 px-2.5 py-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-100/70 inline-flex items-center gap-1 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3 w-3" /> Xóa
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {createPortal(
        <AnimatePresence>
          {statusConfirmation && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 responsive-modal overflow-y-auto">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => !statusUpdating && setStatusConfirmation(null)}
                className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 12 }}
                transition={{ type: 'spring', damping: 26, stiffness: 340 }}
                role="dialog"
                aria-modal="true"
                aria-labelledby="product-status-confirmation-title"
                className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
              >
                <div className="flex items-start gap-3">
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${statusConfirmation.currentStatus === 'INACTIVE' ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400' : 'bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400'}`}>
                    {statusConfirmation.currentStatus === 'INACTIVE' ? <Eye className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0">
                    <h3 id="product-status-confirmation-title" className="text-sm font-bold text-slate-900 dark:text-white">
                      {statusConfirmation.currentStatus === 'INACTIVE' ? 'Kích hoạt lại sản phẩm?' : 'Ngừng kinh doanh sản phẩm?'}
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-zinc-300">
                      {statusConfirmation.currentStatus === 'INACTIVE'
                        ? <>Sản phẩm <strong>“{statusConfirmation.productName}”</strong> sẽ được hiển thị lại trên Storefront và có thể gán cho nút bấm.</>
                        : <>Sản phẩm <strong>“{statusConfirmation.productName}”</strong> sẽ bị ẩn khỏi Storefront và nút bấm IoT. Lịch sử đơn hàng vẫn được bảo lưu.</>}
                    </p>
                  </div>
                </div>
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={statusUpdating}
                    onClick={() => setStatusConfirmation(null)}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="button"
                    disabled={statusUpdating}
                    onClick={handleConfirmProductStatus}
                    className={`rounded-lg px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors disabled:opacity-50 ${statusConfirmation.currentStatus === 'INACTIVE' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-600 hover:bg-amber-700'}`}
                  >
                    {statusUpdating ? 'Đang cập nhật...' : statusConfirmation.currentStatus === 'INACTIVE' ? 'Kích hoạt lại' : 'Xác nhận ngừng bán'}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
};
