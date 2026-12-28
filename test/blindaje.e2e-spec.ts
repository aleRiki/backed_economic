import { User } from 'src/users/entities/user.entity';
import { CLAVE, Entorno, Sesion } from './helpers';

const NUEVA = 'Otra-Clave-De-Prueba-2';

let e: Entorno;
let ana: Sesion;
beforeAll(async () => (e = await Entorno.crear()));
beforeEach(async () => {
  await e.limpiar();
  ana = await e.usuario();
});
afterAll(() => e?.app.close());

/** Cada llamada llega de otra IP, para no chocar con el límite de intentos. */
let ip = 0;
const publica = (ruta: string, cuerpo: object, desde = `10.1.0.${++ip}`) =>
  e.pedir('post', ruta).set('X-Forwarded-For', desde).send(cuerpo);
const entrar = async (email: string, password: string) =>
  (await publica('/auth/login', { email, password }).expect(200)).body as {
    token: string;
  };
const alta = (email: string, password = CLAVE) =>
  publica('/auth/register', { name: 'x', email, password });

describe('cambiar la contraseña cierra las sesiones abiertas', () => {
  it('los tokens anteriores dejan de valer y el nuevo funciona', async () => {
    const { token } = await entrar(ana.email, CLAVE);
    const otra = { ...ana, token };
    const ruta = `/users/${ana.id}`;
    await e.pedir('patch', ruta, ana, { name: 'Ana' }).expect(200);
    await e.pedir('get', '/auth/profile', otra).expect(200);
    await e.pedir('patch', ruta, ana, { password: NUEVA }).expect(200);
    await e.pedir('get', '/auth/profile', otra).expect(401);
    await e.pedir('get', '/auth/profile', ana).expect(401);
    const nueva = { ...ana, ...(await entrar(ana.email, NUEVA)) };
    const { body } = await e.pedir('get', ruta, nueva).expect(200);
    expect(body).not.toHaveProperty('sesion');
    expect(body).not.toHaveProperty('password');
  });
});

describe('registro', () => {
  it('rechaza contraseñas débiles y explica qué falta', async () => {
    for (const mala of ['123456', 'abcdefgh', 'Abcdefgh', 'Ab1']) {
      const { body } = await alta('debil@example.test', mala).expect(400);
      expect(JSON.stringify(body)).toContain('8 caracteres');
    }
    await alta('fuerte@example.test', 'Abcdefg1').expect(201);
  });

  it('limita los intentos desde la misma IP', async () => {
    const estados: number[] = [];
    for (let i = 0; i < 11; i++) {
      const r = await publica('/auth/register', {}, '10.9.9.9');
      estados.push(r.status);
    }
    expect(estados.slice(0, 10)).toEqual(Array(10).fill(400));
    expect(estados[10]).toBe(429);
  });
});

describe('el email no distingue mayúsculas ni espacios', () => {
  it('al registrarse, al entrar y al editarlo', async () => {
    await alta(' Maria@Example.test ').expect(201);
    await alta('MARIA@example.test').expect(400);
    await entrar('mARIA@example.test ', CLAVE);
    const guardado = await e.db
      .getRepository(User)
      .existsBy({ email: 'maria@example.test' });
    expect(guardado).toBe(true);
    await e
      .pedir('patch', `/users/${ana.id}`, ana, { email: 'Maria@example.test' })
      .expect(400);
  });

  it('quien se registró antes con mayúsculas sigue entrando', async () => {
    const repo = e.db.getRepository(User);
    await repo.update(ana.id, { email: 'Vieja_Ana@Example.test' });
    await entrar('Vieja_Ana@Example.test', CLAVE);
    await entrar('vieja_ana@example.test', CLAVE);
    // El guion bajo no vale como comodín.
    await publica('/auth/login', {
      email: 'viejaXana@example.test',
      password: CLAVE,
    }).expect(401);
  });

  it('con dos cuentas que solo difieren en mayúsculas, cada una entra en la suya', async () => {
    const beto = await e.usuario();
    const repo = e.db.getRepository(User);
    await repo.update(ana.id, { email: 'Doble@example.test' });
    await repo.update(beto.id, { email: 'doble@example.test' });
    for (const [email, id] of [
      ['Doble@example.test', ana.id],
      ['doble@example.test', beto.id],
    ] as const) {
      const sesion = { ...ana, ...(await entrar(email, CLAVE)) };
      const { body } = await e.pedir('get', '/auth/profile', sesion);
      expect((body as { id: number }).id).toBe(id);
    }
  });
});

describe('importes fuera de rango', () => {
  it('responden 400 y no mueven dinero', async () => {
    const { card, account } = await e.tarjeta(ana);
    const mov = (amount: number) =>
      e.pedir('post', '/transaction', ana, {
        transactionType: 'deposit',
        category: 'salary',
        description: 'x',
        amount,
        cardId: card.id,
      });
    for (const amount of [1e308, 1e10, 100_000_000, 0.001, 0]) {
      await mov(amount).expect(400);
    }
    // Cada importe cabe, pero la suma no.
    await mov(99_999_999.99).expect(400);
    expect(await e.saldo(card.id)).toBe(100);
    await mov(0.01).expect(201);
    await e
      .pedir('patch', `/accounts/${account.id}`, ana, { balance: 1e12 })
      .expect(400);
    const plan = { name: 'P', description: 'd', cardId: card.id };
    await e
      .pedir('post', '/presupuesto', ana, { ...plan, presupuesto: 1e12 })
      .expect(400);
    await e
      .pedir('post', '/metas', ana, {
        name: 'M',
        type: 'ahorro',
        amount: 1e12,
        cardId: card.id,
      })
      .expect(400);
  });
});

describe('cabeceras', () => {
  it('no anuncia la tecnología e impide incrustar o interpretar las respuestas', async () => {
    const { headers } = await e.pedir('get', '/tasa-cambio').expect(200);
    expect(headers).not.toHaveProperty('x-powered-by');
    expect(headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'strict-transport-security': expect.stringContaining(
        'max-age=',
      ) as string,
    });
  });
});
