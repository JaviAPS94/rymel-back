import { Field } from '../../field/entities/field.entity';
import { Element } from '../../element/entities/element.entity';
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
import { Type } from 'src/modules/type/entities/type.entity';
import { DesignType } from 'src/modules/design/entities/design-type.entity';

@Entity()
export class SubType {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  /**
   * Único entre todos los subtipos, borrados incluidos (`UQ_sub_type_code`).
   * `project-front` lo copia en `element.sap_refence`; por eso no cambia
   * cuando el subtipo tiene elementos.
   */
  @Column({ length: 20 })
  code: string;

  @OneToMany(() => Element, (element) => element.subType)
  elements: Element[];

  @ManyToOne(() => Field, (field) => field.subTypes)
  @JoinColumn({ name: 'field_id' })
  field: Field;

  @Column({ name: 'field_id', nullable: true })
  fieldId: number | null;

  @ManyToOne(() => Type, (type) => type.subTypes)
  @JoinColumn({ name: 'type_id' })
  type: Type;

  @Column({ name: 'type_id', nullable: true })
  typeId: number | null;

  @ManyToOne(() => DesignType, (designType) => designType.subTypes, {
    nullable: true,
  })
  @JoinColumn({ name: 'design_type_id' })
  designType: DesignType;

  @Column({ name: 'design_type_id', nullable: true })
  designTypeId: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  /**
   * Borrado lógico. Columna simple a propósito (no `@DeleteDateColumn`): con
   * `@DeleteDateColumn` TypeORM ocultaría el subtipo también al cargarlo desde
   * `element`, y los mappers de elementos y normas leen `subType.code`.
   */
  @Column({ name: 'deleted_at', nullable: true })
  deletedAt: Date;
}
