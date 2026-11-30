import React from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getRoleHomePath } from '../utils/authority';
import { ArrowRight, BookOpen } from 'lucide-react';
import { PUBLIC_LINK_GROUPS } from '../content/public-content';
import { useFooterMotion } from '../components/common/useFooterMotion';
import './footer.css';

export const Footer: React.FC = () => {
  const footerRef = useFooterMotion();
  const { user, token } = useAuth();
  const isSignedIn = Boolean(user && token);
  const customerNavigation = !isSignedIn || user?.role === 'CUSTOMER';
  const footerGroups = [
    { title: 'Mua sắm & tài khoản', links: [
      { to: '/shop', label: 'Mua sắm trực tuyến' },
      ...(customerNavigation ? [
        { to: '/customer/orders', label: 'Theo dõi đơn hàng' },
        { to: '/customer/home', label: 'Nút của tôi' },
        { to: '/customer/rentals', label: 'Hợp đồng thuê nút' },
        { to: '/customer/profile', label: 'Tài khoản của tôi' },
      ] : [
        { to: getRoleHomePath(user?.role), label: user?.role === 'STORE_OWNER' ? 'Quản lý cửa hàng' : 'Khu vực làm việc' },
        { to: '/profile', label: 'Tài khoản của tôi' },
        { to: '/help/store-partners#plans', label: 'Gói dịch vụ cửa hàng' },
      ]),
    ] },
    ...PUBLIC_LINK_GROUPS.slice(1),
  ];

  return (
  <footer ref={footerRef} data-footer-motion-root className="site-footer" aria-label="Thông tin Smart Order Button">
    <div className="site-footer__inner">
      <div data-footer-motion className="site-footer__intro">
        <div>
          <h2>Mọi nhu cầu quen thuộc.<br /><span>Kết nối trong một chạm.</span></h2>
          <p>Mua sắm hằng ngày, thuận tiện từ website đến nút bấm.</p>
        </div>
        <div className="site-footer__actions">
          <Link to="/shop" className="site-footer__primary">{isSignedIn ? 'Khám phá sản phẩm' : 'Đăng nhập để mua sắm'} <ArrowRight aria-hidden="true" size={17} /></Link>
        </div>
      </div>
      <div className="site-footer__navigation">
        <div data-footer-motion className="site-footer__brand">
          <Link to="/" className="site-footer__logo" aria-label="Smart Order Button — Trang chủ">
            <span><img src="/assets/logo.png" alt="" width="32" height="32" loading="lazy" /></span>
            Smart Order Button
          </Link>
          <p>Kết nối gia đình với cửa hàng qua website và nút bấm đặt nhu yếu phẩm thông minh.</p>
            <div data-footer-motion-links className="site-footer__brand-links">
              <Link to="/help/ordering" className="site-footer__guide"><BookOpen aria-hidden="true" size={16} /> Hướng dẫn đặt hàng</Link>
              <Link to="/help/store-partners" className="site-footer__guide">Trở thành đối tác cửa hàng <ArrowRight aria-hidden="true" size={14} /></Link>
            </div>
        </div>
        {footerGroups.map((group) => (
          <nav key={group.title} data-footer-motion aria-label={group.title}>
            <h3>{group.title}</h3>
            <ul>{group.links.map((link) => <li key={link.to}><NavLink to={link.to} end>{link.label}</NavLink></li>)}</ul>
          </nav>
        ))}
      </div>
      <div data-footer-motion data-footer-motion-links className="site-footer__bottom">
        <p>© {new Date().getFullYear()} Smart Order Button.</p>
        <p>Giá, phí và quyền lợi áp dụng theo đơn hàng hoặc hợp đồng được xác nhận.</p>
        <Link to="/policies/privacy">Quyền riêng tư của bạn</Link>
      </div>
    </div>
  </footer>
  );
};
