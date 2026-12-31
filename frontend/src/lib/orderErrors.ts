type OrderError = { response?: { data?: { detail?: string; code?: string; available?: number; item_name?: string } } }

/** The shop's reason for refusing an order, in the customer's language where we know it. */
export function orderErrorMessage(err: unknown, t: (key: string, vars?: Record<string, string | number>) => string) {
  const data = (err as OrderError).response?.data
  if (data?.code === 'out_of_stock' && data.item_name !== undefined) {
    return (data.available ?? 0) <= 0
      ? t('order.soldOutNamed', { name: data.item_name })
      : t('order.onlyLeftNamed', { n: data.available ?? 0, name: data.item_name })
  }
  return data?.detail ?? t('order.failed')
}
