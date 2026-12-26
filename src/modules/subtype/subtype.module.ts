import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SubType } from './entities/subtype.entity';
import { SubTypeService } from './subtype.service';
import { SubTypeController } from './subtype.controller';
import { Type } from '../type/entities/type.entity';
import { Field } from '../field/entities/field.entity';
import { Element } from '../element/entities/element.entity';
import { DesignType } from '../design/entities/design-type.entity';
import { ElementFormatModule } from '../element-format/element-format.module';
import { SubTypeAccessory } from './entities/subtype-accessory.entity';
import { SemiFinished } from '../semi-finished/entities/semiFinished.entity';
import { SubTypeAccessoryService } from './subtype-accessory.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SubType,
      Type,
      Field,
      DesignType,
      Element,
      SubTypeAccessory,
      SemiFinished,
    ]),
    ElementFormatModule,
  ],
  providers: [SubTypeService, SubTypeAccessoryService],
  controllers: [SubTypeController],
})
export class SubtypeModule {}
