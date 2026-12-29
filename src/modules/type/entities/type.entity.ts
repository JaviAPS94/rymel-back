import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SubType } from 'src/modules/subtype/entities/subtype.entity';

@Entity()
export class Type {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  /** Único entre todos los tipos, borrados incluidos (`UQ_type_code`). */
  @Column({ length: 20 })
  code: string;

  /** Códigos de Siesa para matricular productos del tipo (`siesa-codes.ts`). */
  @Column('nvarchar', {
    name: 'siesa_inventory_type',
    length: 14,
    nullable: true,
  })
  siesaInventoryType: string | null;

  @Column('nvarchar', {
    name: 'siesa_inventory_unit',
    length: 4,
    nullable: true,
  })
  siesaInventoryUnit: string | null;

  @Column('nvarchar', {
    name: 'siesa_serial_config',
    length: 10,
    nullable: true,
  })
  siesaSerialConfig: string | null;

  @Column('nvarchar', {
    name: 'siesa_order_unit',
    length: 4,
    nullable: true,
  })
  siesaOrderUnit: string | null;

  @Column('nvarchar', {
    name: 'siesa_tax_group',
    length: 4,
    nullable: true,
  })
  siesaTaxGroup: string | null;

  @Column('nvarchar', {
    name: 'siesa_warehouse',
    length: 5,
    nullable: true,
  })
  siesaWarehouse: string | null;

  @Column('nvarchar', {
    name: 'siesa_sales_unit',
    length: 4,
    nullable: true,
  })
  siesaSalesUnit: string | null;

  @Column('nvarchar', {
    name: 'siesa_description_code',
    length: 10,
    nullable: true,
  })
  siesaDescriptionCode: string | null;

  @OneToMany(() => SubType, (subType) => subType.type)
  subTypes: SubType[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  /**
   * Borrado lógico. Es una columna simple a propósito (no `@DeleteDateColumn`):
   * las lecturas que deben omitir lo borrado filtran con `IsNull()` explícito.
   */
  @Column({ name: 'deleted_at', nullable: true })
  deletedAt: Date;
}
