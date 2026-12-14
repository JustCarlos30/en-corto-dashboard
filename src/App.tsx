import { CobrosDeHoy } from "./pages/CobrosDeHoy";

export function App() {
  return (
    <div className="shell">
      <header className="hdr">
        <span className="brand">En Corto</span>
      </header>
      <main className="main">
        <CobrosDeHoy />
      </main>
    </div>
  );
}
