import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../../../src/modules/auth/guards/roles.guard';
import { Role } from '../../../src/modules/auth/enums/role.enum';
import {
  SapReferenceController,
  ElementFormatController,
} from '../../../src/modules/element-format/element-format.controller';

describe('Roles de la referencia SAP', () => {
  const guard = new RolesGuard(new Reflector());
  const contextFor = (
    controller: new (...args: never[]) => object,
    handler: string,
    roles: Role[],
  ): ExecutionContext =>
    ({
      getHandler: () => controller.prototype[handler],
      getClass: () => controller,
      switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
    }) as unknown as ExecutionContext;

  it.each([
    'list',
    'fieldKeys',
    'elements',
    'createDraft',
    'detail',
    'preview',
    'impact',
    'updateDraft',
    'activate',
    'discard',
  ])('la administración (%s) es solo para ADMIN', (handler) => {
    expect(
      guard.canActivate(
        contextFor(ElementFormatController, handler, [Role.DESIGN, Role.NORM]),
      ),
    ).toBe(false);
    expect(
      guard.canActivate(
        contextFor(ElementFormatController, handler, [Role.ADMIN]),
      ),
    ).toBe(true);
  });

  it('la vista previa del formulario de normas es para ADMIN y NORM', () => {
    expect(
      guard.canActivate(
        contextFor(SapReferenceController, 'preview', [Role.NORM]),
      ),
    ).toBe(true);
    expect(
      guard.canActivate(
        contextFor(SapReferenceController, 'preview', [Role.DESIGN]),
      ),
    ).toBe(false);
  });
});
