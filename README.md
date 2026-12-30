# API de economic (FinanceHom)

API en NestJS con PostgreSQL. La web está en [aleRiki/economic](https://github.com/aleRiki/economic).

## Arrancar en local

1. Copia `.env.example` a `.env` y rellena los valores. `JWT_SECRET` es obligatorio.
2. `npm install`
3. `npm run start:dev`

Con `SWAGGER=true` la documentación queda en `/docs`.

## Pruebas

```bash
npm test
npm run test:e2e
```

Las e2e **vacían** la base que usan. Crea antes `economic_test` en el mismo PostgreSQL de tu `.env`, de donde salen el host y las credenciales. Las pruebas se niegan a borrar una cuyo nombre no termine en `_test`. No ejecutes dos a la vez.

## Compartir

`GET /users` devuelve solo a quienes ya comparten algo con quien pregunta. Para compartir con alguien nuevo hay que encontrarlo antes con `POST /users/buscar` `{email}`, con su correo exacto. Un `userIds` con otra persona se rechaza en cualquier ruta.

## Entrar con StarboardSilver dormido

`GET /auth/lista` responde `{lista}` y, si está activada la conexión, despierta esa API. La web espera a que diga que sí antes de enviar la entrada.

## Desplegar

1. Haz una copia de la base.
2. Configura las variables. `JWT_SECRET` tiene que ser nuevo y largo, `CORS_ORIGINS` lleva el dominio de la web y `TRUST_PROXY_HOPS` el número de proxies: si es menor que el real, el límite de intentos cuenta a todos los usuarios juntos; si es mayor, se puede saltar falseando la IP.
3. Publica la API **antes** que la web, que envía campos que la versión anterior rechaza. Al arrancar se crean las columnas nuevas.
4. Tras `npm run build`, ejecuta los scripts con las variables `POSTGRES_*` de esa base. Sin `--aplicar` solo cuentan; con él, el cambio no se puede deshacer.

```bash
node dist/scripts/cifrar-claves
node dist/scripts/recortar-tarjetas
```

`cifrar-claves` cifra las contraseñas guardadas en texto plano. `recortar-tarjetas` deja solo la marca y las cuatro últimas cifras.

5. Revisa quién tiene rol de administrador.
