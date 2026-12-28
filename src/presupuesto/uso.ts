import { centavos } from 'src/common/centavos';
import type { Presupuesto } from './entities/presupuesto.entity';

/** Parte del presupuesto que corresponde a un porcentaje. */
export const parteDe = (p: Presupuesto, porcentaje: number) =>
  centavos((porcentaje / 100) * Number(p.presupuesto));

/** Los presupuestos anteriores a `usado` solo guardan el porcentaje. */
export const usadoDe = (p: Presupuesto) =>
  p.usado === null ? parteDe(p, p.porcentajeCumplido) : Number(p.usado);

export function registrarUso(p: Presupuesto, usado: number) {
  const total = Number(p.presupuesto);
  p.usado = centavos(usado);
  // La columna es entera: el dato exacto es `usado`.
  p.porcentajeCumplido = total > 0 ? Math.round((p.usado / total) * 100) : 0;
}
