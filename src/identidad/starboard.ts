import { Logger, ServiceUnavailableException } from '@nestjs/common';

const ESPERA_MS = 10_000;
const registro = new Logger('StarboardSilver');

const conexion = () => {
  const url = process.env.STARBOARD_URL?.trim().replace(/\/+$/, '');
  const clave = process.env.STARBOARD_CLAVE?.trim();
  return url && clave ? { url, clave } : null;
};

/** Sin sus dos variables, economic funciona solo. */
export const hayStarboard = () => conexion() !== null;

export interface Respuesta<T> {
  estado: number;
  cuerpo: T;
}

/**
 * Llama a la API de StarboardSilver. Devuelve lo que decida esa API; si no contesta
 * o falla, lanza un 503 con `aviso`. El detalle queda solo en el registro.
 */
export async function pedirStarboard<T>(
  metodo: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  ruta: string,
  aviso: string,
  {
    cuerpo,
    sesion,
    esperaMs,
  }: { cuerpo?: object; sesion?: string; esperaMs?: number } = {},
): Promise<Respuesta<T>> {
  const con = conexion();
  let motivo = 'sin configurar';
  if (con) {
    try {
      const r = await fetch(con.url + ruta, {
        method: metodo,
        headers: {
          authorization: `Bearer ${con.clave}`,
          ...(cuerpo && { 'content-type': 'application/json' }),
          ...(sesion && { 'x-sesion': sesion }),
        },
        body: cuerpo && JSON.stringify(cuerpo),
        redirect: 'error',
        signal: AbortSignal.timeout(
          Number(process.env.STARBOARD_ESPERA_MS) || esperaMs || ESPERA_MS,
        ),
      });
      if (r.status < 500)
        return { estado: r.status, cuerpo: (await r.json()) as T };
      motivo = `respondió ${r.status}`;
    } catch (error) {
      motivo = error instanceof Error ? error.name : 'error desconocido';
    }
  }
  registro.error(`${metodo} ${ruta.split('?')[0]}: ${motivo}`);
  throw new ServiceUnavailableException(aviso);
}
