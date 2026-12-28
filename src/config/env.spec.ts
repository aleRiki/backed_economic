import { corsOrigins, requireJwtSecret, trustProxyHops } from './env';

describe('requireJwtSecret', () => {
  it.each([undefined, '', '   '])('impide arrancar con %j', (valor) => {
    expect(() => requireJwtSecret(valor)).toThrow('JWT_SECRET');
  });
  it('devuelve el secreto', () => {
    expect(requireJwtSecret('abc')).toBe('abc');
  });
});

describe('corsOrigins', () => {
  it('separa por comas y descarta vacíos', () => {
    expect(corsOrigins(' https://a.test , ,https://b.test')).toEqual([
      'https://a.test',
      'https://b.test',
    ]);
  });
  it.each([undefined, '', ' , '])('nunca abre a todos con %j', (valor) => {
    expect(corsOrigins(valor)).toEqual([
      'https://economic-two.vercel.app',
      'http://localhost:3000',
    ]);
  });
});

describe('trustProxyHops', () => {
  it('no confía en ningún proxy por defecto', () => {
    expect(trustProxyHops(undefined)).toBe(0);
    expect(trustProxyHops('2')).toBe(2);
  });
  it.each(['-1', '1.5', 'true'])('rechaza %j', (valor) => {
    expect(() => trustProxyHops(valor)).toThrow('TRUST_PROXY_HOPS');
  });
});
