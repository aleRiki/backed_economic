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

/** Máquinas de casa o de la red interna, sin salir a internet. */
const INTERNA =
  /^(localhost|127\.0\.0\.1|\[::1\]|host\.docker\.internal|[^.]+)$/;

/**
 * La conexión con StarboardSilver va entera o no va: a medias se apagaría sin avisar y
 * volverían a valer claves antiguas. Por ella viajan contraseñas: en internet, cifrada.
 */
export function revisarStarboard(
  url: string | undefined,
  clave: string | undefined,
): void {
  const [direccion, secreto] = [url?.trim(), clave?.trim()];
  if (!direccion && !secreto) return;
  if (!direccion || !secreto)
    throw new Error('STARBOARD_URL y STARBOARD_CLAVE van juntas: falta una.');
  if (secreto.length < 32)
    throw new Error('STARBOARD_CLAVE debe tener 32 caracteres o más.');
  const { protocol, hostname } = URL.canParse(direccion)
    ? new URL(direccion)
    : { protocol: '', hostname: '' };
  if (
    protocol !== 'https:' &&
    !(protocol === 'http:' && INTERNA.test(hostname))
  )
    throw new Error('STARBOARD_URL debe empezar por https://.');
}
