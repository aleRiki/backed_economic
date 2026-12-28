/**
 * Deja solo las cuatro últimas cifras de las tarjetas guardadas con el número
 * completo y apunta su marca. No se puede deshacer.
 *
 *   node dist/scripts/recortar-tarjetas            solo cuenta
 *   node dist/scripts/recortar-tarjetas --aplicar  las recorta
 *
 * Usa las variables POSTGRES_* del entorno. No muestra ningún número.
 */
import { DataSource } from 'typeorm';
import { marcaDe, ultimasCuatro } from 'src/card/marca';
import { conBase } from './con-base';

export async function recortarTarjetas(
  db: DataSource,
  aplicar: boolean,
): Promise<number> {
  return db.transaction(async (tx) => {
    // También las borradas: siguen en la tabla.
    const filas = await tx.query<{ id: number; number: string }[]>(
      'SELECT id, number FROM card WHERE length(number) > 4 FOR UPDATE',
    );
    if (aplicar) {
      for (const { id, number } of filas) {
        const cifras = number.replace(/[\s-]/g, '');
        await tx.query(
          'UPDATE card SET number = $1, marca = COALESCE($2, marca) WHERE id = $3',
          [ultimasCuatro(cifras), marcaDe(cifras), id],
        );
      }
    }
    return filas.length;
  });
}

if (require.main === module) {
  void conBase(async (db, aplicar) => {
    const n = await recortarTarjetas(db, aplicar);
    return aplicar
      ? `Tarjetas recortadas: ${n}`
      : `Tarjetas con el número completo: ${n}. Usa --aplicar para recortarlas.`;
  });
}
