import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Entorno, Sesion } from './helpers';

const CLAVE = 'clave-inventada-de-mas-de-32-caracteres';
const EMPRESAS = { empresas: [{ id: 1, nombre: 'Bar Uno' }] };

/** El almacén, visto como un servidor cualquiera que se puede caer. */
describe('empresa', () => {
  let e: Entorno;
  let ana: Sesion;
  let almacen: Server;
  let recibido: { url: string; clave?: string; sesion?: unknown }[];
  let responde: { estado: number; cuerpo: string };

  beforeAll(async () => {
    e = await Entorno.crear();
    almacen = createServer((req, res) => {
      if (req.url === '/identidad/v1/sesiones') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"valida":true,"unida":true}');
        return;
      }
      recibido.push({
        url: req.url ?? '',
        clave: req.headers.authorization,
        sesion: req.headers['x-sesion'],
      });
      if (responde.estado === 0) return; // no contesta
      res.writeHead(responde.estado, { 'content-type': 'application/json' });
      res.end(responde.cuerpo);
    });
    await new Promise<void>((listo) =>
      almacen.listen(0, '127.0.0.1', () => listo()),
    );
  });
  beforeEach(async () => {
    await e.limpiar();
    ana = await e.usuario(undefined, 'sesion-de-ana');
    recibido = [];
    responde = { estado: 200, cuerpo: JSON.stringify(EMPRESAS) };
    const { port } = almacen.address() as AddressInfo;
    process.env.STARBOARD_URL = `http://127.0.0.1:${port}/`;
    process.env.STARBOARD_CLAVE = CLAVE;
    process.env.STARBOARD_ESPERA_MS = '300';
  });
  afterEach(() => {
    delete process.env.STARBOARD_URL;
    delete process.env.STARBOARD_CLAVE;
    delete process.env.STARBOARD_ESPERA_MS;
  });
  afterAll(async () => {
    almacen.closeAllConnections();
    almacen.close();
    await e?.app.close();
  });

  it('exige sesión', async () => {
    await e.pedir('get', '/empresa').expect(401);
    await e.pedir('get', '/empresa/1').expect(401);
    expect(recibido).toEqual([]);
  });

  it('pregunta por quien tiene la sesión, sin que pueda elegir a otra persona', async () => {
    const { body } = (await e.pedir('get', '/empresa?persona=999', ana)) as {
      body: unknown;
    };
    expect(body).toEqual(EMPRESAS.empresas);
    expect(recibido).toEqual([
      {
        url: '/almacen/v1/empresas',
        clave: `Bearer ${CLAVE}`,
        sesion: 'sesion-de-ana',
      },
    ]);
  });

  it('pide un mes completo, o el último si no se dice cuál', async () => {
    responde.cuerpo = '{"moneda":"UYU"}';
    const { body } = (await e
      .pedir('get', '/empresa/1?mes=2028-02', ana)
      .expect(200)) as { body: unknown };
    await e.pedir('get', '/empresa/1', ana).expect(200);
    expect(body).toEqual({ moneda: 'UYU' });
    expect(recibido.map(({ url }) => url)).toEqual([
      `/almacen/v1/empresas/1?desde=2028-02-01&hasta=2028-02-29`,
      `/almacen/v1/empresas/1`,
    ]);
  });

  it.each(['2026-13', '2026-1', '2026-11-01', 'x'])(
    'rechaza el mes %s',
    async (mes) => {
      await e.pedir('get', `/empresa/1?mes=${mes}`, ana).expect(400);
      expect(recibido).toEqual([]);
    },
  );

  it('sin permiso responde 403', async () => {
    responde.estado = 403;
    await e.pedir('get', '/empresa/1', ana).expect(403);
  });

  // Un 401 cerraría la sesión de la persona por un fallo que no es suyo.
  it.each([
    [401, '{}'],
    [404, '{}'],
    [429, '{}'],
    [500, 'detalle interno'],
    [200, '<html>'],
    [0, ''],
  ])(
    'si el almacén falla (%s) responde 503 y no cuenta por qué',
    async (estado, cuerpo) => {
      responde = { estado, cuerpo };
      for (const ruta of ['/empresa', '/empresa/1']) {
        const { body } = (await e.pedir('get', ruta, ana).expect(503)) as {
          body: unknown;
        };
        expect(JSON.stringify(body)).not.toMatch(/interno|127\.0\.0\.1|clave/);
      }
      await e.pedir('get', '/accounts', ana).expect(200);
    },
  );

  it.each(['STARBOARD_URL', 'STARBOARD_CLAVE'])(
    'sin %s la función está apagada: nadie tiene empresas',
    async (variable) => {
      delete process.env[variable];
      const { body } = (await e.pedir('get', '/empresa', ana).expect(200)) as {
        body: unknown;
      };
      expect(body).toEqual([]);
      await e.pedir('get', '/empresa/1', ana).expect(503);
      expect(recibido).toEqual([]);
    },
  );
});
