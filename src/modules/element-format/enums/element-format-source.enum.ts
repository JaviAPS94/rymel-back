/** De dónde sale el valor de un segmento. */
export enum ElementFormatSource {
  ELEMENT_FIELD = 'ELEMENT_FIELD',
  SUBTYPE_CODE = 'SUBTYPE_CODE',
  TYPE_CODE = 'TYPE_CODE',
  NORM_NAME = 'NORM_NAME',
  COUNTRY_ISO = 'COUNTRY_ISO',
  LITERAL = 'LITERAL',
  /** Estándar o especial, con un texto para cada caso. Solo en la descripción. */
  SPECIFICATION_KIND = 'SPECIFICATION_KIND',
}
