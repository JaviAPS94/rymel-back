import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SiesaPlansClient } from './siesa-plans.client';
import { SiesaItemRegistration } from './entities/siesa-item-registration.entity';
import { Design } from '../design/entities/design.entity';
import { SiesaGeneralService } from './siesa-general.service';
import { SiesaController } from './siesa.controller';
import { SiesaPlanService } from './siesa-plan.service';
import { SIESA_PLAN_BUILDERS } from './siesa-plan.types';
import { ParametersPlan } from './parameters.plan';

/** Integración con la API de planos Siesa (change `siesa-item-registration`). */
@Module({
  imports: [
    HttpModule,
    TypeOrmModule.forFeature([SiesaItemRegistration, Design]),
  ],
  controllers: [SiesaController],
  providers: [
    SiesaPlansClient,
    SiesaGeneralService,
    SiesaPlanService,
    ParametersPlan,
    // Los planos se agregan aquí a medida que se implementan (grupos 4 y 5).
    {
      provide: SIESA_PLAN_BUILDERS,
      useFactory: (parameters: ParametersPlan) => [parameters],
      inject: [ParametersPlan],
    },
  ],
  exports: [SiesaPlansClient, TypeOrmModule],
})
export class SiesaModule {}
