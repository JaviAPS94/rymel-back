import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ElementFormat } from './entities/element-format.entity';
import { ElementFormatSegment } from './entities/element-format-segment.entity';
import { Type } from '../type/entities/type.entity';
import { SubType } from '../subtype/entities/subtype.entity';
import { Element } from '../element/entities/element.entity';
import { Country } from '../country/entities/country.entity';
import { BillOfMaterials } from '../bill-of-materials/entities/bill-of-materials.entity';
import { ElementFormatService } from './services/element-format.service';
import { SapReferenceService } from './services/sap-reference.service';
import { ElementDescriptionService } from './services/element-description.service';
import {
  SapReferenceController,
  ElementFormatController,
} from './element-format.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ElementFormat,
      ElementFormatSegment,
      Type,
      SubType,
      Element,
      Country,
      BillOfMaterials,
    ]),
  ],
  controllers: [ElementFormatController, SapReferenceController],
  providers: [
    ElementFormatService,
    SapReferenceService,
    ElementDescriptionService,
  ],
  exports: [
    ElementFormatService,
    SapReferenceService,
    ElementDescriptionService,
  ],
})
export class ElementFormatModule {}
