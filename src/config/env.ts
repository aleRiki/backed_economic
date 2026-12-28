const ORIGENES_POR_DEFECTO = [
  'https://economic-two.vercel.app',
  'http://localhost:3000',
];

/** Sin secreto propio cualquiera podría firmar sesiones: mejor no arrancar. */
export function requireJwtSecret(valor: string | undefined): string {
  if (!valor?.trim()) {
    throw new Error('Falta la variable de entorno JWT_SECRET.');
  }
  return valor;
}

/** Orígenes de `CORS_ORIGINS`, separados por comas. */
export function corsOrigins(valor: string | undefined): string[] {
  const origenes = (valor ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return origenes.length ? origenes : ORIGENES_POR_DEFECTO;
}

/** Proxies de confianza delante de la API; de ellos depende la IP del cliente. */
export function trustProxyHops(valor: string | undefined): number {
  const saltos = Number(valor?.trim() || 0);
  if (!Number.isInteger(saltos) || saltos < 0) {
    throw new Error('TRUST_PROXY_HOPS debe ser un entero mayor o igual que 0.');
  }
  return saltos;
}
