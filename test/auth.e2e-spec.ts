import { Role } from 'src/auth/enums/role.enum';
import { User } from 'src/users/entities/user.entity';
import { CLAVE, Entorno } from './helpers';

let e: Entorno;
beforeAll(async () => (e = await Entorno.crear()));
beforeEach(() => e.limpiar());
afterAll(() => e?.app.close());

describe('sesión obligatoria', () => {
  const recursos = [
    'users',
    'accounts',
    'bank',
    'card',
    'transaction',
    'taskt',
    'budget',
    'metas',
    'presupuesto',
    'task-type',
  ];
  const rutas: ['get' | 'post' | 'patch' | 'delete', string][] = [
    ...recursos.flatMap(
      (r): ['get' | 'post' | 'patch' | 'delete', string][] => [
        ['get', `/${r}`],
        ['post', `/${r}`],
        ['get', `/${r}/1`],
        ['patch', `/${r}/1`],
        ['delete', `/${r}/1`],
      ],
    ),
    ['get', '/auth/profile'],
    ['get', '/bank/rates'],
    ['patch', '/taskt/1/completed'],
    ['post', '/tasa-cambio'],
    ['patch', '/tasa-cambio/1'],
    ['delete', '/tasa-cambio/1'],
    ['post', '/pago/create-checkout'],
  ];
  it.each(rutas)('%s %s responde 401 sin token', async (metodo, ruta) => {
    await e.pedir(metodo, ruta).expect(401);
  });

  it('deja leer las tasas de cambio sin token', async () => {
    await e.pedir('get', '/tasa-cambio').expect(200);
  });
});

describe('sesión contrastada con la base', () => {
  it('rechaza el token de un usuario borrado', async () => {
    const u = await e.usuario();
    await e.pedir('get', '/accounts', u).expect(200);
    await e.db.getRepository(User).softDelete(u.id);
    await e.pedir('get', '/accounts', u).expect(401);
  });

  it('usa el rol actual y no el del token', async () => {
    const a = await e.usuario(Role.ADMIN);
    await e.pedir('get', '/auth/profile2', a).expect(200);
    await e.db.getRepository(User).update(a.id, { role: Role.USER });
    await e.pedir('get', '/auth/profile2', a).expect(403);
  });
});

describe('registro', () => {
  it('acepta el campo rol pero crea siempre un usuario normal', async () => {
    for (const rol of ['admin', 'user']) {
      const email = `${rol}@example.test`;
      await e
        .pedir('post', '/auth/register', undefined, {
          name: 'x',
          email,
          password: CLAVE,
          rol,
        })
        .expect(201);
      const u = await e.db.getRepository(User).findOneByOrFail({ email });
      expect(u.role).toBe(Role.USER);
    }
    await e
      .pedir('post', '/auth/login', undefined, {
        email: 'user@example.test',
        password: CLAVE,
      })
      .set('X-Forwarded-For', '10.0.0.1')
      .expect(200);
  });
});

describe('login', () => {
  const login = (ip: string, email: string, password: unknown) =>
    e
      .pedir('post', '/auth/login', undefined, { email, password })
      .set('X-Forwarded-For', ip);

  it('no revela si el email existe', async () => {
    const u = await e.usuario();
    const a = await login('10.0.0.2', 'nadie@example.test', CLAVE).expect(401);
    const b = await login('10.0.0.2', u.email, 'otra-clave').expect(401);
    expect(a.body).toEqual(b.body);
  });

  it('responde 400 si la clave no es texto', async () => {
    await login('10.0.0.3', 'nadie@example.test', 123456).expect(400);
  });

  it('bloquea el sexto intento por minuto de una IP, no el de otras', async () => {
    const u = await e.usuario();
    for (let i = 0; i < 5; i++) {
      await login('10.0.0.4', u.email, 'otra-clave').expect(401);
    }
    await login('10.0.0.4', u.email, CLAVE).expect(429);
    await login('10.0.0.5', u.email, CLAVE).expect(200);
  });
});

describe('CORS', () => {
  it('solo autoriza los orígenes configurados', async () => {
    const propio = await e
      .pedir('get', '/tasa-cambio')
      .set('Origin', 'https://web.example.test');
    expect(propio.headers['access-control-allow-origin']).toBe(
      'https://web.example.test',
    );
    const ajeno = await e
      .pedir('get', '/tasa-cambio')
      .set('Origin', 'https://otro.example.test');
    expect(ajeno.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('logs', () => {
  it('no escribe datos de usuarios en la consola', async () => {
    const espia = jest.spyOn(console, 'log').mockImplementation(() => {});
    const u = await e.usuario();
    const { account } = await e.tarjeta(u);
    await e.pedir('get', '/accounts', u).expect(200);
    await e
      .pedir('post', '/card', u, {
        number: '4111111111111111',
        account: account.id,
      })
      .expect(201);
    expect(espia).not.toHaveBeenCalled();
    espia.mockRestore();
  });
});
