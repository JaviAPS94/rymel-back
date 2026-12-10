import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../auth/enums/role.enum';
import { ValidationPipe } from '../../common/pipes/validation.pipe';
import { ElementFormatService } from './services/element-format.service';
import { SapReferenceService } from './services/sap-reference.service';
import {
  CreateElementFormatDraftDto,
  ElementFormatOutputDto,
  SapReferencePreviewDto,
  UpdateElementFormatDraftDto,
} from './dtos/element-format.dto';

import { ElementFormatKind } from './enums/element-format-kind.enum';

const parseKind = (kind?: string): ElementFormatKind => {
  if (!kind) return ElementFormatKind.SAP_REFERENCE;
  if (!Object.values(ElementFormatKind).includes(kind as ElementFormatKind)) {
    throw new BadRequestException(
      `kind debe ser ${Object.values(ElementFormatKind).join(' o ')}`,
    );
  }
  return kind as ElementFormatKind;
};

/** Quién activa, tal como lo deja la estrategia JWT en la petición. */
const actor = (request: Request): string => {
  const user = (request as Request & { user?: { id?: number; email?: string } })
    .user;
  return String(user?.email ?? user?.id ?? 'desconocido');
};

@ApiTags('ElementFormat')
@Controller('element-format')
@Roles(Role.ADMIN)
export class ElementFormatController {
  constructor(private readonly formats: ElementFormatService) {}

  @Get()
  @ApiOperation({
    summary: 'Versiones de la estructura de un tipo, la más nueva primero',
  })
  @ApiResponse({
    status: 200,
    type: ElementFormatOutputDto,
    isArray: true,
  })
  list(
    @Query('typeId', ParseIntPipe) typeId: number,
    @Query('kind') kind?: string,
  ) {
    return this.formats.list(typeId, parseKind(kind));
  }

  @Get('field-keys')
  @ApiOperation({
    summary: 'Claves de campo que se pueden usar en un segmento',
  })
  fieldKeys(@Query('typeId', ParseIntPipe) typeId: number) {
    return this.formats.fieldKeys(typeId);
  }

  @Get('elements')
  @ApiOperation({ summary: 'Elementos del tipo, para la vista previa' })
  elements(
    @Query('typeId', ParseIntPipe) typeId: number,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ) {
    return this.formats.elements(
      typeId,
      search,
      limit ? Number(limit) || undefined : undefined,
    );
  }

  @Post('draft')
  @ApiOperation({
    summary: 'Crea el borrador clonando la versión activa (u otra)',
  })
  @ApiResponse({ status: 201, type: ElementFormatOutputDto })
  createDraft(@Body(ValidationPipe) dto: CreateElementFormatDraftDto) {
    return this.formats.createDraft(
      dto.typeId,
      dto.fromFormatId,
      dto.kind ?? ElementFormatKind.SAP_REFERENCE,
    );
  }

  @Get(':id')
  @ApiResponse({ status: 200, type: ElementFormatOutputDto })
  detail(@Param('id', ParseIntPipe) id: number) {
    return this.formats.detail(id);
  }

  @Get(':id/preview')
  @ApiOperation({
    summary: 'Un elemento real con esta versión y con la activa',
  })
  preview(
    @Param('id', ParseIntPipe) id: number,
    @Query('elementId') elementId?: string,
  ) {
    return this.formats.preview(id, elementId ? Number(elementId) : undefined);
  }

  @Get(':id/impact')
  @ApiOperation({ summary: 'Qué cambia si se activa el borrador' })
  impact(@Param('id', ParseIntPipe) id: number) {
    return this.formats.impact(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Reemplaza segmentos y separador del borrador' })
  @ApiResponse({ status: 200, type: ElementFormatOutputDto })
  updateDraft(
    @Param('id', ParseIntPipe) id: number,
    @Body(ValidationPipe) dto: UpdateElementFormatDraftDto,
  ) {
    return this.formats.updateDraft(id, dto);
  }

  @Post(':id/activate')
  @ApiResponse({ status: 201, type: ElementFormatOutputDto })
  @ApiResponse({
    status: 409,
    description: 'Lista de problemas que impiden activar',
  })
  activate(@Param('id', ParseIntPipe) id: number, @Req() request: Request) {
    return this.formats.activate(id, actor(request));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Descarta el borrador' })
  discard(@Param('id', ParseIntPipe) id: number) {
    return this.formats.discardDraft(id);
  }
}

@ApiTags('SapReference')
@Controller('sap-reference')
export class SapReferenceController {
  constructor(private readonly sapReference: SapReferenceService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.ADMIN, Role.NORM)
  @ApiOperation({
    summary: 'Referencia SAP de un elemento con el formato activo, sin guardar',
  })
  preview(@Body(ValidationPipe) dto: SapReferencePreviewDto) {
    return this.sapReference.preview(dto);
  }
}
