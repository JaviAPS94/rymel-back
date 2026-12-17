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
import { CriteriaPlan } from './criteria.plan';
import { TechnicalDescriptionsPlan } from './technical-descriptions.plan';
import { Type } from '../type/entities/type.entity';
import { SubType } from '../subtype/entities/subtype.entity';
import { Element } from '../element/entities/element.entity';
import {
  SiesaCriterionEquivalence,
  SiesaCriterionPlan,
} from './criteria/siesa-criterion.entities';
import { SiesaCriteriaService } from './criteria/siesa-criteria.service';
import { SiesaCriteriaController } from './criteria/siesa-criteria.controller';

/** Integración con la API de planos Siesa (change `siesa-item-registration`). */
@Module({
  imports: [
    HttpModule,
    TypeOrmModule.forFeature([
      SiesaItemRegistration,
      Design,
      Type,
      SubType,
      Element,
      SiesaCriterionPlan,
      SiesaCriterionEquivalence,
    ]),
  ],
  controllers: [SiesaController, SiesaCriteriaController],
  providers: [
    SiesaPlansClient,
    SiesaGeneralService,
    SiesaPlanService,
    SiesaCriteriaService,
    ParametersPlan,
    CriteriaPlan,
    TechnicalDescriptionsPlan,
    {
      provide: SIESA_PLAN_BUILDERS,
      useFactory: (
        parameters: ParametersPlan,
        criteria: CriteriaPlan,
        technical: TechnicalDescriptionsPlan,
      ) => [parameters, criteria, technical],
      inject: [ParametersPlan, CriteriaPlan, TechnicalDescriptionsPlan],
    },
  ],
  exports: [SiesaPlansClient, TypeOrmModule],
})
export class SiesaModule {}
