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
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SubTypeService, SubTypeWithUsage } from './subtype.service';
import { ValidationPipe } from '../../common/pipes/validation.pipe';
import {
  CreateSubTypeDto,
  ReplaceSubTypeAccessoriesDto,
  SubTypeAdminOutputDto,
  UpdateSubTypeDto,
} from './dtos/subtype-admin.dto';
import {
  SubTypeAccessoryService,
  SuggestedAccessory,
} from './subtype-accessory.service';
import { FieldDto, SubTypeWithFieldsDto } from './dtos/subtype-with-fields.dto';
import { SubType } from './entities/subtype.entity';
import { NotFoundException } from 'src/common/exceptions/custom.exception';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../auth/enums/role.enum';

const toAdminOutput = (
  subType: SubTypeWithUsage,
  accessoryCount = 0,
): SubTypeAdminOutputDto => ({
  id: subType.id,
  name: subType.name,
  code: subType.code,
  typeId: subType.typeId,
  fieldId: subType.fieldId,
  designTypeId: subType.designTypeId,
  elementCount: subType.elementCount,
  codeLocked: subType.codeLocked,
  accessoryCount,
  deletedAt: subType.deletedAt ?? null,
});

@ApiTags('SubType')
@Controller('sub-type')
export class SubTypeController {
  constructor(
    private readonly subTypeService: SubTypeService,
    private readonly accessoryService: SubTypeAccessoryService,
  ) {}

  @Get('/all')
  @Roles(Role.ADMIN, Role.DESIGN, Role.NORM)
  @ApiResponse({
    status: 200,
    description: 'The records have been successfully retrieved.',
    type: SubTypeWithFieldsDto,
    isArray: true,
  })
  @ApiResponse({
    status: 500,
    description: 'Internal server error.',
  })
  async findAll(): Promise<SubTypeWithFieldsDto[]> {
    const typesWithFields: SubType[] =
      await this.subTypeService.findAllWithFields();
    return typesWithFields.map((typeWithField) => {
      const typeWithFieldsDto = new SubTypeWithFieldsDto();
      typeWithFieldsDto.id = typeWithField.id;
      typeWithFieldsDto.name = typeWithField.name;
      typeWithFieldsDto.code = typeWithField.code;
      return typeWithFieldsDto;
    });
  }

  // Rutas literales antes de `:id`
  @Get('admin')
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Subtypes of every type, with element usage and code lock',
  })
  @ApiResponse({ status: 200, type: SubTypeAdminOutputDto, isArray: true })
  async findAdminList(
    @Query('includeDeleted') includeDeleted?: string,
  ): Promise<SubTypeAdminOutputDto[]> {
    const [subTypes, accessories] = await Promise.all([
      this.subTypeService.findAdminList(includeDeleted === 'true'),
      this.accessoryService.countBySubType(),
    ]);
    return subTypes.map((subType) =>
      toAdminOutput(subType, accessories.get(subType.id) ?? 0),
    );
  }

  @Get(':id/accessories')
  @Roles(Role.ADMIN, Role.DESIGN, Role.NORM)
  @ApiOperation({
    summary:
      'Accesorios sugeridos del subtipo, con la forma que guarda la norma',
  })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 404, description: 'El subtipo no existe' })
  findAccessories(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuggestedAccessory[]> {
    return this.accessoryService.findBySubType(id);
  }

  @Put(':id/accessories')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Reemplaza los accesorios sugeridos del subtipo' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 400, description: 'Accesorios con problemas' })
  @ApiResponse({
    status: 404,
    description: 'El subtipo no existe o está borrado',
  })
  replaceAccessories(
    @Param('id', ParseIntPipe) id: number,
    @Body(ValidationPipe) dto: ReplaceSubTypeAccessoriesDto,
  ): Promise<SuggestedAccessory[]> {
    return this.accessoryService.replace(id, dto.accessories);
  }

  @Post()
  @Roles(Role.ADMIN)
  @ApiResponse({ status: 201, type: SubTypeAdminOutputDto })
  @ApiResponse({ status: 409, description: 'Name or code already in use' })
  async create(
    @Body(ValidationPipe) dto: CreateSubTypeDto,
  ): Promise<SubTypeAdminOutputDto> {
    const subType = await this.subTypeService.create(dto);
    return toAdminOutput({ ...subType, elementCount: 0, codeLocked: false });
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  @ApiResponse({ status: 200, type: SubType })
  @ApiResponse({
    status: 409,
    description: 'Code or field locked by elements, or name/code in use',
  })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body(ValidationPipe) dto: UpdateSubTypeDto,
  ): Promise<SubType> {
    return this.subTypeService.update(id, dto);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: 204, description: 'Soft-deleted' })
  async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.subTypeService.remove(id);
  }

  @Post(':id/restore')
  @Roles(Role.ADMIN)
  @ApiResponse({ status: 201, type: SubType })
  @ApiResponse({
    status: 409,
    description: 'Its type is deleted or its name is in use',
  })
  async restore(@Param('id', ParseIntPipe) id: number): Promise<SubType> {
    return this.subTypeService.restore(id);
  }

  @Get('/:id')
  @Roles(Role.ADMIN, Role.DESIGN, Role.NORM)
  @ApiResponse({
    status: 200,
    description: 'The record has been successfully retrieved.',
    type: SubType,
  })
  @ApiResponse({
    status: 404,
    description: 'The record was not found.',
  })
  @ApiResponse({
    status: 500,
    description: 'Internal server error.',
  })
  async findById(@Param('id') id: number): Promise<SubTypeWithFieldsDto> {
    const subType = await this.subTypeService.findById(id);
    if (!subType) {
      throw new NotFoundException(`SubType with ID ${id} not found`);
    }

    const typeWithFieldsDto = new SubTypeWithFieldsDto();
    typeWithFieldsDto.id = subType.id;
    typeWithFieldsDto.name = subType.name;
    typeWithFieldsDto.code = subType.code;
    const fieldDto = new FieldDto();
    fieldDto.id = subType.field.id;
    fieldDto.base = JSON.parse(subType.field.base);
    typeWithFieldsDto.field = fieldDto;

    return typeWithFieldsDto;
  }

  @Get('/:typeId/type')
  @Roles(Role.ADMIN, Role.DESIGN, Role.NORM)
  @ApiResponse({
    status: 200,
    description: 'The records have been successfully retrieved.',
    type: SubTypeWithFieldsDto,
    isArray: true,
  })
  @ApiResponse({
    status: 500,
    description: 'Internal server error.',
  })
  async findAllWithFields(
    @Param('typeId') typeId: number,
  ): Promise<SubTypeWithFieldsDto[]> {
    const typesWithFields: SubType[] =
      await this.subTypeService.findAllWithFieldsByType(typeId);

    return typesWithFields.map((typeWithField) => {
      const typeWithFieldsDto = new SubTypeWithFieldsDto();
      typeWithFieldsDto.id = typeWithField.id;
      typeWithFieldsDto.name = typeWithField.name;
      typeWithFieldsDto.code = typeWithField.code;
      const fieldDto = new FieldDto();
      fieldDto.id = typeWithField.field.id;
      fieldDto.base = JSON.parse(typeWithField.field.base);
      typeWithFieldsDto.field = fieldDto;
      return typeWithFieldsDto;
    });
  }
}
