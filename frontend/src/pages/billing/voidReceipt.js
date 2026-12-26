import { api } from "../../api";

export function voidReceipt(receipt, change) {
  const reason = window.prompt(`Reason for voiding ${receipt.receipt_no}:`);
  if (reason !== null)
    change(
      () => api.post(`/payments/${receipt.id}/void`, { reason }),
      `Receipt ${receipt.receipt_no} voided; its fees are pending again.`,
    );
}
