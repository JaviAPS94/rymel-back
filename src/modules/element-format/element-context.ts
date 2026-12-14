import { Element } from '../element/entities/element.entity';
import {
  BuildContext,
  fieldBaseLabels,
  valuesToMap,
} from './element-format.rules';

/** Relaciones que necesita `contextFromElement`. */
export const ELEMENT_RELATIONS = [
  'norm',
  'norm.country',
  'subType',
  'subType.type',
  'subType.field',
  'specialItem',
];

const parseValues = (values: string | null | undefined) => {
  try {
    const parsed = JSON.parse(values ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/** Lo que hace falta para calcular los textos de un elemento ya guardado. */
export const contextFromElement = (element: Element): BuildContext => ({
  values: valuesToMap(parseValues(element.values)),
  subTypeCode: element.subType?.code ?? '',
  typeCode: element.subType?.type?.code ?? '',
  normName: element.norm?.name ?? '',
  countryIso: element.norm?.country?.isoCode ?? '',
  fieldLabels: fieldBaseLabels(element.subType?.field?.base),
  special: Boolean(element.specialItem),
  specialLetter: element.specialItem?.letter ?? '',
});
