import { UTF8_BOM, csvCell, csvLine } from './csv';

describe('common CSV helpers', () => {
  it('quotes RFC 4180 cells and keeps ordinary numbers/strings untouched', () => {
    expect(UTF8_BOM).toBe('\uFEFF');
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell(1_000n)).toBe('1000');
    expect(csvCell(null)).toBe('');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvLine(['a', 'b,c', 2])).toBe('a,"b,c",2');
  });

  it('neutralizes formula triggers including control and leading-whitespace prefixes', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('+CMD')).toBe("'+CMD");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@x')).toBe("'@x");
    expect(csvCell('\tlead')).toBe("'\tlead");
    expect(csvCell('\r=CMD')).toBe("\"'\r=CMD\"");
    expect(csvCell(' =SUM(A1)')).toBe("' =SUM(A1)");
    expect(csvCell('\t@x')).toBe("'\t@x");
  });
});
