export const DEFAULT_FEE_CENTS = 1_200_000;

export const REGION_FEE_CENTS: Record<string, number> = {
  bogota: 800_000,
  antioquia: 1_000_000,
  valle: 1_500_000,
};

export const calculateDeliveryFeeCents = (region: string): number => {
  const key = region.trim().toLowerCase();
  return REGION_FEE_CENTS[key] ?? DEFAULT_FEE_CENTS;
};
