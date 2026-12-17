import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SiesaPlansClient } from './siesa-plans.client';
import { SiesaItemRegistration } from './entities/siesa-item-registration.entity';
import { Design } from '../design/entities/design.entity';
import { SiesaGeneralService } from './siesa-general.service';
import { SiesaController } from './siesa.controller';

/** Integración con la API de planos Siesa (change `siesa-item-registration`). */
@Module({
  imports: [
    HttpModule,
    TypeOrmModule.forFeature([SiesaItemRegistration, Design]),
  ],
  controllers: [SiesaController],
  providers: [SiesaPlansClient, SiesaGeneralService],
  exports: [SiesaPlansClient, TypeOrmModule],
})
export class SiesaModule {}
