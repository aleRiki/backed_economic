# API de economic (FinanceHom)

API en NestJS con PostgreSQL. La web está en [aleRiki/economic](https://github.com/aleRiki/economic).

## Arrancar en local

1. Copia `.env.example` a `.env` y rellena los valores. `JWT_SECRET` y `STRIPE_SECRET_KEY` son obligatorias.
2. `npm install`
3. `npm run start:dev`

Con `SWAGGER=true` la documentación queda en `/docs`.

## Reglas que conviene conocer

- Cambiar la contraseña o el correo propios exige `passwordActual`. Un administrador puede reponer los de otra persona sin ella. Hay un máximo de 5 intentos por minuto y persona.
- El avance de un presupuesto no puede bajar: el dinero ya salió de la tarjeta. Se envía `usado` (importe exacto) o `porcentajeCumplido` (entero).

## Pruebas

```bash
npm test
npm run test:e2e
```

Las e2e **vacían** la base que usan. Crea antes `economic_test` en el mismo PostgreSQL de tu `.env`, de donde salen el host y las credenciales. Las pruebas se niegan a borrar una cuyo nombre no termine en `_test`. No ejecutes dos a la vez.

## Desplegar

1. Haz una copia de la base.
2. Configura las variables. `JWT_SECRET` tiene que ser nuevo y largo, `CORS_ORIGINS` lleva el dominio de la web y `TRUST_PROXY_HOPS` el número de proxies: si es menor que el real, el límite de intentos cuenta a todos los usuarios juntos; si es mayor, se puede saltar falseando la IP.
3. Publica la API **antes** que la web y que la app móvil, que envían campos que la versión anterior rechaza (`passwordActual`, `usado`). Al arrancar se crean las columnas nuevas.
4. Tras `npm run build`, ejecuta los scripts con las variables `POSTGRES_*` de esa base. Sin `--aplicar` solo cuentan; con él, el cambio no se puede deshacer.

```bash
node dist/scripts/cifrar-claves
node dist/scripts/recortar-tarjetas
```

`cifrar-claves` cifra las contraseñas guardadas en texto plano. `recortar-tarjetas` deja solo la marca y las cuatro últimas cifras.

5. Revisa quién tiene rol de administrador.
