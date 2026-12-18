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
  Put,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/decorators/roles.decorator';
import { Role } from '../../auth/enums/role.enum';
import { ValidationPipe } from '../../../common/pipes/validation.pipe';
import { SiesaCriteriaService } from './siesa-criteria.service';
import {
  CreateCriterionPlanDto,
  CreateEquivalenceDto,
  ReorderCriterionPlansDto,
  UpdateCriterionPlanDto,
  UpdateEquivalenceDto,
} from './siesa-criteria.dto';

/** Catálogo de criterios de Siesa por tipo. Solo ADMIN (spec `siesa-criteria-catalog`). */
@ApiTags('SiesaCriteria')
@Controller('type/:typeId/siesa-criteria')
@Roles(Role.ADMIN)
export class SiesaCriteriaController {
  constructor(private readonly criteria: SiesaCriteriaService) {}

  @Get()
  @ApiOperation({
    summary: 'Planes de criterios del tipo con sus equivalencias',
  })
  list(@Param('typeId', ParseIntPipe) typeId: number) {
    return this.criteria.list(typeId);
  }

  @Get('fields')
  @ApiOperation({
    summary: 'Campos de los elementos del tipo, para el origen de un plan',
  })
  fields(@Param('typeId', ParseIntPipe) typeId: number) {
    return this.criteria.fieldsOf(typeId);
  }

  @Post()
  @ApiResponse({ status: 409, description: 'El plan ya está en el tipo' })
  createPlan(
    @Param('typeId', ParseIntPipe) typeId: number,
    @Body(ValidationPipe) dto: CreateCriterionPlanDto,
  ) {
    return this.criteria.createPlan(typeId, dto);
  }

  @Put('order')
  reorder(
    @Param('typeId', ParseIntPipe) typeId: number,
    @Body(ValidationPipe) dto: ReorderCriterionPlansDto,
  ) {
    return this.criteria.reorder(typeId, dto.planIds);
  }

  @Patch(':planId')
  updatePlan(
    @Param('typeId', ParseIntPipe) typeId: number,
    @Param('planId', ParseIntPipe) planId: number,
    @Body(ValidationPipe) dto: UpdateCriterionPlanDto,
  ) {
    return this.criteria.updatePlan(typeId, planId, dto);
  }

  @Delete(':planId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removePlan(
    @Param('typeId', ParseIntPipe) typeId: number,
    @Param('planId', ParseIntPipe) planId: number,
  ) {
    return this.criteria.removePlan(typeId, planId);
  }

  @Get(':planId/values-in-use')
  @ApiOperation({
    summary: 'Valores de los elementos del tipo para el plan y su equivalencia',
  })
  valuesInUse(
    @Param('typeId', ParseIntPipe) typeId: number,
    @Param('planId', ParseIntPipe) planId: number,
  ) {
    return this.criteria.valuesInUse(typeId, planId);
  }

  @Post(':planId/equivalences')
  @ApiResponse({ status: 409, description: 'El valor ya tiene equivalencia' })
  createEquivalence(
    @Param('typeId', ParseIntPipe) typeId: number,
    @Param('planId', ParseIntPipe) planId: number,
    @Body(ValidationPipe) dto: CreateEquivalenceDto,
  ) {
    return this.criteria.createEquivalence(typeId, planId, dto);
  }

  @Patch(':planId/equivalences/:equivalenceId')
  updateEquivalence(
    @Param('typeId', ParseIntPipe) typeId: number,
    @Param('planId', ParseIntPipe) planId: number,
    @Param('equivalenceId', ParseIntPipe) equivalenceId: number,
    @Body(ValidationPipe) dto: UpdateEquivalenceDto,
  ) {
    return this.criteria.updateEquivalence(typeId, planId, equivalenceId, dto);
  }

  @Delete(':planId/equivalences/:equivalenceId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeEquivalence(
    @Param('typeId', ParseIntPipe) typeId: number,
    @Param('planId', ParseIntPipe) planId: number,
    @Param('equivalenceId', ParseIntPipe) equivalenceId: number,
  ) {
    return this.criteria.removeEquivalence(typeId, planId, equivalenceId);
  }
}
