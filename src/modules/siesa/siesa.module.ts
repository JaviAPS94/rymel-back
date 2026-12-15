import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SiesaPlansClient } from './siesa-plans.client';
import { SiesaItemRegistration } from './entities/siesa-item-registration.entity';

/** Integración con la API de planos Siesa (change `siesa-item-registration`). */
@Module({
  imports: [HttpModule, TypeOrmModule.forFeature([SiesaItemRegistration])],
  providers: [SiesaPlansClient],
  exports: [SiesaPlansClient, TypeOrmModule],
})
export class SiesaModule {}
