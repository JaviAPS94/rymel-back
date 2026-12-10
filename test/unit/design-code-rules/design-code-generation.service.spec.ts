import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DesignCodeGenerationService } from '../../../src/modules/design-code-rules/services/design-code-generation.service';
import { DesignCodePhaseType } from '../../../src/modules/design-code-rules/enums/design-code-phase-type.enum';
import { DesignCodeSapSegmentName } from '../../../src/modules/design-code-rules/enums/design-code-sap-segment-name.enum';
import { DesignCodeSuffixPattern } from '../../../src/modules/design-code-rules/enums/design-code-suffix-pattern.enum';
import {
  DesignCodeSegmentKey,
  GenerateDesignCodeDto,
} from '../../../src/modules/design-code-rules/dtos/generate-design-code.dto';

describe('DesignCodeGenerationService', () => {
  const currentYearSuffix = String(new Date().getFullYear()).slice(-2);

  const expectedSegments = (
    yearValue: string,
    moValue: string,
    moMissing: boolean,
    materialValue: string,
    materialMissing: boolean,
  ) => [
    {
      key: DesignCodeSegmentKey.FASE,
      label: 'Fase',
      value: '1',
      isMissing: false,
    },
    {
      key: DesignCodeSegmentKey.POTENCIA,
      label: 'Potencia',
      value: 'D',
      isMissing: false,
    },
    {
      key: DesignCodeSegmentKey.TENSION_PRIMARIA,
      label: 'Tensión primaria',
      value: 'A',
      isMissing: false,
    },
    {
      key: DesignCodeSegmentKey.TENSION_SECUNDARIA,
      label: 'Tensión secundaria',
      value: 'A',
      isMissing: false,
    },
    {
      key: DesignCodeSegmentKey.ANIO,
      label: 'Año',
      value: yearValue,
      isMissing: false,
    },
    {
      key: DesignCodeSegmentKey.MO,
      label: 'Material del núcleo',
      value: moValue,
      isMissing: moMissing,
    },
    {
      key: DesignCodeSegmentKey.MATERIAL_DEVANADO,
      label: 'Material de devanado',
      value: materialValue,
      isMissing: materialMissing,
    },
    {
      key: DesignCodeSegmentKey.PAIS,
      label: 'País',
      value: 'CO',
      isMissing: false,
    },
    {
      key: DesignCodeSegmentKey.SUFIJO_FINAL,
      label: 'Sufijo final',
      value: 'CV',
      isMissing: false,
    },
  ];

  /** Foto v1 de `1-25-220-120-CV-CTY-NTCA-CO-ST`, como la guarda la migración. */
  const v1Snapshot = (
    values: string[] = '1-25-220-120-CV-CTY-NTCA-CO-ST'.split('-'),
  ) =>
    JSON.stringify(
      [
        ['ELEMENT_FIELD', 'phases', DesignCodeSapSegmentName.FASE],
        ['ELEMENT_FIELD', 'power', DesignCodeSapSegmentName.POTENCIA],
        [
          'ELEMENT_FIELD',
          'primaryVoltage',
          DesignCodeSapSegmentName.TENSION_PRIMARIA,
        ],
        [
          'ELEMENT_FIELD',
          'secondaryVoltage',
          DesignCodeSapSegmentName.TENSION_SECUNDARIA,
        ],
        ['SUBTYPE_CODE', null, DesignCodeSapSegmentName.SUFIJO_FINAL],
        ['ELEMENT_FIELD', 'connection', null],
        ['NORM_NAME', null, null],
        ['COUNTRY_ISO', null, DesignCodeSapSegmentName.PAIS_CODE],
        ['ELEMENT_FIELD', 'specification', null],
      ].map(([source, fieldKey, role], position) => ({
        position,
        source,
        fieldKey,
        role,
        value: values[position],
      })),
    );

  const powerLetterRows = [
    {
      phaseType: DesignCodePhaseType.MONOFASICA,
      powerKvaMin: 20,
      powerKvaMax: 30,
      letter: 'D',
    },
  ];
  const primaryTensionRows = [
    { tensionValueMin: 210, tensionValueMax: 230, letter: 'A' },
  ];
  const secondaryTensionRows = [
    { tensionValueMin: 100, tensionValueMax: 130, letter: 'A' },
  ];

  let elementRepo: { findOne: jest.Mock };
  let designRepo: { findOne: jest.Mock };
  let dataSource: DataSource;
  let powerLetterService: any;
  let primaryTensionLetterService: any;
  let secondaryTensionLetterService: any;
  let suffixFormatService: any;
  let service: DesignCodeGenerationService;

  const validDto: GenerateDesignCodeDto = {
    elementId: 1,
    moValue: 'MO',
    materialDevanadoValue: 'AL',
  };

  beforeEach(() => {
    elementRepo = { findOne: jest.fn() };
    designRepo = { findOne: jest.fn() };

    dataSource = {
      getRepository: jest.fn().mockImplementation((entity: any) => {
        if (entity?.name === 'Element') return elementRepo;
        if (entity?.name === 'Design') return designRepo;
        throw new Error(`Unexpected repository requested: ${entity?.name}`);
      }),
    } as unknown as DataSource;

    powerLetterService = {
      findAll: jest.fn().mockResolvedValue(powerLetterRows),
    };
    primaryTensionLetterService = {
      findAll: jest.fn().mockResolvedValue(primaryTensionRows),
    };
    secondaryTensionLetterService = {
      findAll: jest.fn().mockResolvedValue(secondaryTensionRows),
    };
    suffixFormatService = {
      getDefault: jest.fn().mockResolvedValue({
        pattern: DesignCodeSuffixPattern.LETTER_SUFFIX,
      }),
    };

    service = new DesignCodeGenerationService(
      dataSource,
      powerLetterService,
      primaryTensionLetterService,
      secondaryTensionLetterService,
      suffixFormatService,
    );

    elementRepo.findOne.mockResolvedValue({
      id: 1,
      sapReference: '1-25-220-120-CV-CTY-NTCA-CO-ST',
      sapReferenceSegments: v1Snapshot(),
    });
  });

  it('generates the code from the design-code-generation spec example', async () => {
    designRepo.findOne.mockResolvedValue(null);

    const result = await service.generate(validDto);

    expect(result).toEqual({
      code: `1DAA${currentYearSuffix}MOAL-CO CV`,
      isDuplicate: false,
      isComplete: true,
      moMissing: false,
      materialDevanadoMissing: false,
      segments: expectedSegments(currentYearSuffix, 'MO', false, 'AL', false),
    });
  });

  it('rejects when the element does not exist', async () => {
    elementRepo.findOne.mockResolvedValue(null);

    await expect(service.generate(validDto)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('rejects when the element has no segment snapshot', async () => {
    elementRepo.findOne.mockResolvedValue({
      id: 1,
      sapReference: '1-25-220-120-CV-CTY-NTCA-CO-ST',
      sapReferenceSegments: null,
    });

    await expect(service.generate(validDto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('returns an incomplete preview with a placeholder when moValue is missing', async () => {
    const result = await service.generate({ ...validDto, moValue: '  ' });

    expect(result).toEqual({
      code: `1DAA${currentYearSuffix}??AL-CO CV`,
      isDuplicate: false,
      isComplete: false,
      moMissing: true,
      materialDevanadoMissing: false,
      segments: expectedSegments(currentYearSuffix, '??', true, 'AL', false),
    });
    // No debe consultar duplicados mientras el código es solo una vista previa
    expect(designRepo.findOne).not.toHaveBeenCalled();
  });

  it('returns an incomplete preview with a placeholder when materialDevanadoValue is missing', async () => {
    const result = await service.generate({
      ...validDto,
      materialDevanadoValue: '',
    });

    expect(result).toEqual({
      code: `1DAA${currentYearSuffix}MO??-CO CV`,
      isDuplicate: false,
      isComplete: false,
      moMissing: false,
      materialDevanadoMissing: true,
      segments: expectedSegments(currentYearSuffix, 'MO', false, '??', true),
    });
    expect(designRepo.findOne).not.toHaveBeenCalled();
  });

  it('rejects when there is no power letter configured for the SAP power segment', async () => {
    powerLetterService.findAll.mockResolvedValue([]);
    designRepo.findOne.mockResolvedValue(null);

    await expect(service.generate(validDto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('matches a power letter when the value equals the lower bound of the configured range', async () => {
    powerLetterService.findAll.mockResolvedValue([
      {
        phaseType: DesignCodePhaseType.MONOFASICA,
        powerKvaMin: 25,
        powerKvaMax: 30,
        letter: 'D',
      },
    ]);
    designRepo.findOne.mockResolvedValue(null);

    const result = await service.generate(validDto);

    expect(result.isComplete).toBe(true);
    expect(result.code).toContain('D');
  });

  it('rejects when the power segment falls outside every configured range', async () => {
    powerLetterService.findAll.mockResolvedValue([
      {
        phaseType: DesignCodePhaseType.MONOFASICA,
        powerKvaMin: 26,
        powerKvaMax: 30,
        letter: 'D',
      },
    ]);
    designRepo.findOne.mockResolvedValue(null);

    await expect(service.generate(validDto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects when the snapshot lacks a role the design code needs', async () => {
    const withoutPower = JSON.parse(v1Snapshot()).map((segment: any) =>
      segment.role === DesignCodeSapSegmentName.POTENCIA
        ? { ...segment, role: null }
        : segment,
    );
    elementRepo.findOne.mockResolvedValue({
      id: 1,
      sapReference: '1-25-220-120-CV-CTY-NTCA-CO-ST',
      sapReferenceSegments: JSON.stringify(withoutPower),
    });

    await expect(service.generate(validDto)).rejects.toThrow(/Potencia/);
  });

  it('uses the snapshot, not the text, when the reference was written by hand', async () => {
    designRepo.findOne.mockResolvedValue(null);
    elementRepo.findOne.mockResolvedValue({
      id: 1,
      sapReference: '1-25-ESPECIAL',
      sapReferenceManual: true,
      sapReferenceSegments: v1Snapshot(),
    });

    const result = await service.generate(validDto);

    expect(result.code).toBe(`1DAA${currentYearSuffix}MOAL-CO CV`);
  });

  it('gives the same code when the format puts the segments in another order', async () => {
    designRepo.findOne.mockResolvedValue(null);
    const reordered = JSON.parse(v1Snapshot())
      .reverse()
      .map((segment: any, position: number) => ({ ...segment, position }));
    elementRepo.findOne.mockResolvedValue({
      id: 1,
      sapReference: 'ST-CO-NTCA-CTY-CV-120-220-25-1',
      sapReferenceSegments: JSON.stringify(reordered),
    });

    const result = await service.generate(validDto);

    expect(result.code).toBe(`1DAA${currentYearSuffix}MOAL-CO CV`);
  });

  it('appends the default disambiguation suffix when the base code already exists', async () => {
    designRepo.findOne
      .mockResolvedValueOnce({
        id: 99,
        code: `1DAA${currentYearSuffix}MOAL-CO CV`,
      }) // base code exists
      .mockResolvedValueOnce(null); // first alternative (suffix "A") is free

    const result = await service.generate(validDto);

    expect(result).toEqual({
      code: `1DAA${currentYearSuffix}AMOAL-CO CV`,
      isDuplicate: true,
      baseCode: `1DAA${currentYearSuffix}MOAL-CO CV`,
      isComplete: true,
      suffixPattern: DesignCodeSuffixPattern.LETTER_SUFFIX,
      moMissing: false,
      materialDevanadoMissing: false,
      segments: expectedSegments(
        `${currentYearSuffix}A`,
        'MO',
        false,
        'AL',
        false,
      ),
    });
  });
});
