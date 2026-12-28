import type { Role } from 'src/auth/enums/role.enum';

export interface ActiveUserInterface {
  id: number;
  name: string;
  email: string;
  role: Role;
}
