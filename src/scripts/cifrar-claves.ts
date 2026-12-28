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

async function main() {
  const aplicar = process.argv.includes('--aplicar');
  const db = await new DataSource({
    type: 'postgres',
    host: process.env.POSTGRES_HOST,
    port: parseInt(process.env.POSTGRES_PORT || '5432', 10),
    username: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    database: process.env.POSTGRES_DB,
    ssl:
      process.env.POSTGRES_SSL === 'true'
        ? { rejectUnauthorized: false }
        : false,
  }).initialize();
  try {
    const n = await cifrarClavesEnTextoPlano(db, aplicar);
    console.log(
      aplicar
        ? `Contraseñas cifradas: ${n}`
        : `Contraseñas en texto plano: ${n}. Usa --aplicar para cifrarlas.`,
    );
  } finally {
    await db.destroy();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
