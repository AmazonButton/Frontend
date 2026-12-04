import React from 'react';
import { Cpu } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { financeStoreId } from '../../services/store-finance-flow';
import { StoreRentalInbox } from '../../components/store/StoreRentalInbox';

export const StoreButtonOrdersPage: React.FC = () => {
  const { user } = useAuth();
  const storeId = financeStoreId(user);

  if (user?.role !== 'STORE_OWNER') return null;

  return (
    <main className="mx-auto max-w-[1400px] space-y-5 p-4 text-zinc-900 dark:text-zinc-100 sm:p-6">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Cpu className="h-6 w-6 text-[#287DA8]" />
          <span>Đơn nút bấm trực tiếp</span>
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Theo dõi hợp đồng thuê nút và xem thông tin khách hàng tại cửa hàng.
        </p>
      </header>
      {storeId && <StoreRentalInbox key={storeId} storeId={storeId} />}
    </main>
  );
};
