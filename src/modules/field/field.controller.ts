import {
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
  ValidationPipe,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../auth/enums/role.enum';
import {
  ElementField,
  FieldAdminItem,
  FieldDetail,
  FieldService,
} from './field.service';
import {
  CreateFieldDto,
  FieldDetailDto,
  UpdateFieldDto,
} from './dtos/field-admin.dto';

@ApiTags('Field')
@Controller('field')
export class FieldController {
  constructor(private readonly fieldService: FieldService) {}

  @Get()
  @Roles(Role.ADMIN, Role.DESIGN, Role.NORM)
  @ApiOperation({
    summary: 'Campos del elemento definidos, sin duplicar claves',
  })
  @ApiResponse({ status: 200 })
  findAll(): Promise<ElementField[]> {
    return this.fieldService.findAll();
  }

  // Rutas literales antes de `:id`
  @Get('admin')
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary:
      'Cada conjunto de campos con su nombre, sus claves y cuántos subtipos lo usan',
  })
  @ApiResponse({ status: 200 })
  findAdminList(): Promise<FieldAdminItem[]> {
    return this.fieldService.findAdminList();
  }

  @Get('by-design-subtype/:id')
  @Roles(Role.ADMIN, Role.DESIGN)
  @ApiOperation({
    summary:
      'Campos que alcanzan a un subtipo de diseño, para ofrecer los elementKey',
  })
  @ApiResponse({ status: 200 })
  findByDesignSubType(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<ElementField[]> {
    return this.fieldService.findByDesignSubType(id);
  }

  @Get(':id')
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Un conjunto con sus campos en orden y los subtipos que lo usan',
  })
  @ApiResponse({ status: 200, type: FieldDetailDto })
  @ApiResponse({ status: 404, description: 'No existe o está borrado' })
  findOne(@Param('id', ParseIntPipe) id: number): Promise<FieldDetail> {
    return this.fieldService.findOne(id);
  }

  @Post()
  @Roles(Role.ADMIN)
  @ApiResponse({ status: 201, type: FieldDetailDto })
  @ApiResponse({ status: 400, description: 'Campos con problemas' })
  @ApiResponse({ status: 409, description: 'Nombre en uso' })
  create(@Body(ValidationPipe) dto: CreateFieldDto): Promise<FieldDetail> {
    return this.fieldService.create(dto);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  @ApiResponse({ status: 200, type: FieldDetailDto })
  @ApiResponse({ status: 400, description: 'Campos con problemas' })
  @ApiResponse({
    status: 409,
    description:
      'Nombre en uso, o se quita una clave que usa un formato activo',
  })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body(ValidationPipe) dto: UpdateFieldDto,
  ): Promise<FieldDetail> {
    return this.fieldService.update(id, dto);
  }

  @Post(':id/duplicate')
  @Roles(Role.ADMIN)
  @ApiResponse({ status: 201, type: FieldDetailDto })
  duplicate(@Param('id', ParseIntPipe) id: number): Promise<FieldDetail> {
    return this.fieldService.duplicate(id);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: 204, description: 'Borrado lógico' })
  @ApiResponse({ status: 409, description: 'Lo usa algún subtipo activo' })
  async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.fieldService.remove(id);
  }
}
