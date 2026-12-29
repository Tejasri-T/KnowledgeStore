import type { ExportPayload } from '@/data/repositories/types';
import { lightColors } from '@/theme/colors';
import { formatDisplayDateTime } from '@/utils/date';
import {
  groupExportItemsByCategory,
  isSafeHttpUrl,
  summarizeBackupCounts,
} from './export';

function hex(color: string): string {
  return color.replace(/^#/, '').toUpperCase();
}

/**
 * Strips XML 1.0 illegal control characters and escapes special markup chars.
 */
export function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Pure JS UTF-8 encoder (no dependency on Node Buffer or TextEncoder polyfills).
 */
function encodeUtf8(input: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let codePoint = input.charCodeAt(i);
    if (codePoint >= 0xd800 && codePoint <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        codePoint =
          0x10000 + ((codePoint - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }

    if (codePoint <= 0x7f) {
      bytes.push(codePoint);
    } else if (codePoint <= 0x7ff) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint <= 0xffff) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f)
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUInt16LE(target: Uint8Array, offset: number, value: number) {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >>> 8) & 0xff;
}

function writeUInt32LE(target: Uint8Array, offset: number, value: number) {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >>> 8) & 0xff;
  target[offset + 2] = (value >>> 16) & 0xff;
  target[offset + 3] = (value >>> 24) & 0xff;
}

type ZipEntry = {
  path: string;
  content: string;
};

/**
 * Minimal spec-compliant uncompressed (STORE) ZIP builder for OOXML `.docx` files.
 */
function buildZipArchive(entries: ZipEntry[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encodeUtf8(entry.path);
    const dataBytes = encodeUtf8(entry.content);
    const checksum = crc32(dataBytes);
    const size = dataBytes.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    writeUInt32LE(localHeader, 0, 0x04034b50); // Local file header signature
    writeUInt16LE(localHeader, 4, 20); // Version needed to extract (2.0)
    writeUInt16LE(localHeader, 6, 0x0800); // General purpose bit flag (UTF-8)
    writeUInt16LE(localHeader, 8, 0); // Compression method (0 = STORE)
    writeUInt16LE(localHeader, 10, 0); // Mod time
    writeUInt16LE(localHeader, 12, 0x0021); // Mod date (1980-01-01)
    writeUInt32LE(localHeader, 14, checksum);
    writeUInt32LE(localHeader, 18, size);
    writeUInt32LE(localHeader, 22, size);
    writeUInt16LE(localHeader, 26, nameBytes.length);
    writeUInt16LE(localHeader, 28, 0); // Extra field length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    writeUInt32LE(centralHeader, 0, 0x02014b50); // Central directory signature
    writeUInt16LE(centralHeader, 4, 20); // Version made by
    writeUInt16LE(centralHeader, 6, 20); // Version needed
    writeUInt16LE(centralHeader, 8, 0x0800); // UTF-8
    writeUInt16LE(centralHeader, 10, 0); // STORE
    writeUInt16LE(centralHeader, 12, 0);
    writeUInt16LE(centralHeader, 14, 0x0021);
    writeUInt32LE(centralHeader, 16, checksum);
    writeUInt32LE(centralHeader, 20, size);
    writeUInt32LE(centralHeader, 24, size);
    writeUInt16LE(centralHeader, 28, nameBytes.length);
    writeUInt16LE(centralHeader, 30, 0); // Extra length
    writeUInt16LE(centralHeader, 32, 0); // Comment length
    writeUInt16LE(centralHeader, 34, 0); // Disk number
    writeUInt16LE(centralHeader, 36, 0); // Internal attrs
    writeUInt32LE(centralHeader, 38, 0); // External attrs
    writeUInt32LE(centralHeader, 42, offset);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  writeUInt32LE(eocd, 0, 0x06054b50); // End of central directory signature
  writeUInt16LE(eocd, 4, 0);
  writeUInt16LE(eocd, 6, 0);
  writeUInt16LE(eocd, 8, entries.length);
  writeUInt16LE(eocd, 10, entries.length);
  writeUInt32LE(eocd, 12, centralSize);
  writeUInt32LE(eocd, 16, offset);
  writeUInt16LE(eocd, 20, 0);

  const totalSize = offset + centralSize + eocd.length;
  const archive = new Uint8Array(totalSize);
  let cursor = 0;

  for (const part of localParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  archive.set(eocd, cursor);

  return archive;
}

function paragraph(
  contentXml: string,
  options?: {
    spaceBefore?: number;
    spaceAfter?: number;
    borderBottomColor?: string;
    borderLeftColor?: string;
    indentLeft?: number;
    keepNext?: boolean;
  }
): string {
  const pPrParts: string[] = [];

  if (options?.keepNext) {
    pPrParts.push('<w:keepNext/>');
  }

  if (options?.borderBottomColor || options?.borderLeftColor) {
    const borders: string[] = [];
    if (options.borderBottomColor) {
      borders.push(
        `<w:bottom w:val="single" w:sz="6" w:space="4" w:color="${hex(options.borderBottomColor)}"/>`
      );
    }
    if (options.borderLeftColor) {
      borders.push(
        `<w:left w:val="single" w:sz="16" w:space="8" w:color="${hex(options.borderLeftColor)}"/>`
      );
    }
    pPrParts.push(`<w:pBdr>${borders.join('')}</w:pBdr>`);
  }

  if (options?.spaceBefore !== undefined || options?.spaceAfter !== undefined) {
    const before = options.spaceBefore ?? 0;
    const after = options.spaceAfter ?? 0;
    pPrParts.push(`<w:spacing w:before="${before}" w:after="${after}"/>`);
  }

  if (options?.indentLeft !== undefined) {
    pPrParts.push(`<w:ind w:left="${options.indentLeft}"/>`);
  }

  const pPr = pPrParts.length > 0 ? `<w:pPr>${pPrParts.join('')}</w:pPr>` : '';
  return `<w:p>${pPr}${contentXml}</w:p>`;
}

function run(
  text: string,
  options?: {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    sizeHalfPoints?: number;
    color?: string;
    font?: string;
  }
): string {
  const rPrParts: string[] = [];
  if (options?.font) {
    const safeFont = escapeXml(options.font);
    rPrParts.push(
      `<w:rFonts w:ascii="${safeFont}" w:hAnsi="${safeFont}" w:cs="${safeFont}"/>`
    );
  }
  if (options?.bold) {
    rPrParts.push('<w:b/>');
  }
  if (options?.italic) {
    rPrParts.push('<w:i/>');
  }
  if (options?.underline) {
    rPrParts.push('<w:u w:val="single"/>');
  }
  if (options?.color) {
    rPrParts.push(`<w:color w:val="${hex(options.color)}"/>`);
  }
  if (options?.sizeHalfPoints) {
    rPrParts.push(`<w:sz w:val="${options.sizeHalfPoints}"/>`);
    rPrParts.push(`<w:szCs w:val="${options.sizeHalfPoints}"/>`);
  }

  const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';
  return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function multilineRuns(
  text: string,
  options?: {
    sizeHalfPoints?: number;
    color?: string;
  }
): string {
  const lines = text.split(/\r?\n/);
  return lines
    .map((line, index) => {
      const textRun = run(line, options);
      return index === 0 ? textRun : `<w:r><w:br/></w:r>${textRun}`;
    })
    .join('');
}

/**
 * Generates a valid OOXML `.docx` document (`Uint8Array`) containing the full
 * exported library grouped by category, with clickable links and metadata.
 */
export function buildExportDocxBytes(payload: ExportPayload): Uint8Array {
  const groups = groupExportItemsByCategory(payload);
  const summary = summarizeBackupCounts(payload);
  const exportedLabel = formatDisplayDateTime(payload.exportedAt);

  const hyperlinks: { id: string; url: string }[] = [];
  const registerHyperlink = (url: string): string => {
    const id = `rId${hyperlinks.length + 2}`; // rId1 is styles.xml
    hyperlinks.push({ id, url });
    return id;
  };

  const bodyParts: string[] = [
    paragraph(
      run('KnowledgeStore Library', {
        bold: true,
        sizeHalfPoints: 40,
        color: lightColors.text,
        font: 'Georgia',
      }),
      { spaceAfter: 60 }
    ),
    paragraph(
      run(summary, {
        bold: true,
        sizeHalfPoints: 22,
        color: lightColors.accentText,
      }),
      { spaceAfter: 40 }
    ),
    paragraph(
      run(`Exported ${exportedLabel} · Schema v${payload.schemaVersion}`, {
        sizeHalfPoints: 18,
        color: lightColors.textMuted,
      }),
      {
        spaceAfter: 240,
        borderBottomColor: lightColors.borderStrong,
      }
    ),
  ];

  if (groups.length === 0) {
    bodyParts.push(
      paragraph(
        run('No saved items yet.', {
          italic: true,
          sizeHalfPoints: 22,
          color: lightColors.textMuted,
        }),
        { spaceBefore: 160 }
      )
    );
  } else {
    for (const group of groups) {
      const countText =
        group.items.length === 1 ? '1 item' : `${group.items.length} items`;

      bodyParts.push(
        paragraph(
          run(group.title, {
            bold: true,
            sizeHalfPoints: 28,
            color: lightColors.accentText,
            font: 'Georgia',
          }) +
            run(`   (${countText})`, {
              sizeHalfPoints: 19,
              color: lightColors.textMuted,
            }),
          {
            spaceBefore: 240,
            spaceAfter: 120,
            borderBottomColor: lightColors.border,
            keepNext: true,
          }
        )
      );

      for (const item of group.items) {
        bodyParts.push(
          paragraph(
            run(item.name, {
              bold: true,
              sizeHalfPoints: 23,
              color: lightColors.text,
            }) +
              run(`   [${item.typeName}]`, {
                bold: true,
                sizeHalfPoints: 19,
                color: lightColors.accentText,
              }),
            {
              spaceBefore: 120,
              spaceAfter: 30,
              borderLeftColor: lightColors.accent,
              indentLeft: 140,
              keepNext: true,
            }
          )
        );

        if (item.description) {
          bodyParts.push(
            paragraph(
              multilineRuns(item.description, {
                sizeHalfPoints: 20,
                color: lightColors.textSecondary,
              }),
              {
                spaceAfter: 30,
                borderLeftColor: lightColors.accent,
                indentLeft: 140,
              }
            )
          );
        }

        if (item.url) {
          if (isSafeHttpUrl(item.url)) {
            const relId = registerHyperlink(item.url);
            bodyParts.push(
              paragraph(
                `<w:hyperlink r:id="${relId}">${run(item.url, {
                  sizeHalfPoints: 19,
                  color: lightColors.accent,
                  underline: true,
                })}</w:hyperlink>`,
                {
                  spaceAfter: 30,
                  borderLeftColor: lightColors.accent,
                  indentLeft: 140,
                }
              )
            );
          } else {
            bodyParts.push(
              paragraph(
                run(item.url, {
                  sizeHalfPoints: 19,
                  color: lightColors.textSecondary,
                }),
                {
                  spaceAfter: 30,
                  borderLeftColor: lightColors.accent,
                  indentLeft: 140,
                }
              )
            );
          }
        }

        if (item.keywords.length > 0) {
          bodyParts.push(
            paragraph(
              run('Keywords: ', {
                bold: true,
                sizeHalfPoints: 18,
                color: lightColors.textMuted,
              }) +
                run(item.keywords.join(', '), {
                  sizeHalfPoints: 18,
                  color: lightColors.textSecondary,
                }),
              {
                spaceAfter: 30,
                borderLeftColor: lightColors.accent,
                indentLeft: 140,
              }
            )
          );
        }

        bodyParts.push(
          paragraph(
            run(
              `Created ${formatDisplayDateTime(item.createdAt)} · Updated ${formatDisplayDateTime(item.updatedAt)}`,
              {
                sizeHalfPoints: 17,
                color: lightColors.textMuted,
              }
            ),
            {
              spaceAfter: 120,
              borderLeftColor: lightColors.accent,
              indentLeft: 140,
            }
          )
        );
      }
    }
  }

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const hyperlinkRelsXml = hyperlinks
    .map(
      (link) =>
        `  <Relationship Id="${link.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(link.url)}" TargetMode="External"/>`
    )
    .join('\n');

  const documentRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${hyperlinkRelsXml ? `\n${hyperlinkRelsXml}` : ''}
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
        <w:sz w:val="22"/>
        <w:szCs w:val="22"/>
        <w:color w:val="${hex(lightColors.text)}"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="80" w:line="260" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
</w:styles>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  return buildZipArchive([
    { path: '[Content_Types].xml', content: contentTypesXml },
    { path: '_rels/.rels', content: rootRelsXml },
    { path: 'word/_rels/document.xml.rels', content: documentRelsXml },
    { path: 'word/styles.xml', content: stylesXml },
    { path: 'word/document.xml', content: documentXml },
  ]);
}
