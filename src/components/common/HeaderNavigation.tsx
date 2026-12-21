import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';

export interface NavItem {
  id: string;
  label: string;
  sectionId: string;
  href: string;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'features', label: 'TÃ­nh nÄƒng', sectionId: 'features', href: '/#features' },
  { id: 'partners', label: 'Äá»‘i tÃ¡c', sectionId: 'partners', href: '/#partners' },
  { id: 'categories', label: 'Sáº£n pháº©m', sectionId: 'categories', href: '/#categories' },
  { id: 'enterprise', label: 'Doanh nghiá»‡p', sectionId: 'enterprise', href: '/#enterprise' }
];

interface HeaderNavigationProps {
  isMobile?: boolean;
  onMobileSelect?: () => void;
}

export const HeaderNavigation: React.FC<HeaderNavigationProps> = ({
  isMobile = false,
  onMobileSelect
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();

  // Active item determined by route / scroll
  const [activeId, setActiveId] = useState<string>('features');
  // Hovered item for interactive preview
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const isLandingPage = location.pathname === '/';

  // Handle direct navigation with URL hash (e.g. /#partners)
  useEffect(() => {
    if (isLandingPage && location.hash) {
      const hashId = location.hash.replace('#', '');
      const item = NAV_ITEMS.find((n) => n.sectionId === hashId);
      if (item || hashId === 'how-it-works') {
        setActiveId(item?.id || 'features');
        const targetElement = document.getElementById(hashId);
        if (targetElement) {
          const timer = setTimeout(() => {
            const headerOffset = 76;
            const elementPosition = targetElement.getBoundingClientRect().top;
            const offsetPosition = elementPosition + window.pageYOffset - headerOffset;
            window.scrollTo({
              top: Math.max(0, offsetPosition),
              behavior: prefersReducedMotion ? 'auto' : 'smooth'
            });
          }, 150);
          return () => clearTimeout(timer);
        }
      }
    }
  }, [isLandingPage, location.hash, prefersReducedMotion]);

  // Track active section on scroll when on Landing Page (ScrollSpy)
  useEffect(() => {
    if (!isLandingPage) {
      setActiveId('');
      return;
    }

    const handleScroll = () => {
      // Check if user has scrolled near bottom of page
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 60) {
        setActiveId(NAV_ITEMS[NAV_ITEMS.length - 1].id);
        return;
      }

      const navbarOffset = 120; // Trigger line below sticky header

      // Keep the preceding section selected through gaps, including How it works.
      let currentId = NAV_ITEMS[0].id;
      for (const item of NAV_ITEMS) {
        const element = document.getElementById(item.sectionId);
        if (element && element.getBoundingClientRect().top <= navbarOffset) {
          currentId = item.id;
        }
      }
      setActiveId(currentId);
      setHoveredId(null);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();

    return () => window.removeEventListener('scroll', handleScroll);
  }, [isLandingPage, location]);

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, item: NavItem) => {
    e.preventDefault();
    setHoveredId(null);

    if (onMobileSelect) {
      onMobileSelect();
    }

    if (!isLandingPage) {
      navigate(`/#${item.sectionId}`);
      return;
    }

    const targetElement = document.getElementById(item.sectionId);
    if (targetElement) {
      const headerOffset = 76;
      const elementPosition = targetElement.getBoundingClientRect().top;
      const offsetPosition = elementPosition + window.pageYOffset - headerOffset;

      window.scrollTo({
        top: Math.max(0, offsetPosition),
        behavior: prefersReducedMotion ? 'auto' : 'smooth'
      });

      // Update URL hash without jumping
      window.history.pushState(null, '', `#${item.sectionId}`);
    }
  };

  // The item currently highlighted by the sliding pill
  const currentIndicatorId = hoveredId || activeId;

  if (isMobile) {
    return (
      <nav aria-label="Mobile Navigation" className="flex flex-col space-y-1 w-full">
        {NAV_ITEMS.map((item) => {
          const isSelected = activeId === item.id;

          return (
            <a
              key={item.id}
              href={item.href}
              aria-current={isSelected ? 'location' : undefined}
              onClick={(e) => handleNavClick(e, item)}
              className={`px-4 py-2.5 text-sm font-semibold rounded-xl transition-all duration-200 ${
                isSelected
                  ? 'bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white font-bold'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-zinc-800/50'
              }`}
            >
              {item.label}
            </a>
          );
        })}
      </nav>
    );
  }

  return (
    <nav
      aria-label="Main Navigation"
      onMouseLeave={() => setHoveredId(null)}
      className="relative flex items-center p-1 rounded-2xl bg-transparent"
    >
      {NAV_ITEMS.map((item) => {
        const isSelected = activeId === item.id;
        const isHighlighted = currentIndicatorId === item.id;

        return (
          <div
            key={item.id}
            onMouseEnter={() => setHoveredId(item.id)}
            className="relative"
          >
            {/* Shared Layout Sliding Indicator Pill (Framer Motion Spring) */}
            {isHighlighted && (
              <motion.div
                layoutId="header-active-pill"
                className="absolute inset-0 rounded-xl bg-slate-100/90 dark:bg-zinc-800/80 border border-slate-200/70 dark:border-zinc-700/60 shadow-sm pointer-events-none"
                transition={{
                  type: prefersReducedMotion ? 'tween' : 'spring',
                  ...(prefersReducedMotion ? { duration: 0 } : {}),
                  stiffness: 400,
                  damping: 32,
                  mass: 0.8
                }}
              />
            )}

            {/* Nav Link Item */}
            <a
              href={item.href}
              aria-current={isSelected ? 'location' : undefined}
              onClick={(e) => handleNavClick(e, item)}
              className={`relative z-10 block px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-colors duration-200 select-none outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
                isSelected
                  ? 'text-slate-900 dark:text-white font-bold'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </a>
          </div>
        );
      })}
    </nav>
  );
};
