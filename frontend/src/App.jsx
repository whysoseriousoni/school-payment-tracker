import { useCallback, useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { api, titleCase } from "./api";
import Account from "./pages/Account";
import Backup from "./pages/Backup";
import Billing from "./pages/billing";
import Fees from "./pages/Fees";
import Guardians from "./pages/Guardians";
import Home from "./pages/Home";
import Login from "./pages/Login";
import Promotion from "./pages/Promotion";
import Receipts from "./pages/Receipts";
import Reports from "./pages/Reports";
import Setup from "./pages/Setup";
import Students from "./pages/students";
import Summary from "./pages/Summary";
import Updates from "./pages/Updates";
import Users from "./pages/Users";
import { App as Context } from "./ui";

const MENU = {
  Main: [
    ["/", "🏠 Home", Home],
    ["/account", "👤 My account", Account],
  ],
  Students: [
    ["/students", "🧑‍🎓 Students", Students],
    ["/guardians", "👪 Guardians", Guardians],
  ],
  Billing: [
    ["/billing", "💵 Collect fees", Billing],
    ["/receipts", "🧾 Receipts", Receipts],
  ],
  Analytics: [
    ["/summary", "📊 Summary", Summary],
    ["/reports", "📑 Excel reports", Reports],
  ],
};
const ADMIN_MENU = {
  Admin: [
    ["/admin/setup", "⚙️ Terms & school", Setup],
    ["/admin/fees", "🏷️ Fee plans", Fees],
    ["/admin/promotion", "🎓 Promotion", Promotion],
    ["/admin/users", "🔑 Users", Users],
    ["/admin/backup", "💾 Backup & restore", Backup],
    ["/admin/updates", "⬆️ Updates", Updates],
  ],
};

export default function App() {
  const [auth, setAuth] = useState(null);
  const [meta, setMeta] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [open, setOpen] = useState(false);
  const [offline, setOffline] = useState(false);

  const toast = useCallback((text, kind = "success") => {
    const id = Math.random();
    setToasts((list) => [...list, { id, text, kind }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), kind === "success" ? 5000 : 9000);
  }, []);
  const loadAuth = useCallback(() => api.get("/auth/status").then(setAuth, () => setOffline(true)), []);
  const reloadMeta = useCallback(() => api.get("/meta").then(setMeta, (e) => toast(e.message, "error")), [toast]);
  useEffect(() => {
    loadAuth();
  }, [loadAuth]);
  useEffect(() => {
    if (auth?.user) reloadMeta();
  }, [auth?.user, reloadMeta]);

  const signOut = async () => {
    await api.post("/auth/logout").catch(() => {});
    setMeta(null);
    await loadAuth();
  };

  const popups = (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`note ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
  if (offline) return <p className="center">The server is not reachable. Check that it is running, then reload.</p>;
  if (!auth) return <p className="center">Loading…</p>;
  if (!auth.user)
    return (
      <Context.Provider value={{ toast }}>
        <Login auth={auth} onDone={loadAuth} />
        {popups}
      </Context.Provider>
    );
  if (!meta) return <p className="center">Loading…</p>;

  const user = { ...auth.user, isAdmin: auth.user.role === "ADMIN" };
  const menu = { ...MENU, ...(user.isAdmin ? ADMIN_MENU : {}) };
  return (
    <Context.Provider value={{ user, meta, reloadMeta, toast, signOut }}>
      <button className="menu" onClick={() => setOpen(!open)} aria-label="Menu">
        ☰
      </button>
      <aside className={open ? "open" : ""} onClick={() => setOpen(false)}>
        <div className="brand">🏫 School Fees</div>
        {Object.entries(menu).map(([group, links]) => (
          <div key={group}>
            <small>{group}</small>
            {links.map(([path, label]) => (
              <NavLink key={path} to={path} end>
                {label}
              </NavLink>
            ))}
          </div>
        ))}
        <div className="who">
          <b>{user.username}</b> · {titleCase(user.role)}
          <button onClick={signOut}>Log out</button>
        </div>
      </aside>
      <main>
        <Routes>
          {Object.values(menu)
            .flat()
            .map(([path, , Component]) => (
              <Route key={path} path={path} element={<Component />} />
            ))}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {popups}
    </Context.Provider>
  );
}
