import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import {
  Mail,
  ArrowLeft,
  Send,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Loader2,
  Eye,
  EyeOff,
  Check,
  X,
  Lock,
  ShieldCheck,
  RotateCcw,
} from 'lucide-react';

export const ForgotPasswordCard: React.FC<{ onClose?: () => void; initialEmail?: string }> = ({
  onClose,
  initialEmail = '',
}) => {
  const navigate = useNavigate();
  const [step, setStep] = useState<'EMAIL' | 'VERIFY_OTP' | 'NEW_PASSWORD' | 'SUCCESS'>('EMAIL');
  const [email, setEmail] = useState(initialEmail);
  const [otpCode, setOtpCode] = useState('');
  const [isOtpFocused, setIsOtpFocused] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  const otpInputRef = useRef<HTMLInputElement | null>(null);

  // Helper: Detect Vietnamese diacritics / accents
  const hasAccents = (str: string) => {
    return /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ\u0300-\u036f]/i.test(str);
  };

  // Helper: Strip Vietnamese diacritics / accents, whitespace and non-ASCII chars
  const sanitizePassword = (val: string) => {
    return val
      .replace(/[àáạảãâầấậẩẫăằắặẳẵ]/gi, 'a')
      .replace(/[èéẹẻẽêềếệểễ]/gi, 'e')
      .replace(/[ìíịỉĩ]/gi, 'i')
      .replace(/[òóọỏõôồốộổỗơờớợởỡ]/gi, 'o')
      .replace(/[ùúụủũưừứựửữ]/gi, 'u')
      .replace(/[ỳýỵỷỹ]/gi, 'y')
      .replace(/[đ]/gi, 'd')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s/g, '')
      .replace(/[^\x21-\x7E]/g, '');
  };

  const handleNewPasswordChange = (val: string) => {
    const sanitized = sanitizePassword(val);
    setNewPassword(sanitized);
    if (hasAccents(val)) {
      setError('Mật khẩu không được chứa dấu tiếng Việt (hệ thống đã tự động chuyển thành không dấu).');
    } else if (error && error.includes('dấu tiếng Việt')) {
      setError(null);
    }
  };

  const handleConfirmPasswordChange = (val: string) => {
    const sanitized = sanitizePassword(val);
    setConfirmPassword(sanitized);
    if (hasAccents(val)) {
      setError('Mật khẩu không được chứa dấu tiếng Việt (hệ thống đã tự động chuyển thành không dấu).');
    } else if (error && error.includes('dấu tiếng Việt')) {
      setError(null);
    }
  };

  const hasMinLen = newPassword.length >= 8;
  const hasUpper = /[A-Z]/.test(newPassword);
  const hasLower = /[a-z]/.test(newPassword);
  const hasNumber = /\d/.test(newPassword);
  const hasSpecial = /[@$!%*?&#^()_+\-=\[\]{}|;:,.<>~`]/.test(newPassword);
  const hasNoAccent = newPassword.length > 0 && !hasAccents(newPassword) && /^[\x21-\x7E]+$/.test(newPassword);
  const isPasswordValid = hasMinLen && hasUpper && hasLower && hasNumber && hasSpecial && hasNoAccent;
  const isMatching = newPassword.length > 0 && newPassword === confirmPassword;

  // Countdown timer for resend OTP
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((prev) => prev - 1), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  // Focus OTP input when entering VERIFY_OTP step
  useEffect(() => {
    if (step === 'VERIFY_OTP') {
      const timer = setTimeout(() => {
        otpInputRef.current?.focus();
      }, 80);
      return () => clearTimeout(timer);
    }
  }, [step]);

  // Handle single-string 6-digit OTP change without skipping
  const handleOtpChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const numeric = e.target.value.replace(/\D/g, '').slice(0, 6);
    setOtpCode(numeric);
    if (error) setError(null);
  };

  // Step 1: Send OTP to email
  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (loading) return;
    setError(null);

    const trimmed = email.trim().toLowerCase();
    if (!trimmed) {
      setError('Vui lòng nhập địa chỉ email đã đăng ký.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Định dạng email không hợp lệ.');
      return;
    }

    setLoading(true);
    try {
      await api.post('/auth/forgot-password', { email: trimmed }, { timeout: 50000 });
      setStep('VERIFY_OTP');
      setCooldown(60);
      setOtpCode('');
      setError(null);
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      if (err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT' || err?.response?.data?.errorCode === 'DEV_PROXY_UPSTREAM_UNAVAILABLE') {
        setError('Chưa nhận được phản hồi từ máy chủ. Yêu cầu có thể đã được xử lý; hãy kiểm tra Hộp thư đến và Thư rác trước khi gửi lại mã.');
      } else {
        setError(Array.isArray(msg) ? msg.join('. ') : msg || 'Không thể gửi yêu cầu khôi phục. Vui lòng thử lại sau.');
      }
    } finally {
      setLoading(false);
    }
  };

  // Step 2: Verify OTP
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);

    const fullOtp = otpCode.trim();
    if (fullOtp.length !== 6) {
      setError('Vui lòng nhập đủ 6 chữ số mã OTP.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/auth/verify-reset-otp', {
        email: email.trim().toLowerCase(),
        token: fullOtp,
      });

      if (res.data?.success !== false) {
        setStep('NEW_PASSWORD');
        setError(null);
      } else {
        setError(res.data?.message || 'Mã OTP không đúng. Vui lòng kiểm tra lại.');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.response?.data?.errors?.[0];
      if (
        err?.response?.status === 400 ||
        (typeof msg === 'string' && (msg.toLowerCase().includes('otp') || msg.toLowerCase().includes('mã')))
      ) {
        setError('Mã OTP không đúng hoặc đã hết hạn. Vui lòng kiểm tra lại.');
      } else {
        setError(typeof msg === 'string' ? msg : 'Mã OTP không đúng. Vui lòng thử lại.');
      }
    } finally {
      setLoading(false);
    }
  };

  // Step 3: Set new password
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);

    const fullOtp = otpCode.trim();
    if (fullOtp.length !== 6) {
      setError('Thiếu mã OTP xác thực. Vui lòng quay lại bước nhập OTP.');
      setStep('VERIFY_OTP');
      return;
    }
    if (!isPasswordValid) {
      setError('Mật khẩu mới phải có tối thiểu 8 ký tự, gồm chữ hoa, chữ thường, số, ký tự đặc biệt và không dấu tiếng Việt.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Xác nhận mật khẩu mới không trùng khớp.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/auth/reset-password', {
        email: email.trim().toLowerCase(),
        token: fullOtp,
        newPassword,
      });
      if (res.data?.success) {
        setStep('SUCCESS');
        setOtpCode('');
        setNewPassword('');
        setConfirmPassword('');
        setError(null);
      } else {
        throw new Error(res.data?.message || 'Không thể đặt lại mật khẩu.');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setError(
        Array.isArray(msg)
          ? msg.join('. ')
          : msg || 'Không thể cập nhật mật khẩu. Vui lòng thử lại sau.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-md bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-2xl border border-slate-200/80 dark:border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl shadow-slate-200/50 dark:shadow-black/60 relative z-10 transition-all">
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng hộp thoại quên mật khẩu"
          className="absolute right-4 top-4 p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      {/* Header Icon */}
      <div className="w-14 h-14 rounded-2xl bg-blue-500/10 border border-blue-500/25 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto mb-4 shadow-xs">
        {step === 'SUCCESS' ? (
          <ShieldCheck className="w-7 h-7 text-emerald-500" />
        ) : step === 'NEW_PASSWORD' ? (
          <Lock className="w-7 h-7" />
        ) : step === 'VERIFY_OTP' ? (
          <KeyRound className="w-7 h-7" />
        ) : (
          <Mail className="w-7 h-7" />
        )}
      </div>

      {/* Header Title & Subtitle */}
      <div className="text-center mb-5">
        <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
          {step === 'SUCCESS'
            ? 'Đặt Lại Mật Khẩu Thành Công'
            : step === 'NEW_PASSWORD'
            ? 'Thiết Lập Mật Khẩu Mới'
            : step === 'VERIFY_OTP'
            ? 'Xác Thực Mã OTP'
            : 'Quên Mật Khẩu'}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed px-2">
          {step === 'SUCCESS'
            ? 'Mật khẩu mới đã được cập nhật an toàn vào hệ thống. Bạn có thể đăng nhập ngay.'
            : step === 'NEW_PASSWORD'
            ? `Mã OTP hợp lệ! Vui lòng tạo mật khẩu mới an toàn cho tài khoản ${email.trim().toLowerCase()}`
            : step === 'VERIFY_OTP'
            ? `Nhập mã OTP 6 chữ số gửi tới ${email.trim().toLowerCase()} để tiếp tục`
            : 'Nhập địa chỉ email đã đăng ký để nhận mã OTP 6 chữ số khôi phục an toàn'}
        </p>
      </div>

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="mb-4 p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5 animate-in fade-in"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
          <span className="font-medium leading-relaxed">{error}</span>
        </div>
      )}

      {/* SUCCESS STEP */}
      {step === 'SUCCESS' ? (
        <div className="space-y-5 animate-in fade-in zoom-in-95 duration-200">
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-xs flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-500 mt-0.5" />
            <div className="space-y-1">
              <span className="font-bold block">Cập nhật mật khẩu thành công!</span>
              <p className="text-[11px] leading-relaxed opacity-90">
                Toàn bộ phiên đăng nhập cũ đã được vô hiệu hóa. Vui lòng đăng nhập lại bằng mật khẩu mới.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (onClose) onClose();
              else navigate('/login', { replace: true });
            }}
            className="w-full py-3.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs text-center shadow-lg shadow-blue-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Đăng nhập bằng mật khẩu mới</span>
          </button>
        </div>
      ) : step === 'VERIFY_OTP' ? (
        /* STEP 2: VERIFY OTP WITH 6 SYNCHRONIZED VISUAL BOXES (NO SKIPPING / NO JUMPING) */
        <form onSubmit={handleVerifyOtp} className="space-y-4" noValidate>
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                Mã OTP 6 chữ số <span className="text-rose-500">*</span>
              </label>
              <span className="text-[11px] text-slate-400">Mỗi ô 1 số</span>
            </div>

            {/* OTP Input Container with unified transparent input over 6 display boxes */}
            <div
              className="relative my-3 cursor-text select-none"
              onClick={() => otpInputRef.current?.focus()}
            >
              {/* Native invisible input handling all typing, paste & IME without race conditions */}
              <input name="forgotpasswordpage-nhap-ma-otp-6-chu-so-1"
                ref={otpInputRef}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                value={otpCode}
                onChange={handleOtpChange}
                onFocus={() => setIsOtpFocused(true)}
                onBlur={() => setIsOtpFocused(false)}
                autoFocus
                aria-label="Nhập mã OTP 6 chữ số"
                className="absolute inset-0 w-full h-full opacity-0 z-20 cursor-text caret-transparent"
              />

              {/* 6 Visual digit boxes */}
              <div className="flex items-center justify-between gap-1.5 sm:gap-2 pointer-events-none">
                {[0, 1, 2, 3, 4, 5].map((index) => {
                  const char = otpCode[index] || '';
                  const isCurrentActive =
                    isOtpFocused && (otpCode.length === index || (otpCode.length === 6 && index === 5));

                  return (
                    <div
                      key={index}
                      className={`w-11 h-13 sm:w-12 sm:h-14 flex items-center justify-center text-xl sm:text-2xl font-black font-mono rounded-xl sm:rounded-2xl border transition-all shadow-xs relative ${
                        error
                          ? 'border-rose-400 bg-rose-50/50 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400'
                          : char
                          ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400'
                          : isCurrentActive
                          ? 'border-blue-600 ring-2 ring-blue-500/25 bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white'
                      }`}
                    >
                      {char}
                      {isCurrentActive && !char && (
                        <span className="w-0.5 h-6 bg-blue-600 dark:bg-blue-400 animate-pulse pointer-events-none rounded-full" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || otpCode.trim().length < 6}
            className="w-full py-3.5 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-xs tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 transition-all cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>ĐANG XÁC THỰC MÃ OTP...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                <span>XÁC NHẬN MÃ OTP</span>
              </>
            )}
          </button>

          <div className="pt-2 flex items-center justify-between text-xs">
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setStep('EMAIL');
                setError(null);
                setOtpCode('');
              }}
              className="font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
            >
              ← Đổi email khác
            </button>
            <button
              type="button"
              disabled={cooldown > 0 || loading}
              onClick={() => void handleRequestOtp()}
              className="font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50 cursor-pointer flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{cooldown > 0 ? `Gửi lại OTP (${cooldown}s)` : 'Gửi lại mã OTP'}</span>
            </button>
          </div>
        </form>
      ) : step === 'NEW_PASSWORD' ? (
        /* STEP 3: NEW PASSWORD & CONFIRM PASSWORD (NO VIETNAMESE ACCENTS) */
        <form onSubmit={handleResetPassword} className="space-y-4" noValidate>
          <div>
            <label htmlFor="reset-new-password" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              Mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="reset-new-password"
                type={showNewPass ? 'text' : 'password'}
                required
                autoFocus
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => handleNewPasswordChange(e.target.value)}
                placeholder="Tối thiểu 8 ký tự, chữ hoa, số & ký tự đặc biệt"
                className="w-full pl-10 pr-10 py-2.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 transition-all font-mono"
              />
              <button
                type="button"
                onClick={() => setShowNewPass(!showNewPass)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                aria-label={showNewPass ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
              >
                {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {newPassword.length > 0 && (
              <div className="mt-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 text-[11px] space-y-1.5">
                <p className="font-semibold text-slate-600 dark:text-slate-400 text-[10.5px] uppercase tracking-wider mb-1">
                  Yêu cầu mật khẩu an toàn:
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className={`flex items-center gap-1.5 ${hasMinLen ? 'text-emerald-600 font-medium' : 'text-slate-400'}`}>
                    {hasMinLen ? <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0 mx-1" />}
                    <span>Tối thiểu 8 ký tự</span>
                  </div>
                  <div className={`flex items-center gap-1.5 ${hasUpper && hasLower ? 'text-emerald-600 font-medium' : 'text-slate-400'}`}>
                    {hasUpper && hasLower ? <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0 mx-1" />}
                    <span>Chữ hoa & chữ thường</span>
                  </div>
                  <div className={`flex items-center gap-1.5 ${hasNumber ? 'text-emerald-600 font-medium' : 'text-slate-400'}`}>
                    {hasNumber ? <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0 mx-1" />}
                    <span>Ít nhất 1 chữ số</span>
                  </div>
                  <div className={`flex items-center gap-1.5 ${hasSpecial ? 'text-emerald-600 font-medium' : 'text-slate-400'}`}>
                    {hasSpecial ? <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0 mx-1" />}
                    <span>Ký tự đặc biệt</span>
                  </div>
                  <div className={`flex items-center gap-1.5 col-span-2 ${hasNoAccent ? 'text-emerald-600 font-medium' : 'text-slate-400'}`}>
                    {hasNoAccent ? <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0 mx-1" />}
                    <span>Không dấu tiếng Việt & không khoảng trắng</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="reset-confirm-password" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="reset-confirm-password"
                type={showConfirmPass ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => handleConfirmPasswordChange(e.target.value)}
                placeholder="Nhập lại mật khẩu mới"
                className={`w-full pl-10 pr-10 py-2.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border text-slate-900 dark:text-white focus:outline-none focus:ring-2 transition-all font-mono ${
                  confirmPassword.length > 0 && !isMatching
                    ? 'border-rose-400 focus:ring-rose-400/20'
                    : confirmPassword.length > 0 && isMatching
                    ? 'border-emerald-500 focus:ring-emerald-500/20'
                    : 'border-slate-200 dark:border-slate-800 focus:border-blue-600 focus:ring-blue-500/20'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPass(!showConfirmPass)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                aria-label={showConfirmPass ? 'Ẩn xác nhận mật khẩu' : 'Hiện xác nhận mật khẩu'}
              >
                {showConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {confirmPassword.length > 0 && !isMatching && (
              <p className="mt-1 text-[11px] text-rose-500 flex items-center gap-1">
                <X className="w-3 h-3 shrink-0" />
                Mật khẩu xác nhận chưa trùng khớp.
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || !isPasswordValid || !isMatching}
            className="w-full py-3.5 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-xs tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 transition-all cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>ĐANG CẬP NHẬT MẬT KHẨU...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                <span>XÁC NHẬN ĐỔI MẬT KHẨU</span>
              </>
            )}
          </button>

          <div className="pt-1 text-center">
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setStep('VERIFY_OTP');
                setError(null);
              }}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
            >
              ← Quay lại nhập mã OTP
            </button>
          </div>
        </form>
      ) : (
        /* STEP 1: ENTER EMAIL */
        <form onSubmit={handleRequestOtp} className="space-y-4" noValidate>
          <div>
            <label htmlFor="email" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              Địa chỉ Email đã đăng ký <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="email"
                type="email"
                required
                autoFocus
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="contact@company.com"
                className="w-full pl-10 pr-4 py-3 text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 transition-all"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-xs tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 transition-all cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>ĐANG GỬI MÃ OTP...</span>
              </>
            ) : (
              <>
                <span>GỬI MÃ OTP KHÔI PHỤC</span>
                <Send className="w-4 h-4" />
              </>
            )}
          </button>

          <div className="pt-2 text-center">
            {onClose ? (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-cyan-400 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Quay lại Đăng nhập</span>
              </button>
            ) : (
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-cyan-400 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Quay lại Đăng nhập</span>
              </Link>
            )}
          </div>
        </form>
      )}
    </div>
  );
};

export const ForgotPasswordPage: React.FC = () => (
  <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center p-4 sm:p-6 telemetry-grid relative overflow-hidden">
    <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[350px] bg-gradient-to-tr from-blue-600/10 via-cyan-500/10 to-indigo-600/5 blur-[120px] pointer-events-none rounded-full" />
    <ForgotPasswordCard />
  </div>
);
