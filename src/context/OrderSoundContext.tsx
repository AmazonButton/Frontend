import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import { getSocket } from '../services/socket';
import { useAuth } from './AuthContext';
import { API_URL } from '../services/api';

interface StoreOrderAnnouncementData {
  customerName?: string;
  productName?: string;
  quantity?: number;
  totalAmount?: number;
  orderNumber?: string;
}

interface SoundContextType {
  playOrderChime: (isCustomer?: boolean) => void;
  playCancelChime: () => void;
  playButtonClickSound: () => void;
  announceStoreOrder: (data?: StoreOrderAnnouncementData) => void;
  testSound: () => void;
  testStoreBankSpeaker: () => void;
  isSoundEnabled: boolean;
  toggleSound: () => void;
  isVoiceEnabled: boolean;
  toggleVoice: () => void;
}

const SoundContext = createContext<SoundContextType | undefined>(undefined);

// Shared singleton AudioContext with user-gesture auto-resume
let sharedAudioCtx: AudioContext | null = null;
let currentPlayingAudio: HTMLAudioElement | null = null;
let currentPlayPromise: Promise<void> | null = null;
let lastAnnounceTimestamp = 0;

const getAudioContext = (): AudioContext | null => {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch (e) {
    void e // AudioContext may be blocked by browser policy;
    return null;
  }
};

export const SoundProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [isSoundEnabled, setIsSoundEnabled] = useState<boolean>(() => {
    return localStorage.getItem('smart_order_sound_enabled') !== 'false';
  });
  const [isVoiceEnabled, setIsVoiceEnabled] = useState<boolean>(() => {
    return localStorage.getItem('smart_order_voice_enabled') !== 'false';
  });

  const isSoundEnabledRef = useRef(isSoundEnabled);
  isSoundEnabledRef.current = isSoundEnabled;
  const isVoiceEnabledRef = useRef(isVoiceEnabled);
  isVoiceEnabledRef.current = isVoiceEnabled;

  const toggleSound = () => {
    setIsSoundEnabled((prev) => {
      const next = !prev;
      localStorage.setItem('smart_order_sound_enabled', String(next));
      if (next) {
        getAudioContext();
      }
      return next;
    });
  };

  const toggleVoice = () => {
    setIsVoiceEnabled((prev) => {
      const next = !prev;
      localStorage.setItem('smart_order_voice_enabled', String(next));
      return next;
    });
  };

  // Auto-unlock AudioContext on first user interaction
  useEffect(() => {
    const unlock = () => {
      getAudioContext();
    };
    window.addEventListener('click', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true, passive: true });
    window.addEventListener('touchstart', unlock, { once: true, passive: true });
    return () => {
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
    };
  }, []);

  // Web Audio Tone Synthesizer with smooth envelopes
  const playTone = (
    freq: number,
    type: OscillatorType,
    duration: number,
    delay: number = 0,
    volume: number = 0.35,
    force: boolean = false,
  ) => {
    if (!isSoundEnabledRef.current && !force) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;

      setTimeout(() => {
        try {
          if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
          }
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = type;
          osc.frequency.setValueAtTime(freq, now);

          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(volume, now + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

          osc.connect(gain);
          gain.connect(ctx.destination);

          osc.start(now);
          osc.stop(now + duration);
        } catch (err) {
          void err // Audio tone is non-critical;
        }
      }, delay);
    } catch (e) {
      void e // Autoplay policy;
    }
  };

  // 🔔 1. Chuông Ting Ting nhẹ nhàng cho Cửa Hàng (không phát giọng đọc)
  const announceStoreOrder = (_data?: StoreOrderAnnouncementData) => {
    if (!isSoundEnabledRef.current) return;

    // Chống lặp / dội âm trong vòng 1.2 giây
    const now = Date.now();
    if (now - lastAnnounceTimestamp < 1200) return;
    lastAnnounceTimestamp = now;

    // Chuông Ting Ting nhẹ nhàng, dễ nghe
    playTone(1046.5, 'sine', 0.16, 0, 0.2);    // C6
    playTone(1318.5, 'sine', 0.24, 130, 0.24); // E6
  };

  // 🔔 2. Chuông cho Khách Hàng (Ting ting xác nhận đặt thành công)
  const playOrderChime = (isCustomer: boolean = false) => {
    if (!isSoundEnabledRef.current) return;

    if (isCustomer) {
      // E5 -> G#5 -> B5 -> E6 arpeggio
      playTone(659.25, 'sine', 0.28, 0, 0.22);
      playTone(830.61, 'sine', 0.28, 120, 0.25);
      playTone(987.77, 'sine', 0.35, 240, 0.26);
      playTone(1318.51, 'sine', 0.5, 360, 0.28);
    } else {
      announceStoreOrder();
    }
  };

  // ⚠️ 3. Chuông khi Hủy Đơn
  const playCancelChime = () => {
    if (!isSoundEnabledRef.current) return;
    playTone(523.25, 'sine', 0.22, 0, 0.2);
    playTone(392.0, 'sine', 0.3, 160, 0.22);
    playTone(329.63, 'sine', 0.4, 320, 0.18);
  };

  // 🔘 4. Click Sound
  const playButtonClickSound = () => {
    if (!isSoundEnabledRef.current) return;
    playTone(880, 'sine', 0.08, 0, 0.25);
    playTone(1760, 'triangle', 0.06, 10, 0.15);
  };

  // 🔊 5. Test sound helpers (Luôn phát âm thanh mẫu để người dùng kiểm tra loa)
  const testSound = () => {
    getAudioContext();
    playTone(1046.5, 'sine', 0.16, 0, 0.2, true);    // C6
    playTone(1318.5, 'sine', 0.24, 130, 0.24, true); // E6
  };

  const testStoreBankSpeaker = () => {
    getAudioContext();
    playTone(1046.5, 'sine', 0.16, 0, 0.2, true);    // C6
    playTone(1318.5, 'sine', 0.24, 130, 0.24, true); // E6
  };

  // Order sounds are owned by the notification bell, which deduplicates
  // socket, HTTP and reconciliation events before announcing them.
  useEffect(() => {
    const socket = getSocket();
    const handleButtonPressing = () => playButtonClickSound();
    socket.on('BUTTON_PRESSING', handleButtonPressing);
    return () => { socket.off('BUTTON_PRESSING', handleButtonPressing); };
  }, [user]);

  return (
    <SoundContext.Provider
      value={{
        playOrderChime,
        playCancelChime,
        playButtonClickSound,
        announceStoreOrder,
        testSound,
        testStoreBankSpeaker,
        isSoundEnabled,
        toggleSound,
        isVoiceEnabled,
        toggleVoice,
      }}
    >
      {children}
    </SoundContext.Provider>
  );
};

export const useSound = () => {
  const ctx = useContext(SoundContext);
  if (!ctx) throw new Error('useSound must be used within SoundProvider');
  return ctx;
};
