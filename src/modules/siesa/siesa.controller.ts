import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../auth/enums/role.enum';
import { SiesaGeneralService } from './siesa-general.service';
import { SiesaPlanService } from './siesa-plan.service';

/** Quién matricula, tal como lo deja la estrategia JWT en la petición. */
const actor = (request: Request): string => {
  const user = (request as Request & { user?: { id?: number; email?: string } })
    .user;
  return String(user?.email ?? user?.id ?? 'desconocido');
};

/**
 * Matrícula del General de producto terminado en Siesa desde un diseño
 * (change `siesa-item-registration`). Solo ADMIN y DESIGN.
 */
@ApiTags('Siesa')
@Controller('design')
@Roles(Role.ADMIN, Role.DESIGN)
export class SiesaController {
  constructor(
    private readonly general: SiesaGeneralService,
    private readonly plans: SiesaPlanService,
  ) {}

  @Get(':id/siesa/general')
  @ApiOperation({
    summary:
      'Vista previa del General de cada elemento del diseño, con su estado en Siesa',
  })
  @ApiResponse({ status: 404, description: 'El diseño no existe' })
  preview(@Param('id', ParseIntPipe) id: number) {
    return this.general.preview(id);
  }

  @Post(':id/elements/:elementId/siesa/general')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Matricula el General del elemento en Siesa (guía 10.1)',
  })
  @ApiResponse({
    status: 200,
    description:
      'Intento hecho; `outcome` dice si se registró, se enlazó, se rechazó o no se sabe',
  })
  @ApiResponse({ status: 400, description: 'Faltan datos para matricular' })
  @ApiResponse({ status: 404, description: 'El elemento no es del diseño' })
  @ApiResponse({
    status: 409,
    description:
      'El ítem ya existe, está en camino o no se pudo consultar Siesa',
  })
  register(
    @Param('id', ParseIntPipe) id: number,
    @Param('elementId', ParseIntPipe) elementId: number,
    @Req() request: Request,
  ) {
    return this.general.register(id, elementId, actor(request));
  }

  @Delete(':id/elements/:elementId/siesa/general')
  @ApiOperation({
    summary:
      'Cancela en la API el General pendiente del elemento (guía v1.2, 6.7)',
  })
  @ApiResponse({
    status: 200,
    description:
      'Intento hecho; `outcome` dice si se canceló, ya se había generado o no se sabe',
  })
  @ApiResponse({
    status: 409,
    description:
      'No hay un envío pendiente, o quedan otros planos pendientes que se cancelan antes',
  })
  cancel(
    @Param('id', ParseIntPipe) id: number,
    @Param('elementId', ParseIntPipe) elementId: number,
    @Req() request: Request,
  ) {
    return this.general.cancel(id, elementId, actor(request));
  }

  @Post(':id/elements/:elementId/siesa/general/refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Actualiza el estado del último envío del elemento',
  })
  refresh(
    @Param('id', ParseIntPipe) id: number,
    @Param('elementId', ParseIntPipe) elementId: number,
  ) {
    return this.general.refresh(id, elementId);
  }

  // ------------------------------------------------ Parámetros, Criterios y
  // Descripciones técnicas (change `siesa-item-plans`). Van después de las
  // rutas del General para que `general` no caiga en `:plan`.

  @Get(':id/siesa/:plan')
  @ApiOperation({
    summary:
      'Vista previa de un plano (parametros, criterios, descripciones-tecnicas) por elemento',
  })
  @ApiResponse({ status: 400, description: 'Plano desconocido' })
  planPreview(
    @Param('id', ParseIntPipe) id: number,
    @Param('plan') plan: string,
  ) {
    return this.plans.preview(id, plan);
  }

  @Post(':id/elements/:elementId/siesa/:plan')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Matricula un plano del elemento; `resend: true` reenvía uno por verificar',
  })
  @ApiResponse({ status: 400, description: 'Faltan datos o plano desconocido' })
  @ApiResponse({
    status: 409,
    description: 'Falta el General, el plano ya se envió o está por verificar',
  })
  registerPlan(
    @Param('id', ParseIntPipe) id: number,
    @Param('elementId', ParseIntPipe) elementId: number,
    @Param('plan') plan: string,
    @Body() body: { resend?: unknown } | undefined,
    @Req() request: Request,
  ) {
    return this.plans.register(id, elementId, plan, actor(request), {
      resend: body?.resend === true,
    });
  }

  @Delete(':id/elements/:elementId/siesa/:plan')
  @ApiOperation({
    summary:
      'Cancela en la API el último envío pendiente del plano (guía v1.2, 6.7)',
  })
  @ApiResponse({ status: 400, description: 'Plano desconocido' })
  @ApiResponse({
    status: 409,
    description: 'El plano no tiene un envío pendiente',
  })
  cancelPlan(
    @Param('id', ParseIntPipe) id: number,
    @Param('elementId', ParseIntPipe) elementId: number,
    @Param('plan') plan: string,
    @Req() request: Request,
  ) {
    return this.plans.cancel(id, elementId, plan, actor(request));
  }

  @Post(':id/elements/:elementId/siesa/:plan/refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Actualiza el estado del último envío del plano' })
  refreshPlan(
    @Param('id', ParseIntPipe) id: number,
    @Param('elementId', ParseIntPipe) elementId: number,
    @Param('plan') plan: string,
  ) {
    return this.plans.refresh(id, elementId, plan);
  }
}
