import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import typeorm from './config/typeorm';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CountryModule } from './modules/country/country.module';
import { NormModule } from './modules/norm/norm.module';
import { ElementModule } from './modules/element/element.module';
import { TypeModule } from './modules/type/type.module';
import { SiesaModule } from './modules/siesa/siesa.module';
import { FieldModule } from './modules/field/field.module';
import { SubtypeModule } from './modules/subtype/subtype.module';
import { AccesoryModule } from './modules/accesory/accesory.module';
import { SemiFinishedModule } from './modules/semi-finished/semiFinished.module';
import { DesignModule } from './modules/design/design.module';
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from './modules/auth/guards/roles.guard';
import { UsersModule } from './modules/users/user.module';
import { AuthModule } from './modules/auth/auth.module';
import { CostModule } from './modules/costs/cost.module';
import { BillOfMaterialsModule } from './modules/bill-of-materials/bill-of-materials.module';
import { DesignCodeRulesModule } from './modules/design-code-rules/design-code-rules.module';
import { ElementFormatModule } from './modules/element-format/element-format.module';
import { PhantomItemModule } from './modules/phantom-item/phantom-item.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [typeorm],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) =>
        configService.get('typeorm'),
    }),
    CountryModule,
    NormModule,
    ElementModule,
    TypeModule,
    SiesaModule,
    FieldModule,
    SubtypeModule,
    AccesoryModule,
    SemiFinishedModule,
    DesignModule,
    UsersModule,
    AuthModule,
    CostModule,
    BillOfMaterialsModule,
    DesignCodeRulesModule,
    ElementFormatModule,
    PhantomItemModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule {}
