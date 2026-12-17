import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../../../src/modules/auth/guards/roles.guard';
import { Role } from '../../../src/modules/auth/enums/role.enum';
import { SiesaController } from '../../../src/modules/siesa/siesa.controller';

/** Matricular crea un registro real para Siesa: solo ADMIN y DESIGN. */
describe('SiesaController: roles', () => {
  const guard = new RolesGuard(new Reflector());
  const contextFor = (handler: string, roles: Role[]): ExecutionContext =>
    ({
      getHandler: () =>
        (SiesaController.prototype as unknown as Record<string, unknown>)[
          handler
        ],
      getClass: () => SiesaController,
      switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
    }) as unknown as ExecutionContext;

  it.each([
    'preview',
    'register',
    'refresh',
    'planPreview',
    'registerPlan',
    'refreshPlan',
  ])('%s: ADMIN y DESIGN sí, NORM no', (handler) => {
    expect(guard.canActivate(contextFor(handler, [Role.ADMIN]))).toBe(true);
    expect(guard.canActivate(contextFor(handler, [Role.DESIGN]))).toBe(true);
    expect(guard.canActivate(contextFor(handler, [Role.NORM]))).toBe(false);
  });
});
