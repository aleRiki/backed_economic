import { DataSource } from 'typeorm';

/** Ejecuta un script contra la base de las variables POSTGRES_* y muestra su resumen. */
export function conBase(
  script: (db: DataSource, aplicar: boolean) => Promise<string>,
) {
  const ejecutar = async () => {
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
      console.log(await script(db, process.argv.includes('--aplicar')));
    } finally {
      await db.destroy();
    }
  };
  return ejecutar().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
