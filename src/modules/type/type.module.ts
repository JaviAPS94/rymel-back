import { Module } from '@nestjs/common';
import { TypeService } from './type.service';
import { TypeController } from './type.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Type } from './entities/type.entity';
import { SubType } from '../subtype/entities/subtype.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Type, SubType])],
  providers: [TypeService],
  controllers: [TypeController],
})
export class TypeModule {}
