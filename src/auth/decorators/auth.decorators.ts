import { Role } from '../enums/role.enum';
import { Roles } from './roles.decorator';

/** Rol mínimo de la ruta. La sesión ya la exigen los guards globales. */
export const Auth = (role: Role) => Roles(role);
