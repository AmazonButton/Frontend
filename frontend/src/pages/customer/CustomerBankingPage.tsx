import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { BankAccountManager } from '../../components/common/BankAccountManager';

export const CustomerBankingPage: React.FC = () => {
  const { user } = useAuth();
  return user?.role === 'CUSTOMER' ? <CustomerBankingWorkspace key={user.id} /> : null;
};
export const CustomerBankingWorkspace: React.FC = () => <main className="customer-banking mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8"><BankAccountManager mode="customer" /></main>;
