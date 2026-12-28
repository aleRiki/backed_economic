import { User } from 'src/users/entities/user.entity';
import { Presupuesto } from 'src/presupuesto/entities/presupuesto.entity';
import { Meta } from 'src/metas/entities/meta.entity';
import { conBase } from 'src/scripts/con-base';
import { readFileSync } from 'node:fs';
import request from 'supertest';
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
    await e
      .pedir('patch', ruta, ana, { password: NUEVA, passwordActual: CLAVE })
      .expect(200);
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
    for (const mala of [
      '123456',
      'Abcdefgh',
      'abcdefg1',
      'ABCDEFG1',
      'Abcde1',
    ]) {
      const { body } = await alta('debil@example.test', mala).expect(400);
      expect(JSON.stringify(body)).toContain('8 caracteres');
    }
    await alta('fuerte@example.test', 'Abcdefg1').expect(201);
    // bcrypt ignora lo que pase de 72: aceptarlo daría una clave distinta.
    for (const mala of [
      'Aa1' + 'x'.repeat(70),
      'Aa1' + 'ñ'.repeat(35),
      'Abcdef1\ud800',
    ]) {
      await alta('larga@example.test', mala).expect(400);
    }
    await e
      .pedir('patch', `/users/${ana.id}`, ana, { password: 'abcdefgh' })
      .expect(400);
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
    await alta('vieja_ana@example.test').expect(400);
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
    // Guardar la ficha con el propio correo no las deja iguales.
    await e
      .pedir('patch', `/users/${ana.id}`, ana, {
        name: 'Ana',
        email: 'Doble@example.test',
      })
      .expect(200);
    const correos = (await repo.find()).map((u) => u.email).sort();
    expect(correos).toEqual(['Doble@example.test', 'doble@example.test']);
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
    // La columna del presupuesto es entera.
    await e
      .pedir('post', '/presupuesto', ana, { ...plan, presupuesto: 10.5 })
      .expect(400);
    await e
      .pedir('patch', `/accounts/${account.id}`, ana, { balance: -1e12 })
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

describe('la documentación', () => {
  const docs = (x: Entorno) => request(x.app.getHttpServer()).get('/docs');
  afterEach(() => delete process.env.SWAGGER);

  it('solo se publica si se pide con SWAGGER=true', async () => {
    await docs(e).expect(404);
    process.env.SWAGGER = 'true';
    const otro = await Entorno.crear();
    try {
      await docs(otro).expect(200);
    } finally {
      await otro.app.close();
    }
  });
});

describe('los scripts', () => {
  const argv = process.argv;
  afterEach(() => (process.argv = argv));

  it('solo aplican cambios con --aplicar', async () => {
    jest.spyOn(console, 'log').mockImplementation();
    const visto: boolean[] = [];
    for (const extra of [[], ['--aplica'], ['--aplicar']]) {
      process.argv = [...argv.slice(0, 2), ...extra];
      await conBase((_db, aplicar) => {
        visto.push(aplicar);
        return Promise.resolve('');
      });
    }
    expect(visto).toEqual([false, false, true]);
  });
});

describe('los dos scripts', () => {
  it.each(['cifrar-claves', 'recortar-tarjetas'])(
    '%s pasa a la función lo que pide --aplicar, sin fijarlo',
    (nombre) => {
      const texto = readFileSync(`src/scripts/${nombre}.ts`, 'utf8');
      const principal = texto.slice(texto.indexOf('require.main'));
      expect(principal).toMatch(/conBase\(async \(db, aplicar\) =>/);
      expect(principal).toMatch(/\(db, aplicar\);/);
    },
  );
});

describe('si quien creó algo se da de baja', () => {
  it('los demás miembros pueden borrarlo', async () => {
    const beto = await e.usuario();
    const { card } = await e.tarjeta(ana, [beto]);
    const comun = { name: 'P', cardId: card.id, userIds: [beto.id] };
    const p = await e
      .pedir('post', '/presupuesto', ana, {
        ...comun,
        description: 'd',
        presupuesto: 10,
      })
      .expect(201);
    const m = await e
      .pedir('post', '/metas', ana, { ...comun, type: 'ahorro', amount: 10 })
      .expect(201);
    const rutas = [
      `/presupuesto/${(p.body as Presupuesto).id}`,
      `/metas/${(m.body as Meta).id}`,
    ];
    for (const r of rutas) await e.pedir('delete', r, beto).expect(403);
    await e.pedir('delete', `/users/${ana.id}`, ana).expect(200);
    for (const r of rutas) await e.pedir('delete', r, beto).expect(200);
  });
});
