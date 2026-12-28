import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsByteLength,
  IsEmail,
  IsNumber,
  IsStrongPassword,
  Max,
  Min,
} from 'class-validator';

/** Lo que cabe en las columnas `decimal(10,2)` de saldos y movimientos. */
export const IMPORTE_MAXIMO = 99_999_999.99;

/** Importe de dinero que se puede guardar sin redondearlo a cero ni desbordar. */
export const Importe = () =>
  applyDecorators(IsNumber(), Min(0.01), Max(IMPORTE_MAXIMO));

const texto = (cambio: (valor: string) => string) =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? cambio(value) : value,
  );

/** El mismo correo con otras mayúsculas o espacios es la misma cuenta. */
export const Correo = () =>
  applyDecorators(
    texto((v) => v.trim().toLowerCase()),
    IsEmail(),
  );

/** Se recorta como en el login, o una clave con espacios no serviría. */
export const Clave = () =>
  applyDecorators(
    texto((v) => v.trim()),
    // bcrypt ignora lo que pase de 72 bytes; una «ñ» ocupa dos.
    IsByteLength(0, 72, {
      message: 'La contraseña es demasiado larga.',
    }),
    IsStrongPassword(
      { minLength: 8, minSymbols: 0 },
      {
        message:
          'La contraseña necesita al menos 8 caracteres, con una mayúscula, una minúscula y un número.',
      },
    ),
  );
