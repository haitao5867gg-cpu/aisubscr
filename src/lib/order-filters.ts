export const orderFilters = ["unpaid", "paid", "refund", "closed"] as const;

export const orderFilterStatuses: Record<(typeof orderFilters)[number], string[]> = {
  unpaid: ["PENDING", "PAYING", "FAILED"],
  paid: ["PAID", "COMPLETED"],
  refund: ["REFUNDING", "REFUNDED"],
  closed: ["EXPIRED", "CANCELLED"],
};
