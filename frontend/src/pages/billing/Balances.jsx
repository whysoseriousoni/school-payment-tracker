import { rupees } from "../../api";
import { Card, Table } from "../../ui";

const total = (dues, key) => dues.reduce((sum, d) => sum + d[key], 0);

const row = (name, dues, strong) => ({
  name,
  strong,
  amount: total(dues, "amount_due_paise"),
  paid: total(dues, "amount_paid_paise"),
  balance: total(dues, "balance_paise"),
  overdue: total(dues, "overdue_paise"),
});

/** Term fees (tuition and one-off) are totalled on their own; the van is separate. */
export function Balances({ dues }) {
  const term = dues.filter((d) => d.fee_type !== "VAN");
  const van = dues.filter((d) => d.fee_type === "VAN");
  const rows = [
    ...term.map((d) => row(d.label, [d])),
    row("Term fees total", term, true),
    ...(van.length ? [row("Van fee (separate)", van, true)] : []),
  ];
  const cell = (key) => (r) => {
    const text = key === "name" ? r.name : key === "overdue" && !r.overdue ? "" : rupees(r[key]);
    return r.strong ? <b>{text}</b> : text;
  };
  return (
    <Card>
      <Table
        rows={rows}
        rowKey={(r) => r.name}
        columns={[
          ["Fee", cell("name")],
          ["Amount", cell("amount"), "num"],
          ["Paid", cell("paid"), "num"],
          ["Balance", cell("balance"), "num"],
          ["Overdue", cell("overdue"), "num bad"],
        ]}
      />
    </Card>
  );
}
