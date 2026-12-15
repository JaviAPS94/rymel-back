import {
  Controller,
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
  constructor(private readonly general: SiesaGeneralService) {}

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
}
