// Las palabras del giro para las pantallas (src/lib/business.ts). Con sesión de
// operadora salen de `specialty` de GET /me (o, si no es uno de los nuestros,
// del giro elegido en el alta en este navegador); sin sesión, las neutras.
import { useOptionalAuth } from "../auth/AuthProvider";
import { resolveBusinessKind, type Vocab, vocab } from "../lib/business";

export function useVocab(): Vocab {
  const state = useOptionalAuth()?.state;
  return vocab(
    state?.status === "operator"
      ? resolveBusinessKind(state.me.profile?.specialty)
      : null,
  );
}
