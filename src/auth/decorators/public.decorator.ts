import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Exime a una ruta de la sesión que exige el guard global. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
