import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { IdentidadService } from 'src/identidad/identidad.service';
import { User } from 'src/users/entities/user.entity';
import { CLAVE, Entorno, Sesion } from './helpers';

const SERVICIO = 'clave-inventada-de-mas-de-32-caracteres';
type Cuerpo = Record<string, unknown>;

/** economic con la identidad común de StarboardSilver, que se puede caer. */
describe('identidad común', () => {
  let e: Entorno;
  let prueba = 0;
  let ana: Sesion;
  let comun: Server;
  let recibido: { ruta: string; clave?: string; cuerpo: Cuerpo }[];
  let responde: Record<string, [number, unknown]>;

  const entrar = (email: string, password = CLAVE) =>
    e
      .pedir('post', '/auth/login', undefined, { email, password })
      .set('X-Forwarded-For', `10.1.0.${prueba}`);
  /** Entra y devuelve la sesión que dio la identidad. */
  const conSesion = async (sesion = 'sesion-1'): Promise<Sesion> => {
    responde['POST entradas'] = [200, { usuario: ana.id, sesion }];
    const { body } = (await entrar(ana.email).expect(200)) as {
      body: { token: string };
    };
    return { ...ana, token: body.token };
  };
  const rutas = () => recibido.map(({ ruta }) => ruta);
  const unir = (sesion: Sesion, cambios: Cuerpo = {}) =>
    e.pedir('post', '/auth/union', sesion, {
      clave: CLAVE,
      correo: 'ana@negocio.test',
      claveStarboard: 'otra-clave',
      ...cambios,
    });

  beforeAll(async () => {
    e = await Entorno.crear();
    comun = createServer((req, res) => {
      let texto = '';
      req.on('data', (parte: Buffer) => (texto += parte.toString()));
      req.on('end', () => {
        const ruta = `${req.method} ${req.url?.replace('/identidad/v1/', '')}`;
        recibido.push({
          ruta,
          clave: req.headers.authorization,
          cuerpo: JSON.parse(texto || '{}') as Cuerpo,
        });
        const [estado, cuerpo] = responde[ruta] ?? [404, {}];
        if (estado === 0) return; // no contesta
        res.writeHead(estado, { 'content-type': 'application/json' });
        res.end(JSON.stringify(cuerpo));
      });
    });
    await new Promise<void>((listo) =>
      comun.listen(0, '127.0.0.1', () => listo()),
    );
  });
  beforeEach(async () => {
    await e.limpiar();
    e.app.get(IdentidadService).olvidar();
    // Los intentos se cuentan por IP y por persona: cada prueba estrena las dos.
    await e.db.query(
      `select setval(pg_get_serial_sequence('"user"', 'id'), $1)`,
      [++prueba],
    );
    ana = await e.usuario();
    recibido = [];
    responde = {
      'POST sesiones': [200, { valida: true, unida: false }],
      'POST personas': [201, { usuario: ana.id, sesion: 'sesion-nueva' }],
    };
    const { port } = comun.address() as AddressInfo;
    process.env.STARBOARD_URL = `http://127.0.0.1:${port}/`;
    process.env.STARBOARD_CLAVE = SERVICIO;
    process.env.STARBOARD_ESPERA_MS = '300';
  });
  afterEach(() => {
    delete process.env.STARBOARD_URL;
    delete process.env.STARBOARD_CLAVE;
    delete process.env.STARBOARD_ESPERA_MS;
  });
  afterAll(async () => {
    comun.closeAllConnections();
    comun.close();
    await e?.app.close();
  });

  describe('antes de entrar', () => {
    const lista = async () => {
      const r = await e.pedir('get', '/auth/lista').expect(200);
      return r.body as unknown;
    };

    it('despierta a StarboardSilver y dice cuándo contesta', async () => {
      responde['GET /health'] = [0, {}];
      expect(await lista()).toEqual({ lista: false });
      responde['GET /health'] = [503, {}];
      expect(await lista()).toEqual({ lista: false });
      responde['GET /health'] = [200, { status: 'ok' }];
      expect(await lista()).toEqual({ lista: true });
    });

    it('muchas visitas a la vez son una sola llamada, y si contestó no repite', async () => {
      responde['GET /health'] = [200, { status: 'ok' }];
      await Promise.all([lista(), lista(), lista()]);
      await lista();
      expect(rutas()).toEqual(['GET /health']);
    });

    it('apagada, siempre está lista y no llama a nadie', async () => {
      delete process.env.STARBOARD_URL;
      delete process.env.STARBOARD_CLAVE;
      expect(await lista()).toEqual({ lista: true });
      expect(rutas()).toEqual([]);
    });
  });

  describe('al entrar', () => {
    it('la primera vez comprueba aquí la clave y registra a la persona', async () => {
      const { body } = (await entrar(ana.email).expect(200)) as {
        body: { token: string };
      };
      expect(rutas()).toEqual(['POST entradas', 'POST personas']);
      expect(recibido[1]).toMatchObject({
        clave: `Bearer ${SERVICIO}`,
        cuerpo: { usuario: ana.id, correo: ana.email },
      });
      expect(recibido[1].cuerpo.clave).toMatch(/^\$2b\$/);
      await e
        .pedir('get', '/accounts', { ...ana, token: body.token })
        .expect(200);
    });

    it('después manda la identidad, aunque la clave de aquí sea otra', async () => {
      responde['POST entradas'] = [
        200,
        { usuario: ana.id, sesion: 's', unida: true },
      ];
      // Tal cual: StarboardSilver no recorta las suyas.
      await entrar('ana@negocio.test', ' otra-clave ').expect(200);
      expect(recibido).toMatchObject([
        { ruta: 'POST entradas', cuerpo: { clave: ' otra-clave ' } },
      ]);
    });

    it('sin unir manda la clave de aquí: la que cambió con la identidad apagada no vale', async () => {
      responde['POST entradas'] = [
        200,
        { usuario: ana.id, sesion: 's', unida: false },
      ];
      await entrar(ana.email, 'la-anterior').expect(401);
      expect(rutas()).toEqual(['POST entradas']);
      // La nueva, que la identidad aún no conoce, la pone al día.
      responde['POST entradas'] = [401, {}];
      await entrar(ana.email).expect(200);
      expect(rutas()).toContain('POST personas');
    });

    it('si la identidad la confunde con otra cuenta, entra en la suya', async () => {
      const otra = await e.usuario();
      responde['POST entradas'] = [
        200,
        { usuario: otra.id, sesion: 's', unida: false },
      ];
      const { body } = (await entrar(ana.email).expect(200)) as {
        body: { token: string };
      };
      expect(recibido.at(-1)).toMatchObject({
        ruta: 'POST personas',
        cuerpo: { usuario: ana.id },
      });
      const { body: perfil } = (await e.pedir('get', '/auth/profile', {
        ...ana,
        token: body.token,
      })) as { body: unknown };
      expect(perfil).toMatchObject({ id: ana.id });
    });

    it('un nombre larguísimo no le impide entrar', async () => {
      await e.db.getRepository(User).update(ana.id, { name: 'a'.repeat(300) });
      await entrar(ana.email).expect(200);
      expect(recibido.at(-1)?.cuerpo.nombre).toHaveLength(200);
    });

    it('con la clave equivocada no registra a nadie', async () => {
      await entrar(ana.email, 'equivocada').expect(401);
      responde['POST entradas'] = [401, {}];
      await entrar(ana.email, 'equivocada').expect(401);
      expect(rutas()).not.toContain('POST personas');
    });

    it('una cuenta ya unida no entra con la clave antigua y se le dice cuál usar', async () => {
      responde['POST personas'] = [409, {}];
      const { body } = (await entrar(ana.email).expect(409)) as {
        body: { message: string };
      };
      expect(body.message).toMatch(/StarboardSilver/);
    });

    it.each([
      [403, 403],
      [429, 429],
      [500, 503],
      [0, 503],
    ])('si la identidad responde %s, aquí es %s', async (alli, aqui) => {
      responde['POST entradas'] = [alli, { message: 'interno' }];
      const { body } = (await entrar(ana.email).expect(aqui)) as {
        body: unknown;
      };
      expect(JSON.stringify(body)).not.toMatch(/interno|127\.0/);
      expect(rutas()).toEqual(['POST entradas']);
    });

    it('una cuenta borrada aquí no entra', async () => {
      await e.db.getRepository(User).softDelete(ana.id);
      responde['POST entradas'] = [200, { usuario: ana.id, sesion: 's' }];
      await entrar(ana.email).expect(401);
    });
  });

  describe('con la sesión abierta', () => {
    it('pregunta una sola vez aunque lleguen muchas peticiones', async () => {
      const yo = await conSesion();
      recibido = [];
      await Promise.all(
        Array.from({ length: 6 }, () =>
          e.pedir('get', '/accounts', yo).expect(200),
        ),
      );
      expect(rutas()).toEqual(['POST sesiones']);
    });

    it('si le cortan el acceso queda fuera en 5 minutos', async () => {
      const yo = await conSesion();
      await e.pedir('get', '/accounts', yo).expect(200);
      responde['POST sesiones'] = [200, { valida: false, unida: false }];
      const ahora = Date.now();
      const reloj = jest.spyOn(Date, 'now');
      try {
        reloj.mockReturnValue(ahora + 5 * 60_000);
        await e.pedir('get', '/accounts', yo).expect(401);
      } finally {
        reloj.mockRestore();
      }
    });

    it.each([0, 401, 404, 500])(
      'con la identidad caída (%s) sigue en lo personal',
      async (estado) => {
        const yo = await conSesion();
        responde['POST sesiones'] = [estado, {}];
        await e.pedir('get', '/accounts', yo).expect(200);
      },
    );

    it('un token de antes de la identidad ya no vale', async () => {
      await e.pedir('get', '/accounts', ana).expect(401);
    });

    it('la sesión común no sale en el perfil', async () => {
      const yo = await conSesion('secreta');
      const { body } = (await e.pedir('get', '/auth/profile', yo)) as {
        body: unknown;
      };
      expect(JSON.stringify(body)).not.toContain('secreta');
    });
  });

  describe('unir', () => {
    it('exige la clave de aquí antes de preguntar por la de allí', async () => {
      const yo = await conSesion();
      recibido = [];
      await unir(yo, { clave: 'equivocada' }).expect(400);
      expect(rutas()).not.toContain('POST uniones');
      await e.pedir('post', '/auth/union', undefined, {}).expect(401);
    });

    it('corta tras diez intentos', async () => {
      const yo = await conSesion();
      for (let i = 0; i < 10; i++)
        await unir(yo, { clave: 'equivocada' }).expect(400);
      await unir(yo).expect(429);
    });

    it('con las dos entrega una sesión nueva', async () => {
      const yo = await conSesion();
      responde['POST uniones'] = [200, { usuario: ana.id, sesion: 'unida' }];
      const { body } = (await unir(yo).expect(200)) as {
        body: { token: string };
      };
      expect(recibido.at(-1)?.cuerpo).toEqual({
        usuario: ana.id,
        correo: 'ana@negocio.test',
        clave: 'otra-clave',
      });
      await e
        .pedir('get', '/accounts', { ...ana, token: body.token })
        .expect(200);
      expect(recibido.at(-1)?.cuerpo).toEqual({ sesion: 'unida' });
    });

    // Un 401 cerraría la sesión de quien solo se equivocó de clave.
    it.each([
      [401, 400],
      [409, 409],
      [429, 429],
      [500, 503],
    ])('si allí responde %s, aquí es %s', async (alli, aqui) => {
      const yo = await conSesion();
      responde['POST uniones'] = [alli, { message: 'Ya está unida.' }];
      await unir(yo).expect(aqui);
    });

    it('dice si se puede unir y si ya lo está', async () => {
      const yo = await conSesion();
      const estado = async () =>
        (
          (await e.pedir('get', '/auth/union', yo).expect(200)) as {
            body: unknown;
          }
        ).body;
      expect(await estado()).toEqual({ disponible: true, unida: false });
      e.app.get(IdentidadService).olvidar();
      responde['POST sesiones'] = [200, { valida: true, unida: true }];
      expect(await estado()).toEqual({ disponible: false, unida: true });
    });
  });

  describe('cambios de la cuenta', () => {
    const NUEVA = 'Clave-Nueva-22';

    it('la clave nueva llega a la identidad, cifrada', async () => {
      const yo = await conSesion();
      responde[`PATCH personas/${ana.id}`] = [200, { ok: true }];
      await e
        .pedir('patch', `/users/${ana.id}`, yo, {
          password: NUEVA,
        })
        .expect(200);
      const { cuerpo } = recibido.at(-1)!;
      expect(cuerpo.clave).toMatch(/^\$2b\$/);
      expect(JSON.stringify(cuerpo)).not.toContain(NUEVA);
    });

    it.each([
      [409, 409],
      // Allí nunca es «no está registrada»: es la puerta cerrada o mal puesta.
      [404, 503],
      [401, 503],
      [500, 503],
    ])(
      'si la identidad no lo acepta (%s) aquí no cambia nada',
      async (alli, aqui) => {
        const yo = await conSesion();
        responde[`PATCH personas/${ana.id}`] = [alli, { message: 'No.' }];
        const clave = async () =>
          (
            await e.db.getRepository(User).findOneOrFail({
              where: { id: ana.id },
              select: ['id', 'password'],
            })
          ).password;
        const antes = await clave();
        await e
          .pedir('patch', `/users/${ana.id}`, yo, {
            password: NUEVA,
          })
          .expect(aqui);
        expect(await clave()).toBe(antes);
      },
    );

    it('borrar la cuenta la borra también de la identidad', async () => {
      const yo = await conSesion();
      responde[`DELETE personas/${ana.id}`] = [500, {}];
      await e.pedir('delete', `/users/${ana.id}`, yo).expect(503);
      expect(await e.db.getRepository(User).countBy({ id: ana.id })).toBe(1);
      responde[`DELETE personas/${ana.id}`] = [200, { ok: true }];
      await e.pedir('delete', `/users/${ana.id}`, yo).expect(200);
      expect(await e.db.getRepository(User).countBy({ id: ana.id })).toBe(0);
    });

    it('el correo y el nombre nuevos llegan a la identidad', async () => {
      const yo = await conSesion();
      responde[`PATCH personas/${ana.id}`] = [200, { ok: true }];
      await e
        .pedir('patch', `/users/${ana.id}`, yo, {
          name: 'Ana Nueva',
          email: 'nueva@prueba.test',
        })
        .expect(200);
      expect(recibido.at(-1)?.cuerpo).toEqual({
        nombre: 'Ana Nueva',
        correo: 'nueva@prueba.test',
      });
    });
  });

  it.each(['STARBOARD_URL', 'STARBOARD_CLAVE'])(
    'sin %s economic funciona como siempre',
    async (variable) => {
      delete process.env[variable];
      const { body } = (await entrar(ana.email).expect(200)) as {
        body: { token: string };
      };
      const yo = { ...ana, token: body.token };
      await e.pedir('get', '/accounts', yo).expect(200);
      await e.pedir('patch', `/users/${ana.id}`, yo, { name: 'Ana' });
      const { body: union } = (await e.pedir('get', '/auth/union', yo)) as {
        body: unknown;
      };
      expect(union).toEqual({ disponible: false, unida: false });
      await unir(yo).expect(503);
      expect(recibido).toEqual([]);
    },
  );
});
