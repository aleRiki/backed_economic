import { Card } from 'src/card/entities/card.entity';
import { recortarTarjetas } from 'src/scripts/recortar-tarjetas';
import { Entorno, Sesion } from './helpers';

const COMPLETO = '5555555555554444';

let e: Entorno;
let ana: Sesion;
let cuenta: number;
beforeAll(async () => (e = await Entorno.crear()));
beforeEach(async () => {
  await e.limpiar();
  ana = await e.usuario();
  cuenta = (await e.tarjeta(ana)).account.id;
});
afterAll(() => e?.app.close());

/** Lo que hay de verdad en la base, sin pasar por la entidad. */
const enBase = async (id: number) =>
  (
    await e.db.query<{ number: string; marca: string | null }[]>(
      'SELECT number, marca FROM card WHERE id = $1',
      [id],
    )
  )[0];
const alta = (cuerpo: object) =>
  e.pedir('post', '/card', ana, { account: cuenta, ...cuerpo });

describe('de una tarjeta solo se guardan la marca y las cuatro últimas cifras', () => {
  it.each([COMPLETO, '5555 5555 5555 4444', '5555-5555-5555-4444'])(
    'al crearla con «%s»',
    async (number) => {
      const { body } = await alta({ number }).expect(201);
      const { id } = body as Card;
      expect(body).toMatchObject({ number: '4444', marca: 'mastercard' });
      expect(await enBase(id)).toEqual({ number: '4444', marca: 'mastercard' });
    },
  );

  it('acepta solo las cuatro últimas con la marca, como hace la web', async () => {
    const { body } = await alta({ number: '1234', marca: 'visa' }).expect(201);
    expect(body).toMatchObject({ number: '1234', marca: 'visa' });
    const sin = await alta({ number: '1234' }).expect(201);
    expect(sin.body).toMatchObject({ number: '1234', marca: null });
  });

  it('con el número completo manda la marca que indica el número', async () => {
    const { body } = await alta({ number: COMPLETO, marca: 'visa' }).expect(
      201,
    );
    expect((body as Card).marca).toBe('mastercard');
  });

  it('rechaza lo que no es una tarjeta', async () => {
    for (const number of ['', '123', 'Z', '4'.repeat(20), 4111111111111111]) {
      await alta({ number }).expect(400);
    }
    await alta({ number: '1234', marca: 'inventada' }).expect(400);
  });

  it('al editarla', async () => {
    const { id } = (await alta({ number: '1234', marca: 'visa' })).body as Card;
    const ruta = `/card/${id}`;
    await e.pedir('patch', ruta, ana, { number: COMPLETO }).expect(200);
    expect(await enBase(id)).toEqual({ number: '4444', marca: 'mastercard' });
    // Otras cifras sin marca: la anterior ya no vale.
    await e.pedir('patch', ruta, ana, { number: '9876' }).expect(200);
    expect(await enBase(id)).toEqual({ number: '9876', marca: null });
    await e.pedir('patch', ruta, ana, { number: COMPLETO }).expect(200);
    // Sin enviar el número, no cambia.
    await e.pedir('patch', ruta, ana, { account: cuenta }).expect(200);
    expect(await enBase(id)).toEqual({ number: '4444', marca: 'mastercard' });
    const lista = await e.pedir('get', '/card', ana).expect(200);
    expect((lista.body as Card[]).find((c) => c.id === id)).toMatchObject({
      number: '4444',
      marca: 'mastercard',
    });
  });
});

describe('las guardadas antes con el número completo', () => {
  const antigua = async (number = COMPLETO) => {
    const { id } = (await alta({ number: '1234' })).body as Card;
    await e.db.query('UPDATE card SET number = $1 WHERE id = $2', [number, id]);
    return id;
  };

  it('no se entregan completas aunque todavía no se hayan recortado', async () => {
    const id = await antigua();
    for (const ruta of ['/card', `/card/${id}`]) {
      const { text } = await e.pedir('get', ruta, ana).expect(200);
      expect(text).toContain('4444');
      expect(text).not.toContain(COMPLETO);
    }
  });

  it('editarlas sin tocar el número no estorba al script', async () => {
    const id = await antigua();
    await e.pedir('patch', `/card/${id}`, ana, { account: cuenta }).expect(200);
    expect((await enBase(id)).number).toBe(COMPLETO);
    await recortarTarjetas(e.db, true);
    expect((await enBase(id)).marca).toBe('mastercard');
  });

  it('el script conserva la marca guardada si no puede deducirla', async () => {
    const id = await antigua('0000000000001234');
    await e.db.query("UPDATE card SET marca = 'visa' WHERE id = $1", [id]);
    await recortarTarjetas(e.db, true);
    expect(await enBase(id)).toEqual({ number: '1234', marca: 'visa' });
  });

  it('el script las cuenta y, al aplicar, las recorta y deduce la marca', async () => {
    const id = await antigua();
    const borrada = await antigua('4111 1111 1111 1111');
    await e.pedir('delete', `/card/${borrada}`, ana).expect(200);
    expect(await recortarTarjetas(e.db, false)).toBe(2);
    expect((await enBase(id)).number).toBe(COMPLETO);
    expect(await recortarTarjetas(e.db, true)).toBe(2);
    expect(await enBase(id)).toEqual({ number: '4444', marca: 'mastercard' });
    expect(await enBase(borrada)).toEqual({ number: '1111', marca: 'visa' });
    expect(await recortarTarjetas(e.db, true)).toBe(0);
  });
});
