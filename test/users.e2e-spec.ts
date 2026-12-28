import * as bcrypt from 'bcrypt';
import { Role } from 'src/auth/enums/role.enum';
import { cifrarClavesEnTextoPlano } from 'src/scripts/cifrar-claves';
import { User } from 'src/users/entities/user.entity';
import { CLAVE, Entorno } from './helpers';

let e: Entorno;
beforeAll(async () => (e = await Entorno.crear()));
beforeEach(() => e.limpiar());
afterAll(() => e?.app.close());

const guardado = (id: number) =>
  e.db.getRepository(User).findOneOrFail({
    where: { id },
    select: ['id', 'name', 'email', 'role', 'password'],
  });

it('la lista solo muestra id, nombre y email', async () => {
  const u = await e.usuario();
  const { body } = await e.pedir('get', '/users', u).expect(200);
  expect(body).toEqual([{ id: u.id, email: u.email, name: 'Usuario 1' }]);
});

it('un usuario ve, edita y borra solo su perfil', async () => {
  const [a, b] = [await e.usuario(), await e.usuario()];
  await e.pedir('get', `/users/${b.id}`, a).expect(403);
  await e.pedir('patch', `/users/${b.id}`, a, { name: 'x' }).expect(403);
  await e.pedir('delete', `/users/${b.id}`, a).expect(403);
  const { body } = await e.pedir('get', `/users/${a.id}`, a).expect(200);
  expect(body).toMatchObject({ id: a.id, email: a.email, role: 'user' });
  await e.pedir('patch', `/users/${a.id}`, a, { name: 'Nuevo' }).expect(200);
  expect((await guardado(a.id)).name).toBe('Nuevo');
  await e.pedir('delete', `/users/${a.id}`, a).expect(200);
});

it('un usuario no puede cambiarse el rol, pero el resto se guarda', async () => {
  const u = await e.usuario();
  // La app móvil envía `role` al editar el perfil.
  await e
    .pedir('patch', `/users/${u.id}`, u, { name: 'Nuevo', role: 'admin' })
    .expect(200);
  await e.pedir('patch', `/users/${u.id}`, u, { rol: 'admin' }).expect(200);
  expect(await guardado(u.id)).toMatchObject({ name: 'Nuevo', role: 'user' });
});

it('un administrador gestiona a los demás', async () => {
  const [admin, u] = [await e.usuario(Role.ADMIN), await e.usuario()];
  await e
    .pedir('patch', `/users/${u.id}`, admin, { role: 'admin' })
    .expect(200);
  expect((await guardado(u.id)).role).toBe(Role.ADMIN);
  await e
    .pedir('patch', `/users/${u.id}`, admin, { role: 'inventado' })
    .expect(400);
  await e.pedir('delete', `/users/${u.id}`, admin).expect(200);
});

it('crear usuarios es cosa de administradores y no devuelve la clave', async () => {
  const [admin, u] = [await e.usuario(Role.ADMIN), await e.usuario()];
  const nuevo = {
    name: 'N',
    email: 'n@example.test',
    rol: 'user',
    password: CLAVE,
  };
  await e.pedir('post', '/users', u, nuevo).expect(403);
  const { body } = await e.pedir('post', '/users', admin, nuevo).expect(201);
  expect(body.password).toBeUndefined();
  const { password } = await guardado(body.id);
  expect(await bcrypt.compare(CLAVE, password)).toBe(true);
});

it('cifra la clave al editarla', async () => {
  const u = await e.usuario();
  const nueva = 'Otra-Clave-Larga-2';
  const { body } = await e
    .pedir('patch', `/users/${u.id}`, u, {
      password: nueva,
      passwordActual: CLAVE,
    })
    .expect(200);
  expect(JSON.stringify(body)).not.toContain(nueva);
  const { password } = await guardado(u.id);
  expect(await bcrypt.compare(nueva, password)).toBe(true);
});

it('para cambiar la propia clave hay que saber la actual', async () => {
  const [u, admin] = [await e.usuario(), await e.usuario(Role.ADMIN)];
  const antes = (await guardado(u.id)).password;
  const password = 'Otra-Clave-Larga-2';
  const cambiar = (quien: typeof u, id: number, extra: object = {}) =>
    e.pedir('patch', `/users/${id}`, quien, { password, ...extra });

  for (const extra of [
    {},
    { passwordActual: '' },
    { passwordActual: 'No-Es-Esta-1' },
    { passwordActual: 7 },
  ]) {
    await cambiar(u, u.id, { name: 'Colado', ...extra }).expect(400);
  }
  const igual = await guardado(u.id);
  expect(igual.password).toBe(antes);
  expect(igual.name).not.toBe('Colado');

  await cambiar(admin, admin.id).expect(400);
  // Con espacios alrededor vale, como al entrar.
  await cambiar(u, u.id, { passwordActual: ` ${CLAVE} ` }).expect(200);
  // Quien administra puede reponer la clave de otra persona, que no conoce.
  await cambiar(admin, u.id).expect(200);
});

it('una clave actual vacía se rechaza sin romper el servidor', async () => {
  const u = await e.usuario();
  await e
    .pedir('patch', `/users/${u.id}`, u, {
      password: 'Otra-Clave-Larga-2',
      passwordActual: null,
    })
    .expect(400);
});

it('para cambiar el propio correo hay que saber la contraseña', async () => {
  const [u, admin] = [await e.usuario(), await e.usuario(Role.ADMIN)];
  const cambiar = (quien: typeof u, cuerpo: object) =>
    e.pedir('patch', `/users/${u.id}`, quien, cuerpo);
  const email = 'nuevo@example.test';
  await cambiar(u, { email }).expect(400);
  await cambiar(u, { email, passwordActual: 'No-Es-Esta-1' }).expect(400);
  expect((await guardado(u.id)).email).toBe(u.email);
  await cambiar(u, { email, passwordActual: CLAVE }).expect(200);
  // Reenviar el mismo, o cambiar solo el nombre, no la pide.
  await cambiar(u, { email, name: 'Otro' }).expect(200);
  await cambiar(admin, { email: 'repuesto@example.test' }).expect(200);
});

it('limita los intentos de adivinar la clave actual, por persona', async () => {
  const [u, otra] = [await e.usuario(), await e.usuario()];
  const probar = (quien: typeof u, ip: string, passwordActual: string) =>
    e
      .pedir('patch', `/users/${quien.id}`, quien, {
        password: 'Otra-Clave-Larga-2',
        passwordActual,
      })
      .set('X-Forwarded-For', ip);
  for (let i = 1; i <= 5; i++) {
    await probar(u, `10.1.0.${i}`, 'No-Es-Esta-1').expect(400);
  }
  await probar(u, '10.1.0.9', CLAVE).expect(429);
  await probar(otra, '10.1.0.9', CLAVE).expect(200);
  // Lo que no comprueba la clave sigue funcionando.
  for (let i = 0; i < 7; i++) {
    await e.pedir('patch', `/users/${u.id}`, u, { name: `N${i}` }).expect(200);
  }
});

it('no deja tomar el email de otro usuario', async () => {
  const [a, b] = [await e.usuario(), await e.usuario()];
  await e
    .pedir('patch', `/users/${a.id}`, a, {
      email: b.email,
      passwordActual: CLAVE,
    })
    .expect(400);
  await e.pedir('patch', `/users/${a.id}`, a, { email: a.email }).expect(200);
});

it('el script cifra solo las claves en texto plano y solo si se aplica', async () => {
  const [a, b] = [await e.usuario(), await e.usuario()];
  const repo = e.db.getRepository(User);
  await repo.update(a.id, { password: 'En-Texto-Plano-1' });
  const antes = (await guardado(b.id)).password;

  expect(await cifrarClavesEnTextoPlano(e.db, false)).toBe(1);
  expect((await guardado(a.id)).password).toBe('En-Texto-Plano-1');

  expect(await cifrarClavesEnTextoPlano(e.db, true)).toBe(1);
  const { password } = await guardado(a.id);
  expect(await bcrypt.compare('En-Texto-Plano-1', password)).toBe(true);
  expect((await guardado(b.id)).password).toBe(antes);
  expect(await cifrarClavesEnTextoPlano(e.db, true)).toBe(0);
});
