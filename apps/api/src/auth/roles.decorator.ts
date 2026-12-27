import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';

export type AppRole = 'ADMIN' | 'DEALER_MANAGER' | 'SELLER' | 'CUSTOMER';

/**
 * Declares which role(s) may invoke a controller or handler. Enforced by
 * `RolesGuard` (always paired after `AuthGuard`, which loads the fresh role
 * from the database).
 */
export const Roles = (...roles: AppRole[]) => SetMetadata(ROLES_KEY, roles);
