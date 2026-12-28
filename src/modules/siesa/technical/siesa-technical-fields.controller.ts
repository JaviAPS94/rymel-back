import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Put,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/decorators/roles.decorator';
import { Role } from '../../auth/enums/role.enum';
import { ValidationPipe } from '../../../common/pipes/validation.pipe';
import { SiesaTechnicalFieldsService } from './siesa-technical-fields.service';
import { ReplaceTechnicalFieldsDto } from './siesa-technical-fields.dto';

/**
 * Campos de la descripción técnica de Siesa por tipo. Solo ADMIN (change
 * `siesa-technical-fields`).
 */
@ApiTags('SiesaTechnicalFields')
@Controller('type/:typeId/siesa-technical-fields')
@Roles(Role.ADMIN)
export class SiesaTechnicalFieldsController {
  constructor(private readonly technical: SiesaTechnicalFieldsService) {}

  @Get()
  @ApiOperation({
    summary: 'Campos de la descripción técnica del tipo, en orden de envío',
  })
  list(@Param('typeId', ParseIntPipe) typeId: number) {
    return this.technical.list(typeId);
  }

  @Get('element-fields')
  @ApiOperation({
    summary: 'Campos de los elementos del tipo, para el origen de un campo',
  })
  elementFields(@Param('typeId', ParseIntPipe) typeId: number) {
    return this.technical.elementFieldsOf(typeId);
  }

  @Put()
  @ApiOperation({ summary: 'Reemplaza la lista completa, con su orden' })
  @ApiResponse({
    status: 400,
    description: 'Campos con problemas, con la fila de cada uno',
  })
  replace(
    @Param('typeId', ParseIntPipe) typeId: number,
    @Body(ValidationPipe) dto: ReplaceTechnicalFieldsDto,
  ) {
    return this.technical.replace(typeId, dto.fields);
  }
}
