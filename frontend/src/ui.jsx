/* Small shared building blocks used by every page. */
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "./api";

export const App = createContext(null); // { user, meta, reloadMeta, toast, signOut }
export const useApp = () => useContext(App);

/** GETs `url` (skipped when null); `reload()` fetches it again. */
export function useLoad(url) {
  const [state, setState] = useState({ url: null, data: null, error: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!url) return;
    let stale = false;
    api.get(url).then(
      (data) => !stale && setState({ url, data, error: null }),
      (error) => !stale && setState({ url, data: null, error: error.message }),
    );
    return () => {
      stale = true;
    };
  }, [url, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const current = url && state.url === url;
  return { data: current ? state.data : null, error: current ? state.error : null, reload };
}

/** Runs a change, shows the outcome, and returns true when it worked. */
export function useAction() {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (action, success) => {
      setBusy(true);
      try {
        const result = await action();
        if (success) toast(typeof success === "function" ? success(result) : success);
        return true;
      } catch (error) {
        toast(error.message, "error");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return [run, busy];
}

/** Uncontrolled form: `onSubmit` receives { fieldName: value }. Resets after success when `reset` is set. */
export function Form({ onSubmit, reset, children, className = "grid" }) {
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    const ok = await onSubmit(Object.fromEntries(new FormData(form)));
    setBusy(false);
    if (ok && reset) form.reset();
  };
  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy} className={className}>
        {children}
      </fieldset>
    </form>
  );
}

export const Field = ({ label, wide, children, ...input }) => (
  <label className={wide ? "field wide" : "field"}>
    <span>{label}</span>
    {children || <input {...input} />}
  </label>
);

export const Check = ({ label, ...input }) => (
  <label className="check">
    <input type="checkbox" {...input} /> {label}
  </label>
);

/** options: strings, or [value, label] pairs. `blank` adds an empty first choice. */
export const Select = ({ options = [], blank, ...props }) => (
  <select {...props}>
    {blank !== undefined && <option value="">{blank}</option>}
    {options.map((option) => {
      const [value, label] = Array.isArray(option) ? option : [option, option];
      return (
        <option key={value} value={value}>
          {label}
        </option>
      );
    })}
  </select>
);

export const Pick = ({ label, value, onChange, ...props }) => (
  <Field label={label}>
    <Select value={value} onChange={(e) => onChange(e.target.value)} {...props} />
  </Field>
);

export function TermPick({ value, onChange, label = "Term" }) {
  const { meta } = useApp();
  return (
    <Pick
      label={label}
      value={value}
      onChange={(v) => onChange(Number(v))}
      options={meta.years.map((y) => [y.id, y.label + (y.is_current ? " (current)" : "")])}
    />
  );
}

export const useCurrentTerm = () => {
  const { meta } = useApp();
  return useState((meta.years.find((y) => y.is_current) || meta.years[0])?.id);
};

export const Page = ({ title, hint, actions, children }) => (
  <>
    <header className="page">
      <div>
        <h1>{title}</h1>
        {hint && <p className="muted">{hint}</p>}
      </div>
      {actions}
    </header>
    {children}
  </>
);

export const Card = ({ title, children }) => (
  <section className="card">
    {title && <h2>{title}</h2>}
    {children}
  </section>
);

export const Note = ({ kind = "info", children }) => <div className={`note ${kind}`}>{children}</div>;

export const Stats = ({ items }) => (
  <div className="stats">
    {items.map(([label, value, tone]) => (
      <div className={`stat ${tone || ""}`} key={label}>
        <span>{label}</span>
        <b>{value}</b>
      </div>
    ))}
  </div>
);

export function Tabs({ tabs }) {
  const names = Object.keys(tabs);
  const [active, setActive] = useState(names[0]);
  const current = names.includes(active) ? active : names[0];
  return (
    <>
      <nav className="tabs">
        {names.map((name) => (
          <button type="button" key={name} className={name === current ? "on" : ""} onClick={() => setActive(name)}>
            {name}
          </button>
        ))}
      </nav>
      {tabs[current]}
    </>
  );
}

/** columns: [header, row => cell, className?] */
export function Table({ columns, rows, rowKey = (_, i) => i, onRow, selected, empty = "Nothing to show." }) {
  if (!rows) return <p className="muted">Loading…</p>;
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {columns.map(([header, , css], i) => (
              <th key={i} className={css}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={rowKey(row, index)}
              onClick={onRow && (() => onRow(row))}
              className={`${onRow ? "click" : ""} ${selected?.(row) ? "on" : ""}`}
            >
              {columns.map(([, cell, css], i) => (
                <td key={i} className={css}>
                  {cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A table sent by the server as { columns, rows, money }. */
export function DataTable({ data, empty }) {
  const money = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <Table
      empty={empty}
      rows={data?.rows}
      columns={(data?.columns || []).map((name, i) =>
        data.money.includes(name) ? [name, (row) => money.format(row[i] || 0), "num"] : [name, (row) => row[i]],
      )}
    />
  );
}

export function Modal({ title, onClose, children }) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal card" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Grouped bars or lines without a chart library. series: [label, values[]] */
export function Chart({ labels, series, line }) {
  const max = Math.max(1, ...series.flatMap(([, values]) => values));
  const width = Math.max(720, labels.length * 60),
    height = 220,
    slot = width / Math.max(1, labels.length);
  const y = (value) => height - (value / max) * (height - 10);
  const short = new Intl.NumberFormat("en-IN", { notation: "compact" });
  return (
    <div className="scroll chart">
      <div className="legend">
        {series.map(([name], i) => (
          <span key={name}>
            <i className={`c${i}`} />
            {name}
          </span>
        ))}
        <span className="muted">max ₹{short.format(max)}</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height + 24}`} style={{ minWidth: Math.min(width, 720) }}>
        {series.map(([name, values], s) =>
          line ? (
            <polyline
              key={name}
              className={`line c${s}`}
              points={values.map((v, i) => `${slot * (i + 0.5)},${y(v)}`).join(" ")}
            />
          ) : (
            values.map((v, i) => (
              <rect
                key={name + i}
                className={`c${s}`}
                y={y(v)}
                height={height - y(v)}
                width={(slot * 0.7) / series.length}
                x={slot * (i + 0.15) + (s * slot * 0.7) / series.length}
              >
                <title>{`${labels[i]} - ${name}: ₹${v.toLocaleString("en-IN")}`}</title>
              </rect>
            ))
          ),
        )}
        {line &&
          series.map(([name, values], s) =>
            values.map((v, i) => (
              <circle key={name + i} className={`c${s}`} cx={slot * (i + 0.5)} cy={y(v)} r="3.5">
                <title>{`${labels[i]} - ${name}: ₹${v.toLocaleString("en-IN")}`}</title>
              </circle>
            )),
          )}
        {labels.map((label, i) => (
          <text key={label} x={slot * (i + 0.5)} y={height + 18}>
            {label}
          </text>
        ))}
      </svg>
    </div>
  );
}
