// Publish only a complete list, so status counters never describe one API page.
export async function loadCustomerOrderList(client: { get(path: string, config?: any): Promise<any> }, isCurrent = () => true, path = '/orders'): Promise<any[] | null> {
  const rows = new Map<string, any>();
  let pages = 1;
  let expectedTotal: number | undefined;
  for (let page = 1; page <= pages; page++) {
    if (!isCurrent()) return null;
    const response = await client.get(path, { params: { page, pageSize: 100 } });
    if (!isCurrent()) return null;
    const body = response.data;
    const items = body?.data ?? body;
    if (body?.success === false || !Array.isArray(items)) throw new Error('Invalid order list');
    const pagination = body?.pagination;
    if (pagination) {
      const total = Number(pagination.totalItems);
      const totalPages = Number(pagination.totalPages);
      if (!Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(totalPages) || totalPages < 0 || totalPages > 500) throw new Error('Invalid order pagination');
      if (page === 1) { expectedTotal = total; pages = Math.max(1, totalPages); }
      else if (total !== expectedTotal || Math.max(1, totalPages) !== pages) throw new Error('Order list changed while loading; retry');
      if (pagination.page != null && Number(pagination.page) !== page) throw new Error('Unexpected order page');
    } else if (page > 1) throw new Error('Missing order pagination');
    for (const row of items) {
      const id = row?.orderId ?? row?.id ?? row?.deviceId ?? row?.buttonId ?? row?.productId;
      if (id == null) throw new Error('Missing order id');
      rows.set(String(id), row);
    }
  }
  if (expectedTotal !== undefined && rows.size !== expectedTotal) throw new Error('Incomplete order list');
  return [...rows.values()];
}
