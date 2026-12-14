// Solo presenta lo que entregue la API. Las reglas (solo el banco confirma un
// pago, nada se envía sin el sí del operador) viven en el backend.
export function CobrosDeHoy() {
  return (
    <section className="page" aria-labelledby="titulo">
      <h1 id="titulo">Cobros de hoy</h1>
      <div className="empty">
        <p className="empty-title">Todavía no hay cobros hoy.</p>
        <p className="empty-text">
          Cuando el banco confirme un pago lo verás aquí con su «¡Ya cayó!».
        </p>
      </div>
    </section>
  );
}
