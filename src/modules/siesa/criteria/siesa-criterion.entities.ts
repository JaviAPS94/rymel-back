import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Type } from '../../type/entities/type.entity';

/** De dónde sale el mayor de un plan de criterios (D8). */
export enum CriterionSource {
  FIXED = 'FIXED',
  ELEMENT_FIELD = 'ELEMENT_FIELD',
  SUBTYPE_CODE = 'SUBTYPE_CODE',
}

/** Plan de criterios de Siesa de un tipo (guía 6.3, catálogo 9.4). */
@Entity('siesa_criterion_plan')
export class SiesaCriterionPlan {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'type_id' })
  typeId: number;

  @ManyToOne(() => Type)
  @JoinColumn({ name: 'type_id' })
  type?: Type;

  /** Código del plan, siempre texto con sus ceros (`01`, `011`). */
  @Column('nvarchar', { length: 3 })
  plan: string;

  @Column('nvarchar', { length: 100 })
  description: string;

  @Column('int')
  position: number;

  @Column('nvarchar', { length: 20 })
  source: CriterionSource;

  @Column('nvarchar', { name: 'fixed_major', length: 4, nullable: true })
  fixedMajor: string | null;

  /** Clave del campo del elemento (`phases`, `primaryVoltage`, …). */
  @Column('nvarchar', { name: 'field_key', length: 50, nullable: true })
  fieldKey: string | null;

  /**
   * El valor del campo (o del código del subtipo) se envía tal cual como
   * mayor, sin equivalencias: para valores dinámicos como el voltaje.
   */
  @Column({ name: 'direct_value', type: 'bit', default: false })
  directValue: boolean;

  @OneToMany(
    () => SiesaCriterionEquivalence,
    (equivalence) => equivalence.criterionPlan,
  )
  equivalences?: SiesaCriterionEquivalence[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}

/** Valor del elemento (o código del subtipo) → mayor que se envía a Siesa. */
@Entity('siesa_criterion_equivalence')
export class SiesaCriterionEquivalence {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'plan_id' })
  planId: number;

  @ManyToOne(() => SiesaCriterionPlan, (plan) => plan.equivalences, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'plan_id' })
  criterionPlan?: SiesaCriterionPlan;

  @Column('nvarchar', { name: 'source_value', length: 60 })
  sourceValue: string;

  @Column('nvarchar', { length: 4 })
  major: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
