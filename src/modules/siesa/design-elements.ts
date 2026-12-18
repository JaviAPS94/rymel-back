import { NotFoundException } from '@nestjs/common';
import { IsNull, Repository } from 'typeorm';
import { Design } from '../design/entities/design.entity';
import { Element } from '../element/entities/element.entity';

/** Diseño con sus elementos y lo que los planos necesitan de cada uno. */
export const loadDesignWithElements = async (
  designs: Repository<Design>,
  designId: number,
): Promise<Design> => {
  const design = await designs.findOne({
    where: { id: designId, deletedAt: IsNull() },
    relations: {
      designElements: {
        element: { subType: { type: true }, norm: { country: true } },
      },
    },
  });
  if (!design) throw new NotFoundException(`No existe el diseño ${designId}`);
  return design;
};

/** Elementos vigentes del diseño, en orden de id. */
export const elementsOfDesign = (design: Design): Element[] =>
  (design.designElements ?? [])
    .filter(
      (link) => !link.deletedAt && link.element && !link.element.deletedAt,
    )
    .map((link) => link.element)
    .sort((a, b) => a.id - b.id);

export const elementOfDesign = (design: Design, elementId: number): Element => {
  const element = elementsOfDesign(design).find(
    (candidate) => candidate.id === elementId,
  );
  if (!element) {
    throw new NotFoundException(
      `El elemento ${elementId} no pertenece al diseño ${design.id}`,
    );
  }
  return element;
};
