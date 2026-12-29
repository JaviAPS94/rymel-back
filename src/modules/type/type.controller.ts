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
  Query,
} from '@nestjs/common';
import { TypeService, TypeWithUsage } from './type.service';
import { Type } from './entities/type.entity';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '../auth/enums/role.enum';
import { Roles } from '../auth/decorators/roles.decorator';
import { ValidationPipe } from '../../common/pipes/validation.pipe';
import {
  CreateTypeDto,
  TypeAdminOutputDto,
  UpdateTypeDto,
} from './dtos/type-admin.dto';

const toAdminOutput = (
  type: Type,
  subTypeCount: number,
): TypeAdminOutputDto => ({
  id: type.id,
  name: type.name,
  code: type.code,
  siesaInventoryType: type.siesaInventoryType ?? null,
  siesaInventoryUnit: type.siesaInventoryUnit ?? null,
  siesaSerialConfig: type.siesaSerialConfig ?? null,
  siesaOrderUnit: type.siesaOrderUnit ?? null,
  siesaTaxGroup: type.siesaTaxGroup ?? null,
  siesaWarehouse: type.siesaWarehouse ?? null,
  siesaSalesUnit: type.siesaSalesUnit ?? null,
  siesaDescriptionCode: type.siesaDescriptionCode ?? null,
  subTypeCount,
  deletedAt: type.deletedAt ?? null,
});

@ApiTags('Type')
@Controller('type')
export class TypeController {
  constructor(private readonly typeService: TypeService) {}

  @Get()
  @Roles(Role.ADMIN, Role.DESIGN, Role.NORM)
  @ApiResponse({
    status: 200,
    description: 'The records have been successfully retrieved.',
    type: Type,
    isArray: true,
  })
  @ApiResponse({
    status: 500,
    description: 'Internal server error.',
  })
  async findAllWithFields(): Promise<Type[]> {
    const types: Type[] = await this.typeService.findAllWithFields();
    return types;
  }

  @Get('admin')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Types with their active subtype count' })
  @ApiResponse({ status: 200, type: TypeAdminOutputDto, isArray: true })
  async findAdminList(
    @Query('includeDeleted') includeDeleted?: string,
  ): Promise<TypeAdminOutputDto[]> {
    const types = await this.typeService.findAdminList(
      includeDeleted === 'true',
    );
    return types.map((type: TypeWithUsage) =>
      toAdminOutput(type, type.subTypeCount),
    );
  }

  @Post()
  @Roles(Role.ADMIN)
  @ApiResponse({ status: 201, type: TypeAdminOutputDto })
  @ApiResponse({ status: 409, description: 'Name or code already in use' })
  async create(
    @Body(ValidationPipe) dto: CreateTypeDto,
  ): Promise<TypeAdminOutputDto> {
    return toAdminOutput(await this.typeService.create(dto), 0);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  @ApiResponse({ status: 200, type: TypeAdminOutputDto })
  @ApiResponse({ status: 409, description: 'Name or code already in use' })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body(ValidationPipe) dto: UpdateTypeDto,
  ): Promise<Type> {
    return this.typeService.update(id, dto);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: 204, description: 'Soft-deleted' })
  @ApiResponse({ status: 409, description: 'The type has active subtypes' })
  async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.typeService.remove(id);
  }

  @Post(':id/restore')
  @Roles(Role.ADMIN)
  @ApiResponse({ status: 201, type: Type })
  @ApiResponse({
    status: 409,
    description: 'Name already used by an active type',
  })
  async restore(@Param('id', ParseIntPipe) id: number): Promise<Type> {
    return this.typeService.restore(id);
  }
}
