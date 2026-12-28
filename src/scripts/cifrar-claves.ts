/**
 * Cifra las contraseñas que un fallo anterior guardó en texto plano.
 *
 *   node dist/scripts/cifrar-claves            solo cuenta
 *   node dist/scripts/cifrar-claves --aplicar  las cifra
 *
 * Usa las variables POSTGRES_* del entorno. No muestra ninguna contraseña.
 */
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { conBase } from './con-base';

const HASH_BCRYPT = '^\\$2[aby]\\$[0-9]{2}\\$[./A-Za-z0-9]{53}$';

export async function cifrarClavesEnTextoPlano(
  db: DataSource,
  aplicar: boolean,
): Promise<number> {
  return db.transaction(async (tx) => {
    const filas = await tx.query<{ id: number; password: string }[]>(
      'SELECT id, password FROM "user" WHERE password !~ $1 FOR UPDATE',
      [HASH_BCRYPT],
    );
    if (aplicar) {
      for (const { id, password } of filas) {
        // El login recorta la clave antes de compararla.
        const hash = await bcrypt.hash(password.trim(), 10);
        await tx.query('UPDATE "user" SET password = $1 WHERE id = $2', [
          hash,
          id,
        ]);
      }
    }
    return filas.length;
  });
}

if (require.main === module) {
  void conBase(async (db, aplicar) => {
    const n = await cifrarClavesEnTextoPlano(db, aplicar);
    return aplicar
      ? `Contraseñas cifradas: ${n}`
      : `Contraseñas en texto plano: ${n}. Usa --aplicar para cifrarlas.`;
  });
}
